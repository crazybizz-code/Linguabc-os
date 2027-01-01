#!/usr/bin/env bash
# 0101: Library tests and their parts as homework, single IELTS tasks and parts,
# marks by criterion, General Training Reading; and the rollback. Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0101_homework_ielts.sql; R=rollback/0101_homework_ielts.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
# migrations after this one go back first, as they would for real, and forward again at the end
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0101 behaviour"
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
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@ih.uz' from generate_series(71, 77) u;
insert into centers (name, slug) values ('Ielts', 'ielts-hw') returning id as c \gset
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
insert into centers (name, slug) values ('Elsewhere', 'elsewhere-hw') returning id as c2 \gset
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000078', 'u78@ih.uz');
insert into memberships (center_id, user_id, role, status, full_name) values (:'c2', '00000000-0000-0000-0000-000000000078', 'mentor', 'active', 'Stranger') returning id as ms \gset
\set as_stranger 'reset role; select tests.login(''78''); set role authenticated;'
-- a Library Reading test (3 passages, 40 questions) and a Listening test (4 parts)
insert into library_tests (id, skill, title, level, status, sections, question_count, course, published_at)
select '10000000-0000-0000-0000-00000000000a'::uuid, 'reading', 'Reading 7', 'B2', 'published', jsonb_agg(sec order by p), 40, 'ielts_academic', now() from (
  select p, jsonb_build_object('id', 's' || p, 'title', 'Passage ' || p, 'passage', repeat('Text of passage ' || p || '. ', 40),
    'groups', case when p = 2 then '[{"id":"s2-g1","instructions":"Choose a heading.","options":["One","Two","Three"]}]'::jsonb else '[]' end,
    'questions', (select jsonb_agg(case when p = 2 and n = 14 then jsonb_build_object('id', 'q' || n, 'type', 'headings', 'group', 's2-g1', 'prompt', 'Paragraph A')
                   when n % 2 = 0 then jsonb_build_object('id', 'q' || n, 'type', 'tfng', 'prompt', 'Statement ' || n) else jsonb_build_object('id', 'q' || n, 'type', 'gap', 'max_words', 2, 'prompt', 'The word ___ ' || n) end order by n)
                  from generate_series(case p when 1 then 1 when 2 then 14 else 27 end, case p when 1 then 13 when 2 then 26 else 40 end) n)) as sec
  from generate_series(1, 3) p) x;
insert into library_test_keys (test_id, answers) select '10000000-0000-0000-0000-00000000000a',
  (select jsonb_object_agg('q' || n, case when n = 14 then '{"answer":1}'::jsonb when n % 2 = 0 then '{"answer":"true"}' else jsonb_build_object('accepted', jsonb_build_array('word' || n)) end) from generate_series(1, 40) n);
insert into library_tests (id, skill, title, level, status, sections, question_count, course, published_at)
select '10000000-0000-0000-0000-00000000000b'::uuid, 'reading', 'General 1', 'B1', 'published', sections, 40, 'ielts_general', now() from library_tests where id = '10000000-0000-0000-0000-00000000000a';
insert into library_test_keys (test_id, answers) select '10000000-0000-0000-0000-00000000000b', answers from library_test_keys where test_id = '10000000-0000-0000-0000-00000000000a';
insert into library_tests (id, skill, title, level, status, sections, question_count, published_at)
select '10000000-0000-0000-0000-00000000000c'::uuid, 'listening', 'Listening 3', 'B2', 'published', jsonb_agg(jsonb_build_object('id', 's' || p, 'title', 'Part ' || p, 'groups', '[]'::jsonb,
    'audio_path', 'tests/10000000-0000-0000-0000-00000000000c/00000000-0000-0000-0000-00000000000' || p || '.mp3',
    'questions', (select jsonb_agg(jsonb_build_object('id', 'q' || n, 'type', 'gap', 'max_words', 2, 'prompt', 'Note ___ ' || n) order by n) from generate_series(p * 10 - 9, p * 10) n)) order by p), 40, now() from generate_series(1, 4) p;
insert into library_test_keys (test_id, answers, transcripts) select '10000000-0000-0000-0000-00000000000c', (select jsonb_object_agg('q' || n, jsonb_build_object('accepted', jsonb_build_array('word' || n))) from generate_series(1, 40) n),
  '{"s1":"Anna: one","s2":"Ben: two","s3":"Cat: three","s4":"Dan: four"}';
insert into storage.objects (bucket_id, name) select 'library-audio', 'tests/10000000-0000-0000-0000-00000000000c/00000000-0000-0000-0000-00000000000' || p || '.mp3' from generate_series(1, 4) p;
insert into center_library_access (center_id) values (:'c') on conflict do nothing;
\set rt '10000000-0000-0000-0000-00000000000a'
\set gt '10000000-0000-0000-0000-00000000000b'
\set lt '10000000-0000-0000-0000-00000000000c'
\set a1 'tests/10000000-0000-0000-0000-00000000000c/00000000-0000-0000-0000-000000000001.mp3'
\set a2 'tests/10000000-0000-0000-0000-00000000000c/00000000-0000-0000-0000-000000000002.mp3'
-- right answers to the first n questions of the Reading test
create function tests.right_reading(n int) returns jsonb language sql as $$ select coalesce(jsonb_object_agg('q' || g, case when g = 14 then '1'::jsonb when g % 2 = 0 then '"true"' else to_jsonb('word' || g) end), '{}') from generate_series(1, n) g; $$;
create function tests.right_listening(n int) returns jsonb language sql as $$ select coalesce(jsonb_object_agg('q' || g, 'word' || g), '{}') from generate_series(1, n) g; $$;

\echo '101a. a whole Reading test from the Library: who may set it, taking it, marking, the band'
:as_ali      select tests.expect_fail(format('select assign_library_test(%L, %L, null, %L, now() + interval ''1 day'')', :'c', :'rt', :'g'), 'forbidden');
:as_other    select tests.expect_fail(format('select assign_library_test(%L, %L, null, %L, now() + interval ''1 day'')', :'c', :'rt', :'g'), 'forbidden');
:as_stranger select tests.expect_fail(format('select assign_library_test(%L, %L, null, %L, now() + interval ''1 day'')', :'c', :'rt', :'g'), 'forbidden');
             select tests.expect_fail(format('select assign_library_test(%L, %L, null, %L, now() + interval ''1 day'')', :'c2', :'rt', :'g'), 'forbidden');
:as_mentor
select tests.expect_count('select * from library_test_keys', 0);
select assign_library_test(:'c', :'rt', null, :'g', now() + interval '1 day', 'Do it in one go') as hr \gset
select tests.assert((select exam = 'reading' and exam_title = 'Reading 7' and exam_parts is null from homework where id = :'hr'), 'a timed test');
:as_ali
select tests.expect_count('select * from assignments where library_test_id is not null', 0);   -- not before it is opened
select tests.expect_count('select * from library_tests', 0);
select start_exam(:'hr') as st \gset
select tests.assert(jsonb_array_length(:'st'::jsonb->'questions') = 40 and jsonb_array_length(:'st'::jsonb->'sections') = 3 and :'st'::jsonb->'sections'->0->>'passage' like 'Text of passage 1%'
                    and :'st'::jsonb::text !~ 'word1"|accepted' and (:'st'::jsonb->>'deadline_at')::timestamptz between now() + interval '59 minutes' and now() + interval '61 minutes', '60 minutes, everything but the key');
select tests.expect_count('select * from assignment_keys', 0);
select save_exam(:'hr', tests.right_reading(20) || '{"q1":"wrong","zz":"x","q3":{"a":1}}') as st \gset
select tests.assert(:'st'::jsonb->'answers'->>'q1' = 'wrong' and not :'st'::jsonb->'answers' ? 'zz' and not :'st'::jsonb->'answers' ? 'q3', 'only answers to its questions');
select save_exam(:'hr', '{"q1":null}') as st \gset
select tests.assert(not :'st'::jsonb->'answers' ? 'q1' and :'st'::jsonb->'answers' ? 'q2', 'an answer can be taken back, the others stay');
select save_exam(:'hr', tests.right_reading(30), true) as st \gset
select tests.assert(:'st'::jsonb->>'status' = 'submitted' and not :'st'::jsonb ? 'sections', 'handed in');
select save_exam(:'hr', tests.right_reading(40), true) as st \gset
select tests.assert((select status = 'submitted' and score = 75 from submissions where homework_id = :'hr' and student_id = :'ali'), 'marked at once, a later answer does not count');
select my_homework_result(:'hr') as r \gset
select tests.assert(:'r'::jsonb->'test' = '{"exam":"reading","course":"ielts_academic","raw":30,"total":40,"band":7.0}' and :'r'::jsonb->'key' = 'null' and (tests.shown(:'hr')->'key') ? 'q40' and not :'r'::jsonb ? 'assessment_state', '30 of 40 is Academic 7.0');
:as_bek select tests.expect_fail(format('select homework_test_results(%L)', :'hr'), 'forbidden');
        select tests.expect_fail(format('select start_exam(%L)', gen_random_uuid()), 'forbidden');
        select start_exam(:'hr') is not null;
        select save_exam(:'hr', tests.right_reading(5));
:as_super update submissions set deadline_at = now() - interval '1 minute' where homework_id = :'hr' and student_id = :'bek';
select app.close_expired_exams();
select tests.assert((select status = 'submitted' and score = 12.5 from submissions where homework_id = :'hr' and student_id = :'bek'), 'time over: what was saved is marked');
:as_mentor
select tests.assert((select count(*) = 2 and bool_or(value->>'band' = '7.0') from jsonb_each(homework_test_results(:'hr'))), 'the mentor sees both');
:as_other  select tests.expect_fail(format('select homework_test_results(%L)', :'hr'), 'forbidden');
:as_parent select tests.assert((child_exam_results(:'bek')->:'hr'->>'raw')::int = 5, 'the parent sees it for their child');
           select tests.expect_fail(format('select child_exam_results(%L)', :'ali'), 'forbidden');

\echo '101b. General Training Reading has its own conversion'
:as_mentor
select assign_library_test(:'c', :'gt', null, :'g', now() + interval '1 day', null, array[:'ali']::uuid[]) as hg \gset
:as_ali select start_exam(:'hg') is not null; select save_exam(:'hg', tests.right_reading(30), true) is not null;
select tests.assert((my_homework_result(:'hg')->'test'->>'band')::numeric = 6.0, '30 of 40 is General Training 6.0');
:as_bek select tests.expect_fail(format('select start_exam(%L)', :'hg'), 'forbidden');
:as_super
select tests.assert(array(select app.objective_band('reading', 'ielts_general', x, 40) from unnest(array[15, 23, 30, 35, 40, 0]) x) = array[4, 5, 6, 7, 9, 0]::numeric[], 'the published averages for General Training');
select tests.assert(array(select app.objective_band('reading', 'ielts_academic', x, 40) from unnest(array[15, 23, 30, 35, 40, 0]) x) = array[5, 6, 7, 8, 9, 0]::numeric[], 'and for Academic');
select tests.assert(app.objective_band('listening', 'ielts_general', 30, 40) = 7, 'Listening is one test for both');
select tests.assert((select bool_and(app.objective_band('reading', 'ielts_general', n, 40) >= app.objective_band('reading', 'ielts_general', n - 1, 40)
  and app.objective_band('reading', 'ielts_general', n, 40) <= app.objective_band('reading', 'ielts_academic', n, 40)) from generate_series(1, 40) n), 'never falls, never above Academic');

\echo '101c. one passage or part: ordinary homework, its own key, no band'
:as_mentor
select assign_library_test(:'c', :'rt', 's2', :'g', now() + interval '1 day') as h2 \gset
select tests.assert((select h.exam is null and a.title = 'Reading 7 · Passage 2' and a.library_test_section = 's2' and jsonb_array_length(a.content->'questions') = 13 and jsonb_array_length(a.content->'groups') = 1
   and a.content->>'passage' like 'Text of passage 2%' and (select count(*) from jsonb_object_keys(k.answers)) = 13 from homework h join assignments a on a.id = h.assignment_id join assignment_keys k on k.assignment_id = a.id where h.id = :'h2'), 'passage 2 with its 13 answers');
select tests.expect_fail(format('select assign_library_test(%L, %L, ''s9'', %L, now() + interval ''1 day'')', :'c', :'rt', :'g'), 'not in the test any more');
:as_ali
select save_submission(:'h2', '{"q14":1,"q15":"word15","q16":"false"}', true);
select tests.assert((select score = round(100.0 * 2 / 13, 2) from submissions where homework_id = :'h2' and student_id = :'ali') and not my_homework_result(:'h2') ? 'test', 'marked, no band for a part');

\echo '101d. Listening: who hears the recording, the script after handing in'
:as_mentor
select assign_library_test(:'c', :'lt', null, :'g', now() + interval '1 day') as hl \gset
select assign_library_test(:'c', :'lt', 's2', :'g', now() + interval '1 day', null, array[:'ali']::uuid[]) as hp \gset
:as_ali
select tests.assert(not app.can_hear_library_audio(:'a1') and app.can_hear_library_audio(:'a2'), 'part 2 is homework; the whole test is not open yet');
select start_exam(:'hl') as st \gset
select tests.assert(app.can_hear_library_audio(:'a1') and :'st'::jsonb->'sections'->0->>'audio_path' = :'a1' and :'st'::jsonb::text !~ 'Anna' and (:'st'::jsonb->>'deadline_at')::timestamptz < now() + interval '41 minutes', 'open: heard, 40 minutes, no script');
select save_exam(:'hl', tests.right_listening(26), true) is not null;
select tests.assert((my_homework_result(:'hl')->'test'->>'band')::numeric = 6.5 and tests.shown(:'hl')->>'transcript' ~ 'Part 1\s+Anna: one' and tests.shown(:'hl')->>'transcript' ~ 'Dan: four', '26 of 40 is 6.5, with every script');
:as_bek      select tests.assert(not app.can_hear_library_audio(:'a1') and not app.can_hear_library_audio(:'a2'), 'not opened, and part 2 was not asked of them');
:as_super    update library_tests set status = 'hidden' where id = :'lt';
:as_mentor   select tests.assert(app.can_hear_library_audio(:'a1'), 'hidden since: homework keeps its recording');
:as_stranger select tests.assert(not app.can_hear_library_audio(:'a1'), 'another centre does not');
:as_ali      select tests.assert(app.can_hear_library_audio(:'a1'), 'nor does the student lose it');
:as_super
update library_tests set sections = jsonb_set(sections, '{0,audio_path}', '"tests/10000000-0000-0000-0000-00000000000c/00000000-0000-0000-0000-000000000009.mp3"') where id = :'lt';
select tests.assert(app.library_audio_used(:'a1'), 'a replaced recording is not deleted while homework plays it');
update library_tests set status = 'published' where id = :'lt';

\echo '101e. used again: one copy while the test is the same, a new one when it changed; a student''s work is not touched'
:as_mentor
select assign_library_test(:'c', :'rt', 's2', :'g', now() + interval '2 days') as h3 \gset
select tests.assert((select count(distinct assignment_id) = 1 from homework where id in (:'h2', :'h3')), 'the same copy');
:as_super
update library_test_keys set answers = jsonb_set(answers, '{q16,answer}', '"false"') where test_id = :'rt';
:as_mentor
select assign_library_test(:'c', :'rt', 's2', :'g', now() + interval '2 days') as h4 \gset
select tests.assert((select count(distinct assignment_id) = 2 from homework where id in (:'h2', :'h3', :'h4')), 'a corrected key makes a new copy');
:as_super
select tests.assert((select score = round(100.0 * 2 / 13, 2) from submissions where homework_id = :'h2' and student_id = :'ali'), 'marked work stays');

\echo '101f. the same test is not homework and a mock'
insert into mock_sessions (center_id, group_id, name, modules, scheduled_at, status) values (:'c', :'g', 'Mock', '{reading,listening}', now() + interval '3 days', 'scheduled') returning id as mk \gset
insert into mock_results (center_id, mock_session_id, student_id) select :'c', :'mk', x from unnest(array[:'ali', :'bek']::uuid[]) x on conflict do nothing;
:as_acad
select tests.expect_fail(format('select set_mock_tests(%L, %L, null)', :'mk', :'rt'), 'as homework');
:as_super
insert into library_tests (id, skill, title, level, status, sections, question_count, published_at) select '10000000-0000-0000-0000-00000000000d', 'reading', 'Fresh one', 'B2', 'published', sections, 40, now() from library_tests where id = :'rt';
insert into library_test_keys (test_id, answers) select '10000000-0000-0000-0000-00000000000d', answers from library_test_keys where test_id = :'rt';
:as_acad
select set_mock_tests(:'mk', '10000000-0000-0000-0000-00000000000d', null);
:as_mentor
select tests.expect_fail(format('select assign_library_test(%L, %L, ''s1'', %L, now() + interval ''1 day'')', :'c', '10000000-0000-0000-0000-00000000000d', :'g'), 'chosen for a mock');

\echo '101g. a centre without the Library: ten different items, tests included'
:as_super
delete from center_library_access where center_id = :'c';
insert into library_tests (skill, title, status, sections, question_count, published_at) select 'reading', 'Extra ' || n, 'published', sections, 40, now() from library_tests, generate_series(1, 8) n where id = :'rt';
insert into library_test_keys (test_id, answers) select l.id, k.answers from library_tests l, library_test_keys k where l.title like 'Extra %' and k.test_id = :'rt';
:as_mentor
select count(assign_library_test(:'c', id, 's1', :'g', now() + interval '1 day')) from library_tests where title in ('Extra 1', 'Extra 2', 'Extra 3', 'Extra 4', 'Extra 5', 'Extra 6', 'Extra 7');
select tests.expect_fail(format('select assign_library_test(%L, %L, ''s1'', %L, now() + interval ''1 day'')', :'c', (select id from library_tests where title = 'Extra 8'), :'g'), '10 different Library items');
select assign_library_test(:'c', :'rt', 's3', :'g', now() + interval '1 day') is not null;   -- another part of a test it already has

\echo '101h. one task or one part, timed'
:as_acad
create function pg_temp.t1() returns jsonb language sql as $$ select '[{"id":"q1","type":"open","task":"writing_academic_t1","prompt":"Describe the chart.","marks":10}]'::jsonb $$;
create function pg_temp.t2() returns jsonb language sql as $$ select '[{"id":"q2","type":"open","task":"writing_t2","prompt":"Discuss both views.","marks":20}]'::jsonb $$;
select tests.expect_fail(format('select create_custom_assignment(%L, ''Both the same'', ''writing'', ''B2'', ''upload'', null, %L, ''{}'', p_exam => ''writing'', p_course => ''ielts_academic'')', :'c', pg_temp.t2() || jsonb_set(pg_temp.t2(), '{0,id}', '"q3"')), 'or one of them');
select create_custom_assignment(:'c', 'Task 1 alone', 'writing', 'B2', 'upload', null, pg_temp.t1(), '{}', p_exam => 'writing', p_course => 'ielts_academic') as w1 \gset
select create_custom_assignment(:'c', 'Task 2 alone', 'writing', 'B2', 'upload', null, pg_temp.t2(), '{}', p_exam => 'writing', p_course => 'ielts_academic') as w2 \gset
select create_custom_assignment(:'c', 'Both tasks', 'writing', 'B2', 'upload', null, pg_temp.t1() || pg_temp.t2(), '{}', p_exam => 'writing', p_course => 'ielts_academic') as w12 \gset
select create_custom_assignment(:'c', 'Card', 'speaking', 'B2', 'upload', null, '[{"id":"q1","type":"speak","task":"speaking_p2","prompt":"Describe a trip. You should say where."},{"id":"q2","type":"speak","task":"speaking_p3","prompt":"Would you go again?","followup":true}]', '{}', p_exam => 'speaking', p_course => 'ielts_academic') as s2 \gset
select create_custom_assignment(:'c', 'All parts', 'speaking', 'B2', 'upload', null, '[{"id":"q1","type":"speak","task":"speaking_p1","prompt":"Where do you live?"},{"id":"q2","type":"speak","task":"speaking_p2","prompt":"Describe a trip."},{"id":"q3","type":"speak","task":"speaking_p3","prompt":"Why do people travel?"}]', '{}', p_exam => 'speaking', p_course => 'ielts_academic') as s123 \gset
:as_mentor
select set_homework(:'w1', :'g', now() + interval '1 day') as hw1 \gset
select set_homework(:'w2', :'g', now() + interval '1 day') as hw2 \gset
select set_homework(:'w12', :'g', now() + interval '1 day') as hw12 \gset
select set_homework(:'s2', :'g', now() + interval '1 day') as hs2 \gset
select set_homework(:'s123', :'g', now() + interval '1 day') as hs123 \gset
select tests.assert((select array_agg(exam_parts::text order by exam_title) = array['{speaking_p1,speaking_p2,speaking_p3}', '{writing_academic_t1,writing_t2}', '{speaking_p2}', '{writing_academic_t1}', '{writing_t2}']
                     from homework where id in (:'hw1', :'hw2', :'hw12', :'hs2', :'hs123')), 'each homework says which parts it has');
:as_ali
select tests.assert(array(select round(extract(epoch from ((start_exam(x)->>'deadline_at')::timestamptz - now())) / 60)::int from unnest(array[:'hw1', :'hw2', :'hw12', :'hs2', :'hs123']::uuid[]) x) = array[20, 40, 60, 25, 45], 'its own time');
select save_exam(:'hw1', '{"q1":"The chart shows growth."}', true) is not null, save_exam(:'hw2', '{"q2":"Some people think."}', true) is not null, save_exam(:'hw12', '{"q1":"The chart.","q2":"Some people."}', true) is not null;
:as_super
insert into storage.objects (bucket_id, name) select 'speaking-answers', format('%s/%s/%s/%s-take0001.webm', :'c', h, :'ali', q) from unnest(array[:'hs2', :'hs123']) h, unnest(array['q1', 'q2', 'q3']) q;
:as_ali
select save_exam(:'hs2', jsonb_build_object('q1', format('%s/%s/%s/q1-take0001.webm', :'c', :'hs2', :'ali'), 'q2', format('%s/%s/%s/q2-take0001.webm', :'c', :'hs2', :'ali')), true) is not null,
       save_exam(:'hs123', (select jsonb_object_agg(q, format('%s/%s/%s/%s-take0001.webm', :'c', :'hs123', :'ali', q)) from unnest(array['q1', 'q2', 'q3']) q), true) is not null;
:as_super
select id as sw1 from submissions where homework_id = :'hw1' and student_id = :'ali' \gset
select id as sw2 from submissions where homework_id = :'hw2' and student_id = :'ali' \gset
select id as sw12 from submissions where homework_id = :'hw12' and student_id = :'ali' \gset
select id as ss2 from submissions where homework_id = :'hs2' and student_id = :'ali' \gset
select id as ss123 from submissions where homework_id = :'hs123' and student_id = :'ali' \gset

\echo '101i. marks by criterion: each task its own, Task 2 twice, no overall band for a part of Speaking'
create function tests.crit(p_first text, p_last text, a numeric, b numeric, c numeric, d numeric, p_feedback text default null) returns jsonb language sql as $$
  select jsonb_build_object('criteria', case when p_last is null then jsonb_build_array(jsonb_build_object('name', p_first, 'band', a, 'comment', 'About ' || p_first), jsonb_build_object('name', 'Coherence and Cohesion', 'band', b), jsonb_build_object('name', 'Lexical Resource', 'band', c), jsonb_build_object('name', 'Grammatical Range and Accuracy', 'band', d))
    else jsonb_build_array(jsonb_build_object('name', p_first, 'band', a), jsonb_build_object('name', 'Lexical Resource', 'band', b), jsonb_build_object('name', 'Grammatical Range and Accuracy', 'band', c), jsonb_build_object('name', p_last, 'band', d)) end, 'feedback', p_feedback); $$;
grant execute on function tests.crit(text, text, numeric, numeric, numeric, numeric, text), tests.right_reading(int), tests.right_listening(int) to public;
:as_mentor
select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', :'sw12', jsonb_build_object('q1', tests.crit('Task Response', null, 6, 6, 6, 6))), 'every criterion');   -- Task 2's criterion on Task 1
select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', :'sw12', jsonb_build_object('q1', tests.crit('Task Achievement', null, 6, 6, 6.2, 6))), 'steps of 0.5');
select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', :'sw12', jsonb_build_object('q9', tests.crit('Task Achievement', null, 6, 6, 6, 6))), 'could not be read|not an IELTS task');
:as_other select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', :'sw12', jsonb_build_object('q1', tests.crit('Task Achievement', null, 6, 6, 6, 6))), 'forbidden');
:as_ali   select tests.expect_fail(format('select review_submission(%L, 60, null, null, ''{}'')', :'sw12'), 'forbidden');
:as_mentor
-- Task 1: 5, 5, 5, 6 = 5.0 (5.25 down); Task 2: 7, 7, 7, 7 = 7.0; (5 + 2 x 7) / 3 = 6.33 = 6.0 down
select review_submission(:'sw12', 66, 'Well done', null, jsonb_build_object('q1', tests.crit('Task Achievement', null, 5, 5, 5, 6, 'Compare more.'), 'q2', tests.crit('Task Response', null, 7, 7, 7, 7, 'A clear position.')));
select review_submission(:'sw1', 60, null, null, jsonb_build_object('q1', tests.crit('Task Achievement', null, 6, 6, 6, 5)));
select review_submission(:'sw2', 70, null, null, jsonb_build_object('q2', tests.crit('Task Response', null, 7, 6, 7, 7)));
select tests.expect_fail(format('select review_submission(%L, 60, null, 6)', :'ss2'), 'all three parts');
select review_submission(:'ss2', 60, 'Speak longer', null, jsonb_build_object(':speaking', tests.crit('Fluency and Coherence', 'Pronunciation', 5, 6, 6, 7, 'Use the minute.')));
select review_submission(:'ss123', 65, null, null, jsonb_build_object(':speaking', tests.crit('Fluency and Coherence', 'Pronunciation', 6, 6, 7, 7)));
:as_ali
select my_homework_result(:'hw12')->'assessment' as a \gset
select tests.assert(:'a'::jsonb->>'band' = '6.0' and (:'a'::jsonb->>'by_hand')::boolean and :'a'::jsonb#>>'{items,q1,band}' = '5.0' and :'a'::jsonb#>>'{items,q2,band}' = '7.0' and :'a'::jsonb#>>'{items,q1,feedback}' = 'Compare more.'
   and :'a'::jsonb#>>'{items,q2,feedback}' = 'A clear position.' and :'a'::jsonb#>>'{items,q1,criteria,0,comment}' = 'About Task Achievement' and (:'a'::jsonb#>>'{exam,band}')::numeric = 6 and not (:'a'::jsonb->'exam') ? 'partial', 'two tasks, each with its criteria and feedback, 6.0 together');
select tests.assert((my_homework_result(:'hw1')#>>'{assessment,band}')::numeric = 5.5 and (my_homework_result(:'hw1')#>>'{assessment,exam,partial}')::boolean, 'Task 1 alone: 5.5, marked as a part');
select tests.assert((my_homework_result(:'hw2')#>>'{assessment,band}')::numeric = 6.5, 'Task 2 alone: 6.5');
select my_homework_result(:'hs2')->'assessment' as a \gset
select tests.assert(not :'a'::jsonb ? 'band' and not (:'a'::jsonb#>'{items,:speaking}') ? 'band' and jsonb_array_length(:'a'::jsonb#>'{items,:speaking,criteria}') = 4 and :'a'::jsonb#>>'{items,:speaking,feedback}' = 'Use the minute.'
   and (:'a'::jsonb#>>'{exam,partial}')::boolean and not (:'a'::jsonb->'exam') ? 'band', 'Part 2: criteria and feedback, no Speaking band anywhere');
select tests.assert((my_homework_result(:'hs123')#>>'{assessment,band}')::numeric = 6.5 and (my_homework_result(:'hs123')#>>'{assessment,exam,band}')::numeric = 6.5, 'all three parts: 6.5');
:as_super
select tests.assert(app.exam_estimate('speaking', '[{"id":"a","task":"speaking_p2","type":"speak"}]', jsonb_build_object('a', tests.crit('Fluency and Coherence', 'Pronunciation', 6, 6, 6, 6) || '{"band":6}')) @> '{"complete":true,"band":null,"partial":true}', 'an AI result for one part has no band either');
select tests.assert(app.items_band((select id from assignments where id = :'w12'), '{"q2":{"band":7}}', true) is null and app.items_band(:'w12', '{"q2":{"band":7}}', false) = 7 and app.items_band(:'w12', '{"q1":{"band":5},"q2":{"band":7}}', false) = 6, 'Task 2 twice');
-- marked again: the older marks stay as history
:as_mentor
select review_submission(:'sw1', 65, null, null, jsonb_build_object('q1', tests.crit('Task Achievement', null, 6, 6, 6, 6)));
select tests.assert((select count(*) = 2 and count(distinct band) = 2 from submission_assessments where submission_id = :'sw1'), 'both versions');
SQL
echo "101a-101i pass"

echo '101j. eight mentors set the same part at once: one copy'
race="select tests.login('71'); set role authenticated; select assign_library_test((select id from centers where slug = 'ielts-hw'), '10000000-0000-0000-0000-00000000000b', 's1', (select id from groups where name = 'G' and center_id = (select id from centers where slug = 'ielts-hw')), now() + interval '1 day');"
for i in 1 2 3 4 5 6 7 8; do q -c "$race" >/dev/null 2>"$OUT/r$i" & done; wait
cat "$OUT"/r* | grep -i error && fail "the race"
[ "$(q -c "select count(*) from assignments where library_test_id = '10000000-0000-0000-0000-00000000000b' and library_test_section = 's1'")" = 1 ] || fail "more than one copy"
[ "$(q -c "select count(*) from homework h join assignments a on a.id = h.assignment_id where a.library_test_id = '10000000-0000-0000-0000-00000000000b' and a.library_test_section = 's1'")" = 8 ] || fail "not every homework was set"

echo '101k. the way back: stops while it is in use, then exactly the schema before, and forward again'
schema() { pg_dump -s -d "$DB" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
schema > "$OUT/full"; back_later; schema > "$OUT/after"
stops() { q -1 -f "$R" >"$OUT/x" 2>&1 && fail "the rollback did not stop ($1)"; grep -q "$1" "$OUT/x" || { cat "$OUT/x"; fail "stopped for another reason"; }; }
stops 'Library tests are set as homework'
q -c "delete from homework where assignment_id in (select id from assignments where library_test_id is not null); delete from assignments where library_test_id is not null" >/dev/null
stops 'single tasks or parts'
q -c "delete from homework where assignment_id in (select id from assignments where title in ('Task 1 alone', 'Task 2 alone', 'Card')); delete from assignments where title in ('Task 1 alone', 'Task 2 alone', 'Card')" >/dev/null
stops 'General Training tests'
q -c "delete from library_tests where course = 'ielts_general'" >/dev/null
before=$(q -c "select count(*) || '/' || (select count(*) from submissions) || '/' || (select count(*) from assessment_releases) from homework")
q -1 -f "$R" >/dev/null || fail "rollback"
[ "$(q -c "select to_regprocedure('app.exam_minutes(text)') is not null and to_regprocedure('app.exam_parts(jsonb)') is null")" = t ] || fail "not rolled back"
[ "$before" = "$(q -c "select count(*) || '/' || (select count(*) from submissions) || '/' || (select count(*) from assessment_releases) from homework")" ] || fail "rows lost"
q -1 -f "$M" >/dev/null || fail "forward again"
schema > "$OUT/again"; diff "$OUT/after" "$OUT/again" > "$OUT/d" || { head -20 "$OUT/d"; fail "the schema differs after going back and forward"; }
forward_later
echo "101a-101k pass"
