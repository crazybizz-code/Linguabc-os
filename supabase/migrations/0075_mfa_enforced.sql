-- Two-step sign-in enforced by the database. Until now the app asked for the
-- code, but the database accepted any signed-in session, so a stolen
-- password plus a hand-made API call could still read data.
--
-- Rule: a user with a verified second factor counts as signed in only when
-- the session has passed it (JWT claim aal = aal2). Users without a factor
-- are unaffected.
--   1. app.current_uid(): auth.uid() when the rule is met, else null.
--   2. Every function in public and app that read auth.uid() now reads
--      app.current_uid() (rewritten below), so roles, RPCs and helpers all
--      treat such a session as signed out. A test keeps it that way.
--   3. Every table with RLS gets one restrictive policy, aal_required, which
--      Postgres ANDs with the existing policies (this covers policies that
--      read auth.uid() directly). Wrapped in (select ...) so Postgres
--      evaluates it once per query, not once per row.

create function app.aal_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
$$;

create function app.current_uid() returns uuid
language sql stable security definer set search_path = '' as $$
  select case when app.aal_ok() then auth.uid() end;
$$;
grant execute on function app.aal_ok(), app.current_uid() to authenticated, anon, service_role;

do $$
declare r record; v_def text; n int := 0;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname in ('public', 'app') and p.prokind = 'f'
      and p.prosrc like '%auth.uid()%'
      and p.proname not in ('aal_ok', 'current_uid')
  loop
    v_def := replace(pg_get_functiondef(r.oid), 'auth.uid()', 'app.current_uid()');
    execute v_def;
    n := n + 1;
  end loop;
  raise notice '0075: % functions now use app.current_uid()', n;

  for r in
    select n2.nspname, c.relname from pg_class c join pg_namespace n2 on n2.oid = c.relnamespace
    where c.relkind = 'r' and c.relrowsecurity
      and (n2.nspname = 'public' or (n2.nspname = 'storage' and c.relname = 'objects'))
  loop
    execute format('create policy aal_required on %I.%I as restrictive for all to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()))',
                   r.nspname, r.relname);
  end loop;
end $$;
