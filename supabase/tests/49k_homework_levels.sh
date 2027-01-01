#!/usr/bin/env bash
# 0102: General English by the level, A1 to C2: whole sentences, mixed homework, marks for
# the level by hand and by the AI's level release; and the rollback. Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0102_homework_levels.sql; R=rollback/0102_homework_levels.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
# migrations after this one go back first, as they would for real, and forward again at the end
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0102 behaviour"
\set QUIET on
\o /dev/null
\set as_acad   'reset role; select tests.login(''71''); set role authenticated;'
\set as_mentor 'reset role; select tests.login(''72''); set role authenticated;'
\set as_other  'reset role; select tests.login(''73''); set role authenticated;'
\set as_ali    'reset role; select tests.login(''74''); set role authenticated;'
\set as_bek    'reset role; select tests.login(''75''); set role authenticated;'
\set as_parent 'reset role; select tests.login(''76''); set role authenticated;'
\set as_admin  'reset role; select tests.login(''77''); set role authenticated;'
\set as_super  'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@hl.uz' from generate_series(71, 77) u;
insert into centers (name, slug) values ('Levels', 'levels-hw') returning id as c \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000071', 'academic_manager', 'active', 'Acad') returning id as mac \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000072', 'mentor', 'active', 'Mentor') returning id as mm \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000073', 'mentor', 'active', 'Other') returning id as mo \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000074', 'student', 'active', 'Ali') returning id as ma \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000075', 'student', 'active', 'Bek') returning id as mb \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000076', 'parent', 'active', 'Parent') returning id as mp \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000077', 'admin', 'active', 'Admin');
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
insert into centers (name, slug) values ('Elsewhere', 'elsewhere-hl') returning id as c2 \gset
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000078', 'u78@hl.uz');
insert into memberships (center_id, user_id, role, status, full_name) values (:'c2', '00000000-0000-0000-0000-000000000078', 'mentor', 'active', 'Stranger') returning id as ms \gset
\set as_stranger 'reset role; select tests.login(''78''); set role authenticated;'
create function tests.lv(p_type text, a numeric, b numeric, c numeric, d numeric, p_feedback text default null) returns jsonb language sql as $$
  select jsonb_build_object('criteria', (select jsonb_agg(jsonb_build_object('name', n, 'mark', m, 'comment', 'About ' || n)) from unnest(case p_type when 'open' then array['Task completion', 'Organisation', 'Vocabulary', 'Grammar and spelling']
    else array['Task completion', 'Fluency', 'Vocabulary and grammar', 'Pronunciation'] end, array[a, b, c, d]) x(n, m)), 'feedback', p_feedback); $$;
grant execute on function tests.lv(text, numeric, numeric, numeric, numeric, text) to public;

\echo '102a. whole sentences: what counts as the same, what does not, and what an author may save'
select tests.assert((select bool_and(app.grade_one('{"id":"q","type":"sentence"}', jsonb_build_object('accepted', jsonb_build_array(k)), to_jsonb(a)) = want) from (values
  ('She doesn''t like tea.', 'she does not like tea', 1), ('She doesn''t like tea.', E'  She doesn’t   like tea!', 1), ('She does not like tea.', 'She don''t like tea.', 0), ('I''m tired.', 'I am tired', 1),
  ('They will not come.', 'They won''t come.', 1), ('We can''t swim.', 'We cannot swim.', 1), ('You''re late, I''ve waited.', 'You are late, I have waited', 1), ('She''s gone.', 'She is gone.', 0),
  ('If I had known, I would have come.', 'If I had known I would have come', 1), ('He went home.', 'He goes home.', 0), ('He went home.', '', 0), ('Is he here?', 'He is here', 0)) x(k, a, want)), 'sentences');
select tests.assert(app.grade_one('{"id":"q","type":"sentence"}', '{"accepted":["A cat sat.","The cat sat."]}', '"the cat sat"') = 1 and app.grade_one('{"id":"q","type":"sentence"}', '{"accepted":["A cat sat."]}', '{"x":1}') = 0
  and app.grade_one('{"id":"q","type":"sentence"}', null, '"x"') = 0, 'any of them; never without a key');
:as_acad
select tests.expect_fail(format('select create_custom_assignment(%L, ''Sentences'', ''grammar'', ''A1'', ''upload'', null, ''[{"id":"q1","type":"sentence","prompt":"Correct"}]'', %L)', :'c', k), m)
  from (values ('{}', 'at least one accepted'), ('{"q1":{"accepted":[]}}', 'at least one accepted'), ('{"q1":{"accepted":["ok"," "]}}', 'empty accepted'),
   ('{"q1":{"accepted":' || (select jsonb_agg('s' || n) from generate_series(1, 21) n)::text || '}}', 'more than 20'), ('{"q1":{"accepted":["' || repeat('a', 501) || '"]}}', '500 characters')) x(k, m);

\echo '102b. the same homework at every level: automatic marks, marks for the level by hand, what the student and the parent see'
create temp table lv (level text primary key, a uuid, h uuid, s uuid); grant all on lv to public;
insert into lv select l, create_custom_assignment(:'c', 'General ' || l, 'grammar', l::cefr_level, 'upload', 'A short text.', '[{"id":"q1","type":"mc","prompt":"Choose","options":["a","b"]},{"id":"q2","type":"gap","prompt":"She ___ (go).","max_words":2},{"id":"q3","type":"sentence","prompt":"Correct: She don''t know."},
    {"id":"q4","type":"open","prompt":"Write about your day.","marks":10},{"id":"q5","type":"speak","prompt":"Say hello.","marks":10,"max_seconds":60}]'::jsonb,
  '{"q1":{"answer":1},"q2":{"accepted":["goes"]},"q3":{"accepted":["She doesn''t know."]}}', p_course => 'general') from unnest(array['A1', 'A2', 'B1', 'B2', 'C1', 'C2']) l;
:as_mentor
update lv set h = set_homework(a, :'g', now() + interval '1 day');
:as_super
insert into storage.objects (bucket_id, name) select 'speaking-answers', format('%s/%s/%s/q5-take0001.webm', :'c', h, :'ali') from lv;
:as_ali
select tests.assert((select count(*) = 6 from lv join assignments a on a.id = lv.a where a.level::text = lv.level and a.content::text !~ 'accepted|doesn'), 'every level reaches the student, without the key');
select save_submission(h, jsonb_build_object('q1', 1, 'q2', 'goes', 'q3', 'she does not know', 'q4', 'I get up at seven.', 'q5', format('%s/%s/%s/q5-take0001.webm', :'c', h, :'ali')), true) from lv;
:as_super update lv set s = x.id from submissions x where x.homework_id = lv.h and x.student_id = :'ali';
:as_other  select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', s, jsonb_build_object('q4', tests.lv('open', 3, 3, 3, 3))), 'forbidden') from lv where level = 'A1';
:as_stranger select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', (select s from lv where level = 'A1'), jsonb_build_object('q4', tests.lv('open', 3, 3, 3, 3))), 'forbidden');
:as_ali    select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', (select s from lv where level = 'A1'), jsonb_build_object('q4', tests.lv('open', 5, 5, 5, 5))), 'forbidden');
:as_mentor
select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', (select s from lv where level = 'A1'), i), m) from (values
  (jsonb_build_object('q4', tests.lv('open', 3, 3, 3, 5.5)), 'mark from 0 to 5'), (jsonb_build_object('q4', tests.lv('open', 3, 3, 3, 3.2)), 'mark from 0 to 5'), (jsonb_build_object('q4', tests.lv('open', 3, 3, 3, null)), 'mark from 0 to 5'),
  (jsonb_build_object('q4', tests.lv('speak', 3, 3, 3, 3)), 'mark from 0 to 5'), (jsonb_build_object(':speaking', tests.lv('open', 3, 3, 3, 3)), 'mark from 0 to 5'), (jsonb_build_object('q1', tests.lv('open', 3, 3, 3, 3)), 'could not be read'),
  ('{"q4":{"criteria":[{"name":"Task Response","band":6}]}}', 'no band')) x(i, m);
select tests.expect_fail(format('select review_submission(%L, 60, null, 6)', (select s from lv where level = 'A1')), 'band');
-- 3 automatic points of 3, writing 14 of 20 = 70%, speaking 60%: (3 + 7 + 6) of 23
select review_submission(s, 69.57, 'Well done', null, jsonb_build_object('q4', tests.lv('open', 4, 3, 3.5, 3.5, 'Use more linking words.'), ':speaking', tests.lv('speak', 3, 3, 3, 3))) from lv;
:as_ali
select tests.assert((select bool_and(r#>>'{assessment,items,q4,level}' = level and r#>>'{assessment,items,q4,scale}' = 'level' and (r#>>'{assessment,items,q4,percent}')::numeric = 70 and (r#>>'{assessment,items,q4,criteria,0,mark}')::numeric = 4
   and r#>>'{assessment,items,q4,feedback}' = 'Use more linking words.' and (r#>>'{assessment,items,:speaking,percent}')::numeric = 60 and (r->'assessment')::text !~ '"band"' and r#>>'{key,q3,accepted,0}' = 'She doesn''t know.')
   from (select level, tests.shown(h) r from lv) x), 'criteria out of 5 for the work''s own level, no band anywhere, the right sentence');
select tests.assert((select count(*) = 6 and bool_and(score = 69.57) from submissions where homework_id in (select h from lv)), 'the score');
:as_bek select tests.assert((select count(*) = 0 from submissions where student_id = :'ali'), 'nobody else''s');
:as_parent select tests.expect_count('select * from submission_assessments', 0);

\echo '102c. IELTS work keeps its bands; practice in an IELTS course that is no IELTS task gets marks for the level'
:as_acad
select create_custom_assignment(:'c', 'Task 2 in class', 'writing', 'B2', 'upload', null, '[{"id":"q1","type":"open","task":"writing_t2","prompt":"Discuss.","marks":20},{"id":"q2","type":"open","task":"writing_practice","prompt":"Write three sentences.","marks":5}]', '{}', p_course => 'ielts_academic') as ai \gset
:as_mentor select set_homework(:'ai', :'g', now() + interval '1 day') as hi \gset
:as_ali select save_submission(:'hi', '{"q1":"Some people think.","q2":"I go. I see. I win."}', true);
:as_super select id as si from submissions where homework_id = :'hi' and student_id = :'ali' \gset
:as_mentor
select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', :'si', jsonb_build_object('q1', tests.lv('open', 3, 3, 3, 3))), 'every criterion');
select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', :'si', jsonb_build_object('q2', tests.lv('open', 3, 3, 3, 3))), 'every criterion');   -- one of two answers (0111)
select review_submission(:'si', 60, null, null, jsonb_build_object('q2', tests.lv('open', 3, 3, 3, 3), 'q1', (select jsonb_build_object('criteria', jsonb_agg(jsonb_build_object('name', n, 'band', 6))) from unnest(array['Task Response', 'Coherence and Cohesion', 'Lexical Resource', 'Grammatical Range and Accuracy']) n)));

\echo '102d. mixed homework: a text to read and a recording with its own hidden script'
:as_super select :'c' || '/' || gen_random_uuid() || '.mp3' as mp3 \gset
insert into storage.objects (bucket_id, name) values ('listening-audio', :'mp3');
\set mq '[{"id":"q1","type":"mc","prompt":"Choose","options":["a","b"]},{"id":"q2","type":"open","prompt":"Write","marks":5}]'
:as_acad
select tests.expect_fail(format('select create_custom_assignment(%L, ''Mixed one'', ''reading'', ''A2'', ''upload'', ''Text'', %L, ''{"q1":{"answer":0}}'', p_transcript => ''Anna: hi'')', :'c', :'mq'), 'Only mixed homework');
select tests.expect_fail(format('select create_custom_assignment(%L, ''Mixed one'', ''reading'', ''A2'', ''upload'', ''Text'', %L, ''{"q1":{"answer":0}}'', p_mixed => true, p_transcript => ''Anna: hi'')', :'c', :'mq'), 'has no recording');
select tests.expect_fail(format('select create_custom_assignment(%L, ''Mixed one'', ''writing'', ''A2'', ''upload'', null, ''[{"id":"q1","type":"open","task":"writing_t2","prompt":"x","marks":20}]'', ''{}'', p_exam => ''writing'', p_course => ''ielts_academic'', p_mixed => true)', :'c'), 'cannot be mixed');
select create_custom_assignment(:'c', 'Mixed', 'reading', 'A2', 'upload', 'The visible text', :'mq', '{"q1":{"answer":0}}', p_mixed => true, p_transcript => 'Anna: hidden words', p_audio_path => :'mp3') as am \gset
select create_custom_assignment(:'c', 'Mixed, no sound', 'reading', 'A2', 'upload', 'The visible text', :'mq', '{"q1":{"answer":0}}', p_mixed => true) as am2 \gset
select tests.assert((select mixed and content->>'passage' = 'The visible text' and content::text !~ 'hidden' from assignments where id = :'am') and (select transcript = 'Anna: hidden words' from assignment_keys where assignment_id = :'am'), 'the script is in the key only');
select revision as rv from assignments where id = :'am' \gset
select update_custom_assignment(:'am', 'Mixed 2', 'reading', 'A2', 'The visible text 2', :'mq', '{"q1":{"answer":0}}', p_mixed => true, p_transcript => 'Anna: hidden words 2', p_audio_path => :'mp3', p_revision => :rv) as am \gset
select tests.assert((select mixed and title = 'Mixed 2' and content->>'passage' = 'The visible text 2' from assignments where id = :'am') and (select transcript = 'Anna: hidden words 2' from assignment_keys where assignment_id = :'am'), 'changed, still mixed');
:as_mentor select set_homework(:'am', :'g', now() + interval '1 day') as hm \gset
:as_bek
select tests.assert((select content::text !~ 'hidden' from assignments where id = :'am'), 'the student reads the text, not the script');
select tests.expect_count('select * from assignment_keys', 0);
select save_submission(:'hm', '{"q1":0,"q2":"My day"}', true);
:as_super select id as sm from submissions where homework_id = :'hm' and student_id = :'bek' \gset
:as_mentor select review_submission(:'sm', 80, null, null, jsonb_build_object('q2', tests.lv('open', 4, 4, 4, 3)));
:as_bek select tests.assert(not my_homework_result(:'hm') ? 'transcript' and tests.shown(:'hm')->>'transcript' = 'Anna: hidden words 2', 'the script when the teacher shows the answers');

\echo '102e. the AI: General English goes to the level release only once it is current; IELTS never; each release gives its own kind of marks'
:as_super
create function tests.job(p_s uuid) returns uuid language sql as $$ insert into assessment_jobs (center_id, submission_id, input_hash, status, attempts, lease_token, lease_until, started_at)
  select center_id, id, md5(answers::text), 'processing', 1, '00000000-0000-0000-0000-00000000abcd', now() + interval '5 minutes', now() from submissions where id = p_s returning id $$;
delete from assessment_jobs where center_id = :'c';
select tests.job(s) as j0 from lv where level = 'A2' \gset
select tests.assert((select engine_version = 'assess-2026-12.2' from assessment_jobs where id = :'j0'), 'not switched on: as before');
select tests.expect_fail('update assessment_engines set rubric_set = ''9'' where version = ''assess-2026-12.3''', 'never changed');
select tests.expect_fail('insert into assessment_engines (version, rubric_set, scoring_policy, is_current, scale) values (''assess-2030-01.1'', ''9.0.0'', ''p-1.0.0'', true, ''band'')', 'assessment_engines_current_idx');
update assessment_engines set is_current = true where version = 'assess-2026-12.3';
select tests.job(s) as j1 from lv where level = 'C1' \gset
select tests.job(:'si') as j2 \gset
select tests.assert((select array_agg(engine_version order by id = :'j2') = array['assess-2026-12.3', 'assess-2026-12.2'] from assessment_jobs where id in (:'j1', :'j2')), 'switched on: General English by the level, IELTS by bands');
\set tk '00000000-0000-0000-0000-00000000abcd'
set role service_role;
select tests.assert(assessment_item_save(:'j1', :'tk', 'q4', '{"band":6,"feedback":"x","criteria":[{"name":"Task Response","band":6}]}')->>'reason' = 'invalid_output', 'a band is refused');
select tests.assert(assessment_item_save(:'j2', :'tk', 'q1', tests.lv('open', 3, 3, 3, 3, 'x'))->>'reason' = 'invalid_output', 'and marks for the level on an IELTS task');
select tests.assert(assessment_item_save(:'j1', :'tk', 'q4', tests.lv('open', 3, 3, 3, 3))->>'reason' = 'invalid_output', 'feedback is required of the AI');
select tests.assert((assessment_item_save(:'j1', :'tk', 'q4', tests.lv('open', 3, 4, 3, 4, 'Clear.') || '{"percent":99,"level":"A1","corrections":[{"original":"a","better":"b","why":"c"}]}')->>'ok')::boolean
   and (assessment_item_save(:'j1', :'tk', 'q5', tests.lv('speak', 2, 3, 2, 3, 'Good.') || '{"transcript":"hello there"}')->>'ok')::boolean, 'saved');
select assessment_complete(:'j1', :'tk', '{"model":"m","prompt_version":"assess-2026-12.2+r1.1.0:T"}') is not null;
reset role;
select tests.assert((select status = 'failed' and last_error = 'version_mismatch' from assessment_jobs where id = :'j1') and not exists (select 1 from submission_assessments where job_id = :'j1'), 'another release''s stamp is refused');
update assessment_jobs set status = 'processing', lease_token = :'tk', lease_until = now() + interval '5 minutes', finished_at = null where id = :'j1';
set role service_role;
select assessment_complete(:'j1', :'tk', '{"model":"m","prompt_version":"assess-2026-12.3+r2.0.0:ES"}') as r \gset
reset role;
select tests.assert((:'r'::jsonb->>'ok')::boolean and not (:'r'::jsonb->>'released')::boolean, 'complete, and waits for a mentor');
select tests.assert((select band is null and (items#>>'{q4,percent}')::numeric = 70 and items#>>'{q4,level}' = 'C1' and (items#>>'{q5,percent}')::numeric = 50 and items#>>'{q5,transcript}' = 'hello there' and final_score = round(100.0 * (3 + 7 + 5) / 23, 2)
   from submission_assessments where job_id = :'j1'), 'the database works out the percentages and keeps the work''s own level');
select id as asm from submission_assessments where job_id = :'j1' \gset
select s as sc1, h as hc1 from lv where level = 'C1' \gset
:as_ali select tests.assert(my_homework_result(:'hc1')#>>'{assessment,items,q4,feedback}' = 'Use more linking words.', 'the student still sees the mentor''s marks');
:as_other  select tests.expect_fail(format('select release_assessment(%L, %L)', :'sc1', :'asm'), 'forbidden');
:as_mentor select release_assessment(:'sc1', :'asm', p_expected_release => (select id from assessment_releases where submission_id = :'sc1' order by created_at desc limit 1)) is not null;
:as_ali select tests.assert(my_homework_result(:'hc1')#>>'{assessment,items,q4,feedback}' = 'Clear.' and my_homework_result(:'hc1')#>>'{assessment,items,q4,criteria,1,mark}' = '4' and (my_homework_result(:'hc1')->'assessment')::text !~ '"band"', 'approved: now the student does');
SQL
echo "102a-102e pass"

echo '102f. the way back: stops while it is in use, then exactly the schema before, and forward again'
schema() { pg_dump -s -d "$DB" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
schema > "$OUT/full"; back_later; schema > "$OUT/after"
stops() { q -1 -f "$R" >"$OUT/x" 2>&1 && fail "the rollback did not stop ($1)"; grep -q "$1" "$OUT/x" || { cat "$OUT/x"; fail "stopped for another reason"; }; }
gone() { q -c "delete from homework where assignment_id in (select id from assignments where $1); delete from assignments where $1" >/dev/null || fail "clearing $1"; }
stops 'whole-sentence questions'; gone "content::text ~ '\"sentence\"'"
stops 'mixed-skill homework'; gone "mixed"
stops 'marks for the level'; gone "title = 'Task 2 in class'"
stops 'level release of the AI'
q -c "update assessment_engines set is_current = false where version = 'assess-2026-12.3'" >/dev/null
before=$(q -c "select count(*) || '/' || (select count(*) from submissions) || '/' || (select count(*) from assessment_releases) from homework")
q -1 -f "$R" >/dev/null || fail "rollback"
[ "$(q -c "select to_regprocedure('app.level_item(text,text,jsonb)') is null and (select count(*) from assessment_engines) = 1")" = t ] || fail "not rolled back"
[ "$before" = "$(q -c "select count(*) || '/' || (select count(*) from submissions) || '/' || (select count(*) from assessment_releases) from homework")" ] || fail "rows lost"
q -1 -f "$M" >/dev/null || fail "forward again"
schema > "$OUT/again"; diff "$OUT/after" "$OUT/again" > "$OUT/d" || { head -20 "$OUT/d"; fail "the schema differs after going back and forward"; }
forward_later
echo "102a-102f pass"
