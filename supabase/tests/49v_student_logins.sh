#!/usr/bin/env bash
# 0115: logins that Jamy makes for students. Who may make them, an interrupted run, nothing before the password is
# changed (every table and every function), the owner's replacement, Telegram recovery, brothers and sisters with one
# phone number, 110 at once, two at the same time, and the rollback. Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0115_student_logins.sql; R=rollback/0115_student_logins.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0115 behaviour"
\set QUIET on
\o /dev/null
\set as_owner   'reset role; select tests.login(''71''); set role authenticated;'
\set as_admin   'reset role; select tests.login(''72''); set role authenticated;'
\set as_acad    'reset role; select tests.login(''73''); set role authenticated;'
\set as_mentor  'reset role; select tests.login(''74''); set role authenticated;'
\set as_old     'reset role; select tests.login(''75''); set role authenticated;'
\set as_parent  'reset role; select tests.login(''77''); set role authenticated;'
\set as_other   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_anon    'reset role; select tests.login(''''); set role anon;'
\set as_server  'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set as_super   'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, e, jsonb_build_object('phone', p) from (values
  ('71', 'o@l.uz', null), ('72', 'a@l.uz', null), ('73', 'm@l.uz', null), ('74', 't@l.uz', null),
  ('75', 'p998770000005@phone.linguabc.xyz', '+998770000005'), ('77', 'p@l.uz', null)) x(u, e, p);
insert into centers (name, slug) values ('Logins', 'logins') returning id as c \gset
select id as other from centers where slug = 'beta' \gset
create table tests.who2 (u text, role member_role, id uuid default gen_random_uuid());
grant select on tests.who2 to public;
insert into tests.who2 (u, role) values ('71', 'owner'), ('72', 'admin'), ('73', 'academic_manager'), ('74', 'mentor'), ('75', 'student'), ('77', 'parent');
insert into memberships (id, center_id, user_id, role, status, full_name) select id, :'c', ('00000000-0000-0000-0000-0000000000' || u)::uuid, role, 'active', u from tests.who2;
insert into students (center_id, full_name, membership_id) select :'c', 'Old account', id from tests.who2 where role = 'student' returning id as s_old \gset
insert into students (center_id, full_name, phone, status) values (:'c', 'Ali One', '+998 90 111 11 11', 'active') returning id as s1 \gset
insert into students (center_id, full_name, phone, status) values (:'c', 'Vali One', '+998 90 111 11 11', 'active') returning id as s2 \gset
insert into students (center_id, full_name, status) values (:'c', 'No phone', 'active') returning id as s3 \gset
insert into students (center_id, full_name, status) values (:'other', 'Foreign', 'active') returning id as sx \gset
insert into guardians (center_id, student_id, full_name, membership_id) select :'c', :'s1', 'P', id from tests.who2 where u = '77';
-- what the app's server does in between: the account in Supabase Auth, with the mark only the server can write
create function tests.auth_account(p_login uuid) returns uuid language plpgsql security definer as $$
declare l public.student_logins; v uuid := student_login_account(p_login);
begin
  select * into l from public.student_logins where id = p_login;
  if v is null then
    v := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (v, l.login || '@login.linguabc.xyz', jsonb_build_object('full_name', 'X'), jsonb_build_object('student_login', l.id));
  end if;
  return v;
end $$;
-- a signed-in session of any account
create function tests.session_of(p_user uuid, p_role text default 'authenticated') returns void language plpgsql security definer as $$
declare v uuid;
begin
  insert into auth.sessions (user_id) values (p_user) returning id into v;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', p_role, 'session_id', v)::text, false);
end $$;
grant execute on all functions in schema tests to public;

\echo '115a. who may make logins: owner and administrators, their own centre, and no secret in the answer'
:as_acad
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L]::uuid[], gen_random_uuid())', :'c', :'s1'), 'forbidden');
:as_mentor
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L]::uuid[], gen_random_uuid())', :'c', :'s1'), 'forbidden');
:as_old
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L]::uuid[], gen_random_uuid())', :'c', :'s1'), 'forbidden');
:as_parent
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L]::uuid[], gen_random_uuid())', :'c', :'s1'), 'forbidden');
:as_other
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L]::uuid[], gen_random_uuid())', :'c', :'s1'), 'forbidden');
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L]::uuid[], gen_random_uuid())', :'other', :'s1'), 'forbidden');   -- their centre, our student
:as_anon
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L]::uuid[], gen_random_uuid())', :'c', :'s1'), 'permission denied');
select tests.expect_fail('select my_login_state()', 'permission denied');
:as_admin
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L, %L]::uuid[], gen_random_uuid())', :'c', :'s1', :'sx'), 'forbidden');   -- one foreign student ends the whole call
select tests.expect_fail(format('select * from prepare_student_logins(%L, array[%L]::uuid[], null)', :'c', :'s1'), '1 to 25');
select tests.expect_fail(format('select * from prepare_student_logins(%L, null, gen_random_uuid())', :'c'), '1 to 25');
select tests.expect_fail(format('select * from prepare_student_logins(%L, array(select gen_random_uuid() from generate_series(1, 26)), gen_random_uuid())', :'c'), '1 to 25');
select tests.expect_fail(x, 'permission denied') from unnest(array['select start_first_password(gen_random_uuid())', 'select finish_first_password(gen_random_uuid(), gen_random_uuid(), true)',
  'select student_login_account(gen_random_uuid())', 'select finish_student_login(gen_random_uuid(), gen_random_uuid(), gen_random_uuid())', 'select finish_login_replacement(gen_random_uuid(), gen_random_uuid())',
  'insert into student_logins (center_id, student_id, login) values (gen_random_uuid(), gen_random_uuid(), ''jamy-aaaaaa'')', 'update student_logins set must_change = false', 'delete from student_logins',
  'select app.new_login()', 'select app.login_email(''x'')']) x;
:as_super
select tests.assert((select count(*) from student_logins) = 0, 'the refused calls left nothing');

\echo '115b. a login for two children with one phone number, one without, and an open invitation'
:as_admin
select membership_id as m2 from invite_member(:'c', 'student', 'Vali One', p_student => :'s2') \gset
select invite_code as code2 from invite_codes(:'c') where membership_id = :'m2' \gset
select gen_random_uuid() as k1 \gset
create temp table made as select * from prepare_student_logins(:'c', array[:'s1', :'s2', :'s3', :'s_old']::uuid[], :'k1');
grant all on made to public;
select tests.assert((select count(*) = 3 and count(distinct login) = 3 and bool_and(login ~ '^jamy-[2-9a-hjkmnp-z]{6}$') from made where problem is null), 'three different logins');
select tests.assert((select problem = 'has_login' and login is null and login_id is null from made where student_id = :'s_old'), 'an account that exists stays as it is');
select tests.assert((select count(*) from student_logins) = 3, 'an administrator sees the logins of the centre');
select tests.assert((select array_agg(problem) from prepare_student_logins(:'c', array[:'s1']::uuid[], gen_random_uuid())) = '{busy}', 'another window waits');
:as_other
select tests.assert((select count(*) from student_logins) = 0, 'another centre sees none');
:as_old
select tests.assert((select count(*) from student_logins) = 0 and my_login_state() is null, 'nor does a student; an older account has no state');
:as_server
create temp table acc as select m.*, tests.auth_account(m.login_id) as user_id from made m where problem is null;
grant all on acc to public;
select login_id as l1, user_id as u1, login as n1 from acc where student_id = :'s1' \gset
select login_id as l2, user_id as u2 from acc where student_id = :'s2' \gset
select login_id as l3, user_id as u3 from acc where student_id = :'s3' \gset
select tests.expect_fail(format('select finish_student_login(%L, %L, gen_random_uuid())', :'l1', :'u1'), 'not being made');          -- not this run
select tests.expect_fail(format('select finish_student_login(%L, %L, null)', :'l1', :'u1'), 'not being made');
select tests.expect_fail(format('select finish_student_login(%L, %L, %L)', :'l1', :'u2', :'k1'), 'does not belong');                 -- somebody else's account
select tests.expect_fail(format('select finish_student_login(%L, %L, %L)', :'l1', '00000000-0000-0000-0000-000000000074', :'k1'), 'does not belong');
select finish_student_login(login_id, user_id, :'k1') from acc;
:as_super
select tests.assert((select bool_and(m.status = 'active' and m.role = 'student' and m.invite_code is null and m.user_id = a.user_id and m.center_id = :'c') and count(*) = 3 from acc a join students s on s.id = a.student_id join memberships m on m.id = s.membership_id), 'three working accounts');
select tests.assert((select id from memberships where user_id = :'u2') = :'m2', 'the open invitation became the login');
select tests.assert((select bool_and(p.phone is null) from profiles p join acc a on a.user_id = p.id), 'a family''s phone number is not claimed by one child');
select tests.expect_fail(format('select accept_invite(%L)', :'code2'), 'sign in first');
:as_parent
select tests.expect_fail(format('select accept_invite(%L)', :'code2'), 'invalid or used');
:as_admin
select tests.assert(confirm_student_logins(:'c', gen_random_uuid(), array[:'s1', :'s2', :'s3']::uuid[]) = 0 and confirm_student_logins(:'c', :'k1', array[:'s1']::uuid[]) = 1 and confirm_student_logins(:'c', :'k1', array[:'s1', :'s2', :'s3']::uuid[]) = 2 and confirm_student_logins(:'c', :'k1', array[:'s1']::uuid[]) = 0, 'shown, once, and only those that were shown');
select tests.assert((select array_agg(distinct problem) from prepare_student_logins(:'c', array[:'s1', :'s2', :'s3']::uuid[], :'k1')) = '{has_login}', 'nobody gets a second password this way');

\echo '115c. with the temporary password: nothing at all'
:as_super
select tests.session_of(:'u1');
select current_setting('request.jwt.claims') as j1 \gset
set role authenticated;
select tests.assert(my_login_state() = jsonb_build_object('login', :'n1', 'must_change', true, 'expired', false), 'the account knows that it must change');
select tests.assert(app.current_uid() is null and not app.aal_ok(), 'the database knows nobody');
SQL

# 115c: every table and every function the browser can reach, as this account; compared with the same account afterwards
cat > "$OUT/reach.sql" <<'SQL'
\set QUIET on
select user_id as u from student_logins l join students s on s.id = l.student_id where s.full_name = 'Ali One' \gset
select tests.session_of(:'u') \g /dev/null
create temp table seen (what text, rows bigint);
grant all on seen to public;
set role authenticated;
do $$ declare t record; n bigint; begin
  for t in select c.oid::regclass::text as r from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'p') loop
    begin execute 'select count(*) from ' || t.r into n; if n > 0 then insert into seen values (t.r, n); end if;
    exception when others then null; end;
  end loop; end $$;
reset role;
select what from seen order by 1;
SQL
blocked=$(q -f "$OUT/reach.sql" | tr '\n' ' '); [ -z "${blocked// /}" ] || fail "with the temporary password these can be read: $blocked"
# functions without arguments, and those that take a student, a homework, a centre: none may answer or change anything
cat > "$OUT/calls.sql" <<'SQL'
\set QUIET on
select l.user_id as u, l.student_id as s, l.center_id as c from student_logins l join students s on s.id = l.student_id where s.full_name = 'Ali One' \gset
select tests.session_of(:'u') \g /dev/null
create temp table answered (what text, got text);
grant all on answered to public;
select set_config('t.s', :'s', false), set_config('t.c', :'c', false) \g /dev/null
set role authenticated;
do $$ declare f record; v text; a text; begin
  for f in select p.oid, p.proname, p.pronargs - p.pronargdefaults as need, p.proargtypes::oid[] as types, p.proargnames as names, p.proretset
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
              and has_function_privilege('authenticated', p.oid, 'execute') and p.proname not in ('my_login_state') and p.probin is null loop
    a := '';
    for i in 1..f.need loop
      a := a || case when i > 1 then ', ' else '' end || case
        when f.names[i] ~ 'cent' then quote_literal(current_setting('t.c')) || '::uuid'
        when f.types[i - 1] = 'uuid'::regtype then quote_literal(current_setting('t.s')) || '::uuid'
        else 'null::' || f.types[i - 1]::regtype::text end;
    end loop;
    begin
      execute format('select string_agg(x::text, %L) from public.%I(%s) x', ';', f.proname, a) into v;
      if coalesce(v, '') not in ('', '0', 'f', '[]', '{}', '()') then insert into answered values (f.proname, left(v, 80)); end if;
    exception when others then null; end;
  end loop; end $$;
reset role;
select what || ' = ' || got from answered order by 1;
SQL
q -f "$OUT/calls.sql" > "$OUT/closed"
# an unknown visitor gets these answers too: nothing about a centre, a person or an exam
q -c "select 1" -f <(sed "s/select tests.session_of(:'u')/select tests.login('')/; s/set role authenticated/set role authenticated/" "$OUT/calls.sql") | tail -n +2 > "$OUT/nobody"
diff "$OUT/nobody" "$OUT/closed" > "$OUT/log" || { cat "$OUT/log"; fail "these functions answer an account with a temporary password"; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0115 behaviour, second part"
\set QUIET on
\o /dev/null
\set as_owner   'reset role; select tests.login(''71''); set role authenticated;'
\set as_admin   'reset role; select tests.login(''72''); set role authenticated;'
\set as_parent  'reset role; select tests.login(''77''); set role authenticated;'
\set as_other   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_server  'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set as_super   'reset role; select tests.login('''');'
select id as c from centers where slug = 'logins' \gset
select l.id as l1, l.user_id as u1, l.student_id as s1, l.login as n1 from student_logins l join students s on s.id = l.student_id where s.full_name = 'Ali One' \gset
select l.id as l2, l.user_id as u2, l.student_id as s2 from student_logins l join students s on s.id = l.student_id where s.full_name = 'Vali One' \gset
select l.id as l3, l.user_id as u3, l.student_id as s3 from student_logins l join students s on s.id = l.student_id where s.full_name = 'No phone' \gset
select id as s_old from students where full_name = 'Old account' and center_id = :'c' \gset

\echo '115d. the student''s own password: one claim at a time, sessions over, and the account is open'
select tests.session_of(:'u1'); select current_setting('request.jwt.claims') as j1 \gset
select tests.session_of(:'u1'); select current_setting('request.jwt.claims') as j2 \gset
:as_server
select start_first_password(:'u1') as p1 \gset
select tests.assert(:'p1' <> '' and start_first_password(:'u1') is null, 'two tabs: one goes on');
select tests.assert(not finish_first_password(:'u1', gen_random_uuid(), true) and not finish_first_password(:'u1', null, true) and not finish_first_password(:'u2', :'p1', true) and not finish_first_password(:'u1', :'p1', null), 'only with the claim');
select tests.assert(finish_first_password(:'u1', :'p1', false) and start_first_password(:'u1') is not null, 'refused by Supabase Auth: still temporary, and free again');
:as_super
update student_logins set request_key = null where user_id = :'u1';
:as_server
select start_first_password(:'u1') as p1 \gset
select tests.assert(start_first_password('00000000-0000-0000-0000-000000000075') is null, 'not for an older account');
select tests.assert(finish_first_password(:'u1', :'p1', true, (:'j2'::jsonb ->> 'session_id')::uuid) and not finish_first_password(:'u1', :'p1', true), 'once');
:as_super
select tests.assert((select array_agg(id::text) from auth.sessions where user_id = :'u1') = array[:'j2'::jsonb ->> 'session_id'], 'every other session is over');
select set_config('request.jwt.claims', :'j1', false); set role authenticated;
select tests.assert(my_login_state() is null and app.current_uid() is null, 'an old session is nobody');
:as_super
select set_config('request.jwt.claims', :'j2', false); set role authenticated;
select tests.assert((my_login_state() ->> 'must_change') = 'false' and app.current_uid() = :'u1' and (select count(*) from students) = 1 and my_recovery() ->> 'connected' = 'false', 'the device it was changed on goes on: their own record, and Telegram recovery is offered');
:as_super
update student_logins set temp_expires_at = now() where id = :'l2';
select tests.session_of(:'u2'); set role authenticated;
select tests.assert((my_login_state() ->> 'expired') = 'true' and app.current_uid() is null, 'after 14 days: still closed');
:as_server
select tests.assert(start_first_password(:'u2') is null, 'and it can''t be changed any more');

\echo '115e. an interrupted run'
:as_super
insert into students (center_id, full_name, status) select :'c', 'Broken ' || i, 'active' from generate_series(1, 3) i;
create temp table br as select id, full_name from students where full_name like 'Broken%' and center_id = :'c'; grant all on br to public;
select gen_random_uuid() as k2, gen_random_uuid() as k3 \gset
:as_admin
create temp table r1 as select * from prepare_student_logins(:'c', (select array_agg(id) from br), :'k2'); grant all on r1 to public;
:as_server   -- the first is finished, the second has an account only, the third nothing
create temp table ra as select r.login_id, b.full_name, case when b.full_name <> 'Broken 3' then tests.auth_account(r.login_id) end as user_id from r1 r join br b on b.id = r.student_id; grant all on ra to public;
select finish_student_login(login_id, user_id, :'k2') from ra where full_name = 'Broken 1';
:as_admin
select tests.assert((select array_agg(distinct problem) from prepare_student_logins(:'c', (select array_agg(id) from br), :'k3')) = '{busy}', 'a new run waits for the old one');
:as_super
update student_logins set request_at = now() - interval '2 minutes' where request_key = :'k2';
:as_server
select tests.expect_fail(format('select finish_student_login(%L, %L, %L)', (select login_id from ra where full_name = 'Broken 2'), (select user_id from ra where full_name = 'Broken 2'), :'k2'), 'not being made');
:as_owner   -- somebody else may finish what was never finished, but not see a password made by the administrator
select tests.assert((select array_agg(problem order by b.full_name) from prepare_student_logins(:'c', (select array_agg(id) from br where full_name = 'Broken 1'), gen_random_uuid()) p join br b on b.id = p.student_id) = '{has_login}', 'the other person''s new account');
:as_admin
create temp table r2 as select * from prepare_student_logins(:'c', (select array_agg(id) from br), :'k3'); grant all on r2 to public;
select tests.assert((select count(*) from r2 join r1 using (student_id, login_id, login) where r2.problem is null) = 3, 'the same three logins');
:as_server
select tests.assert((select bool_and(student_login_account(login_id) is not distinct from user_id) from ra), 'the accounts that exist are found, not made twice');
select finish_student_login(login_id, tests.auth_account(login_id), :'k3') from r2;
:as_super
select tests.assert((select count(*) from auth.users u join r1 on u.email = r1.login || '@login.linguabc.xyz') = 3 and (select count(*) from memberships m join students s on s.membership_id = m.id join br on br.id = s.id) = 3, 'three accounts, not more');
update auth.users set last_sign_in_at = now() where id = (select user_id from ra where full_name = 'Broken 1');
update student_logins set request_at = now() - interval '2 minutes', issued_at = now() - case when id = (select login_id from ra where full_name = 'Broken 2') then interval '31 minutes' else interval '2 minutes' end where request_key = :'k3';
:as_admin
select tests.assert((select array_agg(coalesce(problem, '-') order by b.full_name) from prepare_student_logins(:'c', (select array_agg(id) from br), :'k3') p join br b on b.id = p.student_id) = '{has_login,has_login,-}', 'not after the student signed in, not after half an hour');
:as_super
update memberships set status = 'suspended' where id = (select id from tests.who2 where u = '72');
:as_server
select tests.expect_fail(format('select finish_student_login(%L, %L, %L)', (select login_id from ra where full_name = 'Broken 3'), (select tests.auth_account(login_id) from ra where full_name = 'Broken 3'), :'k3'), 'forbidden');   -- an administrator who was switched off in between
:as_super
update memberships set status = 'active' where id = (select id from tests.who2 where u = '72');

\echo '115f. another temporary password: the owner only, without Telegram only'
:as_admin
select tests.expect_fail(format('select * from start_login_replacement(%L, ''in_person'', true)', :'s1'), 'only the owner');
:as_parent
select tests.expect_fail(format('select * from start_login_replacement(%L, ''in_person'', true)', :'s1'), 'only the owner');
:as_other
select tests.expect_fail(format('select * from start_login_replacement(%L, ''in_person'', true)', :'s1'), 'only the owner');
:as_super
insert into recovery_channels (user_id, telegram_user_id, connected_at) values (:'u1', 501, now());
:as_owner
select tests.expect_fail(format('select * from start_login_replacement(%L, ''in_person'', false)', :'s1'), 'has connected Telegram');
select tests.expect_fail(format('select * from start_login_replacement(%L, ''in_person'', null)', :'s1'), 'has connected Telegram');
select tests.expect_fail(format('select * from start_login_replacement(%L, ''guess'', true)', :'s1'), 'made sure');
select tests.expect_fail(format('select * from start_login_replacement(%L, ''in_person'', true)', :'s_old'), 'no login made by Jamy');
-- a link is on its way, and then the phone is lost
select reset_id as r1 from start_password_reset(:'s1', 'in_person') \gset
:as_super
select tests.session_of(:'u1'); select current_setting('request.jwt.claims') as j1 \gset
select count(*) as n0 from notifications \gset
:as_owner
select user_id as ru, login as rl, request_key as rk from start_login_replacement(:'s1', 'in_person', true) \gset
select tests.assert(:'ru' = :'u1' and :'rl' = :'n1', 'the same account and login');
:as_super
select tests.assert(not exists (select 1 from auth.sessions where user_id = :'u1') and not exists (select 1 from recovery_channels where user_id = :'u1') and (select cancelled_at is not null from password_resets where id = :'r1'), 'closed at once: sessions, the lost Telegram, the open link');
select set_config('request.jwt.claims', :'j1', false); set role authenticated;
select tests.assert(app.current_uid() is null, 'the old session is nobody');
:as_server
select tests.assert(start_first_password(:'u1') is null, 'nobody chooses a password while the owner sets one');
select tests.expect_fail(format('select finish_login_replacement(%L, gen_random_uuid())', :'u1'), 'not being replaced');
select finish_login_replacement(:'u1', :'rk');
select tests.expect_fail(format('select finish_login_replacement(%L, %L)', :'u1', :'rk'), 'not being replaced');
:as_super
select tests.assert((select string_agg(distinct coalesce(w.u, 'student'), ' ' order by coalesce(w.u, 'student')) from notifications n left join tests.who2 w on w.id = n.recipient_id where n.title = 'New temporary password' and n.center_id = :'c') = '77 student'
  and (select count(*) from notifications) = :n0 + 2, 'the student and the parent are told, nobody else');
select tests.assert((select bool_and(new_data ->> 'login' is not null and new_data ->> 'student_id' is not null and actor_user_id is not null) and array_agg(distinct action order by action) = '{login_created,password_chosen,password_repeated,password_replaced,replacement_started}'
  from audit_log where center_id = :'c' and table_name = 'student_logins'), 'everything is in the audit log');
select tests.assert((select actor_user_id = '00000000-0000-0000-0000-000000000071' and new_data ->> 'checked_by' = 'in_person' and new_data ->> 'telegram_lost' = 'true' from audit_log where center_id = :'c' and action = 'replacement_started'), 'who, how they made sure, and why');
select tests.session_of(:'u1'); set role authenticated;
select tests.assert(app.current_uid() is null and (my_login_state() ->> 'must_change') = 'true', 'closed until it is changed again');
:as_server   -- the student was choosing one when the owner replaced it
select start_first_password(:'u1') as p2 \gset
:as_owner
select request_key as rk2 from start_login_replacement(:'s1', 'parent', false) \gset
:as_server
select tests.assert(not finish_first_password(:'u1', :'p2', true), 'the replacement wins');
select finish_login_replacement(:'u1', :'rk2');
:as_owner
select user_id from start_login_replacement(:'s1', 'parent', false); select user_id from start_login_replacement(:'s1', 'parent', false); select user_id from start_login_replacement(:'s1', 'parent', false);
select tests.expect_fail(format('select * from start_login_replacement(%L, ''parent'', false)', :'s1'), 'Too many');

\echo '115g. Telegram recovery: with the login, or the phone number of an older account'
:as_super
update student_logins set request_key = null, request_at = null, temp_expires_at = now() + interval '1 day' where id in (:'l1', :'l3');
insert into recovery_channels (user_id, telegram_user_id, connected_at) values (:'u3', 503, now()), ('00000000-0000-0000-0000-000000000075', 505, now());
:as_admin
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s3'), 'temporary password');
:as_server
select finish_first_password(:'u3', start_first_password(:'u3'), true);
:as_admin
select reset_id as r3 from start_password_reset(:'s3', 'in_person') \gset
select reset_id as r5 from start_password_reset(:'s_old', 'in_person') \gset
:as_server
select code as k3, chat_id as t3 from send_password_reset(:'r3') \gset
select code as k5 from send_password_reset(:'r5') \gset
select tests.assert(:t3 = 503, 'to their own Telegram');
select tests.assert((select count(*) from claim_password_reset(:'k3', x)) = 0, 'not with ' || coalesce(x, 'nothing')) from unnest(array[null, 'jamy-', :'n1', '+998770000005']) x;
:as_super
select login as n3 from student_logins where id = :'l3' \gset
:as_server
select tests.assert((select user_id from claim_password_reset(:'k3', upper(replace(:'n3', '-', ' ')))) = :'u3', 'with the login, however it is typed');
select finish_password_reset(:'r3', true);
select tests.assert((select count(*) from claim_password_reset(:'k5', :'n3')) = 0 and (select right(user_id::text, 2) from claim_password_reset(:'k5', '+998770000005')) = '75', 'an older account: its phone number, as before');

\echo '115h. a spreadsheet with brothers and sisters, and 110 students'
:as_admin
select tests.assert((select array_agg(error is null order by row_no) from import_students(:'c', '[{"row":1,"full_name":"Sis A","phone":"+998 93 222 22 22"},{"row":2,"full_name":"Bro B","phone":"932222222"},{"row":3,"full_name":"sis  a","phone":"+998932222222"},{"row":4,"full_name":"Ali One","phone":"901111111"},{"row":5,"full_name":"Kid","phone":"901111111"}]')) = '{t,t,f,f,t}', 'one number, two children; the same child only once');
select tests.assert((select array_agg(error is null order by row_no) from import_students(:'c', '[{"row":1,"full_name":"Same Name","phone":"935550000","date_of_birth":"2010-01-01"},{"row":2,"full_name":"same  name","phone":"935550000","date_of_birth":"2013-02-02"},{"row":3,"full_name":"Same Name","phone":"935550000"},{"row":4,"full_name":"Same Name","phone":"935550000","date_of_birth":"2013-02-02"},{"row":5,"full_name":"Same Name","phone":"935550001"},{"row":6,"full_name":"Same Name"},{"row":7,"full_name":"Same Name","date_of_birth":"2015-03-03"},{"row":8,"full_name":"Same Name","date_of_birth":"2015-03-03"}]')) = '{t,t,f,f,t,f,f,f}', 'one name and one number: two people only with two dates of birth; without a number a known student without a date may be the same');
select tests.assert((select count(*) from students where center_id = :'c' and lower(full_name) ~ '^same +name$') = 3, 'three people with one name');
create temp table many as select student_id, row_number() over (order by row_no) as n from import_students(:'c', (select jsonb_agg(jsonb_build_object('row', i, 'full_name', 'Pupil ' || i, 'phone', '+9989400000' || lpad((i / 3)::text, 2, '0'))) from generate_series(1, 110) i));
grant all on many to public;
select tests.assert((select count(student_id) from many) = 110, '110 rows, three to a phone number');
create temp table ml as select m.n, p.* from generate_series(0, 10) g(b) cross join lateral (select array_agg(student_id) as ids from many where (n - 1) / 10 = b) x cross join lateral prepare_student_logins(:'c', x.ids, ('00000000-0000-4000-8000-0000000000' || lpad(b::text, 2, '0'))::uuid) p join many m on m.student_id = p.student_id;
grant all on ml to public;
:as_server
select finish_student_login(login_id, tests.auth_account(login_id), ('00000000-0000-4000-8000-0000000000' || lpad(((n - 1) / 10)::text, 2, '0'))::uuid) from ml;
:as_admin
select tests.assert((select sum(confirm_student_logins(:'c', ('00000000-0000-4000-8000-0000000000' || lpad(b::text, 2, '0'))::uuid, (select array_agg(student_id) from many))) from generate_series(0, 10) b) = 110, '110 logins shown');
select tests.assert((select count(distinct login) from ml) = 110 and (select count(distinct m.user_id) from memberships m join students s on s.membership_id = m.id join many on many.student_id = s.id where m.status = 'active') = 110, '110 different logins and accounts');
:as_super
update student_logins set issued_at = now() where center_id = :'c';
insert into student_logins (center_id, student_id, login) select :'c', id, app.new_login() from (select gen_random_uuid() as id, set_config('session_replication_role', 'replica', true) from generate_series(1, 380)) x;
SQL
q -c "set session_replication_role = replica" -c "insert into student_logins (center_id, student_id, login) select (select id from centers where slug = 'logins'), gen_random_uuid(), app.new_login() from generate_series(1, 500 - (select count(*)::int from student_logins where center_id = (select id from centers where slug = 'logins')))"
q -c "set role authenticated" -c "select set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-000000000072\",\"role\":\"authenticated\"}', false)" -c "select * from prepare_student_logins((select id from centers where slug = 'logins'), array(select id from students where full_name = 'Kid'), gen_random_uuid())" > "$OUT/log" 2>&1 && fail "no limit for a day"
grep -q "Too many logins today" "$OUT/log" || { cat "$OUT/log"; fail "another error than the limit"; }
q -c "delete from student_logins where user_id is null"

# one file sent by two windows at once: every student once
F="select set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-000000000072\",\"role\":\"authenticated\"}', false); set role authenticated; select count(student_id) from import_students((select id from centers where slug = 'logins'), (select jsonb_agg(jsonb_build_object('row', i, 'full_name', 'Twin file ' || i, 'phone', '+9989' || (70000000 + i / 2))) from generate_series(1, 60) i))"
for i in 1 2 3; do q -c "$F" > "$OUT/imp$i" & done; wait
[ "$(q -c "select count(*) from students where full_name like 'Twin file %'")" = 60 ] || fail "one file at the same moment: $(q -c "select count(*) from students where full_name like 'Twin file %'") students instead of 60"

echo '115i. two administrators at the same moment: one login each'
KID=$(q -c "select id from students where full_name = 'Kid'"); C=$(q -c "select id from centers where slug = 'logins'")
for i in 1 2 3 4 5 6; do psql -X -qtA -d "$DB" > "$OUT/$i" 2>&1 <<<"set role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-00000000007$((i % 2 + 1))\",\"role\":\"authenticated\"}', false) \\g /dev/null
begin; select coalesce(problem, 'mine') from prepare_student_logins('$C', array['$KID']::uuid[], gen_random_uuid()); select pg_sleep(0.2) \\g /dev/null
commit;" & done; wait
[ "$(cat "$OUT"/[1-6] | grep -c mine)" = 1 ] && [ "$(cat "$OUT"/[1-6] | grep -c busy)" = 5 ] || { cat "$OUT"/[1-6]; fail "not exactly one"; }

echo '115j. the way back'
back_later   # the newest goes back first, as in the release
if q -1 -f $R > "$OUT/log" 2>&1; then fail "rolled back with temporary passwords"; fi; grep -q "still have a temporary password" "$OUT/log" || fail "the reason"
q -c "update student_logins set must_change = false, temp_expires_at = null where user_id <> (select user_id from student_logins order by id limit 1) " -c "update memberships set status = 'suspended' where id in (select membership_id from student_logins where must_change)"
if q -1 -f $R > "$OUT/log" 2>&1; then fail "rolled back without being told"; fi; grep -q "Read the note" "$OUT/log" || fail "the other reason"
rows() { q -c "select (select count(*) from students), (select count(*) from memberships), (select count(*) from auth.users), (select count(*) from audit_log), (select count(*) from notifications)"; }
logins() { q -c "select md5(string_agg(login || user_id || student_id || membership_id || must_change, ',' order by login)) from student_logins where user_id is not null"; }
was=$(rows); had=$(logins)
q -1 -c "set jamy.student_logins = 'keep'" -f $R > /dev/null || fail "the way back"; [ "$(rows)" = "$was" ] || fail "the rollback changed rows"
q -1 -f $M > /dev/null || fail "forward again"; [ "$(rows)" = "$was" ] || fail "0115 changed rows"; [ "$(logins)" = "$had" ] || fail "the logins are not found again"
forward_later
B=${DB}_base; dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $B" -c "create database $B" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do [[ "$f" > "$M" || "$f" = "$M" ]] || [[ "${PROD_SHAPE:-0}" = 1 && "$f" =~ /00(29|30)_ ]] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$B" -f "$OUT/base.sql" >/dev/null 2>"$OUT/log" || { tail -5 "$OUT/log"; fail "the migrations before do not apply"; }
dump "$B" > "$OUT/before"
for f in "$M" "$R"; do psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$f" >/dev/null; done
diff "$OUT/before" <(dump "$B") > "$OUT/log" || { head -30 "$OUT/log"; fail "the way back leaves another schema"; }
psql -q -d postgres -c "drop database $B" >/dev/null
echo "115a-115j. logins: who makes them, one account each, nothing before the password is changed, the owner's replacement, recovery, families, 110, the way back"
