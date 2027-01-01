#!/usr/bin/env bash
# 0103: no AI mark without the chart, the supervised beta (checks, switch, centres, privacy), mentors' corrections
# beside the AI's marks, keeping; and the rollback. Own copy of the database ($DB).
set -euo pipefail
cd "$(dirname "$0")/.."
M=migrations/0103_visual_and_beta.sql; R=rollback/0103_visual_and_beta.down.sql
DB=${DB:?run through supabase/tests/run.sh}
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
fail() { echo "FAIL: $1"; exit 1; }
q() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
later() { for f in migrations/*.sql; do [[ "$f" > "$M" ]] && echo "$f"; done; true; }
back_later() { for f in $(later | sort -r); do q -1 -f "rollback/$(basename "${f%.sql}").down.sql" >/dev/null || fail "the way back of $f"; done; }
forward_later() { for f in $(later); do q -1 -f "$f" >/dev/null || fail "$f forward again"; done; }

psql -q -v ON_ERROR_STOP=1 -d "$DB" <<'SQL' || fail "0103 behaviour"
\set QUIET on
\o /dev/null
\set as_owner  'reset role; select tests.login(''71''); set role authenticated;'
\set as_mentor 'reset role; select tests.login(''72''); set role authenticated;'
\set as_other  'reset role; select tests.login(''73''); set role authenticated;'
\set as_ali    'reset role; select tests.login(''74''); set role authenticated;'
\set as_jamy   'reset role; select tests.login(''77''); set role authenticated;'
\set as_server 'reset role; select tests.login(''''); set role service_role;'
\set as_super  'reset role; select tests.login('''');'
:as_super
delete from active_roles;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || u)::uuid, 'u' || u || '@vb.uz' from generate_series(71, 77) u;
insert into platform_admins (user_id) values ('00000000-0000-0000-0000-000000000077');
insert into centers (name, slug) values ('Beta', 'beta-hw') returning id as c \gset
insert into centers (name, slug) values ('No beta', 'no-beta-hw') returning id as c2 \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000071', 'owner', 'active', 'Owner');
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000072', 'mentor', 'active', 'Mentor') returning id as mm \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000073', 'mentor', 'active', 'Other') returning id as mo \gset
insert into memberships (center_id, user_id, role, status, full_name) values (:'c', '00000000-0000-0000-0000-000000000074', 'student', 'active', 'Ali') returning id as ma \gset
insert into branches (center_id, name) values (:'c', 'B') returning id as b \gset
insert into courses (center_id, name, code) values (:'c', 'IELTS', 'IE') returning id as co \gset
insert into groups (center_id, branch_id, course_id, mentor_id, name, capacity) values (:'c', :'b', :'co', :'mm', 'G', 10) returning id as g \gset
insert into students (center_id, full_name, membership_id, status) values (:'c', 'Ali', :'ma', 'active') returning id as ali \gset
insert into enrollments (center_id, student_id, group_id, monthly_fee, status, start_date) values (:'c', :'ali', :'g', 100000, 'active', tests.today() - 60);
insert into ai_plans (code, name, assessments_per_day, assessments_per_month, monthly_budget_usd, features) values ('vb', 'VB', 100, 1000, 100, '{assessment}');
insert into center_ai_limits (center_id, plan_code) values (:'c', 'vb');
update centers set assessment_enabled = true where id = :'c';
update app.ai_total set cap_usd = 1000, speaking_on = true;
create function tests.crit(p_names text[], p_key text, m numeric[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('name', n, p_key, x, 'comment', 'AI on ' || n)) from unnest(p_names, m) t(n, x) $$;
create function tests.hw(p_g uuid, p_c uuid, p_course text, p_level text, p_q jsonb, p_files jsonb default null) returns uuid language plpgsql as $$
declare a uuid; h uuid; begin
  insert into public.assignments (center_id, title, skill, level, source, course, content, created_by, approved_by, approved_at, status) values (p_c, 'W', 'writing', p_level::public.cefr_level, 'upload', p_course, jsonb_strip_nulls(jsonb_build_object('questions', p_q, 'files', p_files)), (select id from public.memberships where center_id = p_c and role = 'mentor' order by created_at limit 1), (select id from public.memberships where center_id = p_c and role = 'mentor' order by created_at limit 1), now(), 'approved') returning id into a;
  insert into public.assignment_keys (assignment_id, center_id, answers) values (a, p_c, '{}');
  insert into public.homework (center_id, assignment_id, group_id, due_at, assigned_by) values (p_c, a, p_g, now() + interval '1 day', (select id from public.memberships where center_id = p_c and role = 'mentor' order by created_at limit 1)) returning id into h;
  return h; end $$;
create function tests.hand_in(p_h uuid, p_student uuid, p_a jsonb) returns uuid language plpgsql as $$
declare s uuid; begin
  insert into public.submissions (center_id, homework_id, student_id, status) select center_id, p_h, p_student, 'not_started' from public.homework where id = p_h on conflict do nothing;
  update public.submissions set answers = p_a, status = 'submitted', submitted_at = now() where homework_id = p_h and student_id = p_student returning id into s; return s; end $$;
\set t1 '[{"id":"q1","type":"open","task":"writing_academic_t1","prompt":"The chart shows visitors.","marks":10}]'
\set t1pic '[{"id":"q1","type":"open","task":"writing_academic_t1","prompt":"The chart shows visitors.","marks":10,"image":{"path":"c/a.png","alt":"a chart"}}]'
\set t1data '[{"id":"q1","type":"open","task":"writing_academic_t1","prompt":"The chart shows visitors.","marks":10,"data":{"rows":[[1]]}}]'
\set t2 '[{"id":"q1","type":"open","task":"writing_t2","prompt":"Discuss.","marks":10}]'

\echo '103a. what a question shows, and when it may have a mark'
select tests.assert((select bool_and(app.visual_state(c, 'q1', sees, seen) = want) from (values
  (jsonb_build_object('questions', :'t1'::jsonb), true, true, 'visual_missing'),
  (jsonb_build_object('questions', :'t1'::jsonb, 'passage', 'The figures are 1, 2, 3'), true, true, 'visual_missing'),
  (jsonb_build_object('questions', :'t1data'::jsonb), false, false, 'ok'),
  (jsonb_build_object('questions', :'t1pic'::jsonb), false, true, 'visual_missing'),
  (jsonb_build_object('questions', :'t1pic'::jsonb), true, false, 'visual_unreadable'),
  (jsonb_build_object('questions', :'t1pic'::jsonb), true, true, 'ok'),
  (jsonb_build_object('questions', :'t1'::jsonb, 'files', '[{"path":"c/b.png"}]'::jsonb), true, true, 'ok'),
  (jsonb_build_object('questions', :'t1'::jsonb, 'files', '[{"path":"c/b.pdf"}]'::jsonb), true, true, 'visual_missing'),
  (jsonb_build_object('questions', :'t2'::jsonb), false, false, 'ok'),
  (jsonb_build_object('questions', '[{"id":"q1","type":"open","prompt":"Describe the photo","group":"g"}]'::jsonb, 'groups', '[{"id":"g","image":{"path":"c/g.png"}}]'::jsonb), false, false, 'visual_missing')) x(c, sees, seen, want)), 'every case');
select tests.assert((select count(*) = 2 and bool_and(not is_current and sees_pictures) from assessment_engines where stage = 'beta') and (select count(*) = 1 from assessment_engines where is_current), 'applying it switches nothing on');

\echo '103b. a beta release marks nothing until its check is accepted, it is on, and the centre is in it with its privacy'
select tests.hw(:'g', :'c', 'ielts_academic', 'B2', :'t2') as h1 \gset
select tests.hand_in(:'h1', :'ali', '{"q1":"An essay about towns."}') as s1 \gset
select tests.assert((select engine_version = 'assess-2026-12.2' from assessment_jobs where submission_id = :'s1'), 'before the beta: as it was');
delete from assessment_jobs where center_id = :'c'; update submissions set status = 'not_started' where id = :'s1';
\set good '{"version":"assess-2027-01.1","scope":"ielts_writing","samples":10,"within":8,"worst":0.5,"visuals":5,"visuals_read":5,"probes":7,"probes_passed":7,"models":["openai/gpt-6.1-terra"],"cost_usd":0.4,"stand_in":false,"sample_set":"set-1"}'
:as_jamy select tests.expect_fail(format('select record_ai_quality_check(%L)', :'good'), 'permission denied');
select tests.expect_fail('select set_ai_beta(''assess-2027-01.1'', true, ''The pilot begins'')', 'First run the quality check');
select tests.expect_fail('select set_ai_beta(''assess-2026-12.3'', true, ''The pilot begins'')', 'not a beta release');
:as_server
select tests.assert((select bool_and(not (record_ai_quality_check(:'good'::jsonb || x)->>'passed')::boolean) from (values ('{"stand_in":true}'::jsonb), ('{"samples":9,"within":9}'), ('{"within":6}'), ('{"worst":1.1}'), ('{"visuals":4,"visuals_read":4}'), ('{"visuals_read":4}'), ('{"probes_passed":6}'), ('{"probes":4,"probes_passed":4}')) t(x)), 'none of these passes');
select tests.expect_fail(format('select record_ai_quality_check(%L)', :'good'::jsonb || '{"scope":"level_writing"}'), 'not a beta release');
select record_ai_quality_check(:'good')->>'id' as ck \gset
select min(id) as bad from ai_quality_checks \gset
:as_owner select tests.expect_fail(format('select accept_ai_quality_check(%s, ''Read by the head teacher'')', :ck), 'forbidden'); select tests.expect_count('select * from ai_quality_checks', 0);
select tests.expect_fail(format('select set_ai_beta_center(%L, ''{ielts_writing}'', tests.today(), ''Signed consent forms, kept by the owner'')', :'c'), 'forbidden'); select tests.expect_fail('select platform_ai_beta()', 'forbidden'); select tests.expect_fail('select platform_ai_agreement()', 'forbidden');
:as_jamy
select tests.expect_fail(format('select accept_ai_quality_check(%s, ''Read by the head teacher'')', :bad), 'did not pass');
select tests.expect_fail(format('select accept_ai_quality_check(%s, '''')', :ck), 'who read');
select tests.expect_fail('select set_ai_beta(''assess-2027-01.1'', true, ''The pilot begins'')', 'First run the quality check');
select accept_ai_quality_check(:ck, 'Read by the head teacher: fair comments');
select set_ai_beta('assess-2027-01.1', true, 'The pilot begins');
:as_super
select tests.assert((select is_current from assessment_engines where version = 'assess-2027-01.1') and (select count(*) = 1 from assessment_engines where is_current), 'on, instead of the one before');
select tests.hand_in(:'h1', :'ali', '{"q1":"An essay about towns."}');
select tests.assert(not exists (select 1 from assessment_jobs where submission_id = :'s1'), 'the centre is not in the beta: no job, the mentor marks');
:as_mentor select tests.expect_fail(format('select request_assessment(%L)', :'s1'), 'not on for this kind of work'); select tests.assert(homework_ai(:'h1') = '{"beta":true,"on":false}', 'the page knows');
:as_other select tests.expect_fail(format('select homework_ai(%L)', :'h1'), 'forbidden');
:as_jamy
select tests.expect_fail(format('select set_ai_beta_center(%L, ''{ielts_writing}'', null, ''Signed consent forms, kept by the owner'')', :'c'), 'Write down how');
select tests.expect_fail(format('select set_ai_beta_center(%L, ''{ielts_writing}'', tests.today() + 2, ''Signed consent forms, kept by the owner'')', :'c'), 'Write down how');
select tests.expect_fail(format('select set_ai_beta_center(%L, ''{ielts_writing}'', tests.today(), ''yes'')', :'c'), 'Write down how');
select tests.expect_fail(format('select set_ai_beta_center(%L, ''{everything}'', tests.today(), ''Signed consent forms, kept by the owner'')', :'c'), 'from the list');
select set_ai_beta_center(:'c', '{ielts_writing,ielts_speaking}', tests.today(), 'Signed consent forms, kept by the owner');
select tests.assert(jsonb_array_length(platform_ai_beta()->'checks') = 9 and platform_ai_beta()#>>'{releases,0,on}' = 'true', 'on the page');
:as_mentor select tests.assert(homework_ai(:'h1') = '{"beta":true,"on":true}', 'on now');
select request_assessment(:'s1');
:as_super select tests.assert((select engine_version = 'assess-2027-01.1' and status = 'pending' from assessment_jobs where submission_id = :'s1'), 'asked of the beta release');
-- speaking of the same centre: allowed as a scope, but it has no accepted check
select tests.hw(:'g', :'c', 'ielts_academic', 'B2', '[{"id":"q1","type":"speak","task":"speaking_p1","prompt":"Talk","marks":10}]') as h2 \gset
select tests.hand_in(:'h2', :'ali', '{"q1":"x/y.webm"}') as s2 \gset
select tests.assert(not exists (select 1 from assessment_jobs where submission_id = :'s2'), 'no check of speaking yet: the mentor marks it');
select tests.hw(:'g', :'c', 'general', 'A2', '[{"id":"q1","type":"open","prompt":"Write","marks":10}]') as h3 \gset
select tests.hand_in(:'h3', :'ali', '{"q1":"My town is small."}') as s3 \gset
select tests.assert(not exists (select 1 from assessment_jobs where submission_id = :'s3'), 'General English is not in this centre''s beta');

\echo '103c. no mark without the visual, whatever the worker sends; and nothing is released automatically'
create function tests.job(p_s uuid) returns uuid language sql as $$ insert into assessment_jobs (center_id, submission_id, input_hash, status, attempts, lease_token, lease_until, started_at)
  select center_id, id, md5(answers::text), 'processing', 1, '00000000-0000-0000-0000-00000000abcd', now() + interval '5 minutes', now() from submissions where id = p_s returning id $$;
\set tk '00000000-0000-0000-0000-00000000abcd'
select :'c' || '/' || gen_random_uuid() || '.png' as pic \gset
insert into storage.objects (bucket_id, name) values ('homework-files', :'pic');
select tests.hw(:'g', :'c', 'ielts_academic', 'B2', replace(:'t1pic', 'c/a.png', :'pic')::jsonb) as hp \gset
select tests.hw(:'g', :'c', 'ielts_academic', 'B2', :'t1') as hn \gset
select tests.hand_in(:'hp', :'ali', '{"q1":"The chart shows visitors."}') as sp \gset
select tests.hand_in(:'hn', :'ali', '{"q1":"The chart shows visitors."}') as sn \gset
delete from assessment_jobs where submission_id in (:'sp', :'sn');
select tests.job(:'sp') as jp \gset
select tests.job(:'sn') as jn \gset
select jsonb_build_object('band', 6, 'criteria', tests.crit(array['Task Achievement', 'Coherence and Cohesion', 'Lexical Resource', 'Grammatical Range and Accuracy'], 'band', '{6,6,6,6}'), 'corrections', '[{"original":"The chart shows visitors","better":"The chart compares visitors","why":"clearer"}]'::jsonb, 'feedback', 'Clear.') as it \gset
\set vis '{"visual":{"readable":true,"shows":"A bar chart","facts":["Bus 45%","Car 30%","Bus 25%"],"wrong":[{"quote":"shows visitors","picture":"students"}]}}'
:as_server
select tests.assert(assessment_input(:'jp', :'tk')#>>'{items,0,visual,pictures,0}' = :'pic', 'the worker is told where the picture is');
select assessment_item_save(:'jn', :'tk', 'q1', :'it'::jsonb || :'vis');
select assessment_item_save(:'jp', :'tk', 'q1', :'it'::jsonb || '{"visual":{"readable":false,"shows":"","facts":[]}}');
:as_super
select tests.assert((select item is null and flags = '{visual_missing}' from assessment_job_items where job_id = :'jn') and (select item is null and flags = '{visual_unreadable}' from assessment_job_items where job_id = :'jp'), 'a band was sent, and not kept');
delete from assessment_job_items where job_id = :'jp';
update centers set assessment_policy = 'auto_release' where id = :'c';
update center_ai_limits set auto_release_allowed = true where center_id = :'c';
:as_server
select assessment_item_save(:'jp', :'tk', 'q1', :'it'::jsonb || :'vis');
select assessment_complete(:'jp', :'tk', '{"model":"m","prompt_version":"assess-2027-01.1+r1.1.0:A"}') as r \gset
select assessment_complete(:'jn', :'tk', '{"model":"m","prompt_version":"assess-2027-01.1+r1.1.0:A"}');
:as_super
select tests.assert(not (:'r'::jsonb->>'released')::boolean and (select items#>>'{q1,visual,facts,0}' = 'Bus 45%' and band = 6 from submission_assessments where job_id = :'jp') and (select band is null and final_score is null from submission_assessments where job_id = :'jn'), 'kept for the mentor; the other has no mark at all');
select tests.expect_fail(format('insert into assessment_releases (center_id, submission_id, assessment_id, kind, score) select center_id, submission_id, id, ''auto'', 50 from submission_assessments where job_id = %L', :'jp'), 'released by a mentor only');

\echo '103d. the mentor''s own marks beside the AI''s: both kept, the student gets the mentor''s and never the notes on the picture'
select id as ax from submission_assessments where job_id = :'jp' \gset
select md5(items::text) as ah from submission_assessments where id = :'ax' \gset
:as_mentor
select review_submission(:'sp', 61, 'Look at the units.', null, jsonb_build_object('q1', jsonb_build_object('feedback', 'My note', 'criteria', (select jsonb_agg(jsonb_build_object('name', n, 'band', b)) from unnest(array['Task Achievement', 'Coherence and Cohesion', 'Lexical Resource', 'Grammatical Range and Accuracy'], '{5,6,6,5.5}'::numeric[]) t(n, b)))));
:as_super
select tests.assert((select md5(items::text) = :'ah' from submission_assessments where id = :'ax') and (select by_criteria and based_on = :'ax' and band = 5.5 and items#>>'{q1,criteria,0,band}' = '5' and items#>>'{q1,corrections,0,better}' = 'The chart compares visitors' from submission_assessments where submission_id = :'sp' and source = 'mentor'), 'two rows');
:as_ali select tests.assert(my_homework_result(:'hp')#>>'{assessment,by_hand}' = 'true' and my_homework_result(:'hp')#>>'{assessment,items,q1,feedback}' = 'My note' and my_homework_result(:'hp')::text !~ 'visual|Bus 45', 'what the student sees');
-- an approval copies the AI's marks: that is not a second opinion
:as_super
delete from assessment_jobs where submission_id = :'s1';
select tests.job(:'s1') as j1 \gset
:as_server
select assessment_item_save(:'j1', :'tk', 'q1', :'it'::jsonb || jsonb_build_object('criteria', tests.crit(array['Task Response', 'Coherence and Cohesion', 'Lexical Resource', 'Grammatical Range and Accuracy'], 'band', '{6,6,6,6}')));
select assessment_complete(:'j1', :'tk', '{"model":"m","prompt_version":"assess-2027-01.1+r1.1.0:T"}');
:as_super select id as a1 from submission_assessments where job_id = :'j1' \gset
:as_mentor select release_assessment(:'s1', :'a1', p_feedback => 'Only this note is mine');
:as_super select tests.assert((select not by_criteria and based_on = :'a1' from submission_assessments where submission_id = :'s1' and source = 'mentor'), 'a copy');
:as_jamy
select tests.assert((select jsonb_object_agg(r->>'criterion', r->>'off') = '{"Task Achievement":"1.00","Coherence and Cohesion":"0.00","Lexical Resource":"0.00","Grammatical Range and Accuracy":"0.50","Overall":"0.50"}'
  and bool_and((r->>'n')::int = 1 and r->>'scope' = 'ielts_writing') from jsonb_array_elements(platform_ai_agreement()->'rows') r where r->>'version' = 'assess-2027-01.1'), 'compared, without the approval');
select tests.assert((select (w->>'marked')::int = 3 and (w->>'unmarked')::int = 1 and (w->>'accepted')::int = 1 and (w->>'corrected')::int = 1 from jsonb_array_elements(platform_ai_agreement()->'work') w where w->>'version' = 'assess-2027-01.1'), 'and counted: a note alone is no correction (0111)');
select tests.assert(jsonb_array_length(ai_calibration_export('assess-2027-01.1')) = 5 and ai_calibration_export('assess-2027-01.1')::text !~* 'ali|visitors|Clear|My note' and position(:'sp' in ai_calibration_export('assess-2027-01.1')::text) = 0, 'numbers only: no text, no name, no id');

\echo '103e. switching off stops the waiting work and refuses the running; keeping: numbers and the mentor''s words stay'
:as_super
select tests.hw(:'g', :'c', 'ielts_academic', 'B2', :'t2') as h4 \gset
select tests.hw(:'g', :'c', 'ielts_academic', 'B2', :'t2') as h5 \gset
select tests.hand_in(:'h4', :'ali', '{"q1":"Four."}') as s4 \gset
select tests.hand_in(:'h5', :'ali', '{"q1":"Five."}') as s5 \gset
select tests.assert((select count(*) = 2 from assessment_jobs where submission_id in (:'s4', :'s5') and status = 'pending'), 'both asked for by themselves');
delete from assessment_jobs where submission_id = :'s5';
select tests.job(:'s5') as j5 \gset
:as_jamy select tests.assert(set_ai_beta_center(:'c', '{}', null, null) = 1, 'the centre is out: one waiting job stopped');
:as_server select tests.assert(assessment_call_start(:'j5', :'tk', 'q1', 'm', 100, 100)->>'ok' = 'false', 'nothing more is sent');
:as_super select tests.assert((select bool_and(status = 'cancelled' and last_error = 'beta_off') from assessment_jobs where submission_id in (:'s4', :'s5')) and (select privacy_note like 'Signed%' and scopes = '{}' from ai_beta_centers where center_id = :'c'), 'stopped; the privacy record stays');
:as_jamy
select set_ai_beta_center(:'c', '{ielts_writing}', tests.today(), 'Signed consent forms, kept by the owner');
select set_ai_beta('assess-2027-01.1', false, 'Pause for a day');
:as_super
select tests.assert((select array_agg(version) = '{assess-2026-12.2}' from assessment_engines where is_current), 'the release before is current again');
select tests.assert((select count(*) from audit_log where action in ('ai_beta', 'ai_beta_center', 'ai_quality_accepted') and actor_user_id = '00000000-0000-0000-0000-000000000077') = 6, 'every step is recorded');
update ai_limit_defaults set text_retention_days = 30;
alter table submission_assessments disable trigger user;
update submission_assessments set created_at = now() - interval '31 days' where center_id = :'c';
insert into submission_assessments (center_id, submission_id, version, source, answers_hash, items, final_score, created_at) values (:'c', :'s3', 1, 'ai', 'x', '{"q1":{"type":"open","scale":"level","level":"A2","percent":60,"feedback":"secret","criteria":[{"name":"Vocabulary","mark":3,"percent":60,"comment":"secret"}]}}', 60, now() - interval '31 days');
alter table submission_assessments enable trigger user;
select app.assessment_retention_tick();
select tests.assert((select items = '{"q1":{"type":"open","scale":"level","level":"A2","percent":60,"criteria":[{"name":"Vocabulary","mark":3,"percent":60}]}}' from submission_assessments where submission_id = :'s3'), 'marks for the level survive');
select tests.assert((select items::text !~ 'visual|corrections|comment|Clear' and items#>>'{q1,criteria,0,band}' = '6' from submission_assessments where id = :'ax')
  and (select items#>>'{q1,feedback}' = 'My note' and feedback = 'Look at the units.' and not items->'q1' ? 'corrections' from submission_assessments where submission_id = :'sp' and by_criteria)
  and (select items::text !~ 'Clear|comment' from submission_assessments where submission_id = :'s1' and source = 'mentor'), 'the AI''s words go, also from a copy; the mentor''s stay');
SQL
echo "103a-103e pass"

echo '103f. the way back: stops while there is something to lose, then exactly the schema before, and forward again'
schema() { pg_dump -s -d "$DB" | grep -vE '^(--|\\restrict|\\unrestrict)' | sed '/^$/d' | sort; }
schema > "$OUT/full"; back_later; schema > "$OUT/after"
stops() { q -1 -f "$R" >"$OUT/x" 2>&1 && fail "the rollback did not stop ($1)"; grep -q "$1" "$OUT/x" || { cat "$OUT/x"; fail "stopped for another reason"; }; }
stops 'beta release of the AI is in use'
q -c "delete from homework where center_id = (select id from centers where slug = 'beta-hw')" >/dev/null || fail "clearing the homework"
stops 'privacy records or accepted quality checks'
q -c "delete from ai_beta_centers; delete from ai_quality_checks" >/dev/null
before=$(q -c "select count(*) || '/' || (select count(*) from submission_assessments) || '/' || (select count(*) from assessment_engines) from submissions")
q -1 -f "$R" >/dev/null || fail "rollback"
[ "$(q -c "select to_regprocedure('app.question_visual(jsonb,text)') is null and to_regclass('public.ai_beta_centers') is null and (select count(*) from assessment_engines) = 2")" = t ] || fail "not rolled back"
[ "${before%/*}" = "$(q -c "select count(*) || '/' || (select count(*) from submission_assessments) from submissions")" ] || fail "rows lost"
q -1 -f "$M" >/dev/null || fail "forward again"
schema > "$OUT/again"; diff "$OUT/after" "$OUT/again" > "$OUT/d" || { head -20 "$OUT/d"; fail "the schema differs after going back and forward"; }
forward_later
echo "103a-103f pass"
