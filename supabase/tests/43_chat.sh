#!/usr/bin/env bash
# 0086: chat. Who may read and write what, the student who leaves, limits,
# tombstones, notices, and the rollback. Runs on its own copy of the
# database that 10_access_and_flows.sql left behind.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:-linguabc_test}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL'
\set QUIET on
\o /dev/null
\set as_owner    'reset role; select tests.login(''a1''); set role authenticated;'
\set as_admin    'reset role; select tests.login(''a2''); set role authenticated;'
\set as_acad     'reset role; select tests.login(''a3''); set role authenticated;'
\set as_mentor   'reset role; select tests.login(''a4''); set role authenticated;'
\set as_student  'reset role; select tests.login(''a5''); set role authenticated;'
\set as_parent   'reset role; select tests.login(''a6''); set role authenticated;'
\set as_student2 'reset role; select tests.login(''a7''); set role authenticated;'
\set as_mentor2  'reset role; select tests.login(''a8''); set role authenticated;'
\set as_ownerB   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_anon     'reset role; select tests.login(''''); set role anon;'
\set su          'reset role;'
create function tests.unread(p_thread uuid) returns int language sql as $$ select unread from public.chat_list() where thread_id = p_thread $$;
grant execute on function tests.unread(uuid) to authenticated;

-- a fresh group of centre A with both students; the mentor is a4
select id as center_a from centers where slug = 'alpha' \gset
select id as center_b from centers where slug = 'beta' \gset
select id as st1, membership_id as m_st1 from students where full_name = 'Aziz Karimov' and center_id = :'center_a' and membership_id is not null \gset
select id as st2, membership_id as m_st2 from students where full_name = 'Dilnoza Rahimova' and center_id = :'center_a' and membership_id is not null \gset
select id as m_mentor from memberships where user_id::text like '%a4' and role = 'mentor' and center_id = :'center_a' \gset
select id as m_acad from memberships where user_id::text like '%a3' and center_id = :'center_a' \gset
select id as m_admin from memberships where user_id::text like '%a2' and role = 'admin' and center_id = :'center_a' \gset
select id as m_par from memberships where user_id::text like '%a6' and center_id = :'center_a' \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name)
  select center_id, branch_id, course_id, :'m_mentor', 'Chat group' from groups where name = 'B2 Morning' returning id as grp \gset
insert into enrollments (center_id, student_id, group_id, monthly_fee) values
  (:'center_a', :'st1', :'grp', 0), (:'center_a', :'st2', :'grp', 0);
select id as tg from chat_threads where group_id = :'grp' \gset
select id as ts from chat_threads where student_id = :'st1' \gset
select id as ts2 from chat_threads where student_id = :'st2' \gset
select tests.expect_count('select 1 from groups g where not exists (select 1 from chat_threads t where t.group_id = g.id)', 0);
select tests.expect_count('select 1 from students s where not exists (select 1 from chat_threads t where t.student_id = s.id)', 0);

-- 1. the group: mentor, academic manager and enrolled students; nobody else
:as_mentor   select chat_send(:'tg', '  Welcome!  ') as msg1 \gset
:as_student  select tests.assert(chat_open(:'tg')->'messages'->0->>'body' = 'Welcome!', 'the student reads the trimmed message');
             select tests.assert((chat_open(:'tg')->'messages'->0->>'can_delete')::boolean = false, 'and may not delete it');
             select tests.expect_count(format('select * from chat_messages where thread_id = %L', :'tg'), 1);
             select chat_send(:'tg', E'line one\nline two') as msg2 \gset
:as_student2 select tests.assert(tests.unread(:'tg') = 2, 'two unread for the second student');
             select chat_send(:'tg', 'hello') as msg3 \gset
             select tests.assert(tests.unread(:'tg') = 0, 'answering reads what is above');
:as_acad     select tests.assert(jsonb_array_length(chat_open(:'tg')->'messages') = 3, 'the academic manager reads the group');
             select chat_send(:'tg', 'From the academic manager') as msg4 \gset
\set refused_all 'select tests.expect_fail(format($$select chat_open(%L)$$, :''x''), ''forbidden''); select tests.expect_fail(format($$select chat_send(%L, ''x'')$$, :''x''), ''forbidden''); select tests.expect_fail(format($$select chat_mark_read(%L)$$, :''x''), ''forbidden''); select tests.expect_count(format(''select * from chat_messages where thread_id = %L'', :''x''), 0); select tests.expect_count(format(''select * from chat_threads where id = %L'', :''x''), 0); select tests.expect_count(format(''select * from chat_list() where thread_id = %L'', :''x''), 0);'
\set x :tg
:as_admin    :refused_all
:as_owner    :refused_all
:as_parent   :refused_all
:as_mentor2  :refused_all
:as_ownerB   :refused_all
select tests.expect_fail(format($$select chat_delete(%L)$$, :'msg1'), 'forbidden');
select tests.expect_fail(format($$select chat_set_announcements(%L, true)$$, :'tg'), 'forbidden');

-- 2. the student's conversation: student, parent, mentor of their group, admin, academic manager
:as_parent   select chat_send(:'ts', 'My son is ill today') as p1 \gset
:as_student  select tests.assert(tests.unread(:'ts') = 1, 'the student sees it unread');
:as_mentor   select tests.assert(chat_open(:'ts')->'messages'->0->>'name' = 'Karim Karimov', 'the mentor reads it, with the parent''s name');
:as_admin    select tests.assert(tests.unread(:'ts') = 1, 'the admin too');
:as_acad     select tests.assert(tests.unread(:'ts') = 1, 'the academic manager too');
\set x :ts
:as_student2 :refused_all
:as_mentor2  :refused_all
:as_owner    :refused_all
:as_ownerB   :refused_all
-- no conversation between two students exists or can be made
:as_student  select tests.expect_fail(format($$insert into chat_threads (center_id, kind, student_id) values (%L, 'student', %L)$$, :'center_a', :'st2'), 'permission denied');
             select tests.expect_fail(format($$insert into chat_messages (center_id, thread_id, sender_id, sender_name, sender_role, body) values (%L, %L, %L, 'x', 'mentor', 'x')$$, :'center_a', :'tg', :'m_st1'), 'permission denied');
             select tests.expect_fail(format($$update chat_messages set body = 'changed' where id = %L$$, :'msg2'), 'permission denied');
             select tests.expect_fail(format($$delete from chat_messages where id = %L$$, :'msg2'), 'permission denied');
             select tests.expect_count(format('select 1 from chat_threads where student_id is not null and student_id <> %L', :'st1'), 0);
:su select tests.expect_fail($$insert into chat_threads (center_id, kind) select id, 'direct' from centers limit 1$$, 'check constraint');

-- 3. notices: once while something waits, the other side only
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and recipient_id = %L$$, :'ts', :'m_admin'), 1);
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and recipient_id = %L$$, :'ts', :'m_mentor'), 1);
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and recipient_id in (%L, %L)$$, :'ts', :'m_st1', :'m_par'), 0);
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L$$, :'tg'), 0);
select tests.expect_count($$select 1 from telegram_outbox o join notifications n on n.id = o.notification_id where n.data->>'kind' = 'chat'$$, 0);
select tests.expect_count($$select 1 from notifications where data->>'kind' = 'chat' and (body || data::text) like '%ill today%'$$, 0);
:as_parent   select chat_send(:'ts', 'Second message');
:su select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and recipient_id = %L$$, :'ts', :'m_admin'), 1);
:as_admin    select chat_mark_read(:'ts');
             select tests.assert(tests.unread(:'ts') = 0, 'read');
             select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and read_at is null$$, :'ts'), 0);
:as_student  select chat_send(:'ts', 'Third, after the admin read');
:su select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and recipient_id = %L$$, :'ts', :'m_admin'), 2);
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and recipient_id = %L$$, :'ts', :'m_mentor'), 1);
:as_mentor   select chat_send(:'ts', 'Get well soon');
:su select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and recipient_id in (%L, %L)$$, :'ts', :'m_st1', :'m_par'), 2);
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'chat' and data->>'thread_id' = %L and recipient_id = %L$$, :'ts', :'m_acad'), 1);

-- 4. announcements only
:as_student  select tests.expect_fail(format($$select chat_set_announcements(%L, true)$$, :'tg'), 'forbidden');
:as_admin    select tests.expect_fail(format($$select chat_set_announcements(%L, true)$$, :'tg'), 'forbidden');
:as_mentor   select tests.expect_fail(format($$select chat_set_announcements(%L, true)$$, :'ts'), 'forbidden');
             select chat_set_announcements(:'tg', true);
:as_student  select tests.expect_fail(format($$select chat_send(%L, 'may I?')$$, :'tg'), 'Only staff can write');
             select tests.assert((chat_open(:'tg')->>'can_post')::boolean = false and jsonb_array_length(chat_open(:'tg')->'messages') = 4, 'but reads on');
:as_mentor   select chat_send(:'tg', 'No lesson tomorrow');
             select chat_set_announcements(:'tg', false);
:as_student  select chat_send(:'tg', 'Thanks');
:su select tests.expect_count(format($$select 1 from audit_log where table_name = 'chat_threads' and row_id = %L$$, :'tg'), 2);

-- 5. delete: the author or a moderator; a tombstone, and the text in the audit log
:as_student2 select tests.expect_fail(format($$select chat_delete(%L)$$, :'msg2'), 'forbidden');
:as_mentor   select tests.expect_fail(format($$select chat_delete(%L)$$, :'msg2'), 'forbidden');
:as_admin    select tests.expect_fail(format($$select chat_delete(%L)$$, :'msg2'), 'forbidden');
             select chat_delete(:'p1');          -- the admin moderates the direct conversation
:as_acad     select chat_delete(:'msg2'); select chat_delete(:'msg2');
:as_student2 select chat_delete(:'msg3');
             select tests.assert((select m->'body' = 'null'::jsonb and (m->>'deleted')::boolean and not (m->>'can_delete')::boolean from jsonb_array_elements(chat_open(:'tg')->'messages') m where m->>'id' = :'msg2'), 'a tombstone, no text');
             select tests.expect_count(format($$select 1 from audit_log$$), 0);
:as_owner    select tests.expect_count(format($$select 1 from audit_log where table_name = 'chat_messages' and row_id = %L and old_data->>'body' like 'line one%%' and new_data->>'deleted_by' = %L$$, :'msg2', :'m_acad'), 1);
:su select tests.expect_fail(format($$update chat_messages set body = 'x' where id = %L$$, :'msg1'), 'cannot be edited');
select tests.expect_fail(format($$update chat_messages set body = 'x', deleted_at = null, deleted_by = null where id = %L$$, :'msg2'), 'cannot be edited');
select tests.expect_fail(format($$delete from chat_messages where id = %L$$, :'msg1'), 'cannot be edited');
select tests.expect_fail(format($$delete from groups where id = %L$$, :'grp'), 'foreign key');

-- 6. length, empty, rate
:as_student2 select tests.expect_fail(format($$select chat_send(%L, E' \n ')$$, :'tg'), 'Write a message');
             select tests.expect_fail(format($$select chat_send(%L, repeat('я', 2001))$$, :'tg'), '2,000');
             select chat_send(:'ts2', repeat('я', 2000));
             select chat_send(:'ts2', 'n' || i) from generate_series(1, 13) i;
             select tests.expect_fail(format($$select chat_send(%L, 'too many')$$, :'ts2'), 'too quickly');
:as_mentor   select chat_send(:'ts2', 'others are not limited');

-- 7. older pages
:as_admin    select tests.assert((o->>'more')::boolean and jsonb_array_length(o->'messages') = 5 and o->'messages'->4->>'body' = 'others are not limited', 'newest page, oldest first') from chat_open(:'ts2', null, 5) o;
             select tests.assert((select count(distinct m->>'id') = 15 from (
               select chat_open(:'ts2', null, 5) o1) a, lateral (select chat_open(:'ts2', (a.o1->'messages'->0->>'seq')::bigint, 5) o2) b,
               lateral (select chat_open(:'ts2', (b.o2->'messages'->0->>'seq')::bigint, 50) o3) c,
               lateral jsonb_array_elements(a.o1->'messages' || (b.o2->'messages') || (c.o3->'messages')) m), 'three pages cover all, none twice');
             select tests.expect_count($$select * from chat_list('dilnoza')$$, 1);
             select tests.expect_count($$select * from chat_list('%')$$, 0);

-- 8. a student who leaves the group loses it at once, and the mentor loses the student's conversation
:su update groups set mentor_id = null where id <> :'grp' and mentor_id = :'m_mentor';   -- so this is the only group they share
:as_student  select tests.expect_count(format('select * from chat_messages where thread_id = %L', :'tg'), 6);
:as_admin    select end_enrollment(e.id, (now() at time zone 'Asia/Tashkent')::date, 'schedule') from enrollments e where group_id = :'grp' and student_id = :'st1';
\set x :tg
:as_student  :refused_all
             select tests.assert(jsonb_array_length(chat_open(:'ts')->'messages') = 4, 'their own conversation stays');
\set x :ts
:as_mentor   :refused_all
-- left the centre: the family reads, but does not write
:su update students set status = 'left' where id = :'st1';
:as_parent   select tests.assert((chat_open(:'ts')->>'can_post')::boolean = false, 'read only');
             select tests.expect_fail(format($$select chat_send(%L, 'x')$$, :'ts'), 'closed');
:as_admin    select chat_send(:'ts', 'Goodbye');
-- a suspended parent has nothing
:su update memberships set status = 'suspended' where id = :'m_par';
:as_parent   select tests.expect_fail($$select * from chat_list()$$, 'forbidden'); select tests.assert(chat_unread() = 0, 'none');
             select tests.expect_fail(format($$select chat_open(%L)$$, :'ts'), 'forbidden');
             select tests.expect_count('select * from chat_messages', 0);

-- 9. not signed in
:as_anon     select tests.expect_fail($$select * from chat_list()$$, 'permission denied');
             select tests.expect_fail(format($$select chat_send(%L, 'x')$$, :'tg'), 'permission denied');
             select tests.expect_fail($$select chat_unread()$$, 'permission denied');
             select tests.expect_fail($$select * from chat_messages$$, 'permission denied');
SQL
echo "86a. chat: group and direct access, tombstones, notices, limits, paging, leaving"

# 86b. Thirty sends at once by one person: the limit of 15 a minute is exact.
u=$(psql -qtA -d "$DB" -c "select id from chat_threads where student_id = (select id from students where full_name = 'Dilnoza Rahimova' and membership_id is not null)")
for i in $(seq 1 30); do
  psql -qtA -d "$DB" > "$OUT/s$i" 2>&1 <<SQL &
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', false) \g /dev/null
set role authenticated;
select 'sent ' || (chat_send('$u', 'race $i') is not null);
SQL
done; wait
ok=$(cat "$OUT"/s* | grep -c '^sent ' || true); no=$(cat "$OUT"/s* | grep -c 'too quickly' || true)
before=$(psql -qtA -d "$DB" -c "select count(*) from chat_messages m join memberships s on s.id = m.sender_id where s.user_id::text like '%a3'")
[ "$before" = 15 ] && [ $((ok + no)) = 30 ] || { cat "$OUT"/s*; fail "rate race: sent=$ok refused=$no rows=$before"; }
echo "86b. racing sends: exactly 15 a minute"

# 86c. Rollback restores the previous schema; re-apply. (In the full suite
# the later 0087 changes other things only, so it is left out here.)
R=${DB}_rb86
psql -q -d postgres -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null 2>&1
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
psql -q -d "$R" -c "create publication supabase_realtime" >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 86 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>"$OUT/base" || { cat "$OUT/base"; fail "$n does not apply"; }
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
M=0086_chat
up() { psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0086 does not apply ($1)"; }; }
up first
[ "$(psql -qtA -d "$R" -c "select count(*) from pg_publication_tables where tablename = 'chat_messages'")" = 1 ] || fail "chat_messages is not live"
open=$(psql -qtA -d "$R" -c "select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('app', 'public') and p.proname like '%chat%' and has_function_privilege('anon', p.oid, 'execute')")
[ -z "$open" ] || fail "open to anon: $open"
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the schema"; fi
up again
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "86c. rollback restores the previous schema exactly; re-apply works"
