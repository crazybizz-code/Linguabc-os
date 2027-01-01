-- 0114: passwords can't be guessed through our own pages (docs/LOGIN-LIMITS.md).
-- Supabase Auth counts per address and sees ours for everybody, so it can neither protect one account nor stop one
-- visitor. We count WRONG passwords ourselves, in any 15 minutes:
--   10 for one account from one address, 50 for one account from all addresses, 300 from one address (a class shares one).
-- Counted BEFORE the password is checked, so many guesses at the same moment don't slip through; taken back when the
-- password was right, or was not looked at. Kept: two keyed hashes (account, address) and the time, for an hour.
-- Nothing else uses this table; it does not need 0113 and 0113 does not need it.
-- Way back: supabase/rollback/0114_login_guard.down.sql (the app goes on without it).
create table app.login_attempts (
  id uuid primary key default gen_random_uuid(),
  account text not null check (length(account) = 64),
  client text check (length(client) = 64),
  at timestamptz not null default clock_timestamp()
);
create index login_attempts_account_idx on app.login_attempts (account, at);
create index login_attempts_client_idx on app.login_attempts (client, at);
create index login_attempts_at_idx on app.login_attempts (at);
alter table app.login_attempts enable row level security;
revoke all on app.login_attempts from public, anon, authenticated, service_role;

/** The id of this attempt, or null: too many wrong ones, the password must not be looked at. */
create function public.login_attempt_start(p_account text, p_client text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_since timestamptz := clock_timestamp() - interval '15 minutes';
begin
  delete from app.login_attempts where id in (select id from app.login_attempts where at < clock_timestamp() - interval '1 hour' order by at limit 200 for update skip locked);
  -- one at a time for an account and for an address, always in this order: two at once can't both be "the tenth"
  if p_client is not null then perform pg_advisory_xact_lock(hashtextextended('login client ' || p_client, 0)); end if;
  perform pg_advisory_xact_lock(hashtextextended('login account ' || p_account, 0));
  if (select count(*) filter (where client is not distinct from p_client) >= 10 or count(*) >= 50 from app.login_attempts where account = p_account and at > v_since)
     or (p_client is not null and (select count(*) >= 300 from app.login_attempts where client = p_client and at > v_since)) then
    return null;
  end if;
  insert into app.login_attempts (account, client) values (p_account, p_client) returning id into v_id;
  return v_id;
end $$;

/** 'right': this person's own mistakes from this address are forgotten. 'unchecked': the password was not looked at. Wrong ones are not reported: they stay. */
create function public.login_attempt_end(p_id uuid, p_result text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_result = 'right' then
    delete from app.login_attempts a using app.login_attempts me where me.id = p_id and a.account = me.account and a.client is not distinct from me.client;
  elsif p_result = 'unchecked' then delete from app.login_attempts where id = p_id;
  else raise exception 'right or unchecked'; end if;
end $$;

revoke all on function public.login_attempt_start(text, text), public.login_attempt_end(uuid, text) from public, anon, authenticated;
grant execute on function public.login_attempt_start(text, text), public.login_attempt_end(uuid, text) to service_role;
