#!/usr/bin/env bash
# 0085: live classes. Runs on its own copy of the database section 10 left
# behind ($DB): who sets and sees the link, the join window, the log, the
# notice, then the rollback.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${DB:?run through run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0085 behaviour"
\set QUIET on
\o /dev/null
\set as_owner    'reset role; select tests.login(''a1''); select set_active_membership((select id from public.memberships where user_id = ''00000000-0000-0000-0000-0000000000a1'' and role = ''owner'')); set role authenticated;'
\set as_admin    'reset role; select tests.login(''a2''); set role authenticated;'
\set as_acad     'reset role; select tests.login(''a3''); set role authenticated;'
\set as_mentor   'reset role; select tests.login(''a4''); set role authenticated;'
\set as_student  'reset role; select tests.login(''a5''); set role authenticated;'
\set as_parent   'reset role; select tests.login(''a6''); set role authenticated;'
\set as_student2 'reset role; select tests.login(''a7''); set role authenticated;'
\set as_mentor2  'reset role; select tests.login(''a8''); set role authenticated;'
\set as_ownerB   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_anon     'reset role; select tests.login(''''); set role anon;'
\set as_super    'reset role; select tests.login('''');'
:as_super
select id as g1, center_id as ca from groups where name = 'AI group' \gset
select id as st1, membership_id as m_st1 from students where full_name = 'Aziz Karimov' and membership_id is not null \gset
select id as st2, membership_id as m_st2 from students where full_name = 'Dilnoza Rahimova' and membership_id is not null \gset
-- "today" must not depend on when the suite runs: the centre's day is the
-- one with noon now, so lessons an hour away are always today
update centers set timezone = (select name from pg_timezone_names
  where name ~ '^Etc/GMT[+-][0-9]+$' and extract(hour from now() at time zone name) = 12 limit 1) where id = :'ca';
delete from lessons where group_id = :'g1' or (center_id = :'ca' and tstzrange(starts_at, ends_at) && tstzrange(now() - interval '3 hours', now() + interval '4 days'));
insert into lessons (center_id, group_id, starts_at, ends_at) values (:'ca', :'g1', now() - interval '3 hours', now() - interval '2 hours') returning id as l_past \gset
insert into lessons (center_id, group_id, starts_at, ends_at) values (:'ca', :'g1', now() + interval '10 minutes', now() + interval '1 hour') returning id as l_soon \gset
insert into lessons (center_id, group_id, starts_at, ends_at) values (:'ca', :'g1', now() + interval '2 hours', now() + interval '3 hours') returning id as l_later \gset
insert into lessons (center_id, group_id, starts_at, ends_at) values (:'ca', :'g1', now() + interval '3 days', now() + interval '3 days 1 hour') returning id as l_far \gset
delete from notifications;

\echo '85a. who sets the link'
:as_owner
select tests.expect_fail(format($$select set_group_live_link(%L, 'https://meet.google.com/a')$$, :'g1'), 'forbidden');
select tests.expect_fail(format($$select set_lesson_live_link(%L, 'link', 'https://meet.google.com/a')$$, :'l_far'), 'forbidden');
:as_mentor2
select tests.expect_fail(format($$select set_group_live_link(%L, 'https://meet.google.com/a')$$, :'g1'), 'forbidden');
:as_ownerB
select tests.expect_fail(format($$select set_group_live_link(%L, 'https://meet.google.com/a')$$, :'g1'), 'forbidden');
:as_student
select tests.expect_fail(format($$select set_group_live_link(%L, 'https://meet.google.com/a')$$, :'g1'), 'forbidden');
select tests.expect_fail(format($$select join_lesson(%L)$$, :'l_soon'), 'in the classroom');
:as_parent
select tests.expect_fail(format($$select set_lesson_live_link(%L, 'link', 'https://meet.google.com/a')$$, :'l_far'), 'forbidden');
:as_anon
select tests.expect_fail(format($$select set_group_live_link(%L, 'https://meet.google.com/a')$$, :'g1'), 'permission denied');
select tests.expect_fail(format($$select join_lesson(%L)$$, :'l_soon'), 'permission denied');
select tests.expect_fail('select * from my_live_lessons()', 'permission denied');
select tests.expect_fail('select * from live_links', 'permission denied');
select tests.expect_fail('select * from lesson_joins', 'permission denied');
:as_mentor
select tests.expect_fail(format($$select set_group_live_link(%L, 'javascript:alert(1)')$$, :'g1'), 'https://');
select tests.expect_fail(format($$select set_group_live_link(%L, 'http://meet.google.com/a')$$, :'g1'), 'https://');
select tests.expect_fail(format($$select set_lesson_live_link(%L, 'link', null)$$, :'l_far'), 'https://');
select tests.expect_fail(format($$select set_lesson_live_link(%L, 'else', null)$$, :'l_far'), 'Choose where');
select tests.expect_fail(format($$insert into live_links (center_id, group_id, url, set_by) values (%L, %L, 'https://a.uz', %L)$$, :'ca', :'g1', :'m_st1'), 'permission denied');
select set_group_live_link(:'g1', ' https://meet.google.com/abc-defg-hij ');
:as_admin
select set_lesson_live_link(:'l_far', 'link', 'https://zoom.us/j/1');
select tests.expect_fail(format($$select set_lesson_live_link(%L, 'classroom')$$, :'l_past'), 'over');
:as_acad
select set_lesson_live_link(:'l_later', 'classroom');

\echo '85b. the students are told on the day, once per change, without the link'
:as_super
-- the group link (for l_soon, today) and l_later put in the classroom; l_far is another day
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'live_link_changed' and recipient_id = %L$$, :'m_st1'), 2);
select tests.expect_count(format($$select * from notifications where data->>'lesson_id' = %L$$, :'l_far'), 0);
select tests.expect_count($$select * from notifications where data->>'kind' = 'live_link_changed' and (body || data::text) ~ 'https'$$, 0);
select tests.assert(not exists (select 1 from notifications n join memberships m on m.id = n.recipient_id where m.role <> 'student'), 'students only');
:as_mentor
select set_group_live_link(:'g1', 'https://meet.google.com/abc-defg-hij');
:as_super
select tests.expect_count(format($$select * from notifications where data->>'kind' = 'live_link_changed' and recipient_id = %L$$, :'m_st1'), 2);

\echo '85c. a student gets the link only inside the window, and only from join_lesson'
:as_student
select tests.expect_count('select * from live_links', 0);
select tests.assert((select array_agg(lesson_id order by starts_at) = array[:'l_soon', :'l_far']::uuid[] from my_live_lessons() where group_name = 'AI group'), 'the online lessons, no classroom one');
select tests.assert((select opens_at = starts_at - interval '15 minutes' from my_live_lessons() where lesson_id = :'l_soon'), 'opens 15 minutes before');
select tests.assert(join_lesson(:'l_soon') = 'https://meet.google.com/abc-defg-hij', 'inside the window');
select join_lesson(:'l_soon');
select tests.expect_fail(format('select join_lesson(%L)', :'l_far'), '15 minutes before');
select tests.expect_fail(format('select join_lesson(%L)', :'l_past'), 'over');
select tests.expect_fail(format('select join_lesson(%L)', :'l_later'), 'in the classroom');
select tests.expect_count('select * from lesson_joins', 0);
select tests.expect_fail(format($$insert into lesson_joins (center_id, lesson_id, student_id) values (%L, %L, %L)$$, :'ca', :'l_soon', :'st1'), 'permission denied');
select tests.expect_fail(format('select app.lesson_live_url(%L)', :'l_far'), 'permission denied');
:as_parent
select tests.expect_fail(format('select join_lesson(%L)', :'l_soon'), 'forbidden');
select tests.expect_count('select * from live_links', 0);
select tests.expect_count('select * from my_live_lessons()', 0);
select tests.expect_count('select * from lesson_joins', 0);
:as_mentor2
select tests.expect_fail(format('select join_lesson(%L)', :'l_soon'), 'forbidden');
select tests.expect_count(format('select * from live_links where group_id = %L', :'g1'), 0);
select tests.expect_count('select * from lesson_joins', 0);
:as_ownerB
select tests.expect_fail(format('select join_lesson(%L)', :'l_soon'), 'forbidden');
select tests.expect_count('select * from live_links', 0);
select tests.expect_count('select * from lesson_joins', 0);
reset role; select tests.login('99'); set role authenticated;
select tests.expect_fail(format('select join_lesson(%L)', :'l_soon'), 'forbidden');
select tests.expect_count('select * from my_live_lessons()', 0);

\echo '85d. staff always see the link; the log is a hint, not attendance'
:as_mentor
select tests.assert(join_lesson(:'l_far') = 'https://zoom.us/j/1' and join_lesson(:'l_soon') is not null, 'the mentor, at any time');
select tests.expect_count(format('select * from live_links where group_id = %L', :'g1'), 3);
select tests.assert((select count(*) = 1 and bool_and(student_id = :'st1' and times = 2) from lesson_joins where lesson_id = :'l_soon'), 'one row for the student, none for the mentor');
select tests.expect_count(format('select * from attendance_records where lesson_id = %L', :'l_soon'), 0);
select tests.assert((select status = 'scheduled' from lessons where id = :'l_soon'), 'the lesson is not marked held');
:as_owner
select tests.assert(join_lesson(:'l_far') = 'https://zoom.us/j/1', 'the owner sees it');
select tests.expect_count(format('select * from live_links where group_id = %L', :'g1'), 3);
-- a substitute: the lesson's mentor, not the group's
:as_super
update lessons set mentor_id = (select id from memberships where user_id = '00000000-0000-0000-0000-0000000000a8' and role = 'mentor') where id = :'l_soon';
:as_mentor2
select tests.assert(join_lesson(:'l_soon') is not null, 'the substitute');
select tests.expect_fail(format('select join_lesson(%L)', :'l_far'), 'forbidden');

\echo '85e. attendance taken, back to the usual link, link removed, a student who left'
:as_super
update lessons set status = 'held' where id = :'l_soon';
:as_student2
select tests.assert(join_lesson(:'l_soon') is not null, 'attendance taken at the start does not close the lesson');
:as_mentor
select set_lesson_live_link(:'l_later', 'default');
select tests.assert(join_lesson(:'l_later') = 'https://meet.google.com/abc-defg-hij', 'follows the group again');
:as_super
update lessons set status = 'cancelled' where id = :'l_later';
:as_mentor
select tests.expect_fail(format($$select set_lesson_live_link(%L, 'classroom')$$, :'l_later'), 'cancelled');
:as_student
select tests.expect_fail(format('select join_lesson(%L)', :'l_later'), 'cancelled');
:as_super
update enrollments set status = 'dropped' where student_id = :'st2' and group_id = :'g1';
:as_student2
select tests.expect_fail(format('select join_lesson(%L)', :'l_soon'), 'forbidden');
select tests.expect_count($$select * from my_live_lessons() where group_name = 'AI group'$$, 0);
:as_admin
select set_group_live_link(:'g1', '');
:as_student
select tests.expect_fail(format('select join_lesson(%L)', :'l_soon'), 'in the classroom');
:as_super
SQL

# 85f. Rollback restores 0084 and re-applies.
R=${DB}_rb85
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $R" -c "drop database if exists ${R}_ref" -c "create database $R" >/dev/null
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f tests/00_supabase_stub.sql >/dev/null 2>&1
for f in migrations/*.sql; do
  n=$(basename "$f"); [ "$((10#${n%%_*}))" -ge 85 ] && continue
  psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f "$f" >/dev/null 2>&1
done
psql -q -d postgres -c "create database ${R}_ref template $R" >/dev/null
M=0085_live_classes
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>"$OUT/up" || { cat "$OUT/up"; fail "0085 does not apply"; }
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f rollback/$M.down.sql >/dev/null 2>"$OUT/down" || { cat "$OUT/down"; fail "the rollback does not run"; }
dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d'; }
if ! diff <(dump "${R}_ref") <(dump "$R") > "$OUT/schema.diff"; then head -40 "$OUT/schema.diff"; fail "rollback does not restore the 0084 schema"; fi
psql -q -1 -v ON_ERROR_STOP=1 -d "$R" -f migrations/$M.sql >/dev/null 2>&1 || fail "re-applying 0085 after the rollback"
psql -q -d postgres -c "drop database $R" -c "drop database ${R}_ref" >/dev/null
echo "85f. rollback restores the 0084 schema exactly; re-apply works"
