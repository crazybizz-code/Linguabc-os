#!/usr/bin/env bash
# 0098: answers read in English, Uzbek and Russian; no empty options; bands
# only for IELTS work; the Library's answer bank; and the rollback.
# Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0098_homework_correct.sql; R=rollback/0098_homework_correct.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
# migrations after this one go back first, as they would for real, and forward again at the end
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0098 behaviour"
\set QUIET on
\o /dev/null
\set as_acad    'reset role; select tests.login(''73''); set role authenticated;'
\set as_mentor  'reset role; select tests.login(''74''); set role authenticated;'
\set as_student 'reset role; select tests.login(''75''); set role authenticated;'
\set as_new     'reset role; select tests.login(''76''); set role authenticated;'
\set as_jamy    'reset role; select tests.login(''77''); set role authenticated;'
\set as_super   'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@hw.uz' from unnest(array['73','74','75','76','77']) u;
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000077');
insert into centers (name, slug) values ('Homework', 'homework') returning id as c \gset
insert into centers (name, slug) values ('Just registered', 'just-registered') returning id as n \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000073', 'academic_manager', 'active', 'Acad');
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000074', 'mentor', 'active', 'Mentor') returning id as mm \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000075', 'student', 'active', 'Student') returning id as ms \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'n', '00000000-0000-0000-0000-000000000076', 'academic_manager', 'active', 'New') returning id as mn \gset
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into branches (center_id, name) values (:'n', 'B') returning id as bn \gset
insert into courses (center_id, name, code) values (:'c', 'Any', 'ANY') returning id as co \gset
insert into courses (center_id, name, code) values (:'n', 'Any', 'ANY') returning id as cn \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) values (:'c', :'b', :'co', :'mm', 'G', 10) returning id as g \gset
insert into groups (center_id, branch_id, course_id, name, capacity) values (:'n', :'bn', :'cn', 'N', 10) returning id as gn \gset
insert into students (center_id, full_name, membership_id, status) values (:'c', 'Student', :'ms', 'active') returning id as s \gset
insert into enrollments (center_id, student_id, group_id, monthly_fee, status) values (:'c', :'s', :'g', 100000, 'active');

\echo '98a. reading answers: apostrophes, dashes, Uzbek and Russian'
select tests.assert(app.norm_answer(a) = app.norm_answer(b), a || ' = ' || b) from (values
  ('doesn’t', 'doesn''t'), ('o‘g‘il', 'o''g''il'), ('oʻgʻil', 'o`g`il'), ('O’zbekiston', 'oʻzbekiston'), ('Привет, мир!', 'привет мир'), ('Ёлка', 'ёлка'), ('ещё', 'еще'),
  ('қўчқор', 'ҚЎЧҚОР'), ('1990–1995', '1990-1995'), ('well‑known', 'Well-known'), ('café', 'cafe'), ('“the library”', 'the library'), ('''library''', 'library'), ('1,500 m.', '1500 m')) x(a, b);
select tests.assert(app.norm_answer(a) <> app.norm_answer(b), a || ' is not ' || b) from (values
  ('its', 'it''s'), ('ogil', 'o''g''il'), ('кот', 'код'), ('мой', 'мои'), ('well known', 'well-known'), ('students', 'the students'''), ('Привет', ''), ('10.30', '1030')) x(a, b);
select tests.assert(app.word_count(app.norm_answer('o‘g‘il')) = 1, 'an Uzbek word is one word');

\echo '98b. the key: what a mentor saves is what a student is marked by'
:as_mentor
select create_custom_assignment(:'c', 'Words', 'vocabulary', 'A2', 'upload', null,
  '[{"id":"q1","type":"gap","prompt":"boy = ____","max_words":1},{"id":"q2","type":"gap","prompt":"hello = ____","max_words":1},{"id":"q3","type":"gap","prompt":"He ____ know","max_words":1},{"id":"q4","type":"mc","prompt":"The capital?","options":["Samarkand","Tashkent","Bukhara"]}]',
  '{"q1":{"accepted":["o‘g‘il"]},"q2":{"accepted":["привет"]},"q3":{"accepted":["doesn''t"]},"q4":{"answer":1}}', p_course => 'general') as a1 \gset
select tests.expect_fail(format('select create_custom_assignment(%L, ''Lists'', ''reading'', ''A2'', ''upload'', null, %L, %L, %L)', :'c',
  '[{"id":"q1","type":"matching","prompt":"One","group":"g"}]', '{"q1":{"answer":1}}', '[{"id":"g","options":["a","","b"]}]'), 'empty option');
select tests.assert((select course || level || skill from assignments where id = :'a1') = 'generalA2vocabulary', 'course, level and skill are three things');
:as_acad
select approve_assignment(:'a1');
:as_mentor
select assign_homework(:'a1', :'g', now() + interval '2 days') as h1 \gset
:as_student
select tests.assert(not exists (select 1 from assignment_keys), 'no key before handing in');
select tests.expect_count('select * from library_answer_keys', 0);
select save_submission(:'h1', '{"q1":"o''g''il","q2":"Привет","q3":"doesn’t","q4":1}', true);
select tests.assert((my_homework_result(:'h1')->>'score')::numeric = 100, 'all four are right');

\echo '98c. an IELTS band only for IELTS work'
:as_mentor
select tests.expect_fail(format('select create_custom_assignment(%L, ''Email'', ''writing'', ''A2'', ''upload'', null, %L, ''{}'', p_course => %L)', :'c',
  jsonb_build_array(jsonb_build_object('id', 'w1', 'type', 'open', 'prompt', 'Write', 'task', t)), co), m) from (values
  ('writing_t2', 'general', 'IELTS course'), ('writing_general_t1', 'ielts_academic', 'Task 1'), ('writing_academic_t1', 'ielts_general', 'Task 1'), ('writing_t2', 'toefl', 'unknown course')) x(t, co, m);
select create_custom_assignment(:'c', 'Email', 'writing', 'A2', 'upload', null, '[{"id":"w1","type":"open","prompt":"Write an email of 40 words"}]', '{}', p_course => 'general') as ge \gset
select create_custom_assignment(:'c', 'Essay', 'writing', 'A2', 'upload', null, '[{"id":"w1","type":"open","prompt":"Discuss","task":"writing_t2"}]', '{}', p_course => 'ielts_academic') as ie \gset
select create_custom_assignment(:'c', 'Mixed', 'writing', 'B2', 'upload', null, '[{"id":"w1","type":"open","prompt":"Discuss","task":"writing_t2"},{"id":"w2","type":"open","prompt":"Note","task":"writing_practice"}]', '{}', p_course => 'ielts_academic') as mx \gset
select create_custom_assignment(:'c', 'Older app', 'writing', 'B2', 'upload', null, '[{"id":"w1","type":"open","prompt":"Letter","task":"writing_general_t1"}]', '{}') as old \gset
select tests.assert((select content->'questions'->0->>'task' from assignments where id = :'ge') = 'writing_practice', 'General English writing is never guessed to be Task 2');
select tests.assert((select course from assignments where id = :'old') = 'ielts_general', 'the older app sends no course: the task decides');
:as_acad
select approve_assignment(x::uuid) from unnest(array[:'ge', :'ie', :'mx']) x;
:as_mentor
select assign_homework(:'ge', :'g', now() + interval '2 days') as hge \gset
select assign_homework(:'ie', :'g', now() + interval '2 days') as hie \gset
select assign_homework(:'mx', :'g', now() + interval '2 days') as hmx \gset
:as_student
select save_submission(x::uuid, '{"w1":"Dear Ali, I am fine.","w2":"Hello"}', true) from unnest(array[:'hge', :'hie', :'hmx']) x;
:as_super
create function tests.ai(p_h uuid, p_ids text[]) returns uuid language sql as $$   -- an AI result, as assessment_complete stores it
  insert into submission_assessments (center_id, submission_id, version, source, answers_hash, items, band, final_score, feedback)
  select s.center_id, s.id, 1, 'ai', md5(s.answers::text), (select jsonb_object_agg(i, '{"type":"open","band":4.5,"percent":50,"feedback":"Good","criteria":[{"name":"Lexical Resource","band":4.5,"comment":"Simple words"}]}'::jsonb) from unnest(p_ids) i), 4.5, 50, 'Good'
    from submissions s where s.homework_id = p_h returning id $$;
select tests.ai(:'hge', '{w1}') as age \gset
select tests.ai(:'hie', '{w1}') as aie \gset
select tests.ai(:'hmx', '{w1,w2}') as amx \gset
select id as sge from submissions where homework_id = :'hge' \gset
select id as sie from submissions where homework_id = :'hie' \gset
select id as smx from submissions where homework_id = :'hmx' \gset
select tests.assert((select band from submission_assessments where id = :'age') is null and (select band from submission_assessments where id = :'aie') = 4.5
  and (select band from submission_assessments where id = :'amx') is null, 'the database drops a band that does not belong there');
:as_student
select tests.assert(not my_homework_result(:'hge') ? 'assessment', 'nothing before the mentor approves');
:as_mentor
select tests.expect_fail(format('select release_assessment(%L, %L, 60, null, null, 5)', :'sge', :'age'), 'not an IELTS task');
select tests.expect_fail(format('select review_submission(%L, 60, null, 5)', :'sge'), 'not an IELTS task');
select release_assessment(:'sge', :'age');
select release_assessment(:'sie', :'aie');
select release_assessment(:'smx', :'amx');
:as_student
select tests.assert(my_homework_result(:'hge')::text !~* 'band' and my_homework_result(:'hge')->'assessment'->'items'->'w1'->'criteria'->0 = '{"name":"Lexical Resource","percent":50.00,"comment":"Simple words"}', 'General English: scores and comments, no band anywhere');
select tests.assert(my_homework_result(:'hie')->'assessment'->>'band' = '4.5' and my_homework_result(:'hie')->'assessment'->'items'->'w1'->>'band' = '4.5', 'IELTS keeps its band');
select tests.assert(not my_homework_result(:'hmx')->'assessment' ? 'band' and my_homework_result(:'hmx')->'assessment'->'items'->'w1' ? 'band'
  and not my_homework_result(:'hmx')->'assessment'->'items'->'w2' ? 'band', 'IELTS mixed with other writing: a band for the task, none for the whole');
:as_mentor
select review_submission(:'sge', 70, 'Better');
select review_submission(:'sie', 70, 'Better', 6);

\echo '98d. the answer bank'
:as_super
delete from center_library_access where center_id in (:'c', :'n');
insert into library_items (id, kind, title, skill, level_min, level_max, body_html, questions)
  select 'bank-' || i, 'article', 'Item ' || i, 'reading', 'B1', 'B2', 'Text', '[{"id":"q1","type":"mc","prompt":"Why?","options":["a","b"]}]' from generate_series(1, 12) i;
insert into library_answer_keys (item_id, answers) select 'bank-' || i, '{"q1":{"answer":1}}' from generate_series(1, 12) i;
update library_items set status = 'draft' where id = 'bank-12';
:as_new
select tests.expect_count('select * from library_answer_keys', 0);
select tests.assert(library_item_key(:'n', 'bank-1') is null and library_item_key(:'c', 'bank-1') is null, 'registering a centre gives no answers');
select tests.expect_fail(format('select platform_set_library_access(%L, true)', :'n'), 'forbidden|admins');
select tests.expect_fail(format('insert into center_library_access (center_id) values (%L)', :'n'), 'permission denied');
select assign_library_item(:'n', 'bank-' || i, :'gn', now() + interval '2 days') from generate_series(1, 10) i;
select tests.expect_fail(format('select assign_library_item(%L, ''bank-11'', %L, now() + interval ''2 days'')', :'n', :'gn'), '10 different');
select assign_library_item(:'n', 'bank-1', :'gn', now() + interval '5 days');
select tests.expect_count('select * from assignment_keys', 10);
:as_jamy
select platform_set_library_access(:'n', true); select platform_set_library_access(:'n', true);
:as_new
select tests.assert(library_item_key(:'n', 'bank-11') = '{"q1":{"answer":1}}' and library_item_key(:'n', 'bank-12') is null, 'opened: published items, one by one');
select tests.expect_count('select * from library_answer_keys', 0);
select assign_library_item(:'n', 'bank-11', :'gn', now() + interval '2 days');
:as_mentor
select tests.assert(library_item_key(:'n', 'bank-11') is null, 'another centre''s access is not mine');
select tests.expect_count('select * from center_library_access', 0);
:as_student
select tests.assert(library_item_key(:'c', 'bank-11') is null, 'never a student');
:as_jamy
select platform_set_library_access(:'c', true);
:as_student
select tests.assert(library_item_key(:'c', 'bank-11') is null, 'never a student, also when it is open');
:as_jamy
select platform_set_library_access(:'n', false);
:as_new
select tests.assert(library_item_key(:'n', 'bank-11') is null, 'closed again');
:as_super
select tests.assert((select count(*) from audit_log where table_name = 'center_library_access' and center_id = :'n' and action in ('insert', 'delete') and actor_user_id = '00000000-0000-0000-0000-000000000077') = 2, 'who opened and closed it is on record');
set role anon;
select tests.expect_fail('select library_item_key(null, ''bank-1'')', 'permission denied');
reset role;
SQL

echo '98e. the last free item, eight at once: ten and no more'
q -c "delete from homework where assignment_id in (select id from assignments where library_item_id in ('bank-10', 'bank-11') and center_id = (select id from centers where slug = 'just-registered'))" -c "delete from assignments where library_item_id in ('bank-10', 'bank-11') and center_id = (select id from centers where slug = 'just-registered')" >/dev/null
q -c "insert into library_items (id, kind, title, skill, level_min, level_max, body_html, questions) select 'race-' || i, 'article', 'R', 'reading', 'B1', 'B2', 'T', '[{\"id\":\"q1\",\"type\":\"mc\",\"prompt\":\"?\",\"options\":[\"a\",\"b\"]}]' from generate_series(1, 8) i" >/dev/null
for i in 1 2 3 4 5 6 7 8; do q -c "select tests.login('76')" -c "set role authenticated" -c "select assign_library_item(c.id, 'race-$i', g.id, now() + interval '1 day') from centers c join groups g on g.center_id = c.id where c.slug = 'just-registered'" >/dev/null 2>&1 & done; wait
[ "$(q -c "select count(*) from assignments a join centers c on c.id = a.center_id where c.slug = 'just-registered' and library_item_id is not null")" = 10 ] || fail "more or fewer than ten"

echo '98f. the way back: no row lost, the schema before, and forward again with courses'
rows() { q -c "select (select count(*) from assignments), (select count(*) from homework), (select count(*) from submission_assessments), (select count(*) from assessment_releases), (select sum(score) from submissions), (select md5(string_agg(updated_at::text, '' order by id)) from assignments)"; }
back_later; was=$(rows); q -1 -f $R >/dev/null || fail "the rollback does not run"; [ "$(rows)" = "$was" ] || fail "the rollback changed rows"
q -1 -f $M >/dev/null || fail "forward again"; [ "$(rows)" = "$was" ] || fail "0098 changed rows"
forward_later
[ "$(q -c "select string_agg(distinct course, ',' order by course) from assignments a join centers c on c.id = a.center_id where c.slug = 'homework'")" = "general,ielts_academic,ielts_general" ] || fail "courses of earlier work"
B=${DB}_base; dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $B" -c "create database $B" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do [[ "$f" > "$M" || "$f" = "$M" ]] || [[ "${PROD_SHAPE:-0}" = 1 && "$f" =~ /00(29|30)_ ]] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$B" -f "$OUT/base.sql" >/dev/null 2>"$OUT/log" || { tail -5 "$OUT/log"; fail "the migrations before do not apply"; }
dump "$B" > "$OUT/before"
for f in "$M" "$R"; do psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$f" >/dev/null; done
diff "$OUT/before" <(dump "$B") > "$OUT/log" || { head -30 "$OUT/log"; fail "the way back leaves another schema"; }
psql -q -d postgres -c "drop database $B" >/dev/null
echo "98a-98f. homework: right answers in three languages, no empty options, bands only for IELTS, a guarded answer bank, the way back"
