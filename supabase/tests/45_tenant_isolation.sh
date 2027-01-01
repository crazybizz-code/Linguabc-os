#!/usr/bin/env bash
# Tenant isolation over the whole schema (section 81).
#
# Everything is found in the catalog, so a table, view, function or bucket
# added by a later migration is checked without touching this file. If it
# cannot be checked, the test fails and says why; add a reason to one of the
# allowlists below only when the exposure is intended.
#
# How: centre A is 'alpha', left behind by section 10. Centre B is a full copy
# of it (every row of every table with center_id, new ids, its own users), so
# whatever A can see of itself also exists in B. Tables that section 10 leaves
# empty get one made-up row in each centre. Then every role of A tries to read,
# change and add B's rows, and calls every RPC with B's ids.
#
# Runs on its own copy of the database ($DB); nothing here is undone.
set -euo pipefail
DB=${DB:?run through supabase/tests/run.sh}
psql -qtA -X -v ON_ERROR_STOP=1 -d "$DB" <<'SQL'
set client_min_messages = warning;
create schema iso;

-- ============================================================ allowlists
-- Tables without center_id that a centre's people may read, and why.
create table iso.shared_ok (relname text primary key, reason text not null);
insert into iso.shared_ok values
  ('centers',             'the centre itself; checked by its id like a center_id table'),
  ('profiles',            'only the person''s own row; checked separately below'),
  ('library_items',       'the Jamy library is shared by every centre (published items only)'),
  ('library_tests',       'published mock tests, staff and mentors only; no answer keys in the row');

-- Views that do not run with the caller's rights. None.
create table iso.definer_view_ok (relname text primary key, reason text not null);

-- What a signed-out visitor may call or read.
create table iso.anon_ok (obj text primary key, reason text not null);
insert into iso.anon_ok values
  ('invite_preview(text)', '/join shows the centre name and role for a valid 12-character code'),
  ('app.aal_ok()',      'every policy asks it; answers only about the caller, and anon cannot reach the schema'),
  ('app.current_uid()', 'every policy asks it; answers only about the caller, and anon cannot reach the schema');

-- Security definer functions people may call that check nothing about them.
create table iso.unchecked_ok (sig text primary key, reason text not null);
insert into iso.unchecked_ok values
  ('invite_preview(text)', 'the code itself is the secret'),
  ('void_invoice(uuid)',   'always raises: a reason is required since 0041'),
  ('my_login_state()',     'the caller''s own login and whether its password is still temporary: the one answer such an account gets (0115)'),
  ('speaking_ai_on()',     'one yes or no for the whole platform: whether AI marks speaking (0091)');

-- Foreign keys between centre tables that do not carry center_id.
create table iso.fk_ok (conname text primary key, reason text not null);
insert into iso.fk_ok values
  ('telegram_outbox_notification_id_fkey', 'written only by the 0031 trigger, which copies both values from the notification'),
  ('submission_followups_request_id_fkey', 'written only by claim_followup (0092), which makes the request and this row for the same centre');

-- ================================================================ catalog
create table iso.rel as
  select c.oid as relid, c.relname::text, c.relkind, c.relrowsecurity,
         case when c.relname = 'centers' then 'id'
              when exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'center_id' and not a.attisdropped) then 'center_id' end as ckey
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f');
create table iso.finding (kind text, what text);

insert into iso.finding
  select 'no row level security', relname from iso.rel where relkind in ('r', 'p') and not relrowsecurity
  union all
  select 'materialized view or foreign table (no RLS possible) readable by users', relname from iso.rel
   where relkind in ('m', 'f') and (has_table_privilege('authenticated', relid, 'select') or has_table_privilege('anon', relid, 'select'))
  union all
  select 'view without security_invoker', r.relname from iso.rel r join pg_class c on c.oid = r.relid
   where r.relkind = 'v' and not coalesce(c.reloptions::text ~* 'security_invoker=(true|on|1)', false)
     and r.relname not in (select relname from iso.definer_view_ok)
  union all
  select 'security definer function without a fixed search_path', p.oid::regprocedure::text
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.prosecdef and n.nspname in ('public', 'app') and not coalesce(p.proconfig::text ~ 'search_path=', false)
  union all
  select 'function open to signed-out visitors', p.oid::regprocedure::text from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and p.oid::regprocedure::text not in (select obj from iso.anon_ok)
  union all
  select 'security definer function in app open to signed-out visitors', p.oid::regprocedure::text from pg_proc p
   where p.pronamespace = 'app'::regnamespace and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
     and p.oid::regprocedure::text not in (select obj from iso.anon_ok)
  union all
  select 'users may truncate (row level security does not stop it)', r.relname from iso.rel r
   where has_table_privilege('authenticated', r.relid, 'truncate')
  union all
  select 'signed-out visitors may use the app schema', 'app' where has_schema_privilege('anon', 'app', 'usage')
  union all
  select 'signed-out visitors have a privilege on', r.relname from iso.rel r
   where has_table_privilege('anon', r.relid, 'select, insert, update, delete, truncate') and r.relname not in (select obj from iso.anon_ok)
  union all
  -- a worker-only function granted to users by mistake has no check on the caller
  select 'function open to users that never checks the caller', p.oid::regprocedure::text from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
     and p.prosrc !~ 'app\.(is_|has_role|can_|my_|acting_|current_uid|lead_for_update|teach_unit\(|subscription_center\()'
     and p.oid::regprocedure::text not in (select sig from iso.unchecked_ok)
     -- a thin wrapper is fine when the function it calls is one of these
     and p.prosrc !~ 'public\.(assign_homework)\('
  union all
  select 'worker function open to users', p.oid::regprocedure::text from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
     and (p.proname ~ '^(tg|support|payme)_' or p.proname in ('assessment_claim', 'assessment_renew', 'assessment_input',
          'assessment_item_save', 'assessment_yield', 'assessment_complete', 'assessment_fail', 'assessment_call_start',
          'speaking_audio_due', 'speaking_audio_purged', 'finish_ai_usage', 'finish_ai_request', 'record_ai_bill', 'audio_job_update'))
  union all
  select 'foreign key between centre tables without center_id', c.conrelid::regclass || '.' || c.conname from pg_constraint c
   where c.contype = 'f' and c.connamespace = 'public'::regnamespace
     and exists (select 1 from iso.rel r where r.relid = c.conrelid and r.ckey = 'center_id')
     and exists (select 1 from iso.rel r where r.relid = c.confrelid and r.ckey = 'center_id')
     and not exists (select 1 from pg_attribute a where a.attrelid = c.confrelid and a.attname = 'center_id' and a.attnum = any (c.confkey))
     and c.conname not in (select conname from iso.fk_ok);

-- ================================================= centre B, a copy of alpha
-- Only this throwaway copy: the constraints would stop made-up rows, and the
-- point here is who may touch a row, not what is in it.
do $$ declare r record; begin
  for r in select conrelid::regclass t, conname from pg_constraint
           where connamespace = 'public'::regnamespace and contype in ('c', 'x') and conrelid <> 0 loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
  end loop;
end $$;
set session_replication_role = replica;   -- no triggers, no foreign key checks

create table iso.c as select (select id from centers where slug = 'alpha') as a, gen_random_uuid() as b;
create table iso.ids (id uuid primary key, new uuid not null default gen_random_uuid());
insert into iso.ids select a, b from iso.c;
insert into iso.ids (id) select distinct user_id from memberships, iso.c where center_id = a and user_id is not null on conflict do nothing;

create function iso.cols(p_rel oid) returns table (col text, typ text, notnull boolean, hasdef boolean, inpk boolean, num int) language sql as $$
  select a.attname::text, format_type(a.atttypid, null), a.attnotnull, a.atthasdef or a.attidentity <> '',
         exists (select 1 from pg_index i where i.indrelid = p_rel and i.indisprimary and a.attnum = any (i.indkey)), a.attnum::int
  from pg_attribute a where a.attrelid = p_rel and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' order by a.attnum;
$$;

-- one made-up row in A for each table section 10 left empty
create function iso.fill(p_rel oid) returns void language plpgsql as $$
declare c record; v_cols text := ''; v_vals text := ''; v text; v_ref record; v_a uuid := (select a from iso.c); v_x text;
begin
  for c in select * from iso.cols(p_rel) loop
    v := null;
    if c.col = 'center_id' then v := quote_literal(v_a);
    else
      -- a foreign key: point at a row of A
      select k.confrelid, fa.attname into v_ref from pg_constraint k
        join lateral unnest(k.conkey, k.confkey) u(n, fn) on u.n = c.num
        join pg_attribute fa on fa.attrelid = k.confrelid and fa.attnum = u.fn
       where k.conrelid = p_rel and k.contype = 'f' limit 1;
      if found then
        begin
          execute format('select %I::text from %s %s limit 1', v_ref.attname, v_ref.confrelid::regclass,
            case when exists (select 1 from iso.rel where relid = v_ref.confrelid and ckey = 'center_id') then format('where center_id = %L', v_a) else '' end) into v_x;
          if v_x is not null then v := quote_literal(v_x); end if;
        exception when others then null; end;
      end if;
      if v is null and (not c.notnull or c.hasdef) then continue; end if;
      if v is null then
        v := case when c.typ = 'uuid' then 'gen_random_uuid()'
                  when c.typ in ('smallint', 'integer', 'bigint', 'numeric', 'real', 'double precision') then '1'
                  when c.typ = 'boolean' then 'true' when c.typ in ('jsonb', 'json') then quote_literal('{}')
                  when c.typ = 'date' then 'current_date' when c.typ like 'timestamp%' then 'now()' when c.typ like 'time%' then quote_literal('10:00')
                  when c.typ like '%[]' then quote_literal('{}') when c.typ = 'bytea' then quote_literal('x')
                  when exists (select 1 from pg_type where oid = to_regtype(c.typ) and typtype = 'e')
                    then quote_literal((select enumlabel from pg_enum where enumtypid = to_regtype(c.typ) order by enumsortorder limit 1))
                  else quote_literal('iso') end;
      end if;
    end if;
    v_cols := v_cols || format(', %I', c.col);
    v_vals := v_vals || ', ' || v || '::' || c.typ;
  end loop;
  execute format('insert into %s (%s) overriding system value values (%s)', p_rel::regclass, substr(v_cols, 3), substr(v_vals, 3));
end $$;

-- a login as Jamy makes them, already changed: a made-up row would close somebody's account (0115; what that closes: 49v)
insert into public.student_logins (center_id, student_id, membership_id, user_id, login, must_change)
  select s.center_id, s.id, m.id, m.user_id, 'jamy-234567', false from students s join memberships m on m.id = s.membership_id, iso.c where s.center_id = a and m.user_id is not null order by s.id limit 1;
do $$ declare r record; n bigint; v_a uuid := (select a from iso.c); begin
  for r in select * from iso.rel where relkind in ('r', 'p') and ckey = 'center_id' order by relid loop
    execute format('select count(*) from %s where center_id = %L', r.relid::regclass, v_a) into n;
    if n = 0 then
      begin perform iso.fill(r.relid);
      exception when others then insert into iso.finding values ('table could not be given a test row', r.relname || ': ' || sqlerrm); end;
    end if;
  end loop;
end $$;

-- the ids of A's rows, then the copy
do $$ declare r record; c record; begin
  for r in select * from iso.rel where relkind in ('r', 'p') and ckey = 'center_id' loop
    for c in select * from iso.cols(r.relid) where inpk and typ = 'uuid' and col <> 'center_id' loop
      execute format('insert into iso.ids (id) select distinct %I from %s where center_id = (select a from iso.c) on conflict do nothing', c.col, r.relid::regclass);
    end loop;
  end loop;
end $$;
create function iso.m(u uuid) returns uuid language sql stable as $$ select coalesce((select new from iso.ids where id = u), u) $$;
create function iso.mark(t text) returns text language sql immutable as $$ select t || ' ~B~' $$;

create function iso.copy_row_sql(p_rel oid) returns text language sql as $$
  select format('insert into %1$s (%2$s) overriding system value select %3$s from %1$s where %4$I = (select a from iso.c)', p_rel::regclass,
    string_agg(format('%I', col), ', ' order by num),
    string_agg(case
      when typ = 'uuid' then format('iso.m(%I)', col)
      when inpk and typ in ('bigint', 'integer') then format('%I + 1000000000', col)
      when typ in ('jsonb', 'json') then format('replace(%I::text, (select a::text from iso.c), (select b::text from iso.c))::%s', col, typ)
      -- values that must be unique across centres (tokens, codes, paths, slugs)
      when col = 'login' then 'translate(login, ''234567'', ''765432'')'
      when typ in ('text', 'bytea', 'bigint') and exists (select 1 from pg_index i join pg_attribute x on x.attrelid = p_rel and x.attname = col
             where i.indrelid = p_rel and i.indisunique and x.attnum = any (i.indkey)
               and not exists (select 1 from pg_attribute y where y.attrelid = p_rel and y.attname = 'center_id' and y.attnum = any (i.indkey)))
        then format(case typ when 'text' then 'reverse(%I)' when 'bytea' then 'sha256(%I)' else '%I + 1000000000' end, col)
      -- words people wrote carry a mark, so a leak shows in any result
      when typ = 'text' and col ~ '(name|title|body|note|notes|feedback|description|reason|address|message)$' then format('iso.mark(%I)', col)
      when typ = 'text' then format('replace(%I, (select a::text from iso.c), (select b::text from iso.c))', col)
      else format('%I', col) end, ', ' order by num),
    (select ckey from iso.rel where relid = p_rel))
  from iso.cols(p_rel);
$$;
do $$ declare r record; n bigint; begin
  insert into auth.users (id, email, raw_user_meta_data) select i.new, 'iso-' || i.new || '@b.uz', '{}' from auth.users u join iso.ids i on i.id = u.id;
  insert into public.profiles (id, full_name) select i.new, 'Person ~B~' from public.profiles p join iso.ids i on i.id = p.id on conflict do nothing;
  for r in select * from iso.rel where relkind in ('r', 'p') and ckey is not null order by (relname = 'centers') desc, relid loop
    execute iso.copy_row_sql(r.relid);
    execute format('select count(*) from %s where %I = (select b from iso.c)', r.relid::regclass, r.ckey) into n;
    if n = 0 then insert into iso.finding values ('no row of centre B to test', r.relname); end if;
  end loop;
end $$;

-- a file of each centre in every private bucket
insert into storage.objects (bucket_id, name, owner)
  select b.id, a || '/' || gen_random_uuid() || '.mp3', null from storage.buckets b, iso.c where not b.public
    and not exists (select 1 from storage.objects o where o.bucket_id = b.id and o.name like '%' || a || '%');
create table iso.obj as select o.bucket_id, replace(o.name, a::text, b::text) as name from storage.objects o, iso.c where o.name like '%' || a || '%';
-- speaking answers name the student and homework too
update iso.obj o set name = (select string_agg(coalesce(i.new::text, p), '/' order by k)
  from regexp_split_to_table(o.name, '/') with ordinality s(p, k) left join iso.ids i on i.id::text = s.p);
insert into storage.objects (bucket_id, name, owner) select bucket_id, name, null from iso.obj;

-- what B's data looks like; B must look the same at the end
create function iso.print(p_rel oid, p_ckey text) returns text language plpgsql as $$
declare v text; begin
  execute format('select count(*) || ''/'' || coalesce(sum(hashtextextended(t::text, 0)::numeric), 0) from %s t where %I = (select b from iso.c)', p_rel::regclass, p_ckey) into v;
  return v;
end $$;
create table iso.before as select relid, relname, ckey, iso.print(relid, ckey) as fp from iso.rel where relkind in ('r', 'p') and ckey is not null;
insert into iso.before select 'storage.objects'::regclass, 'storage.objects', null,
  (select count(*) || '/' || coalesce(sum(hashtextextended(o::text, 0)::numeric), 0) from storage.objects o where name in (select name from iso.obj));

analyze;
-- ================================================================== people
create table iso.who as
  select distinct on (m.role) m.role::text as role, m.id as membership, m.user_id, gen_random_uuid() as session
  from memberships m, iso.c where m.center_id = a and m.status = 'active' and m.user_id is not null
  order by m.role, (m.user_id::text like '%0000a_') desc, m.created_at;
insert into auth.sessions (id, user_id) select session, user_id from iso.who;   -- 0097: a token needs its session
insert into active_roles (user_id, session_id, membership_id) select user_id, session, membership from iso.who;
do $$ begin
  if (select count(*) from iso.who) <> 6 then raise exception 'expected the six roles in alpha, found %', (select string_agg(role, ', ') from iso.who); end if;
end $$;
create function iso.become(p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (select json_build_object('sub', user_id, 'role', 'authenticated', 'session_id', session, 'aal', 'aal2')::text from iso.who where role = p_role), true);
end $$;

-- ================================================================= reading
create table iso.seen (role text, relname text, own bigint);
create procedure iso.reads() language plpgsql as $$
declare w record; r record; n bigint; own bigint; v_a uuid := (select c.a from iso.c c); v_b uuid := (select c.b from iso.c c);
begin
  for w in select * from iso.who loop
    for r in select * from iso.rel loop
      perform iso.become(w.role);
      begin
        set local role authenticated;
        if r.ckey is not null then
          execute format('select count(*) filter (where %1$I = %2$L), count(*) filter (where %1$I = %3$L) from %4$s', r.ckey, v_b, v_a, r.relid::regclass) into n, own;
        else
          execute format('select count(*), 0 from %s', r.relid::regclass) into n, own;
        end if;
        reset role;
        insert into iso.seen values (w.role, r.relname, own);
        if r.ckey is not null and n > 0 then
          insert into iso.finding values ('READ: ' || w.role || ' of A reads rows of B', r.relname || ' (' || n || ')');
        elsif r.ckey is null and r.relname not in (select relname from iso.shared_ok) and (n > 0 or has_table_privilege('authenticated', r.relid, 'select'))
              and (n > 0 or not exists (select 1 from pg_policy where polrelid = r.relid and polpermissive)) then
          insert into iso.finding values ('READ: table without center_id is not in iso.shared_ok', r.relname || ' (' || w.role || ', ' || n || ' rows)');
        end if;
      exception when insufficient_privilege then null;   -- no grant: nothing to read
      end;
      reset role;
    end loop;
    perform iso.become(w.role);
    set local role authenticated;
    select count(*) into n from public.profiles p where p.id <> w.user_id;
    reset role;
    if n > 0 then insert into iso.finding values ('READ: ' || w.role || ' reads other people''s profiles', n::text); end if;
    set local role authenticated;
    select count(*) into n from storage.objects o where exists (select 1 from iso.obj x where x.bucket_id = o.bucket_id and x.name = o.name);
    reset role;
    if n > 0 then insert into iso.finding values ('STORAGE: ' || w.role || ' of A sees files of B', n::text); end if;
  end loop;
end $$;
grant usage on schema iso to authenticated, anon;
grant select on iso.obj to authenticated;
call iso.reads();

-- a check on the check: the same people do see their own centre
do $$ declare v text; begin
  select string_agg(x.role, ', ') into v from (values ('owner', 25), ('admin', 25), ('academic_manager', 20), ('mentor', 8), ('student', 5), ('parent', 5)) x(role, least)
   where (select count(*) from iso.seen s where s.role = x.role and s.own > 0) < x.least;
  if v is not null then raise exception 'the test is blind: % hardly see their own centre', v; end if;
end $$;

-- signed out: nothing, in any table or view
do $$ declare r record; n bigint; begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  for r in select * from iso.rel where relname not in (select obj from iso.anon_ok) loop
    begin
      set local role anon;
      execute format('select count(*) from %s', r.relid::regclass) into n;
      reset role;
      insert into iso.finding values ('READ: signed-out visitors may query', r.relname || ' (' || n || ' rows)');
    exception when insufficient_privilege then null; end;
    reset role;
  end loop;
end $$;

-- ================================================================= writing
-- Triggers and constraints are off, so only grants and policies can stop these.
create procedure iso.writes() language plpgsql as $$
declare w record; r record; v_row jsonb; v_cols text; v_before text; v_after text; n bigint; what text; stmt text;
        v_a uuid := (select c.a from iso.c c); v_b uuid := (select c.b from iso.c c); s int;
begin
  for w in select * from iso.who loop
    for r in select b.* from iso.before b join iso.rel t on t.relid = b.relid loop
      select string_agg(format('%I', col), ', ' order by num) into v_cols from iso.cols(r.relid);
      execute format('select to_jsonb(t) from %s t where %I = %L limit 1', r.relid::regclass, r.ckey, v_b) into v_row;
      for s in 1 .. 4 loop
        what := (array['updates', 'deletes', 'adds', 'moves rows into'])[s];
        begin
          if s = 3 then execute format('delete from %s where %I = %L', r.relid::regclass, r.ckey, v_b); end if;
          v_before := iso.print(r.relid, r.ckey);
          stmt := case s
            when 1 then (select format('update %s set %2$I = %2$I', r.relid::regclass, col) from iso.cols(r.relid)
                         where has_column_privilege('authenticated', r.relid, col, 'update') order by inpk, num limit 1)   -- none: nothing to try
            when 2 then format('delete from %s', r.relid::regclass)
            when 3 then format('insert into %1$s (%2$s) overriding system value select %2$s from jsonb_populate_record(null::%1$s, %3$L)', r.relid::regclass, v_cols, v_row)
            when 4 then format('update %s set %I = %L', r.relid::regclass, r.ckey, v_b) end;
          if stmt is not null then
            perform iso.become(w.role);
            begin
              set local role authenticated;
              execute stmt;
              get diagnostics n = row_count;
            exception when insufficient_privilege then n := 0;
                      when unique_violation then n := 0;   -- 'moves' onto an existing row: judged by the print below
            end;
            reset role;
            -- xmin tells an update that wrote the same values
            if s = 1 then
              execute format('select count(*) from %s where %I = %L and xmin = pg_current_xact_id()::xid', r.relid::regclass, r.ckey, v_b) into n;
              v_after := case when n > 0 then 'touched' else v_before end;
            else v_after := iso.print(r.relid, r.ckey); end if;
            if v_after <> v_before then raise exception 'ISO-HIT'; end if;
          end if;
          raise exception 'ISO-UNDO';
        exception when raise_exception then
          reset role;
          if sqlerrm = 'ISO-HIT' then insert into iso.finding values ('WRITE: ' || w.role || ' of A ' || what || ' B', r.relname);
          elsif sqlerrm <> 'ISO-UNDO' then insert into iso.finding values ('WRITE: could not test ' || what, r.relname || ': ' || sqlerrm); end if;
        when others then
          reset role;
          insert into iso.finding values ('WRITE: could not test ' || what, r.relname || ': ' || sqlerrm);
        end;
      end loop;
    end loop;
    -- files
    begin
      perform iso.become(w.role);
      set local role authenticated;
      update storage.objects o set created_at = now() where name in (select name from iso.obj);
      get diagnostics n = row_count;
      if n > 0 then raise exception 'ISO-HIT changes files of B'; end if;
      delete from storage.objects o where name in (select name from iso.obj);
      get diagnostics n = row_count;
      if n > 0 then raise exception 'ISO-HIT deletes files of B'; end if;
      reset role;
    exception when others then reset role;
      if sqlerrm like 'ISO-HIT%' then insert into iso.finding values ('STORAGE: ' || w.role || ' of A', sqlerrm);
      elsif sqlstate <> '42501' then insert into iso.finding values ('STORAGE: could not test', sqlerrm); end if;
    end;
    for r in select distinct on (bucket_id) * from iso.obj loop
      begin
        delete from storage.objects where bucket_id = r.bucket_id and name = r.name;
        perform iso.become(w.role);
        set local role authenticated;
        insert into storage.objects (bucket_id, name) values (r.bucket_id, r.name);
        raise exception 'ISO-HIT';
      exception when insufficient_privilege then reset role;
        when others then reset role;
        insert into iso.finding values ('STORAGE: ' || w.role || ' of A uploads into B', r.bucket_id || ' ' || sqlerrm);
      end;
    end loop;
  end loop;
end $$;
call iso.writes();
set session_replication_role = origin;

-- ==================================================================== RPCs
-- Any change to a row of B during a call is caught by a trigger.
create function iso.tripwire() returns trigger language plpgsql as $$
declare v jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else v end; begin
  if (select b::text from iso.c) in (v->>tg_argv[0], o->>tg_argv[0]) then perform set_config('iso.hit', tg_table_name || ' ' || lower(tg_op), false); end if;
  return null;
end $$;
alter function iso.tripwire() security definer;
do $$ declare r record; begin
  for r in select * from iso.before where ckey is not null loop
    execute format('create trigger zz_iso after insert or update or delete on %s for each row execute function iso.tripwire(%L)', r.relid::regclass, r.ckey);
  end loop;
end $$;

-- which table an id argument means: p_<word> -> <word>s, or the list here
create table iso.arg (arg text primary key, relname text);
insert into iso.arg values ('p_unit', 'learning_units'), ('p_mentor', 'memberships'), ('p_member', 'memberships'), ('p_parent', 'memberships'), ('p_examiner', 'memberships'), ('p_membership', 'memberships'),
  ('p_branch', 'branches'), ('p_session', 'mock_sessions'), ('p_homework', 'homework'), ('p_to_group', 'groups'), ('p_entry', 'coin_ledger'), ('p_item', 'coin_shop_items'), ('p_redemption', 'coin_redemptions'),
  ('p_adjustment', 'pay_adjustments'), ('p_credit', 'invoice_credits'), ('p_corrects', 'expenses'), ('p_attempt', 'mock_attempts'),
  ('p_assessment', 'submission_assessments'), ('p_expected_release', 'assessment_releases'), ('p_seen', 'submission_assessments'),
  ('p_job', 'audio_jobs'), ('p_rule', 'discount_rules'), ('p_memberships', 'memberships'), ('p_students', 'students');
create table iso.global_arg (fn text, arg text, reason text);
insert into iso.global_arg values ('save_library_test', 'p_id', 'a Jamy library test'), ('delete_library_test', 'p_id', 'a Jamy library test'), ('set_library_test_status', 'p_id', 'a Jamy library test'),
  ('set_mock_tests', 'p_reading', 'a Jamy library test'), ('set_mock_tests', 'p_listening', 'a Jamy library test');

create table iso.fn as
  select p.oid, p.proname::text, p.oid::regprocedure::text as sig, p.prorettype::regtype::text as ret, p.proretset
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
create table iso.param as
  select f.oid, f.proname, u.ord::int, u.name, format_type(u.typ, null) as typ, u.ord > p.pronargs - p.pronargdefaults as optional,
         u.typ in ('uuid'::regtype, 'uuid[]'::regtype) as is_id, null::text as relname
  from iso.fn f join pg_proc p on p.oid = f.oid
  cross join lateral unnest(p.proargtypes::oid[], (p.proargnames)[1:p.pronargs]) with ordinality u(typ, name, ord);
update iso.param a set relname = case when a.name = 'p_center' then 'centers' else coalesce(
    (select g.relname from iso.arg g where g.arg = a.name),
    (select r.relname from iso.rel r where r.ckey = 'center_id' and r.relkind in ('r', 'p') and r.relname = any (array[
       substr(a.name, 3) || 's', substr(a.name, 3), regexp_replace(substr(a.name, 3), 'y$', 'ies'), substr(a.name, 3) || 'es']) limit 1),
    -- p_id, or an unknown word: the table named in the function
    (select r.relname from iso.rel r join pg_proc p on p.oid = a.oid where r.ckey = 'center_id' and r.relkind in ('r', 'p')
       and p.prosrc ~ ('public\.' || r.relname || '\M[^;]*\m(id|[a-z]+_id) = ' || a.name || '\M') limit 1)) end
 where a.is_id;
update iso.param set relname = null, is_id = false where (proname, name) in (select fn, arg from iso.global_arg);

create table iso.call (sig text, role text, combo text, outcome text);
create function iso.pick(p_table text, p_centre uuid, p_skip int default 0) returns uuid language plpgsql as $$
declare v uuid; begin
  if p_table = 'centers' then return p_centre; end if;
  -- the columns most RPCs look at first: something active and recent
  execute format('select %I from public.%I t where center_id = $1 order by %s offset $2 limit 1',
    (select col from iso.cols(('public.' || quote_ident(p_table))::regclass) where inpk and typ = 'uuid' order by (col = 'center_id'), (col <> 'id'), num limit 1), p_table,
    case when p_table = 'memberships' then $o$(role = 'mentor') desc, (status = 'active') desc, id$o$
         when exists (select 1 from iso.cols(('public.' || quote_ident(p_table))::regclass) where col = 'status') then $o$(status::text in ('active','open','scheduled','submitted','approved','requested','needs_review')) desc, 1$o$ else '1' end)
    into v using p_centre, p_skip;
  return v;
end $$;

create procedure iso.rpcs() language plpgsql as $$
declare w record; f record; p record; k int; n_ids int; combo int; i int; v_call text; v_args text; v_val text; v_out text; v_a uuid := (select c.a from iso.c c); v_b uuid := (select c.b from iso.c c);
        v_ids uuid; v_passed text[]; v_hit text; v_state text; v_combo text; v_try int; v_stu text; v_leak uuid;
begin
  for f in select * from iso.fn where oid in (select oid from iso.param where is_id and relname is not null) order by sig loop
    select count(*) into n_ids from iso.param where oid = f.oid and is_id and relname is not null;
    for combo in 0 .. (1 << least(n_ids, 5)) - 1 loop         -- which ids are B's; 0 is the control: A's own
      for v_try in 0 .. case when n_ids = 1 then 1 else 0 end loop
      v_args := ''; i := 0; v_passed := '{}'; v_combo := '';
      for p in select * from iso.param where oid = f.oid order by ord loop
        if p.is_id and p.relname is not null then
          v_ids := iso.pick(p.relname, case when i > 4 or (combo >> i) & 1 = 1 then v_b else v_a end, v_try);
          v_combo := v_combo || case when i > 4 or (combo >> i) & 1 = 1 then 'B' else 'a' end;
          i := i + 1;
          v_passed := v_passed || v_ids::text;
          v_val := case when v_ids is null then 'null' when p.typ = 'uuid[]' then format('array[%L]', v_ids) else quote_literal(v_ids) end;
        elsif p.optional and p.typ <> 'uuid' then continue;
        else
          v_stu := iso.pick('students', v_b)::text;
          v_val := case
            when p.typ = 'uuid' then 'null'
            when p.name = 'p_month' then quote_literal(date_trunc('month', tests.today())::date)
            when p.name = 'p_from' and p.typ = 'date' then quote_literal(current_date - 60)
            when p.typ = 'date' then 'current_date' when p.typ like 'timestamp%' then format('(now() + interval %L)', p.ord || ' hours')
            when p.typ = 'time without time zone' then quote_literal((9 + p.ord) || ':00')
            when p.typ = 'boolean' then 'true'
            when p.typ = 'smallint[]' then quote_literal('{1}')
            when p.name in ('p_records', 'p_rows') then format('%L', format('[{"student_id":"%s","status":"present","full_name":"Iso","reading":6}]', v_stu))
            when p.typ = 'jsonb' then quote_literal('{}')
            when p.typ in ('integer', 'bigint', 'numeric', 'smallint') then '10'
            when p.typ like '%[]' then quote_literal('{}')
            when p.typ = 'text' then quote_literal('Isolation test reason')
            when exists (select 1 from pg_type where oid = to_regtype(p.typ) and typtype = 'e')
              then quote_literal((select enumlabel from pg_enum where enumtypid = to_regtype(p.typ) order by enumsortorder limit 1))
            else 'null' end;
        end if;
        v_args := v_args || format(', %I => %s::%s', p.name, v_val, p.typ);
      end loop;
      v_call := format('select string_agg(q::text, E''\n'') from (select * from public.%I(%s)) q', f.proname, substr(v_args, 3));
      for w in select * from iso.who loop
        begin
          perform iso.become(w.role);
          perform set_config('iso.hit', '', false);
          set local role authenticated;
          execute v_call into v_out;
          reset role;
          v_hit := current_setting('iso.hit', true);
          if coalesce(v_hit, '') <> '' then raise exception 'ISO-HIT %', v_hit; end if;
          if v_out like '%~B~%' then raise exception 'ISO-LEAK %', left(v_out, 200); end if;
          -- an id of B that was not in the question
          select i2.new into v_leak from regexp_matches(coalesce(v_out, ''), '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') x join iso.ids i2 on i2.new = x[1]::uuid
           where not x[1] = any (v_passed) limit 1;
          if v_leak is not null then raise exception 'ISO-LEAK id %', v_leak; end if;
          raise exception 'ISO-OK %', left(coalesce(v_out, ''), 80);
        exception when others then
          reset role;
          v_state := sqlerrm;
          if v_state like 'ISO-HIT%' or v_state like 'ISO-LEAK%' then
            insert into iso.finding values ('RPC: ' || w.role || ' of A, ' || f.sig || ' [' || v_combo || ']', v_state);
          end if;
          if v_state like '%~B~%' and v_state not like 'ISO-%' then
            insert into iso.finding values ('RPC error tells B''s data: ' || w.role || ', ' || f.sig, v_state);
          end if;
          insert into iso.call values (f.sig, w.role, v_combo, case when sqlstate = '42501' or v_state like '%forbidden%' then 'refused' when v_state like 'ISO-OK%' then 'ran: ' || substr(v_state, 8) else 'error ' || sqlstate || ': ' || v_state end);
        end;
      end loop;
      end loop;
    end loop;
  end loop;
end $$;
grant usage on schema iso to authenticated;
call iso.rpcs();

-- B is exactly as it was
insert into iso.finding
  select 'B CHANGED', relname from iso.before where ckey is not null and fp <> iso.print(relid, ckey)
  union all
  select 'B CHANGED', 'storage.objects' where (select fp from iso.before where relname = 'storage.objects') is distinct from
    (select count(*) || '/' || coalesce(sum(hashtextextended(o::text, 0)::numeric), 0) from storage.objects o where name in (select name from iso.obj));

-- a call that dies on a malformed argument proves nothing about the centre
create view iso.untested as
  select f.sig, coalesce((select max(outcome) from iso.call c where c.sig = f.sig), 'an id argument could not be matched to a table: '
           || (select string_agg(name, ', ') from iso.param p where p.oid = f.oid and p.typ in ('uuid', 'uuid[]') and p.relname is null)) as why
  from iso.fn f
  where exists (select 1 from iso.param p where p.oid = f.oid and p.typ in ('uuid', 'uuid[]') and (p.proname, p.name) not in (select fn, arg from iso.global_arg))
    and f.sig not in (select sig from iso.unchecked_ok)
    and not exists (select 1 from iso.call c where c.sig = f.sig and c.combo like '%B%' and (c.outcome = 'refused' or c.outcome like 'ran:%'));

\pset format unaligned
select '     FOUND ' || kind || ': ' || string_agg(what, '; ') from (select distinct kind, what from iso.finding) f group by kind order by 1;
select '     RPC NOT EXERCISED: ' || sig || ' (' || left(why, 160) || ')' from iso.untested order by 1;
select '     id argument not matched to a centre table (sent as null): ' || p.proname || '.' || p.name from iso.param p where p.is_id and p.relname is null order by 1;
select '     RPCs checked with B''s ids only; the made-up arguments do not get through with A''s own either: ' || string_agg(distinct split_part(sig, '(', 1), ', ')
  from iso.call c where not exists (select 1 from iso.call o where o.sig = c.sig and o.combo not like '%B%' and o.outcome like 'ran:%') having count(*) > 0;
select '81. tenant isolation: ' || (select count(*) from iso.before) - 1 || ' tables and ' || (select count(*) from iso.rel where relkind = 'v') || ' views x 6 roles, '
    || (select count(distinct bucket_id) from iso.obj) || ' private buckets, ' || (select count(distinct sig) from iso.call) || ' RPCs in ' || count(*) || ' calls with an id of centre B ('
    || count(*) filter (where outcome = 'refused') || ' refused, ' || count(*) filter (where outcome like 'ran:%') || ' ran without touching B, '
    || count(*) filter (where outcome like 'error%') || ' stopped by other checks); control: ' || (select count(distinct sig) from iso.call where combo not like '%B%' and outcome like 'ran:%')
    || ' of them work with A''s own ids' from iso.call where combo like '%B%';
do $$ begin
  if exists (select 1 from iso.finding) then raise exception 'FAIL: tenant isolation, % finding(s) above', (select count(*) from (select distinct * from iso.finding) x); end if;
end $$;
SQL
