#!/usr/bin/env bash
# 0100: pictures, figures and files in homework, who may open them, and the
# teacher's own recording; and the rollback. Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0100_homework_materials.sql; R=rollback/0100_homework_materials.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
# migrations after this one go back first, as they would for real, and forward again at the end
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0100 behaviour"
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
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@hm.uz' from generate_series(71, 77) u;
insert into centers (name, slug) values ('Materials', 'materials') returning id as c \gset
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
insert into centers (name, slug) values ('Elsewhere', 'elsewhere') returning id as c2 \gset
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000078', 'u78@hm.uz');
insert into memberships (center_id, user_id, role, status, full_name) values (:'c2', '00000000-0000-0000-0000-000000000078', 'mentor', 'active', 'Stranger') returning id as ms \gset
\set as_stranger 'reset role; select tests.login(''78''); set role authenticated;'
select :'c' || '/' || gen_random_uuid() || '.png' as pic, :'c' || '/' || gen_random_uuid() || '.jpg' as map, :'c' || '/' || gen_random_uuid() || '.pdf' as pdf, :'c' || '/' || gen_random_uuid() || '.docx' as doc,
       :'c' || '/' || gen_random_uuid() || '.png' as spare, :'c' || '/' || gen_random_uuid() || '.png' as chart, :'c2' || '/' || gen_random_uuid() || '.png' as theirs, :'c' || '/' || gen_random_uuid() || '.m4a' as m4a, :'c' || '/' || gen_random_uuid() || '.ogg' as ogg \gset

\echo '100a. who may put a file there'
:as_mentor
insert into storage.objects (bucket_id, name) select 'homework-files', x from unnest(array[:'pic', :'map', :'pdf', :'doc', :'spare', :'chart']) x;
insert into storage.objects (bucket_id, name) values ('listening-audio', :'m4a');
select tests.expect_fail(format('insert into storage.objects (bucket_id, name) values (''homework-files'', %L)', :'theirs'), 'row-level security');
select tests.expect_fail(format('insert into storage.objects (bucket_id, name) values (''homework-files'', %L)', replace(:'pic', '.png', '.svg')), 'row-level security');
select tests.expect_fail(format('insert into storage.objects (bucket_id, name) values (''homework-files'', %L)', replace(:'pic', '.png', '.html')), 'row-level security');
select tests.expect_fail(format('insert into storage.objects (bucket_id, name) values (''listening-audio'', %L)', :'ogg'), 'row-level security');
:as_ali
select tests.expect_fail(format('insert into storage.objects (bucket_id, name) values (''homework-files'', %L)', :'c' || '/' || gen_random_uuid() || '.png'), 'row-level security');
:as_stranger
insert into storage.objects (bucket_id, name) values ('homework-files', :'theirs');
select tests.expect_count(format('select * from storage.objects where bucket_id = ''homework-files'' and name <> %L', :'theirs'), 0);

\echo '100b. saving: pictures and figures on questions and lists, files, the recording'
select jsonb_build_array(jsonb_build_object('path', :'pdf', 'name', 'Worksheet.pdf'), jsonb_build_object('path', :'doc', 'name', 'Notes.docx')) as files,
       jsonb_build_array(jsonb_build_object('id', 'q1', 'type', 'mc', 'prompt', 'What is it?', 'options', '["a","b"]'::jsonb, 'image', jsonb_build_object('path', :'pic', 'alt', 'A bridge', 'w', 800, 'h', 600)),
         jsonb_build_object('id', 'q2', 'type', 'matching', 'prompt', 'The library', 'group', 'g1'),
         jsonb_build_object('id', 'q3', 'type', 'gap', 'prompt', 'The biggest share is ____', 'data', '{"chart":"pie","columns":["Fuel","%"],"rows":[["Gas","60"],["Sun","40"]]}'::jsonb),
         jsonb_build_object('id', 'q4', 'type', 'open', 'prompt', 'Describe the process', 'data', jsonb_build_object('chart', 'process', 'columns', '["Step","What happens"]'::jsonb, 'rows', jsonb_build_array(jsonb_build_array('1', repeat('x', 150)))))) as qs,
       jsonb_build_array(jsonb_build_object('id', 'g1', 'instructions', 'Label the map', 'options', '["A","B","C"]'::jsonb, 'image', jsonb_build_object('path', :'map', 'alt', 'A town map'))) as gs \gset
\set key '{"q1":{"answer":0},"q2":{"answer":1},"q3":{"accepted":["gas"]},"q4":{}}'
:as_mentor
select create_custom_assignment(:'c', 'With everything', 'reading', 'B1', 'upload', 'Read.', :'qs', :'key', :'gs', p_files => :'files') as a \gset
select create_custom_assignment(:'c', 'My recording', 'listening', 'B1', 'upload', 'The script', '[{"id":"q1","type":"gap","prompt":"____"}]', '{"q1":{"accepted":["one"]}}', p_audio_path => :'m4a') as al \gset
select tests.expect_count(format('select * from assignment_files where assignment_id = %L', :'a'), 4);
:as_super
select tests.assert((select content->'files' = :'files'::jsonb and content->'questions'->0->'image'->>'alt' = 'A bridge' and content->'questions'->2->'data'->>'chart' = 'pie' and content->'groups'->0->'image'->>'path' = :'map' from assignments where id = :'a'), 'all of it is kept');
select tests.assert((select content->>'audio_path' = :'m4a' and content->>'passage' is null from assignments where id = :'al') and (select transcript from assignment_keys where assignment_id = :'al') = 'The script', 'the script stays with the key');
:as_mentor
create function pg_temp.save(q jsonb, g jsonb default '[]', f jsonb default '[]') returns text language sql as $$ select format('select create_custom_assignment(%L, ''Bad one'', ''reading'', ''B1'', ''upload'', null, %L, ''{"q1":{"answer":0}}'', %L, p_files => %L)', current_setting('t.c'), q, g, f) $$;
select set_config('t.c', :'c', false);
select '[{"id":"q1","type":"mc","prompt":"1","options":["a","b"]}]' as one \gset
select tests.expect_fail(pg_temp.save(jsonb_set(:'one', '{0,image}', jsonb_build_object('path', :'theirs'))), 'not found');
select tests.expect_fail(pg_temp.save(jsonb_set(:'one', '{0,image}', jsonb_build_object('path', :'c' || '/' || gen_random_uuid() || '.png'))), 'not found');
select tests.expect_fail(pg_temp.save(jsonb_set(:'one', '{0,image}', jsonb_build_object('path', :'pdf'))), 'picture of question 1 is not valid');
select tests.expect_fail(pg_temp.save(jsonb_set(:'one', '{0,image}', '{"path":"https://example.com/x.png"}')), 'not valid');
select tests.expect_fail(pg_temp.save(jsonb_set(:'one', '{0,image}', jsonb_build_object('path', :'pic', 'onload', 'x'))), 'not valid');
select tests.expect_fail(pg_temp.save(jsonb_set(:'one', '{0,data}', '{"chart":"radar","columns":["a","b"],"rows":[["1","2"]]}')), 'not valid');
select tests.expect_fail(pg_temp.save(jsonb_set(:'one', '{0,data}', '{"chart":"process","columns":["a","b","c"],"rows":[["1","2","3"]]}')), 'two columns');
select tests.expect_fail(pg_temp.save(:'one', f => jsonb_build_array(jsonb_build_object('path', :'theirs', 'name', 'x'))), 'not found');
select tests.expect_fail(pg_temp.save(:'one', f => jsonb_build_array(jsonb_build_object('path', :'pdf'))), 'files are not valid');
select tests.expect_fail(pg_temp.save(:'one', f => (select jsonb_agg(jsonb_build_object('path', :'pdf', 'name', 'x')) from generate_series(1, 11))), '10 files');
select tests.expect_fail(format('insert into assignment_files (center_id, assignment_id, path) values (%L, %L, %L)', :'c', :'a', :'spare'), 'permission denied');

\echo '100c. who may open a file'
:as_acad
select approve_assignment(x::uuid) from unnest(array[:'a', :'al']) x;
:as_ali
select tests.expect_count('select * from storage.objects', 0);
:as_mentor
select set_homework(:'a', :'g', now() + interval '1 day', null, array[:'ali']::uuid[]) as h \gset
select set_homework(:'al', :'g', now() + interval '1 day', null, array[:'ali']::uuid[]) as hl \gset
:as_ali
select tests.expect_count('select * from storage.objects where bucket_id = ''homework-files''', 4);
select tests.expect_count('select * from storage.objects where bucket_id = ''listening-audio''', 1);
select tests.expect_count('select * from assignment_files', 0);
:as_bek
select tests.expect_count('select * from storage.objects', 0);
:as_parent
select tests.expect_count('select * from storage.objects', 0);
:as_stranger
select tests.expect_count(format('select * from storage.objects where bucket_id <> ''library-audio'' and name <> %L', :'theirs'), 0);
select tests.expect_count('select * from assignment_files', 0);
:as_mentor
select withdraw_homework(:'h', 'Wrong one');
:as_ali
select tests.expect_count('select * from storage.objects where bucket_id = ''homework-files''', 0);

\echo '100d. a test shows its picture only once it is opened; the marker gets the description'
:as_acad
select create_custom_assignment(:'c', 'Writing test', 'writing', 'B2', 'upload', null, jsonb_build_array(
  jsonb_build_object('id', 'q1', 'type', 'open', 'task', 'writing_academic_t1', 'prompt', 'The map shows a village.', 'image', jsonb_build_object('path', :'chart', 'alt', 'Two maps: 2000 and 2020')),
  jsonb_build_object('id', 'q2', 'type', 'open', 'task', 'writing_t2', 'prompt', 'Discuss.')), '{}', p_exam => 'writing', p_course => 'ielts_academic') as aw \gset
select approve_assignment(:'aw');
:as_mentor
select set_homework(:'aw', :'g', now() + interval '1 day') as hw \gset
:as_ali
select tests.expect_count(format('select * from storage.objects where name = %L', :'chart'), 0);
select start_exam(:'hw');
select tests.expect_count(format('select * from storage.objects where name = %L', :'chart'), 1);
:as_bek
select tests.expect_count(format('select * from storage.objects where name = %L', :'chart'), 0);
:as_super
select tests.assert((select start_exam is not null from (select 1) x, lateral (select app.exam_state(id) as start_exam from submissions where homework_id = :'hw' and started_at is not null) y), 'the state is there');
select tests.assert(pg_get_functiondef('assessment_input(uuid,uuid)'::regprocedure) ~ 'Picture, described by the teacher', 'the description goes to the marker');

\echo '100e. editing, copying and cleaning up'
:as_mentor
select create_custom_assignment(:'c', 'To change', 'reading', 'B1', 'upload', null, jsonb_set(:'one', '{0,image}', jsonb_build_object('path', :'spare')), '{"q1":{"answer":0}}') as e \gset
delete from storage.objects where name = :'spare';
select tests.expect_count(format('select * from storage.objects where name = %L', :'spare'), 1);
select update_custom_assignment(:'e', 'To change', 'reading', 'B1', null, :'one', '{"q1":{"answer":0}}', p_files => :'files');
select tests.assert((select array_agg(path order by path) from assignment_files where assignment_id = :'e') = (select array_agg(x order by x) from unnest(array[:'pdf', :'doc']) x), 'the list follows the content');
select save_assignment_draft(:'c', null, 'upload', jsonb_build_object('title', 'x', 'questions', jsonb_build_array(jsonb_build_object('image', jsonb_build_object('path', :'spare'))))) as d \gset
delete from storage.objects where name = :'spare';
select tests.expect_count(format('select * from storage.objects where name = %L', :'spare'), 1);
select delete_assignment_draft(:'d');
:as_acad
delete from storage.objects where name = :'spare';
select tests.expect_count(format('select * from storage.objects where name = %L', :'spare'), 1);
:as_mentor
delete from storage.objects where name = :'spare';
select tests.expect_count(format('select * from storage.objects where name = %L', :'spare'), 0);
:as_super
select tests.assert((select count(*) from pg_trigger where tgname = 'assignments_files') = 1, 'the trigger is there');
SQL

echo '100f. the way back: stops while files are in use, then restores the schema'
back_later
if q -1 -f $R >/dev/null 2>&1; then fail "the rollback did not stop"; fi
q -c "set session_replication_role = replica" -c "update assignments set content = content - 'files' - 'audio_path' - 'questions' - 'groups' where content::text ~ '\.(png|jpg|pdf|docx|m4a)'" -c "delete from assignment_files" -c "delete from storage.objects where bucket_id = 'homework-files' or name ~ '\.m4a$'" >/dev/null
rows() { q -c "select (select count(*) from assignments), (select count(*) from homework), (select count(*) from submissions), (select md5(string_agg(content::text, '' order by id)) from assignments)"; }
was=$(rows); q -1 -f $R >/dev/null 2>&1 || fail "the rollback does not run"; [ "$(rows)" = "$was" ] || fail "the rollback changed rows"
q -1 -f $M >/dev/null || fail "forward again"; [ "$(rows)" = "$was" ] || fail "0100 changed rows"
forward_later
B=${DB}_base; dump() { pg_dump -s -d "$1" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
psql -q -d postgres -c "set client_min_messages = warning" -c "drop database if exists $B" -c "create database $B" >/dev/null
{ cat tests/00_supabase_stub.sql; for f in migrations/*.sql; do [[ "$f" > "$M" || "$f" = "$M" ]] || [[ "${PROD_SHAPE:-0}" = 1 && "$f" =~ /00(29|30)_ ]] || echo "\\i $f"; done; } > "$OUT/base.sql"
psql -q -v ON_ERROR_STOP=1 -d "$B" -f "$OUT/base.sql" >/dev/null 2>"$OUT/log" || { tail -5 "$OUT/log"; fail "the migrations before do not apply"; }
dump "$B" > "$OUT/before"
for f in "$M" "$R"; do psql -q -1 -v ON_ERROR_STOP=1 -d "$B" -f "$f" >/dev/null; done
diff "$OUT/before" <(dump "$B") > "$OUT/log" || { head -30 "$OUT/log"; fail "the way back leaves another schema"; }
psql -q -d postgres -c "drop database $B" >/dev/null
echo "100a-100f. pictures, figures, files and recordings: who may store and open them, what is refused, the way back"
