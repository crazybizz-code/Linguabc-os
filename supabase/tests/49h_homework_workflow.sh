#!/usr/bin/env bash
# 0099: homework for chosen students, new deadlines, withdrawing, returning work
# for correction, drafts, editing and archiving; and the rollback.
# Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0099_homework_workflow.sql; R=rollback/0099_homework_workflow.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
# migrations after this one go back first, as they would for real, and forward again at the end
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0099 behaviour"
\set QUIET on
\o /dev/null
\set as_acad   'reset role; select tests.login(''81''); set role authenticated;'
\set as_mentor 'reset role; select tests.login(''82''); set role authenticated;'
\set as_other  'reset role; select tests.login(''83''); set role authenticated;'
\set as_ali    'reset role; select tests.login(''84''); set role authenticated;'
\set as_bek    'reset role; select tests.login(''85''); set role authenticated;'
\set as_parent 'reset role; select tests.login(''86''); set role authenticated;'
\set as_admin  'reset role; select tests.login(''87''); set role authenticated;'
\set as_super  'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@hd.uz' from generate_series(81, 87) u;
insert into centers (name, slug) values ('Daily', 'daily') returning id as c \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000081', 'academic_manager', 'active', 'Acad') returning id as mac \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000082', 'mentor', 'active', 'Mentor') returning id as mm \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000083', 'mentor', 'active', 'Other') returning id as mo \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000084', 'student', 'active', 'Ali') returning id as ma \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000085', 'student', 'active', 'Bek') returning id as mb \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000086', 'parent', 'active', 'Parent') returning id as mp \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000087', 'admin', 'active', 'Admin');
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code) values (:'c', 'Any', 'ANY') returning id as co \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) values (:'c', :'b', :'co', :'mm', 'G', 10) returning id as g \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) values (:'c', :'b', :'co', :'mo', 'Other', 10) returning id as g2 \gset
insert into students (center_id, full_name, membership_id, status) values (:'c', 'Ali', :'ma', 'active') returning id as ali \gset
insert into students (center_id, full_name, membership_id, status) values (:'c', 'Bek', :'mb', 'active') returning id as bek \gset
insert into students (center_id, full_name, status) values (:'c', 'Lola', 'active') returning id as lola \gset
insert into guardians (center_id, student_id, membership_id, full_name) values (:'c', :'bek', :'mp', 'Parent');
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) select :'c', x, :'g', 100000, 'active', tests.today() - 60 from unnest(array[:'ali', :'bek']::uuid[]) x;
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) values (:'c', :'lola', :'g2', 100000, 'active', tests.today() - 60);
\set mc '[{"id":"q1","type":"mc","prompt":"1","options":["a","b"]},{"id":"q2","type":"gap","prompt":"2 ____","max_words":2}]'
\set key '{"q1":{"answer":0},"q2":{"accepted":["two"]}}'
:as_acad
select create_custom_assignment(:'c', 'Objective', 'reading', 'B1', 'upload', null, :'mc', :'key') as a1 \gset
select create_custom_assignment(:'c', 'Essay', 'writing', 'B1', 'upload', null, '[{"id":"w1","type":"open","prompt":"Write"}]', '{}', p_course => 'general') as aw \gset
select approve_assignment(x::uuid) from unnest(array[:'a1', :'aw']) x;

\echo '99a. a group, one student, chosen students'
:as_mentor
select tests.expect_fail(format('select set_homework(%L, %L, now() + interval ''1 day'', null, %L)', :'a1', :'g', array[]::uuid[]), 'at least one');
select tests.expect_fail(format('select set_homework(%L, %L, now() + interval ''1 day'', null, %L)', :'a1', :'g', array[:'ali', :'lola']::uuid[]), 'not in this group');
select tests.expect_fail(format('select set_homework(%L, %L, now() + interval ''1 day'')', :'a1', :'g2'), 'forbidden');
select set_homework(:'a1', :'g', now() + interval '1 day', 'Only you', array[:'bek']::uuid[]) as h1 \gset
select assign_assignment(:'a1', :'g', now() + interval '2 days', 'All') as h2 \gset
:as_super
select tests.assert((select array_agg(student_id) from submissions where homework_id = :'h1') = array[:'bek']::uuid[], 'one student has it');
select tests.assert((select count(*) from notifications where data->>'homework_id' = :'h1') = 1 and (select recipient_id from notifications where data->>'homework_id' = :'h1') = :'mb', 'and only that student is told');
select tests.assert((select count(*) from notifications where data->>'homework_id' = :'h2') = 2, 'the group is told about work for the group');
:as_ali
select tests.expect_count(format('select * from homework where id = %L', :'h1'), 0);
select tests.expect_count(format('select * from homework where id = %L', :'h2'), 1);
select tests.expect_fail(format('select save_submission(%L, ''{"q1":0}'')', :'h1'), 'forbidden');
:as_bek
select tests.expect_count('select * from homework', 2);
:as_parent
select tests.expect_count('select * from homework', 2);
:as_other
select tests.expect_count('select * from homework', 0);
select tests.expect_fail(format('select withdraw_homework(%L)', :'h1'), 'forbidden');
select tests.expect_fail(format('select change_homework(%L, now() + interval ''3 days'')', :'h1'), 'forbidden');
-- who was not asked has not missed it
:as_super
update homework set due_at = now() - interval '1 hour' where id = :'h1';
select tests.assert(not app.homework_expected(:'h1', :'ali') and app.homework_expected(:'h1', :'bek'), 'expected of Bek alone');
select tests.assert((select coalesce(sum(hw_due) filter (where student_id = :'ali'), 0) = 0 from app.risk_rows(:'c', tests.today() + 1, true)), 'no risk signal for Ali');
:as_acad
select mentor_kpis(:'c', tests.today() - 1, tests.today() + 1) as k \gset
select tests.assert(:'k'::jsonb::text like '%"homework_expected": 1,%', 'the mentor is measured on one student, not two: ' || :'k');
:as_super
update homework set due_at = now() + interval '1 day' where id = :'h1';

\echo '99b. a new deadline and note'
:as_mentor
select tests.expect_fail(format('select change_homework(%L, now() - interval ''1 day'')', :'h2'), 'future');
select change_homework(:'h2', now() + interval '5 days', 'More time');
select tests.assert((select note = 'More time' and due_at > now() + interval '4 days' from homework where id = :'h2'), 'changed');
:as_ali
select save_submission(:'h2', '{"q1":0,"q2":"two"}', true);
:as_mentor
select change_homework(:'h2', now() + interval '6 days', 'More time');
:as_super
select tests.assert((select count(*) from notifications where data->>'homework_id' = :'h2' and data->>'kind' = 'homework_moved') = 3, 'both, then only who has not handed it in');
select tests.assert((select count(*) from audit_log where table_name = 'homework' and row_id::text = :'h2') >= 2, 'both changes are in the audit log');

\echo '99c. correction: the attempt is kept, the next one is new'
:as_mentor
select tests.expect_fail(format('select return_submission((select id from submissions where homework_id = %L and student_id = %L), ''  '')', :'h2', :'ali'), 'what to correct');
select tests.expect_fail(format('select return_submission((select id from submissions where homework_id = %L and student_id = %L), ''x'')', :'h2', :'bek'), 'already with the student');
select id as sa from submissions where homework_id = :'h2' and student_id = :'ali' \gset
select review_submission(:'sa', 80, 'Good');
:as_other
select tests.expect_fail(format('select return_submission(%L, ''x'')', :'sa'), 'forbidden');
:as_ali
select tests.expect_fail(format('select return_submission(%L, ''x'')', :'sa'), 'forbidden');
select tests.expect_fail(format('select save_submission(%L, ''{"q1":1}'', true)', :'h2'), 'already submitted');
:as_mentor
select return_submission(:'sa', 'Check question 1');
select tests.assert((select status = 'in_progress' and attempt = 2 and score is null and feedback is null and submitted_at is null and first_submitted_at is not null and answers->>'q2' = 'two' from submissions where id = :'sa'), 'open again, with the answers in it');
select tests.assert((select attempt = 1 and score = 80 and feedback = 'Good' and answers = '{"q1":0,"q2":"two"}' and marks->'q1'->>'earned' = '1' and return_note = 'Check question 1' and reviewed_by = :'mm' and returned_by = :'mm' from submission_attempts where submission_id = :'sa'), 'the first attempt, as it was');
select tests.expect_fail(format('update submission_attempts set score = 100 where submission_id = %L', :'sa'), 'permission denied');
:as_other
select tests.expect_count('select * from submission_attempts', 0);
:as_bek
select tests.expect_count('select * from submission_attempts', 0);
:as_ali
select tests.expect_count('select * from submission_attempts', 1);
select tests.assert(my_homework_result(:'h2') is null, 'no result while it is out for correction');
select tests.expect_fail(format('select save_submission(%L, ''{"q2":"two","q1":0}'', true)', :'h2'), 'Nothing is corrected');
select save_submission(:'h2', '{"q1":0,"q2":"two"}');   -- keeping it as it is, without handing in, is fine
:as_super
update homework set due_at = now() - interval '1 minute' where id = :'h2';
update submissions set first_submitted_at = now() - interval '1 hour' where id = :'sa';
select tests.assert((select hw_completed = 1 from student_overview where id = :'ali'), 'work out for correction was done, not missed');
:as_ali
select save_submission(:'h2', '{"q1":1,"q2":"two"}', true);
select tests.assert((my_homework_result(:'h2')->>'score')::numeric = 50, 'the new answers get their own score');
:as_super
select tests.assert((select score = 80 from submission_attempts where submission_id = :'sa'), 'the first score is untouched');
select tests.assert((select count(*) from notifications where recipient_id = :'ma' and data->>'kind' = 'homework_returned') = 1, 'the student was told');

\echo '99d. correction and the AI: nothing about the old answers can be released'
update centers set assessment_enabled = true where id = :'c';
:as_mentor
select set_homework(:'aw', :'g', now() + interval '2 days', null, array[:'ali']::uuid[]) as hw \gset
:as_ali
select save_submission(:'hw', '{"w1":"My first text about my town."}', true);
:as_super
select id as sw from submissions where homework_id = :'hw' \gset
select tests.assert((select count(*) from assessment_jobs where submission_id = :'sw') = 1, 'one AI check');
insert into submission_assessments (center_id, submission_id, version, source, final_score, answers_hash) values (:'c', :'sw', 1, 'ai', 70, 'x') returning id as v1 \gset
:as_mentor
select return_submission(:'sw', 'Add an ending');
:as_super
select tests.assert((select status = 'cancelled' and last_error = 'returned' from assessment_jobs where submission_id = :'sw'), 'the check of the old text stops');
:as_ali
select save_submission(:'hw', '{"w1":"My second text about my town. The end."}', true);
:as_super
select tests.assert((select count(*) from assessment_jobs where submission_id = :'sw' and status = 'pending') = 1, 'the new text is checked once');
:as_mentor
select tests.expect_fail(format('select release_assessment(%L, %L)', :'sw', :'v1'), 'changed by someone else');
select tests.assert((select reviewed_via is null and status = 'submitted' from submissions where id = :'sw'), 'nothing was released');
select review_submission(:'sw', 75, 'Better');
select tests.assert((select status = 'reviewed' and score = 75 from submissions where id = :'sw'), 'the mentor marks the new text');

\echo '99e. withdrawing: work handed in stays, the rest is gone'
:as_mentor
select set_homework(:'a1', :'g', now() + interval '2 days') as hx \gset
:as_ali
select save_submission(:'hx', '{"q1":0,"q2":"two"}', true);
:as_mentor
select withdraw_homework(:'hx', 'Wrong file');
select withdraw_homework(:'hx', 'Twice changes nothing');
select tests.assert((select withdrawn_reason = 'Wrong file' and withdrawn_by = :'mm' from homework where id = :'hx'), 'who and why');
select tests.expect_count(format('select * from submissions where homework_id = %L', :'hx'), 1);
select tests.expect_fail(format('select change_homework(%L, now() + interval ''3 days'')', :'hx'), 'withdrawn');
select tests.expect_fail(format('select return_submission((select id from submissions where homework_id = %L), ''x'')', :'hx'), 'withdrawn');
:as_ali
select tests.assert((my_homework_result(:'hx')->>'score')::numeric = 100, 'the result stays');
:as_bek
select tests.expect_count(format('select * from homework where id = %L', :'hx'), 0);
select tests.expect_fail(format('select save_submission(%L, ''{"q1":0}'')', :'hx'), 'withdrawn');
:as_super
select tests.assert(app.homework_expected(:'hx', :'ali') and not app.homework_expected(:'hx', :'bek'), 'counts for who did it');
select tests.assert((select count(*) from notifications where data->>'kind' = 'homework_withdrawn') = 1, 'only who still had it to do is told');

\echo '99f. editing, copies, archiving'
:as_mentor
select create_custom_assignment(:'c', 'Mine', 'reading', 'A2', 'upload', null, :'mc', :'key') as am \gset
select update_custom_assignment(:'am', 'Mine 2', 'reading', 'B1', 'Text', :'mc', '{"q1":{"answer":1},"q2":{"accepted":["two"]}}', p_revision => 1);
select tests.assert((select title = 'Mine 2' and level = 'B1' and revision = 2 and status = 'pending_approval' and content->>'passage' = 'Text' from assignments where id = :'am'), 'changed in place');
select tests.assert((select answers->'q1'->>'answer' = '1' from assignment_keys where assignment_id = :'am'), 'and its key');
select tests.expect_fail(format('select update_custom_assignment(%L, ''X'', ''reading'', ''B1'', null, %L, %L, p_revision => 1)', :'am', :'mc', :'key'), 'Someone else');
select tests.expect_fail(format('select update_custom_assignment(%L, ''Not mine'', ''reading'', ''B1'', null, %L, %L)', :'a1', :'mc', :'key'), 'forbidden');
:as_other
select tests.expect_fail(format('select update_custom_assignment(%L, ''Not mine'', ''reading'', ''B1'', null, %L, %L)', :'am', :'mc', :'key'), 'forbidden');
:as_admin
select tests.expect_fail(format('select update_custom_assignment(%L, ''Not mine'', ''reading'', ''B1'', null, %L, %L)', :'am', :'mc', :'key'), 'forbidden');
:as_acad
select approve_assignment(:'am');
:as_mentor
select set_homework(:'am', :'g', now() + interval '2 days') as he \gset
select tests.expect_fail(format('select update_custom_assignment(%L, ''Mine 3'', ''reading'', ''B1'', null, %L, %L)', :'am', :'mc', :'key'), 'already set as homework');
:as_acad
select update_custom_assignment(:'am', 'Fixed', 'reading', 'B1', null, :'mc', :'key');
select tests.assert((select status = 'approved' and revision = 3 from assignments where id = :'am'), 'a manager may still correct it, and it stays approved');
select tests.expect_count('select * from assignments where title in (''Mine'', ''Mine 2'')', 0);
:as_bek
select tests.expect_fail(format('select save_submission(%L, ''{"q1":0}'', false, 2)', :'he'), 'questions were changed');
select save_submission(:'he', '{"q1":0}', false, 3);
:as_acad
select tests.expect_fail(format('select update_custom_assignment(%L, ''Late'', ''reading'', ''B1'', null, %L, %L)', :'am', :'mc', :'key'), 'already started');
select archive_assignment(:'am');
select tests.expect_fail(format('select set_homework(%L, %L, now() + interval ''1 day'')', :'am', :'g'), 'approved first');
select tests.expect_fail(format('select update_custom_assignment(%L, ''Late'', ''reading'', ''B1'', null, %L, %L)', :'am', :'mc', :'key'), 'archived');
:as_bek
select save_submission(:'he', '{"q1":0,"q2":"two"}', true, 3);
:as_acad
select archive_assignment(:'am', false);
select tests.assert((select status = 'approved' from assignments where id = :'am'), 'back, and approved as before');

\echo '99g. drafts are their author''s alone'
:as_mentor
select save_assignment_draft(:'c', null, 'upload', '{"title":"Half","questions":[]}') as d \gset
select save_assignment_draft(:'c', :'d', 'upload', '{"title":"More","questions":[]}');
select tests.assert((select title = 'More' from assignment_drafts), 'one draft, changed');
select tests.expect_fail(format('select save_assignment_draft(%L, null, ''upload'', ''[]'')', :'c'), 'too long|draft');
:as_acad
select tests.expect_count('select * from assignment_drafts', 0);
select tests.expect_fail(format('select save_assignment_draft(%L, %L, ''upload'', ''{}'')', :'c', :'d'), 'does not exist');
select delete_assignment_draft(:'d');
:as_ali
select tests.expect_count('select * from assignment_drafts', 0);
select tests.expect_fail(format('select save_assignment_draft(%L, null, ''upload'', ''{}'')', :'c'), 'forbidden');
:as_mentor
select tests.expect_count('select * from assignment_drafts', 1);
select delete_assignment_draft(:'d');
select tests.expect_count('select * from assignment_drafts', 0);

\echo '99h. nobody signed out, and no table open to them'
:as_super
select tests.assert(not has_function_privilege('anon', f, 'execute'), f) from unnest(array['public.set_homework(uuid,uuid,timestamptz,text,uuid[])', 'public.return_submission(uuid,text)', 'public.withdraw_homework(uuid,text)',
  'public.change_homework(uuid,timestamptz,text)', 'public.save_submission(uuid,jsonb,boolean,integer)', 'public.archive_assignment(uuid,boolean)', 'public.delete_assignment_draft(uuid)']) f;

\echo '99k. recordings: the returned one stays as it was, the new one is new, and both end after the retention period'
:as_super
update centers set assessment_enabled = false where id = :'c';
:as_acad
select create_custom_assignment(:'c', 'Talk', 'speaking', 'B1', 'upload', null, '[{"id":"s1","type":"speak","prompt":"Talk","max_seconds":60}]', '{}') as at \gset
select approve_assignment(:'at');
:as_mentor
reset role; update ai_limit_defaults set audio_retention_days = 30 where id;
:as_mentor
select set_homework(:'at', :'g', now() + interval '2 days') as ht \gset
select :'c' || '/' || :'ht' || '/' || :'ali' || '/s1-aaaa111111.webm' as p1, :'c' || '/' || :'ht' || '/' || :'ali' || '/s1-bbbb222222.webm' as p2 \gset
:as_ali
insert into storage.objects (bucket_id, name) values ('speaking-answers', :'p1');
select save_submission(:'ht', jsonb_build_object('s1', :'p1'), true);
:as_mentor
select id as st from submissions where homework_id = :'ht' and student_id = :'ali' \gset
select review_submission(:'st', 60, 'Speak more');
select return_submission(:'st', 'Speak for a minute');
:as_ali
delete from storage.objects where name = :'p1';
insert into storage.objects (bucket_id, name) values ('speaking-answers', :'p2');
select save_submission(:'ht', jsonb_build_object('s1', :'p2'), true);
:as_super
select tests.assert((select count(*) from storage.objects where name in (:'p1', :'p2')) = 2, 'the returned recording cannot be deleted by the student');
select tests.assert(not exists (select 1 from speaking_audio_due(200) where submission_id = :'st'), 'nothing is due');
update submission_attempts set returned_at = now() - interval '400 days' where submission_id = :'st';
select tests.assert((select paths = array[:'p1'] from speaking_audio_due(200) where submission_id = :'st'), 'the old recording is due');
select speaking_audio_purged(:'st', array[:'p1']);
select tests.assert(not exists (select 1 from speaking_audio_due(200) where submission_id = :'st'), 'nothing is due');
select tests.assert((select audio_purged_at is not null from submission_attempts where submission_id = :'st') and not exists (select 1 from speaking_audio_purges where submission_id = :'st'), 'the new recording has its own time');
:as_mentor
select review_submission(:'st', 90, 'Good');
:as_super
update submissions set reviewed_at = now() - interval '400 days' where id = :'st';
select tests.assert((select paths = array[:'p2'] from speaking_audio_due(200) where submission_id = :'st'), 'and then it is due');
update centers set assessment_enabled = true where id = :'c';
SQL

echo '99i. ten at once: one return, one new check, no lost answers'
sub=$(q -c "select s.id from submissions s join homework h on h.id = s.homework_id join centers c on c.id = s.center_id where c.slug = 'daily' and s.status = 'reviewed' and h.withdrawn_at is null order by s.id limit 1")
before=$(q -c "select count(*) from submission_attempts where submission_id = '$sub'")
for i in 1 2 3 4 5 6 7 8 9 10; do q -c "select tests.login('82')" -c "set role authenticated" -c "select return_submission('$sub', 'again')" >/dev/null 2>&1 & done; wait
[ "$(q -c "select count(*) from submission_attempts where submission_id = '$sub'")" = "$((before + 1))" ] || fail "returned more than once"

echo '99j. the way back: stops while it would show work to the wrong students, then loses nothing else'
if q -1 -f $R >/dev/null 2>&1; then fail "the rollback did not stop"; fi
q -c "delete from homework where audience <> 'group' or withdrawn_at is not null" >/dev/null
back_later
rows() { q -c "select (select count(*) from assignments), (select count(*) from homework), (select count(*) from submissions), (select sum(score) from submissions), (select md5(string_agg(answers::text, '' order by id)) from submissions)"; }
was=$(rows); q -1 -f $R >/dev/null 2>&1 || fail "the rollback does not run"; [ "$(rows)" = "$was" ] || fail "the rollback changed rows"
q -1 -f $M >/dev/null || fail "forward again"; [ "$(rows)" = "$was" ] || fail "0099 changed rows"
forward_later
B=${DB}_base; dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $B" -c "create database $B" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do [[ "$f" > "$M" || "$f" = "$M" ]] || [[ "${PROD_SHAPE:-0}" = 1 && "$f" =~ /00(29|30)_ ]] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$B" -f "$OUT/base.sql" >/dev/null 2>"$OUT/log" || { tail -5 "$OUT/log"; fail "the migrations before do not apply"; }
dump "$B" > "$OUT/before"
for f in "$M" "$R"; do psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$f" >/dev/null; done
diff "$OUT/before" <(dump "$B") > "$OUT/log" || { head -30 "$OUT/log"; fail "the way back leaves another schema"; }
psql -q -d postgres -c "drop database $B" >/dev/null
echo "99a-99k. homework day to day: chosen students, deadlines, withdrawing, correction with its history, editing, drafts, the way back"
