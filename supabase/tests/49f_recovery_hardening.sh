#!/usr/bin/env bash
# 0097: an administrator can start a password reset but never use it; the link
# goes to the Telegram the student connected; ended sessions are over at once;
# a login stays with its student; and the rollback. Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0097_recovery_hardening.sql; R=rollback/0097_recovery_hardening.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0097 behaviour"
\set QUIET on
\o /dev/null
\set as_owner   'reset role; select tests.login(''61''); set role authenticated;'
\set as_admin   'reset role; select tests.login(''62''); set role authenticated;'
\set as_acad    'reset role; select tests.login(''63''); set role authenticated;'
\set as_mentor  'reset role; select tests.login(''64''); set role authenticated;'
\set as_student 'reset role; select tests.login(''65''); set role authenticated;'
\set as_parent  'reset role; select tests.login(''67''); set role authenticated;'
\set as_other   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_anon    'reset role; select tests.login(''''); set role anon;'
\set as_server  'reset role; select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set as_super   'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email, raw_user_meta_data) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, e, jsonb_build_object('phone', p) from (values
  ('61', 'o@r.uz', null), ('62', 'a@r.uz', null), ('63', 'm@r.uz', null), ('64', 't@r.uz', null),
  ('65', 'p998760000005@phone.linguabc.xyz', '+998760000005'), ('66', 's@r.uz', '+998760000006'), ('67', 'p998760000007@phone.linguabc.xyz', '+998760000007'),
  ('68', 'p998760000008@phone.linguabc.xyz', '+998760000008'), ('69', 'p998760000009@phone.linguabc.xyz', '+998760000009')) x(u, e, p);
insert into centers (name, slug) values ('Recovery', 'recovery') returning id as c \gset
select id as other from centers where slug = 'beta' \gset
create table tests.who (u text, role member_role, id uuid default gen_random_uuid());
grant select on tests.who to public;
insert into tests.who (u, role) values ('61', 'owner'), ('62', 'admin'), ('63', 'academic_manager'), ('64', 'mentor'), ('65', 'student'), ('66', 'student'), ('67', 'parent'), ('68', 'student');
insert into memberships (id, center_id, user_id, role, status, full_name) select id, :'c', ('00000000-0000-0000-0000-0000000000' || u)::uuid, role, 'active', u from tests.who;
insert into students (center_id, full_name, membership_id) select :'c', u, id from tests.who where role = 'student';
insert into students (center_id, full_name) values (:'c', 'no login') returning id as s0 \gset
select id as s5 from students where full_name = '65' and center_id = :'c' \gset
select id as s6 from students where full_name = '66' and center_id = :'c' \gset
select id as s8 from students where full_name = '68' and center_id = :'c' \gset
-- the centre's own contact number of this student: another one than the login's, and the login number of student 68
update students set phone = '+998 76 000 00 08' where id = :'s5';
insert into guardians (center_id, student_id, full_name, membership_id) select :'c', :'s5', 'P', id from tests.who where u = '67';
\set u5 '00000000-0000-0000-0000-000000000065'
\set u8 '00000000-0000-0000-0000-000000000068'

\echo '97a. connecting: the server only, for a phone-only student; one use, ten minutes, a private chat'
:as_student
select tests.assert(my_recovery() = '{"connected": false, "username": null, "connected_at": null}', 'the student sees that nothing is connected');
select tests.expect_fail(format('select start_recovery_connect(%L)', :'u5'), 'permission denied');
select tests.expect_fail('select * from recovery_channels', 'permission denied');
:as_admin
select tests.assert(my_recovery() is null, 'not for staff');
select tests.expect_fail(format('select start_recovery_connect(%L)', :'u5'), 'permission denied');
select tests.expect_fail('select finish_recovery_connect(''x'', 1, 1, null)', 'permission denied');
select tests.expect_fail('select * from recovery_channels', 'permission denied');
select tests.expect_fail(format('insert into recovery_channels (user_id, telegram_user_id, connected_at) values (%L, 1, now())', :'u5'), 'permission denied');
select tests.expect_fail(format('update recovery_channels set telegram_user_id = 1 where user_id = %L', :'u5'), 'permission denied');
:as_server
select tests.expect_fail(format('select start_recovery_connect(%L)', u), 'forbidden') from unnest(array['00000000-0000-0000-0000-000000000062', '00000000-0000-0000-0000-000000000066', '00000000-0000-0000-0000-000000000067', '00000000-0000-0000-0000-000000000069']) u;   -- staff, a student with an email, a parent, nobody's
select start_recovery_connect(:'u5') as k1 \gset
select start_recovery_connect(:'u5') as k2 \gset
select tests.assert(:'k2' ~ '^recovery-[0-9a-f]{32}$', 'a token the bot takes');
select tests.assert(not finish_recovery_connect(:'k1', 500, 500, 'x') and not finish_recovery_connect('recovery-' || repeat('0', 32), 500, 500, 'x') and not finish_recovery_connect(null, 500, 500, 'x'), 'replaced, made up, none');
select tests.assert(not finish_recovery_connect(:'k2', 500, -900, 'x') and not finish_recovery_connect(:'k2', null, null, 'x'), 'not in a group');
:as_super
select tests.assert(not exists (select 1 from recovery_channels where recovery_channels::text like '%' || :'k2' || '%'), 'only the hash is kept');
update recovery_channels set link_expires_at = now();
:as_server
select tests.assert(not finish_recovery_connect(:'k2', 500, 500, 'x'), 'after ten minutes');
select start_recovery_connect(:'u5') as k3 \gset
select tests.assert(finish_recovery_connect(:'k3', 500, 500, 'pupil'), 'connected');
select tests.assert(not finish_recovery_connect(:'k3', 666, 666, 'thief'), 'once');
:as_student
select tests.assert(my_recovery() ->> 'connected' = 'true' and my_recovery() ->> 'username' = 'pupil', 'the student sees which one');
:as_super
select tests.assert((select string_agg(w.u, ' ' order by w.u) from notifications n join tests.who w on w.id = n.recipient_id where n.data->>'kind' = 'recovery_connected') = '65 67', 'student and parent are told');
select tests.assert((select count(*) filter (where action = 'connect') = 1 and count(*) filter (where action = 'connect_start') = 3 and not bool_or(new_data::text ~ '"chat|: "?500"?[,}]|pupil|recovery-') from audit_log where table_name = 'recovery_channels'), 'in the audit log, without the token or the chat');

\echo '97b. the administrator starts it, and gets nothing that opens the account'
:as_admin
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s8'), 'not connected Telegram');   -- fails closed
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s6'), 'signed up with an email');
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s0'), 'no working login');
select reset_id as r1, expires_at as e1 from start_password_reset(:'s5', 'in_person') \gset
select tests.assert(:'e1'::timestamptz between now() + interval '14 minutes' and now() + interval '16 minutes', '15 minutes');
select tests.assert((select array_agg(k order by k) from start_password_reset(:'s5', 'in_person') r, jsonb_object_keys(to_jsonb(r)) k) = '{expires_at,reset_id}', 'no code in the answer');
select tests.expect_fail(format('select * from send_password_reset(%L)', :'r1'), 'permission denied');
select tests.expect_fail(format('select cancel_password_reset(%L)', :'r1'), 'permission denied');
select tests.expect_fail(format('select * from claim_password_reset(%L, ''+998760000005'')', :'r1'), 'permission denied');
select tests.expect_fail('select * from password_resets', 'permission denied');
:as_owner
select tests.expect_fail(format('select * from send_password_reset(%L)', :'r1'), 'permission denied');
:as_acad
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s5'), 'forbidden');
:as_mentor
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s5'), 'forbidden');
:as_parent
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s5'), 'forbidden');
:as_other
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s5'), 'forbidden');   -- another centre
:as_anon
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s5'), 'permission denied');
:as_server
create function pg_temp.claim(p_code text, p_phone text) returns text language sql as $$ select coalesce((select right(user_id::text, 2) from claim_password_reset(p_code, p_phone)), '-') $$;
select tests.assert(pg_temp.claim(x, '+998760000005') = '-', 'the phone number and what the administrator has: nothing') from unnest(array[null, '', :'r1', replace(:'r1', '-', ''), 'never sent ' || :'r1']) x;
select tests.assert((select count(*) from send_password_reset(:'r1')) = 0, 'a newer reset replaced this one');

\echo '97c. the student: the code once, to the connected Telegram; not twice, not late, not guessed'
:as_super
select id as r2 from password_resets where user_id = :'u5' and cancelled_at is null \gset
:as_server
select code as k, chat_id from send_password_reset(:'r2') \gset
select tests.assert(:'k' ~ '^[0-9A-F]{32}$' and :chat_id = 500, 'to the student''s chat');
select tests.assert((select count(*) from send_password_reset(:'r2')) = 0, 'nobody can ask for the code again');
:as_super
select tests.assert(not exists (select 1 from password_resets p where p::text like '%' || :'k' || '%') and not exists (select 1 from audit_log a where a::text ilike '%' || :'k' || '%') and not exists (select 1 from notifications n where n::text ilike '%' || :'k' || '%'), 'the code is stored nowhere');
-- two devices with a session, one of another person
insert into auth.sessions (id, user_id) values ('65000000-0000-4000-8000-000000000001', :'u5'), ('65000000-0000-4000-8000-000000000002', :'u5'), ('62000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000062');
create function tests.token(p_u text, p_s text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_u, 'role', 'authenticated', 'aal', 'aal1', 'session_id', p_s, 'exp', 4000000000)::text, false) $$;
create function pg_temp.sees() returns text language sql as $$ select (select count(*) from students) || ' ' || (select count(*) from notifications) || ' ' || (select count(*) from memberships) || ' ' || (select count(*) from profiles) $$;
select tests.token('65', '65000000-0000-4000-8000-000000000001'); set role authenticated;
select tests.assert(pg_temp.sees() like '1 1 %' and my_recovery() is not null, 'the token works before');
:as_server
select tests.assert(pg_temp.claim(:'k', '+998760000006') = '-' and pg_temp.claim(:'k', null) = '-', 'the code without the phone number');
select tests.assert(pg_temp.claim(:'k', '+998760000008') = '-', 'the contact number in the record opens nothing, also not the account that has that number');
select tests.assert(pg_temp.claim(:'k', '+99876000005') = '-', 'nor a number with a digit missing');
select tests.assert(pg_temp.claim(:'k', '+998760000005') = '65', 'the student');
select tests.assert(pg_temp.claim(:'k', '+998760000005') = '-', 'only one at a time');

\echo '97d. from here every earlier token is refused, though it has not run out'
create function pg_temp.over(p_s text) returns void language plpgsql as $$ begin
  reset role; perform tests.token('65', p_s); set local role authenticated;
  perform tests.assert(pg_temp.sees() = '0 0 0 0', 'reads nothing: ' || pg_temp.sees());
  perform tests.assert(my_recovery() is null, 'functions know nobody');
  update profiles set full_name = 'thief'; perform tests.assert(not found, 'writes nothing');
  perform tests.expect_fail('select accept_invite(''X'')', 'sign in first');
  reset role; perform tests.login(''); end $$;
:as_super
select pg_temp.over('65000000-0000-4000-8000-000000000001'), pg_temp.over('65000000-0000-4000-8000-000000000002');
select tests.assert(not exists (select 1 from auth.sessions where user_id = :'u5') and exists (select 1 from auth.sessions where id = '62000000-0000-4000-8000-000000000001'), 'the student''s sessions, nobody else''s');
-- signed in with the old password while the new one was being set
insert into auth.sessions (id, user_id) values ('65000000-0000-4000-8000-000000000003', :'u5');
:as_server
select finish_password_reset(:'r2', true);
select tests.assert(pg_temp.claim(:'k', '+998760000005') = '-', 'spent');
:as_super
select pg_temp.over('65000000-0000-4000-8000-000000000003');
-- somebody else's session, one that never was, no id at all in it
select pg_temp.over('62000000-0000-4000-8000-000000000001'), pg_temp.over('65000000-0000-4000-8000-00000000ffff'), pg_temp.over(''), pg_temp.over('x');
insert into auth.sessions (id, user_id) values ('65000000-0000-4000-8000-000000000004', :'u5');
select tests.token('65', '65000000-0000-4000-8000-000000000004'); set role authenticated;
select tests.assert(pg_temp.sees() like '1 2 %', 'a new sign-in works, and sees the notice');
reset role; select tests.token('62', '62000000-0000-4000-8000-000000000001'); set role authenticated;
select tests.assert((select count(*) from students) = 4, 'the administrator stays signed in');
:as_super
select tests.assert((select string_agg(action, ' ' order by id) from audit_log where row_id = :'r2') = 'issue send wrong_phone wrong_phone wrong_phone wrong_phone claim use', 'every step is in the audit log');
select tests.assert((select string_agg(w.u, ' ' order by w.u) from notifications n join tests.who w on w.id = n.recipient_id where n.data->>'kind' = 'password_reset') = '65 67', 'student and parent are told');

\echo '97e. what ends a reset: time, five wrong numbers, Telegram refusing, another Telegram, a changed role'
create function tests.fresh(s uuid) returns text language plpgsql security definer as $$ declare r uuid; k text; begin
  delete from password_resets where used_at is null; update password_resets set issued_at = issued_at - interval '2 days';
  perform tests.login('62'); select reset_id into r from start_password_reset(s, 'parent');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', false); select code into k from send_password_reset(r); return k || ' ' || r; end $$;
grant execute on function tests.fresh(uuid) to service_role;
:as_server
select split_part(f, ' ', 1) as k, split_part(f, ' ', 2) as r from tests.fresh(:'s5') f \gset
select pg_temp.claim(:'k', '+99876000' || n) from generate_series(1001, 1005) n;
select tests.assert(pg_temp.claim(:'k', '+998760000005') = '-', 'five wrong numbers');
select tests.assert(bool_and(pg_temp.claim(upper(md5(n::text)), '+998760000005') = '-'), 'guessing codes') from generate_series(1, 500) n;
select split_part(f, ' ', 1) as k, split_part(f, ' ', 2) as r from tests.fresh(:'s5') f \gset
select cancel_password_reset(:'r');
select tests.assert(pg_temp.claim(:'k', '+998760000005') = '-', 'not delivered');
select split_part(f, ' ', 1) as k, split_part(f, ' ', 2) as r from tests.fresh(:'s5') f \gset
reset role; update password_resets set expires_at = now() where id = :'r'; :as_server
select tests.assert(pg_temp.claim(:'k', '+998760000005') = '-', 'expired');
select split_part(f, ' ', 1) as k, split_part(f, ' ', 2) as r from tests.fresh(:'s5') f \gset
select tests.assert(finish_recovery_connect(start_recovery_connect(:'u5'), 501, 501, 'new phone'), 'another Telegram');
select tests.assert(pg_temp.claim(:'k', '+998760000005') = '-', 'the code sent to the last one is dead');
select split_part(f, ' ', 1) as k, split_part(f, ' ', 2) as r from tests.fresh(:'s5') f \gset
:as_super
insert into memberships (center_id, user_id, role, status, full_name) values (:'other', :'u5', 'mentor', 'active', 'x') returning id as x \gset
:as_server
select tests.assert(pg_temp.claim(:'k', '+998760000005') = '-', 'a teacher somewhere by now');
select tests.expect_fail(format('select start_recovery_connect(%L)', :'u5'), 'forbidden');
:as_admin
select tests.expect_fail(format('select * from start_password_reset(%L, ''in_person'')', :'s5'), 'more than being a student');
:as_student
select tests.assert(my_recovery() is null, 'and no channel to choose');
:as_super
delete from memberships where id = :'x';

\echo '97f. a login stays with its student'
:as_admin
select tests.expect_fail(format('update students set membership_id = null where id = %L', :'s5'), 'already has a login');
select tests.expect_fail(format('update students set membership_id = (select membership_id from students where id = %L) where id = %L', :'s6', :'s5'), 'already has a login');
select tests.expect_fail(format('select * from invite_member(%L, ''student'', ''Me'', p_student => %L)', :'c', :'s5'), 'already has a login');
select membership_id as m0 from invite_member(:'c', 'student', 'New', p_student => :'s0') \gset
update students set membership_id = null, phone = '+998760000099' where id = :'s0';
select tests.assert((select membership_id is null from students where id = :'s0'), 'an invitation nobody took can be taken back');
update students set phone = '+998760000098' where id = :'s5';
select tests.assert((select phone = '+998760000098' from students where id = :'s5'), 'the rest of the record is editable as before');
:as_server
select tests.assert(pg_temp.claim(:'k', '+998760000098') = '-', 'the number on the centre''s record proves nothing');
SQL

echo '97g. two at once: one code, one use'
q -c "select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', false)" -c "select split_part(f, ' ', 1) from tests.fresh((select id from students where full_name = '65' and phone = '+998760000098')) f" | tail -1 > "$OUT/k"
K=$(cat "$OUT/k"); [ ${#K} = 32 ] || fail "no code"
for i in 1 2 3 4 5 6; do psql -X -qtA -d "$DB" >"$OUT/$i" 2>&1 <<<"begin; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', false) \\g /dev/null
select 'got ' || right(user_id::text, 2) from claim_password_reset('$K', '+998760000005'); select pg_sleep(0.3) \\g /dev/null
commit;" & done; wait
[ "$(cat "$OUT"/[1-6] | grep -c "got 65")" = 1 ] || { cat "$OUT"/[1-6]; fail "the code was used $(cat "$OUT"/[1-6] | grep -c got) times"; }

echo '97h. the way back: no row lost, the schema before but for the switched-off link, and forward again'
rows() { q -c "select (select count(*) from password_resets), (select count(*) from audit_log), (select count(*) from students), (select count(*) from auth.sessions), (select count(*) from notifications)"; }
q -c "update password_resets set used_at = now() where claimed_at is not null and used_at is null"
q -c "insert into password_resets (center_id, membership_id, user_id, checked_by, issued_by, expires_at) select center_id, membership_id, user_id, checked_by, issued_by, now() + interval '15 minutes' from password_resets where used_at is not null limit 1"
was=$(rows); q -1 -f $R >/dev/null || fail "the rollback does not run"; [ "$(rows)" = "$was" ] || fail "the rollback changed rows"
[ "$(q -c "select count(*) from password_resets where used_at is null and cancelled_at is null")" = 0 ] || fail "an open link survived"
[ "$(q -c "select has_function_privilege('authenticated', 'start_password_reset(uuid, text)', 'execute')")" = f ] || fail "administrators would see links again"
q -1 -f $M >/dev/null || fail "forward again"; [ "$(rows)" = "$was" ] || fail "0097 changed rows"
B=${DB}_base; dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $B" -c "create database $B" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do [[ "$f" > "$M" || "$f" = "$M" ]] || [[ "${PROD_SHAPE:-0}" = 1 && "$f" =~ /00(29|30)_ ]] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$B" -f "$OUT/base.sql" >/dev/null 2>"$OUT/log" || { tail -5 "$OUT/log"; fail "the migrations before do not apply"; }
psql -q -d "$B" -c "revoke execute on function start_password_reset(uuid, text) from authenticated, service_role"
dump "$B" > "$OUT/before"
for f in "$M" "$R"; do psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$f" >/dev/null; done
diff "$OUT/before" <(dump "$B") > "$OUT/log" || { head -30 "$OUT/log"; fail "the way back leaves another schema"; }
psql -q -d postgres -c "drop database $B" >/dev/null
echo "97a-97h. recovery: the student's own Telegram, nothing for administrators, sessions over at once, a login stays, at the same time, the way back"
