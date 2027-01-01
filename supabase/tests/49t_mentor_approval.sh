#!/usr/bin/env bash
# 0111: a mentor's approval keeps the AI's result, a mentor's change is always an override, everybody sees one result;
# results from before 0111 keep every byte and read right; the rollback. Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0111_mentor_approval.sql; R=rollback/0111_mentor_approval.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }
schema() { pg_dump -s -N tests -d "$DB" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
hist() { q -c "select md5(coalesce(string_agg(to_jsonb(a)::text, '' order by a.id), '')) from (select id, submission_id, version, source, items, feedback, band, final_score, exam, flags, by_criteria, based_on from submission_assessments where id in (select id from tests.old_a)) a" -c "select md5(coalesce(string_agg(to_jsonb(r)::text, '' order by r.id), '')) from assessment_releases r where id in (select id from tests.old_r)"; }
cat > "$OUT/roles.sql" <<'SQL'
\set QUIET on
\o /dev/null
\set as_owner  'reset role; select tests.login(''71''); set role authenticated;'
\set as_mentor 'reset role; select tests.login(''72''); set role authenticated;'
\set as_other  'reset role; select tests.login(''73''); set role authenticated;'
\set as_ali    'reset role; select tests.login(''74''); set role authenticated;'
\set as_parent 'reset role; select tests.login(''75''); set role authenticated;'
\set as_acad   'reset role; select tests.login(''76''); set role authenticated;'
\set as_jamy   'reset role; select tests.login(''77''); set role authenticated;'
\set as_admin  'reset role; select tests.login(''78''); set role authenticated;'
\set as_away   'reset role; select tests.login(''79''); set role authenticated;'
\set as_super  'reset role; select tests.login('''');'
:as_super
select id as c from centers where slug = 'approval' \gset
select id as g from groups where center_id = :'c' \gset
select id as ali from students where center_id = :'c' \gset
SQL

echo '111a. results made before 0111, with its faults'
schema > "$OUT/now"; back_later; q -1 -f "$R" >/dev/null || fail "back"; schema > "$OUT/before"
psql -X -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' >/dev/null || fail "the start"
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@ap.uz' from generate_series(71, 79) u;
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000077');
insert into centers (name, slug) values ('Approval', 'approval') returning id as c \gset
insert into centers (name, slug) values ('Away', 'approval-away') returning id as c2 \gset
insert into memberships (center_id, user_id, role, status, full_name) select case when u = 79 then :'c2' else :'c' end::uuid, ('00000000-0000-0000-0000-0000000000' || u)::uuid, r::member_role, 'active', r || u
  from (values (71, 'owner'), (72, 'mentor'), (73, 'mentor'), (74, 'student'), (75, 'parent'), (76, 'academic_manager'), (78, 'admin'), (79, 'mentor')) v(u, r);
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code) values (:'c', 'IELTS', 'IE') returning id as co \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) values (:'c', :'b', :'co', (select id from memberships where center_id = :'c' and full_name = 'mentor72'), 'G', 10) returning id as g \gset
insert into students (center_id, full_name, membership_id, status) values (:'c', 'Ali', (select id from memberships where center_id = :'c' and role = 'student'), 'active') returning id as ali \gset
insert into guardians (center_id, student_id, membership_id, full_name) values (:'c', :'ali', (select id from memberships where center_id = :'c' and role = 'parent'), 'Parent');
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) values (:'c', :'ali', :'g', 100000, 'active', current_date - 60);
update assessment_engines set is_current = true where version = 'assess-2026-12.3';   -- General English by the level, IELTS by bands
-- work: one row for each homework, by name
create table tests.w (n text primary key, h uuid, s uuid, ai uuid);
create table tests.old_a (id uuid); create table tests.old_r (id uuid);
create function tests.names(p_type text, p_task text, p_course text) returns text[] language sql security definer as $$ select case when p_course = 'general' then app.level_criteria(p_type) else app.task_criteria(p_task) end $$;
/** Homework, handed in, and marked by the AI through the worker's own functions. p_m: {"q1":[6,6,6.5,7]} */
create function tests.work(p_n text, p_course text, p_exam text, p_q jsonb, p_m jsonb) returns void language plpgsql security definer set search_path = public as $$
declare a uuid; h uuid; s uuid; j uuid; c uuid := (select id from centers where slug = 'approval'); m uuid := (select id from memberships where full_name = 'mentor72' and center_id = c); q jsonb; r jsonb; tk uuid := gen_random_uuid(); lv boolean := p_course = 'general';
begin
  set local session_replication_role = replica;
  insert into assignments (center_id, title, skill, level, source, course, content, created_by, approved_by, approved_at, status) values (c, p_n, 'writing', 'B1', 'upload', p_course, jsonb_strip_nulls(jsonb_build_object('exam', p_exam, 'questions', p_q)), m, m, now(), 'approved') returning id into a;
  insert into assignment_keys (assignment_id, center_id, answers) values (a, c, '{}');
  insert into homework (center_id, assignment_id, group_id, due_at, assigned_by, exam) values (c, a, (select id from groups where center_id = c), now() + interval '1 day', m, p_exam) returning id into h;
  insert into submissions (center_id, homework_id, student_id, status, submitted_at, answers) values (c, h, (select id from students where center_id = c), 'submitted', now(), (select jsonb_object_agg(x->>'id', case when x->>'type' = 'mc' then to_jsonb(0) else to_jsonb('An answer.'::text) end) from jsonb_array_elements(p_q) x)) returning id into s;
  set local session_replication_role = origin;
  insert into tests.w values (p_n, h, s, null);
  if p_m is null then return; end if;
  insert into assessment_jobs (center_id, submission_id, input_hash, status, attempts, lease_token, lease_until, started_at) select c, s, md5(answers::text), 'processing', 1, tk, now() + interval '5 minutes', now() from submissions where id = s returning id into j;
  for q in select x from jsonb_array_elements(p_q) x where x->>'type' <> 'mc' loop
    if not p_m ? (q->>'id') then perform assessment_item_save(j, tk, q->>'id', null, '{no_audio}'); continue; end if;
    r := assessment_item_save(j, tk, q->>'id', jsonb_build_object('feedback', 'AI note ' || (q->>'id'), 'corrections', '[]'::jsonb, 'criteria',
      (select jsonb_agg(jsonb_build_object('name', n, case when lv then 'mark' else 'band' end, v::numeric, 'comment', 'AI') order by o) from unnest(tests.names(q->>'type', q->>'task', p_course)) with ordinality t(n, o) join jsonb_array_elements_text(p_m->(q->>'id')) with ordinality u(v, o) using (o)))
      || case when lv then '{"scale":"level"}' else jsonb_build_object('band', (select floor(avg(v::numeric) * 2) / 2 from jsonb_array_elements_text(p_m->(q->>'id')) v)) end);
    if not (r->>'ok')::boolean then raise exception '% %: %', p_n, q->>'id', r; end if;
  end loop;
  r := assessment_complete(j, tk, '{"model":"m"}');
  if not (r->>'ok')::boolean then raise exception '%: %', p_n, r; end if;
  update tests.w set ai = (r->>'assessment_id')::uuid where n = p_n;
end $$;
/** A mentor's marks: a number is theirs, null is left as the AI gave it. */
create function tests.by(p_type text, p_task text, p_course text, variadic m numeric[]) returns jsonb language sql security definer as $$
  select jsonb_build_object('criteria', jsonb_agg(jsonb_build_object('name', n) || case when v is null then '{"ai":true}' else jsonb_build_object(case when p_course = 'general' then 'mark' else 'band' end, v) end order by o))
    from unnest(tests.names(p_type, p_task, p_course)) with ordinality t(n, o) left join unnest(m) with ordinality u(v, o) using (o) $$;
create function tests.s(p_n text) returns uuid language sql security definer as $$ select s from tests.w where n = p_n $$;
create function tests.h(p_n text) returns uuid language sql security definer as $$ select h from tests.w where n = p_n $$;
create function tests.ai(p_n text) returns uuid language sql security definer as $$ select ai from tests.w where n = p_n $$;
create function tests.cur(p_n text) returns uuid language sql security definer as $$ select (app.current_release(tests.s(p_n))).id $$;
/** What was released: kind, band, score. */
create function tests.rel(p_n text) returns text language sql security definer as $$ select concat_ws(' ', r.kind, coalesce(r.band::text, '-'), r.score) from public.assessment_releases r where r.id = tests.cur(p_n) $$;
create function tests.hash(p_n text) returns text language sql security definer as $$ select md5(to_jsonb(a)::text) from public.submission_assessments a where a.id = tests.ai(p_n) $$;
grant usage on schema tests to public; grant execute on all functions in schema tests to public;
\set w12 '[{"id":"q1","type":"open","task":"writing_general_t1","prompt":"One","marks":10},{"id":"q2","type":"open","task":"writing_t2","prompt":"Two","marks":10}]'
\set s13 '[{"id":"q1","type":"speak","task":"speaking_p1","prompt":"One","marks":10},{"id":"q2","type":"speak","task":"speaking_p2","prompt":"Two","marks":10},{"id":"q3","type":"speak","task":"speaking_p3","prompt":"Three","marks":10}]'
select tests.work('old band', 'ielts_general', null, :'w12', '{"q1":[6,6,6,6],"q2":[6,6,6,6]}');
select tests.work('old use', 'ielts_academic', null, :'s13', '{"q1":[6,6,6,6],"q2":[6.5,6.5,6.5,6.5],"q3":[6,6,6.5,6.5]}');
select tests.work('old test', 'ielts_general', 'writing', :'w12', '{"q1":[6,6,6,6],"q2":[6,6,6,6]}');
select tests.work('old open', 'ielts_academic', null, :'s13', '{"q1":[6,6,6,6],"q2":[6.5,6.5,6.5,6.5],"q3":[6,6,6.5,6.5]}');
select tests.login('72'); set role authenticated;
select release_assessment(tests.s('old band'), tests.ai('old band'), null, 'Mine', null, 7);
select release_assessment(tests.s('old test'), tests.ai('old test'), null, 'Mine', null, 7);
select review_submission(tests.s('old use'), 69.44, null, null, jsonb_build_object(':speaking', tests.by('speak', 'speaking_p1', 'ielts', 6, 6, 6.5, 6.5)));   -- "Use these marks", nothing changed: rounded to halves
reset role; select tests.login('74'); set role authenticated;
select tests.assert(my_homework_result(tests.h('old test'))#>>'{assessment,band}' = '7.0' and (my_homework_result(tests.h('old test'))#>>'{assessment,exam,band}')::numeric = 6, 'the fault: two bands on one page');
reset role; select tests.login('');
insert into tests.old_a select id from submission_assessments where submission_id in (select s from tests.w); insert into tests.old_r select id from assessment_releases where submission_id in (select s from tests.w);
SQL
hist > "$OUT/h0"
q -1 -f "$M" >/dev/null || fail "forward"; forward_later
hist | diff "$OUT/h0" - || fail "0111 changed a stored result"
schema > "$OUT/again"; diff "$OUT/now" "$OUT/again" > "$OUT/d" || { head -20 "$OUT/d"; fail "the schema differs after going back and forward"; }

cat "$OUT/roles.sql" - <<'SQL' | psql -X -q -v ON_ERROR_STOP=1 -d "$DB" || fail "0111 behaviour"
\set w12 '[{"id":"q1","type":"open","task":"writing_general_t1","prompt":"One","marks":10},{"id":"q2","type":"open","task":"writing_t2","prompt":"Two","marks":10}]'
\set s13 '[{"id":"q1","type":"speak","task":"speaking_p1","prompt":"One","marks":10},{"id":"q2","type":"speak","task":"speaking_p2","prompt":"Two","marks":10},{"id":"q3","type":"speak","task":"speaking_p3","prompt":"Three","marks":10}]'
\set s2 '[{"id":"q1","type":"speak","task":"speaking_p2","prompt":"Two","marks":10}]'
\set gen '[{"id":"q1","type":"open","prompt":"Write","marks":10},{"id":"q2","type":"speak","prompt":"Say","marks":10},{"id":"q3","type":"speak","prompt":"Say more","marks":10}]'
\set kept '{"criteria":[{"name":"Fluency and Coherence","ai":true},{"name":"Lexical Resource","ai":true},{"name":"Grammatical Range and Accuracy","ai":true},{"name":"Pronunciation","ai":true}]}'

\echo '111b. results from before: one band for the student and the parent, not one byte changed'
:as_ali
select tests.assert(my_homework_result(tests.h('old test'))#>>'{assessment,band}' = '7.0' and not my_homework_result(tests.h('old test'))->'assessment' ? 'exam' and (my_homework_result(tests.h('old test'))#>'{assessment,items}')::text !~ 'band|criteria', 'the mentor''s band alone');
select tests.assert(my_homework_result(tests.h('old test'))#>>'{assessment,items,q1,feedback}' = 'AI note q1', 'what the AI wrote stays');
:as_parent select tests.assert((child_exam_results(:'ali')->tests.h('old test')::text->>'band')::numeric = 7 and child_exam_results(:'ali')->tests.h('old test')::text->'estimate' in ('null'), 'and for the parent');

\echo '111c. approving, in every way there is, keeps the AI''s band and score'
:as_super
select tests.work('sp', 'ielts_academic', null, :'s13', '{"q1":[6,6,6,6],"q2":[6.5,6.5,6.5,6.5],"q3":[6,6,6.5,6.5]}');
select tests.work('sp test', 'ielts_academic', 'speaking', :'s13', '{"q1":[6,6,6,6],"q2":[6.5,6.5,6.5,6.5],"q3":[6,6,6.5,6.5]}');
select tests.work('wr', 'ielts_general', null, :'w12', '{"q1":[4,4,4,4],"q2":[8,8,8,8]}');
select tests.work('wr test', 'ielts_general', 'writing', :'w12', '{"q1":[6,6,6,6],"q2":[6,6,6,6]}');
select tests.work('gen', 'general', null, :'gen', '{"q1":[3,3.5,4,3],"q2":[3,3,3,3.5],"q3":[3.5,3,4,3]}');
-- means 6.1667, 6.1667, 6.3333, 6.3333: 25 / 4 = 6.25, so 6.0 and 69.44
select tests.assert((select bool_and(band = 6 and final_score = 69.44 and exam->>'policy' = 'jamy-speaking-test-1.1.0' and scoring_policy = 'jamy-result-1.1.0' and flags = '{}') and count(*) = 2 from submission_assessments where id in (tests.ai('sp'), tests.ai('sp test'))), 'Speaking counts the same as homework and as a timed test');
select tests.hash('sp') as h1, tests.hash('wr') as h2, tests.hash('gen') as h3 \gset
select count(*) as n0 from submission_assessments \gset
:as_mentor
select correct_assessment(tests.s('sp'), tests.ai('sp'), jsonb_build_object(':speaking', :'kept'::jsonb), 69.44, null, null, 6) as r1 \gset
select tests.assert(tests.rel('sp') = 'approved 6.0 69.44', 'used and not changed: approved');
select tests.assert(correct_assessment(tests.s('sp'), tests.ai('sp'), jsonb_build_object(':speaking', :'kept'::jsonb), 69.44, null, null, 6) = :'r1', 'twice: once');
select correct_assessment(tests.s('wr'), tests.ai('wr'), jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 4, 4, 4, 4), 'q2', tests.by('open', 'writing_t2', 'ielts', 8, 8, 8, 8)), 66.66, null, null, 6.5);   -- an older app: the same marks, 0.01 lower
select tests.assert(tests.rel('wr') = 'approved 6.5 66.67', 'the same marks chosen again: approved, with the exact score');
select correct_assessment(tests.s('gen'), tests.ai('gen'), jsonb_build_object('q1', tests.by('open', null, 'general', null, null, null, null), ':speaking', tests.by('speak', null, 'general', null, null, null, null)));
:as_super
select tests.assert(tests.rel('gen') = (select 'approved - ' || final_score from submission_assessments where id = tests.ai('gen')), 'General English: the AI''s own percentage, no band');
select tests.assert(:'h1' = tests.hash('sp') and :'h2' = tests.hash('wr') and :'h3' = tests.hash('gen'), 'the AI''s results are untouched');
select tests.assert((select count(*) = :n0 from submission_assessments), 'the AI''s own results were released, no copies');
select tests.work('note', 'ielts_academic', null, :'s13', '{"q1":[6,6,6,6],"q2":[6.5,6.5,6.5,6.5],"q3":[6,6,6.5,6.5]}');
:as_mentor select correct_assessment(tests.s('note'), tests.ai('note'), jsonb_build_object(':speaking', :'kept'::jsonb || '{"feedback":"Speak up."}'));
:as_super select tests.assert(tests.rel('note') = 'approved 6.0 69.44' and (select not m.by_criteria and m.items - ':speaking' = a.items and m.exam = a.exam and m.items#>>'{:speaking,feedback}' = 'Speak up.' from submission_assessments m join submission_assessments a on a.id = m.based_on where m.submission_id = tests.s('note')), 'only a note: approved, the AI''s marks with the mentor''s words');
:as_ali select tests.assert(my_homework_result(tests.h('note'))#>>'{assessment,items,:speaking,feedback}' = 'Speak up.', 'the student reads it');
:as_ali select tests.assert((my_homework_result(tests.h('sp'))#>>'{assessment,band}')::numeric = 6 and (my_homework_result(tests.h('sp'))#>>'{assessment,exam,band}')::numeric = 6 and my_homework_result(tests.h('sp'))->>'score' = '69.44', 'the student has the AI''s result');

\echo '111d. a change of the band, the score or one criterion is an override, also when the percentage stays'
:as_mentor
-- Speaking: 7 in place of 6.1667 for Fluency, the rest as the AI gave it: (21 + 18.5 + 19 + 19) / 12 = 6.458
select correct_assessment(tests.s('sp'), tests.ai('sp'), jsonb_build_object(':speaking', tests.by('speak', 'speaking_p1', 'ielts', 7, null, null, null)), null, 'Mine', tests.cur('sp'));
select tests.assert(tests.rel('sp') = 'override 6.0 71.76', 'the others stay exact: ' || tests.rel('sp'));
select correct_assessment(tests.s('wr'), tests.ai('wr'), jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 3, null, null), 'q2', tests.by('open', 'writing_t2', 'ielts', null, null, null, null)), 66.67, null, tests.cur('wr'), 6.5);
select tests.assert(tests.rel('wr') = 'override 6.5 66.67', 'other criteria, the same percentage: an override');
select release_assessment(tests.s('wr test'), tests.ai('wr test'), null, null, null, 7);
select tests.assert(tests.rel('wr test') = 'override 7.0 66.67', 'only the band');
select correct_assessment(tests.s('gen'), tests.ai('gen'), jsonb_build_object('q1', tests.by('open', null, 'general', 4, 3, 3.5, 3), ':speaking', tests.by('speak', null, 'general', null, null, null, null)), null, null, tests.cur('gen'));
:as_super
select tests.assert(tests.rel('gen') = (select 'override - ' || final_score from submission_assessments where id = tests.ai('gen')), 'marks for the level: the same sum, another opinion');
select tests.assert((select array_agg(l.new_data->>'kind' order by l.id) = '{approved,override}' and bool_and(l.actor_user_id = '00000000-0000-0000-0000-000000000072') from audit_log l where l.table_name = 'assessment_releases' and l.row_id in (select id from assessment_releases where submission_id = tests.s('wr'))), 'both are in the audit log, with who did it');
select tests.assert((select array_agg(kind::text order by created_at) = '{approved,override}' from assessment_releases where submission_id = tests.s('wr')) and (select reviewed_via::text = 'override' from submissions where id = tests.s('wr')), 'both steps are in the history');
select tests.assert(:'h1' = tests.hash('sp') and :'h2' = tests.hash('wr') and :'h3' = tests.hash('gen'), 'and the AI''s results are still untouched');
select tests.expect_fail(format('update submission_assessments set band = 9 where id = %L', tests.ai('sp')), '');
select tests.expect_fail(format('delete from assessment_releases where submission_id = %L', tests.s('sp')), '');

\echo '111e. the student, the parent, the mentor and the academic manager: one result'
create function tests.one(p_n text) returns text language sql security definer as $$ select r.band || '/' || r.score from public.assessment_releases r where r.id = tests.cur(p_n) $$; grant execute on function tests.one(text) to public;
:as_ali select tests.assert((select bool_and(concat_ws('/', x#>>'{assessment,band}', x->>'score') = tests.one(n) and coalesce((x#>>'{assessment,exam,band}')::numeric = (x#>>'{assessment,band}')::numeric, true)) from (select n, my_homework_result(tests.h(n)) x from unnest(array['sp', 'wr', 'wr test', 'old band', 'old use', 'old test']) n) y), 'the student');
select tests.assert(not my_homework_result(tests.h('wr test'))->'assessment' ? 'exam' and (my_homework_result(tests.h('wr test'))#>>'{assessment,by_hand}')::boolean and (my_homework_result(tests.h('wr test'))#>'{assessment,items}')::text !~ 'band|criteria', 'no trace of the AI''s 6.0 beside the mentor''s 7.0');
select tests.assert(my_homework_result(tests.h('sp'))#>>'{assessment,items,:speaking,criteria,0,band}' = '7' and my_homework_result(tests.h('sp'))#>>'{assessment,items,:speaking,criteria,1,band}' = '6.17', 'the marks of the final result, each as it is');
:as_parent select tests.assert((select x->>'band' = split_part(tests.one('wr test'), '/', 1) and x->'estimate' = 'null' from (select child_exam_results(:'ali')->tests.h('wr test')::text x) y), 'the parent: a test');
select tests.assert((select bool_and(coalesce(x->tests.h(n)::text->>'band' = split_part(tests.one(n), '/', 1), false)) and x->tests.h('note')::text->>'by_hand' = 'false' and x->tests.h('wr')::text->>'by_hand' = 'true' and not x ? tests.h('gen')::text
  from (select child_exam_results(:'ali') x) y, unnest(array['sp', 'sp test', 'wr', 'note', 'old band', 'old use']) n where n <> 'sp test' group by x), 'the parent: ordinary homework too, and who gave the band');
select tests.assert((select bool_and(s.score::text = split_part(tests.one(n), '/', 2)) from unnest(array['sp', 'wr', 'wr test']) n join submissions s on s.id = tests.s(n)), 'the parent: the score');
\set staff 'select tests.assert((select bool_and(a.band || ''/'' || a.final_score = tests.one(n) and s.score = a.final_score) and count(*) = 3 from unnest(array[''sp'', ''wr'', ''wr test'']) n join assessment_releases r on r.id = tests.cur(n) join submission_assessments a on a.id = r.assessment_id join submissions s on s.id = r.submission_id), ''staff'');'
:as_mentor :staff
:as_acad :staff
:as_owner :staff

\echo '111f. half a form is refused, and nothing is filled in silently'
:as_super
select tests.work('half', 'ielts_academic', null, :'s13', '{"q1":[6,6,6,6],"q2":[6.5,6.5,6.5,6.5]}');   -- the AI could not hear one answer
select tests.work('hand', 'ielts_general', null, :'w12', null);
select tests.assert((select band is null and final_score is null and 'incomplete' = any (flags) from submission_assessments where id = tests.ai('half')), 'an answer without a mark: no band');
select count(*) as n1 from submission_assessments \gset
:as_mentor
select tests.expect_fail(format('select correct_assessment(%L, %L, %L)', tests.s('wr'), tests.ai('wr'), i), m) from (values
  (jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 5, 5, 5)), 'every criterion'),   -- Task 2 is missing
  (jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 5, 5, 5), 'q2', tests.by('open', 'writing_t2', 'ielts', 5, 5, 5, 5) #- '{criteria,3}'), 'every criterion'),
  (jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 5, 5, 5), 'q2', jsonb_set(tests.by('open', 'writing_t2', 'ielts', 5, 5, 5, 5), '{criteria,3,band}', 'null')), 'every criterion'),
  (jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 5, 5, 5.2), 'q2', tests.by('open', 'writing_t2', 'ielts', 5, 5, 5, 5)), 'steps of 0.5'),
  ('{}', 'could not be read|every criterion'), ('{"q9":{"criteria":[]}}', 'could not be read')) x(i, m);
select tests.expect_fail(format('select correct_assessment(%L, %L, %L)', tests.s('half'), tests.ai('half'), jsonb_build_object(':speaking', :'kept'::jsonb)), 'every criterion');   -- nothing to leave to the AI
select tests.expect_fail(format('select correct_assessment(%L, %L, %L, null, null, %L, 8)', tests.s('wr'), tests.ai('wr'), jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 5, 5, 5), 'q2', tests.by('open', 'writing_t2', 'ielts', 5, 5, 5, 5)), tests.cur('wr')), 'does not fit the criteria');
select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', tests.s('hand'), jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 5, 5, 5))), 'every criterion');
select tests.expect_fail(format('select review_submission(%L, 60, null, null, %L)', tests.s('hand'), jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 5, 5, null), 'q2', tests.by('open', 'writing_t2', 'ielts', 5, 5, 5, 5))), 'every criterion');
select tests.expect_fail(format('select correct_assessment(%L, %L, %L)', tests.s('wr'), tests.ai('wr'), jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 5, 5, 5, 5), 'q2', tests.by('open', 'writing_t2', 'ielts', 5, 5, 5, 5))), 'changed by someone else');   -- an old page
:as_super select tests.assert((select count(*) = :n1 from submission_assessments), 'nothing was stored');
:as_mentor
select review_submission(tests.s('hand'), 66.66, null, null, jsonb_build_object('q1', tests.by('open', 'writing_general_t1', 'ielts', 4, 4, 4, 4), 'q2', tests.by('open', 'writing_t2', 'ielts', 8, 8, 8, 8)));
select tests.assert(tests.rel('hand') = 'manual 6.5 66.67', 'without the AI: by hand, whole and exact');

\echo '111g. one part of Speaking: criteria and feedback, no band'
:as_super select tests.work('part', 'ielts_academic', null, :'s2', '{"q1":[6,6,6.5,7]}');
:as_mentor select release_assessment(tests.s('part'), tests.ai('part'));
:as_ali
select tests.assert((select not x ? 'band' and not x#>'{items,q1}' ? 'band' and jsonb_array_length(x#>'{items,q1,criteria}') = 4 and x#>>'{items,q1,feedback}' = 'AI note q1' and not x->'exam' ? 'band' and (x#>>'{exam,partial}')::boolean from (select my_homework_result(tests.h('part'))->'assessment' x) y), 'no whole-test band');
:as_parent select tests.assert((select x->'band' = 'null' and x#>>'{estimate,partial}' = 'true' and not x->'estimate' ? 'band' from (select child_exam_results(:'ali')->tests.h('part')::text x) y), 'nor for the parent');

\echo '111h. who may, and who may not'
\set try 'select tests.expect_fail(format(''select correct_assessment(%L, %L, %L)'', tests.s(''sp''), tests.ai(''sp''), jsonb_build_object('':speaking'', :''kept''::jsonb)), ''forbidden'');'
:as_other :try
:as_ali :try
:as_parent :try
:as_admin :try
:as_away :try
:as_away select tests.expect_count(format('select 1 from submission_assessments where submission_id = %L', tests.s('sp')), 0);
:as_ali select tests.expect_count('select 1 from submission_assessments', 0);
:as_parent select tests.expect_count('select 1 from submission_assessments', 0);
:as_super set role anon; select tests.expect_fail(format('select correct_assessment(%L, %L, %L)', tests.s('sp'), tests.ai('sp'), '{}'), 'permission denied');
:as_mentor select tests.expect_fail(format('select correct_assessment(%L, %L, %L)', tests.s('sp'), tests.ai('wr'), '{}'), 'forbidden');   -- another work's result
select tests.expect_fail('select app.mentor_marks(null, null, null, null)', 'permission denied');

\echo '111i. comparing the AI with the mentors: real corrections only'
:as_super
create temp table p as select * from app.ai_pairs() where submission_id in (select s from tests.w);
select tests.assert((select count(*) = 0 from p where submission_id = tests.s('old use')), 'the old "use" with nothing changed is not an opinion');
select tests.assert((select count(*) = 1 and min(ai) = 6 and min(mentor) = 7 and min(criterion) = 'Overall' from p where submission_id = tests.s('old test')), 'a band of the mentor''s own');
select tests.assert((select count(*) = 5 and bool_and(case criterion when 'Fluency and Coherence' then ai = 6.17 and mentor = 7 else ai = mentor end) from p where submission_id = tests.s('sp')), 'the correction, not the approval before it; what was left to the AI does not differ');
select tests.assert((select count(*) filter (where ai <> mentor) = 2 from p where submission_id = tests.s('wr')), 'two criteria');
select tests.assert((select count(*) = 0 from p where submission_id in (tests.s('part'), tests.s('hand'), tests.s('half'))), 'approved, or without the AI: none');
:as_jamy select tests.assert(platform_ai_agreement()->'rows' is not null and jsonb_array_length(ai_calibration_export('assess-2026-12.2')) > 0, 'the reports open');
:as_mentor select tests.expect_fail('select platform_ai_agreement()', 'forbidden');
SQL
hist | diff "$OUT/h0" - || fail "a result from before changed"
echo "111a-111i pass"

echo '111j. the way back with results made by 0111, and forward again: no result changes'
q -c "truncate tests.old_a, tests.old_r; insert into tests.old_a select id from submission_assessments; insert into tests.old_r select id from assessment_releases" >/dev/null
hist > "$OUT/h1"; back_later; q -1 -f "$R" >/dev/null || fail "rollback"
hist | diff "$OUT/h1" - || fail "the rollback changed a result"
[ "$(q -c "select to_regprocedure('app.mentor_marks(uuid,jsonb,jsonb,jsonb)') is null and to_regprocedure('app.result_policy()') is null and count(*) filter (where scoring_policy is not null) > 0 from submission_assessments")" = t ] || fail "not rolled back, or the note on the policy was lost"
# the column stays while results name their policy; everything else is as it was. Commas move with the last column, so without them
schema | grep -v 'scoring_policy text\|submission_assessments_scoring_policy_check' | tr -d , > "$OUT/b2"
diff <(grep -v 'scoring_policy text\|submission_assessments_scoring_policy_check' "$OUT/before" | tr -d ,) "$OUT/b2" > "$OUT/d" || { head -20 "$OUT/d"; fail "the schema differs from the one before"; }
q -1 -f "$M" >/dev/null || fail "forward again"; forward_later
hist | diff "$OUT/h1" - || fail "going forward changed a result"
echo "PASS 0111 mentor approval"
