#!/usr/bin/env bash
# 0108: right answers reach a student when the homework is closed AND the teacher shows them; model answers are a second decision.
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0108_answer_release.sql; R=rollback/0108_answer_release.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0108 behaviour"
\set QUIET on
\o /dev/null
\set as_owner  'reset role; select tests.login(''51''); set role authenticated;'
\set as_mentor 'reset role; select tests.login(''52''); set role authenticated;'
\set as_other  'reset role; select tests.login(''53''); set role authenticated;'
\set as_ali    'reset role; select tests.login(''54''); set role authenticated;'
\set as_bek    'reset role; select tests.login(''55''); set role authenticated;'
\set as_parent 'reset role; select tests.login(''56''); set role authenticated;'
\set as_acad   'reset role; select tests.login(''57''); set role authenticated;'
\set as_super  'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@ar.uz' from generate_series(51, 57) u;
insert into centers (name, slug) values ('Answers', 'answers-ar') returning id as c \gset
create temp table m as with x as (insert into memberships (center_id, user_id, role, status, full_name)
  select :'c', ('00000000-0000-0000-0000-0000000000' || u)::uuid, r::member_role, 'active', r || u from (values (51, 'owner'), (52, 'mentor'), (53, 'mentor'), (54, 'student'), (55, 'student'), (56, 'parent'), (57, 'academic_manager')) v(u, r) returning id, full_name) select * from x;
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code) values (:'c', 'E', 'E') returning id as co \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) select :'c', :'b', :'co', id, 'G1', 10 from m where full_name = 'mentor52' returning id as g \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) select :'c', :'b', :'co', id, 'G2', 10 from m where full_name = 'mentor52' returning id as g2 \gset
insert into students (center_id, full_name, membership_id, status) select :'c', 'Ali', id, 'active' from m where full_name = 'student54' returning id as ali \gset
insert into students (center_id, full_name, membership_id, status) select :'c', 'Bek', id, 'active' from m where full_name = 'student55' returning id as bek \gset
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) select :'c', x, :'g', 100000, 'active', current_date - 60 from unnest(array[:'ali', :'bek']::uuid[]) x;
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) values (:'c', :'bek', :'g2', 100000, 'active', current_date - 60);
:as_acad
select create_custom_assignment(:'c', 'Quiz', 'grammar', 'B1', 'upload', null, '[{"id":"q1","type":"mc","prompt":"P","options":["a","b"]},{"id":"q2","type":"gap","prompt":"P ___"},{"id":"q3","type":"open","prompt":"Write."}]',
  '{"q1":{"answer":1,"explanation":"SECRET-WHY"},"q2":{"accepted":["SECRET-WORD"]},"q3":{"explanation":"SECRET-MODEL"}}', p_course => 'general') as a \gset
select set_homework(:'a', :'g', now() + interval '1 day') as h \gset
select set_homework(:'a', :'g2', now() + interval '2 days') as h2 \gset
:as_super
create function tests.hidden(h uuid) returns boolean language sql as $$ select r::text !~ 'SECRET' and r->'key' = 'null' and r->'marks' = 'null' and r->>'answers_hidden' = 'true' and not r ? 'models' and not r ? 'transcript' from (select my_homework_result(h) r) x $$;

\echo '108a. handing in: the score or "waiting", nothing else; nobody can show answers of work that is still open'
:as_ali
select save_submission(:'h', '{"q1":1,"q2":"x","q3":"My text"}', true);
select tests.assert(tests.hidden(:'h') and my_homework_result(:'h')->>'status' = 'submitted' and my_homework_result(:'h')->'answers'->>'q3' = 'My text', 'own answers, no key, nothing right or wrong');
select tests.expect_count('select * from assignment_keys', 0);
select tests.expect_fail(format('select release_homework_answers(%L, ''answers'')', :'h'), 'forbidden');
select tests.expect_fail(format('select homework_answer_state(%L)', :'h'), 'forbidden');
select tests.expect_fail('select app.homework_closed(gen_random_uuid())', 'permission denied');
update homework set answers_released_at = now(), due_at = now() - interval '1 day' where id = :'h';
select tests.assert(tests.hidden(:'h') and (select due_at > now() from homework where id = :'h'), 'a student cannot change the homework itself');
:as_other  select tests.expect_fail(format('select release_homework_answers(%L, ''answers'')', :'h'), 'forbidden');
:as_owner  select tests.expect_fail(format('select release_homework_answers(%L, ''answers'')', :'h'), 'forbidden');
           select tests.assert((homework_answer_state(:'h')->>'waiting')::int = 1, 'the owner may look');
:as_parent select tests.expect_fail(format('select release_homework_answers(%L, ''answers'')', :'h'), 'forbidden');
:as_mentor select tests.expect_fail(format('select release_homework_answers(%L, ''answers'')', :'h'), 'after the deadline, or when everyone');
           select tests.expect_fail(format('select release_homework_answers(%L, ''everything'')', :'h'), 'Choose what');
           select tests.assert((select r - '{answers_at,models_at}'::text[] = '{"closed":false,"waiting":1,"answers":true,"by_rule":false,"models":false,"elsewhere":1}' from homework_answer_state(:'h') r), 'open, one to go, and open in another group');

\echo '108b. everyone has handed in: closed, but shown only when the teacher says so'
:as_bek    select save_submission(:'h', '{"q1":0,"q2":"secret-word","q3":"Mine"}', true); select tests.assert(tests.hidden(:'h'), 'the last one sees nothing by themselves');
:as_mentor select tests.assert((homework_answer_state(:'h')->>'closed')::boolean, 'closed');
           select release_homework_answers(:'h', 'answers'); select release_homework_answers(:'h', 'answers');
:as_super  select tests.assert((select count(*) = 1 from audit_log where row_id = :'h' and table_name = 'homework' and lower(action) = 'update'), 'once in the audit log'); select tests.assert((select answers_released_by = (select id from m where full_name = 'mentor52') from homework where id = :'h'), 'and who');
:as_ali    select tests.assert((select r->'key'->'q1'->>'explanation' = 'SECRET-WHY' and r->'marks'->'q1'->>'earned' = '1' and r->'marks'->'q2'->>'earned' = '0' and not r ? 'answers_hidden' from my_homework_result(:'h') r), 'now everything');
:as_mentor select release_homework_answers(:'h', 'answers', false);
:as_ali    select tests.assert(tests.hidden(:'h'), 'and hidden again');

\echo '108c. a later deadline or a returned homework closes the answers by itself'
:as_mentor select release_homework_answers(:'h', 'answers');
:as_super  select id as sb from submissions where homework_id = :'h' and student_id = :'bek' \gset
:as_mentor select return_submission(:'sb', 'Again, please.');
:as_ali    select tests.assert(tests.hidden(:'h'), 'one is correcting before the deadline: hidden for everyone');
:as_bek    select tests.assert(my_homework_result(:'h') is null, 'and nothing for who corrects');
:as_super  update homework set due_at = now() - interval '1 minute' where id = :'h';
:as_ali    select tests.assert(not my_homework_result(:'h') ? 'answers_hidden', 'after the deadline they are there');
:as_bek    select tests.assert(my_homework_result(:'h') is null, 'who has not handed in never sees them');
:as_mentor select change_homework(:'h', now() + interval '3 hours');
:as_ali    select tests.assert(tests.hidden(:'h'), 'a new deadline hides them');

\echo '108d. a test that is still running keeps its homework open after the deadline'
:as_acad   select create_custom_assignment(:'c', 'Essay', 'writing', 'B2', 'upload', null, '[{"id":"q1","type":"open","prompt":"Essay","task":"writing_t2"}]', '{}', p_exam => 'writing', p_course => 'ielts_academic') as w \gset
           select set_homework(:'w', :'g', now() + interval '1 day') as hw \gset
:as_ali    select start_exam(:'hw') is not null;
:as_super  update homework set due_at = now() - interval '1 minute' where id = :'hw'; select tests.assert(not app.homework_closed(:'hw'), 'Ali is still writing');
           update submissions set deadline_at = now() - interval '1 second' where homework_id = :'hw' and student_id = :'ali'; select tests.assert(app.homework_closed(:'hw'), 'time is over');

\echo '108e. model answers: a second decision; notes for teachers never; writing without a key hides nothing'
:as_mentor select tests.expect_fail(format('select release_homework_answers(%L, ''models'')', :'hw'), 'no model answers');
:as_super  update assignment_keys set staff_notes = '{"teacher":"TEACHER-NOTE","models":{"q1":"MODEL-ESSAY"}}' where assignment_id = :'w';
           update submissions set status = 'submitted', submitted_at = now(), answers = '{"q1":"Mine"}' where homework_id = :'hw' and student_id = :'ali';
:as_mentor select release_homework_answers(:'hw', 'answers');
:as_ali    select tests.assert((select r::text !~ 'MODEL|TEACHER' and not r ? 'answers_hidden' from my_homework_result(:'hw') r), 'answers shown, the model answer not'); select tests.expect_count('select staff_notes from assignment_keys', 0);
:as_other  select tests.expect_count('select staff_notes from assignment_keys', 0);
:as_mentor select tests.expect_count(format('select staff_notes from assignment_keys where assignment_id = %L and staff_notes::text ~ ''MODEL''', :'w'), 1);
           select release_homework_answers(:'hw', 'models');
:as_ali    select tests.assert((select r->'models' = '{"q1":"MODEL-ESSAY"}' and r::text !~ 'TEACHER' from my_homework_result(:'hw') r), 'the model answer, no note');
:as_bek    select tests.assert(my_homework_result(:'hw') is null, 'not for who did not hand in');
:as_mentor select release_homework_answers(:'hw', 'models', false);
:as_ali    select tests.assert(not my_homework_result(:'hw') ? 'models', 'taken back');
:as_super  update homework set answers_released_at = null, answers_released_by = null where id = :'hw';
:as_ali    select tests.assert(not my_homework_result(:'hw') ? 'answers_hidden', 'an essay without a key: nothing is being hidden');
SQL

# ---- the way back, and forward again: what was closed stays shown, what is open waits
sig() { q -c "select md5(string_agg(md5(pg_get_functiondef(p.oid) || coalesce(p.proacl::text, '')), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('app'::regnamespace, 'public'::regnamespace) and p.prokind = 'f'"; }
S1=$(sig); q -c "update library_items set updated_at = updated_at" >/dev/null; back_later
q -1 -f "$R" >"$OUT/log" 2>&1 && fail "went back over model answers"; grep -q "Export assignment_keys.staff_notes" "$OUT/log" || fail "another reason: $(cat "$OUT/log")"
q -c "update assignment_keys set staff_notes = '{}'" >/dev/null; q -1 -f "$R" >/dev/null || fail "the way back"
[ "$(q -c "select pg_get_functiondef(p.oid) ~ '''key'', v_k, ''marks'', app.mark_map' from pg_proc p where proname = 'my_homework_result'")" = t ] || fail "not rolled back"
n=$(q -c "select count(*) from audit_log")
q -1 -f "$M" >/dev/null || fail "forward again"; [ "$n" = "$(q -c "select count(*) from audit_log")" ] || fail "a thousand lines in the audit log"
[ "$(q -c "select bool_and((answers_released_at is not null) = app.homework_closed(id)) and count(*) filter (where answers_released_at is not null) > 0 and count(*) filter (where answers_released_at is null) > 0 from homework")" = t ] || fail "closed homework counts as shown, open homework does not"
forward_later; [ "$S1" = "$(sig)" ] || fail "not the same after back and forward"
echo "PASS 0108 answers when the teacher shows them"
