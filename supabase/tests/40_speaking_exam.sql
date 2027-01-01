-- 0083: speaking and writing tests, on a copy of the database that
-- 10_access_and_flows.sql left behind (its users, centres and helpers).
\set QUIET on
\set ON_ERROR_STOP 1
\o /dev/null
\set as_ownerA   'reset role; select tests.login(''a1''); set role authenticated;'
\set as_admin    'reset role; select tests.login(''a2''); set role authenticated;'
\set as_acad     'reset role; select tests.login(''a3''); set role authenticated;'
\set as_mentor   'reset role; select tests.login(''a4''); set role authenticated;'
\set as_student  'reset role; select tests.login(''a5''); set role authenticated;'
\set as_parent   'reset role; select tests.login(''a6''); set role authenticated;'
\set as_student2 'reset role; select tests.login(''a7''); set role authenticated;'
\set as_mentor2  'reset role; select tests.login(''a8''); set role authenticated;'
\set as_ownerB   'reset role; select tests.login(''b1''); set role authenticated;'
\set as_anon     'reset role; select tests.login(''''); set role anon;'
\set as_superuser 'reset role;'
\set as_service_role 'reset role; select set_config(''request.jwt.claims'', '''', false); set role service_role;'

:as_superuser
select id as c from centers where slug = 'alpha' \gset
select id as g from groups where name = 'AI group' \gset
select id as gb from groups where center_id = (select id from centers where slug = 'beta') limit 1 \gset
select s.id as st1 from students s join memberships m on m.id = s.membership_id where m.user_id::text like '%a5' \gset
select s.id as st2 from students s join memberships m on m.id = s.membership_id where m.user_id::text like '%a7' \gset
select id as st3 from students where full_name = 'Wizard Kid' \gset
update assessment_jobs set status = 'cancelled', finished_at = now() where status in ('pending', 'processing');
update ai_requests set created_at = created_at - interval '40 days';
update centers set assessment_enabled = true, assessment_policy = 'mentor_approval' where id = :'c';
update ai_limit_defaults set reserve_usd_per_item = 0.05;
insert into center_ai_limits (center_id, plan_code) values (:'c', 'full') on conflict (center_id) do update
  set plan_code = 'full', assessments_per_day = 50, assessments_per_month = 500, monthly_budget_usd = 20, no_budget_cap = false, auto_release_allowed = false;

\echo '83a. what a test must look like'
\set speaking '[{"id":"q1","type":"speak","task":"speaking_p1","prompt":"Tell me about your home.","max_seconds":45},{"id":"q2","type":"speak","task":"speaking_p1","prompt":"Do you cook?","max_seconds":45},{"id":"q3","type":"speak","task":"speaking_p2","prompt":"Describe a trip. You should say where you went.","max_seconds":120},{"id":"q4","type":"speak","task":"speaking_p3","prompt":"Why do people travel?","max_seconds":90}]'
\set writing '[{"id":"q1","type":"open","task":"writing_academic_t1","prompt":"The table shows visitors. Summarise it.","data":{"chart":"bar","title":"Visitors","unit":"thousands","columns":["Year","Samarkand","Bukhara"],"rows":[["2019","410","300"],["2023","520","345"]]}},{"id":"q2","type":"open","task":"writing_t2","prompt":"Tourism: more good than harm? Give your opinion.","marks":20}]'
:as_ownerA
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Speaking test 1', 'speaking', 'B2', 'upload', null, %L, '{}', p_exam => 'speaking')$$, :'c', :'speaking'), 'forbidden');
:as_admin
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Speaking test 1', 'speaking', 'B2', 'upload', null, %L, '{}', p_exam => 'speaking')$$, :'c', :'speaking'), 'forbidden');
:as_student
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Speaking test 1', 'speaking', 'B2', 'upload', null, %L, '{}', p_exam => 'speaking')$$, :'c', :'speaking'), 'forbidden');
:as_ownerB
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Speaking test 1', 'speaking', 'B2', 'upload', null, %L, '{}', p_exam => 'speaking')$$, :'c', :'speaking'), 'forbidden');
:as_anon
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Speaking test 1', 'speaking', 'B2', 'upload', null, %L, '{}', p_exam => 'speaking')$$, :'c', :'speaking'), 'permission denied');
:as_mentor
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Bad test', 'speaking', 'B2', 'upload', null, %L, '{}', p_exam => 'speaking')$$, :'c', (:'speaking'::jsonb || jsonb_build_array(:'speaking'::jsonb->2 || '{"id":"q9"}'))::text), 'one Part 2 card');   -- (parts alone are allowed since 0101: 49j)
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Bad test', 'speaking', 'B2', 'upload', null, %L, '{}', p_exam => 'speaking')$$, :'c', jsonb_build_array(:'speaking'::jsonb->3, :'speaking'::jsonb->0, :'speaking'::jsonb->2)::text), 'one Part 2 card');
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Bad test', 'speaking', 'B2', 'upload', null, %L, '{}', p_exam => 'speaking')$$, :'c', jsonb_set(:'speaking'::jsonb, '{2,max_seconds}', '180')::text), '2 minutes at most');
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Bad test', 'writing', 'B2', 'upload', null, %L, '{}', p_exam => 'writing')$$, :'c', jsonb_build_array(:'writing'::jsonb->1, :'writing'::jsonb->0)::text), 'Task 1 and then Task 2');
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Bad test', 'reading', 'B2', 'upload', null, %L, '{}', p_exam => 'writing')$$, :'c', :'writing'), 'unknown kind of test');
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Bad test', 'writing', 'B2', 'upload', null, %L, '{}', p_exam => 'writing')$$, :'c', jsonb_set(:'writing'::jsonb, '{0,data,rows,0}', '["2019","410"]')::text), 'every cell');
select tests.expect_fail(format($$select create_custom_assignment(%L, 'Bad test', 'writing', 'B2', 'upload', null, %L, '{}', p_exam => 'writing')$$, :'c', jsonb_set(:'writing'::jsonb, '{0,data,note}', '"answer key"')::text), 'not valid');
select create_custom_assignment(:'c', 'Speaking test 1', 'speaking', 'B2', 'upload', null, :'speaking', '{}', p_exam => 'speaking') as sa \gset
select tests.expect_fail(format($$select assign_homework(%L, %L, now() + interval '1 day')$$, :'sa', :'g'), 'approved first');
select tests.expect_fail(format($$select approve_assignment(%L)$$, :'sa'), 'forbidden');
:as_acad
select approve_assignment(:'sa');
select create_custom_assignment(:'c', 'Writing test 1', 'writing', 'B2', 'ai', null, :'writing', '{}', p_exam => 'writing') as wa \gset
select tests.assert((select content->>'exam' = 'writing' and content->'questions'->0->'data'->'rows'->1->>1 = '520' from assignments where id = :'wa'), 'the figures are kept');
:as_mentor2
select tests.expect_fail(format($$select assign_homework(%L, %L, now() + interval '1 day')$$, :'sa', :'g'), 'forbidden');
:as_mentor
select assign_homework(:'sa', :'g', now() + interval '1 day') as sh \gset
select assign_homework(:'wa', :'g', now() + interval '1 day') as wh \gset
select tests.assert((select exam = 'speaking' and exam_title = 'Speaking test 1' from homework where id = :'sh'), 'the homework says it is a test');

\echo '83b. taking a writing test: the deadline is the database''s'
:as_student
select tests.expect_count(format($$select * from assignments where id = %L$$, :'wa'), 0);   -- not readable before it starts
select tests.assert((select exam_title = 'Writing test 1' from homework where id = :'wh'), 'but its name is');
select tests.expect_fail(format($$select save_exam(%L, '{"q1":"early"}')$$, :'wh'), 'Start the test first');
select tests.expect_fail(format($$select save_submission(%L, '{"q1":"around the clock"}', true)$$, :'wh'), 'This is a test');
:as_parent
select tests.expect_count(format($$select * from assignments where id = %L$$, :'wa'), 0);
select tests.expect_fail(format($$select start_exam(%L)$$, :'wh'), 'forbidden');
:as_mentor   select tests.expect_fail(format($$select start_exam(%L)$$, :'wh'), 'forbidden');
:as_ownerB   select tests.expect_fail(format($$select start_exam(%L)$$, :'wh'), 'forbidden');
             select tests.expect_fail(format($$select save_exam(%L, '{}', true)$$, :'wh'), 'forbidden');
:as_anon     select tests.expect_fail(format($$select start_exam(%L)$$, :'wh'), 'permission denied');
             select tests.expect_fail(format($$select save_exam(%L)$$, :'wh'), 'permission denied');
:as_student
select start_exam(:'wh') as w \gset
select tests.assert((:'w'::jsonb->>'deadline_at')::timestamptz = (:'w'::jsonb->>'started_at')::timestamptz + interval '60 minutes', 'an hour');
select tests.assert(jsonb_array_length(:'w'::jsonb->'questions') = 2, 'with its questions');
select tests.expect_count(format($$select * from assignments where id = %L$$, :'wa'), 1);
select tests.assert(start_exam(:'wh')->>'deadline_at' = :'w'::jsonb->>'deadline_at', 'opening it again does not add time');
select save_exam(:'wh', '{"q1":"The table shows visitors to two cities.","q9":"not a question","q2":7}');
select tests.assert((select answers = '{"q1":"The table shows visitors to two cities."}' from submissions where homework_id = :'wh' and student_id = :'st1'), 'only its own questions, only text');
update submissions set deadline_at = now() + interval '9 hours' where homework_id = :'wh';
select tests.assert(start_exam(:'wh')->>'deadline_at' = :'w'::jsonb->>'deadline_at', 'a student cannot move the deadline');
:as_student2
select tests.expect_count(format($$select * from assignments where id = %L$$, :'wa'), 0);   -- a classmate's start opens nothing
select tests.expect_count(format($$select * from submissions where homework_id = %L and student_id = %L$$, :'wh', :'st1'), 0);
:as_student
select save_exam(:'wh', '{"q1":"The table shows visitors to two cities.","q2":"I think tourism does more good than harm."}');
:as_superuser
update submissions set deadline_at = now() - interval '1 second' where homework_id = :'wh' and student_id = :'st1';
:as_student
select save_exam(:'wh', '{"q2":"Written too late."}', true) as late \gset
select tests.assert((:'late'::jsonb->>'late')::boolean and :'late'::jsonb->>'status' = 'submitted' and :'late'::jsonb->'answers'->>'q2' like 'I think%', 'a late save is refused, and the test is handed in as it was');
select tests.assert(not :'late'::jsonb ? 'questions', 'closed');
select tests.assert(save_exam(:'wh', '{"q2":"Again"}')->'answers'->>'q2' like 'I think%', 'nothing changes after that');
-- a student who wrote only Task 1
:as_student2
select start_exam(:'wh');
select save_exam(:'wh', '{"q1":"The table shows visitors."}', true);

\echo '83c. taking a speaking test: in order, each answer final'
:as_student
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('speaking-answers', '%s/%s/%s/q1-early0001.ogg')$$, :'c', :'sh', :'st1'), 'row-level security');
select start_exam(:'sh') as s \gset
select tests.assert((:'s'::jsonb->>'deadline_at')::timestamptz = (:'s'::jsonb->>'started_at')::timestamptz + interval '45 minutes', '45 minutes');
\set p :c '/' :sh '/' :st1 '/'
insert into storage.objects (bucket_id, name, owner) values ('speaking-answers', :'p' || 'q1-take0001.ogg', auth.uid()), ('speaking-answers', :'p' || 'q1-take0002.ogg', auth.uid()),
  ('speaking-answers', :'p' || 'q2-take0001.ogg', auth.uid()), ('speaking-answers', :'p' || 'q3-take0001.ogg', auth.uid()), ('speaking-answers', :'p' || 'q4-take0001.ogg', auth.uid());
select tests.expect_fail(format($$select save_exam(%L, jsonb_build_object('q2', %L))$$, :'sh', :'p' || 'q2-take0001.ogg'), 'in order');
select tests.expect_fail(format($$select save_exam(%L, '{"q1":""}')$$, :'sh'), 'recording is missing');
select tests.expect_fail(format($$select save_exam(%L, jsonb_build_object('q1', %L))$$, :'sh', :'p' || 'q1-nofile01.ogg'), 'recording is missing');
select tests.expect_fail(format($$select save_exam(%L, jsonb_build_object('q1', %L))$$, :'sh', :'p' || 'q2-take0001.ogg'), 'recording is missing');
select save_exam(:'sh', jsonb_build_object('q1', :'p' || 'q1-take0001.ogg'));
select tests.assert(save_exam(:'sh', jsonb_build_object('q1', :'p' || 'q1-take0001.ogg'))->>'status' = 'in_progress', 'the same save again is harmless');
select tests.expect_fail(format($$select save_exam(%L, jsonb_build_object('q1', %L))$$, :'sh', :'p' || 'q1-take0002.ogg'), 'cannot be changed');
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('speaking-answers', %L)$$, :'p' || 'q1-take0003.ogg'), 'row-level security');   -- no retake once saved
delete from storage.objects where name = :'p' || 'q1-take0001.ogg';
:as_superuser
select tests.expect_count(format($$select * from storage.objects where name = %L$$, :'p' || 'q1-take0001.ogg'), 1);
:as_student2
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('speaking-answers', %L)$$, :'p' || 'q2-other001.ogg'), 'row-level security');
:as_student
select tests.assert(start_exam(:'sh')->'answers' ? 'q1', 'a reload keeps what is saved');
select save_exam(:'sh', jsonb_build_object('q2', :'p' || 'q2-take0001.ogg'));
select save_exam(:'sh', jsonb_build_object('q3', :'p' || 'q3-take0001.ogg'));
select tests.assert(save_exam(:'sh', jsonb_build_object('q4', :'p' || 'q4-take0001.ogg'), true)->>'status' = 'submitted', 'handed in with the last answer');
select tests.expect_fail(format($$insert into storage.objects (bucket_id, name) values ('speaking-answers', %L)$$, :'p' || 'q4-take0009.ogg'), 'row-level security');
select tests.assert((select r->>'assessment_state' = 'checking' and not r ? 'assessment' from (select my_homework_result(:'sh') r) x), 'the student sees no result yet');

\echo '83d. the estimate'
:as_superuser
create function tests.item(p_type text, a numeric, b numeric, c numeric, d numeric) returns jsonb language sql as $$
  select jsonb_build_object('band', floor((a+b+c+d)/4*2)/2, 'feedback', 'Ok.', 'criteria', jsonb_build_array(
    jsonb_build_object('name', case p_type when 'speak' then 'Fluency and Coherence' when 't1' then 'Task Achievement' else 'Task Response' end, 'band', a),
    jsonb_build_object('name', case p_type when 'speak' then 'Pronunciation' else 'Coherence and Cohesion' end, 'band', b),
    jsonb_build_object('name', 'Lexical Resource', 'band', c), jsonb_build_object('name', 'Grammatical Range and Accuracy', 'band', d)));
$$;
grant execute on function tests.item(text, numeric, numeric, numeric, numeric) to service_role;
-- (T1 + 2 x T2) / 3, down to a half: 7 and 6 -> 6.33 -> 6; 5 and 6.5 -> 6; 6 and 7.5 -> 7
select tests.assert((select array_agg((app.exam_estimate('writing', :'writing', jsonb_build_object('q1', tests.item('t1', a, a, a, a), 'q2', tests.item('t2', b, b, b, b)))->>'band')::numeric order by o)
  = array[6, 6, 7, 9, 5.5] from (values (1, 7, 6), (2, 5, 6.5), (3, 6, 7.5), (4, 9, 9), (5, 4.5, 6)) v(o, a, b)), 'the writing convention');
-- the criteria over every answer; no part is rounded first: four answers of 6.25 on average are 6
select app.exam_estimate('speaking', :'speaking', jsonb_build_object('q1', tests.item('speak', 6, 7, 6, 6), 'q2', tests.item('speak', 6, 6, 6, 7), 'q3', tests.item('speak', 7, 6, 6, 6), 'q4', tests.item('speak', 6, 6, 7, 6))) as e \gset
select tests.assert(:'e'::jsonb->>'band' = '6.0' or (:'e'::jsonb->>'band')::numeric = 6, 'speaking band');
select tests.assert((select bool_and((x->>'band')::numeric = 6.25) and count(*) = 4 from jsonb_array_elements(:'e'::jsonb->'criteria') x), 'each criterion over the answers');
select tests.assert((select string_agg(x->>'task' || (x->>'band')::numeric::text, ',') from jsonb_array_elements(:'e'::jsonb->'parts') x) like 'speaking_p16%speaking_p26%speaking_p36%', 'and each part');
-- one unmarked answer: no band at all, but the finished parts are shown
select app.exam_estimate('speaking', :'speaking', jsonb_build_object('q1', tests.item('speak', 6, 7, 6, 6), 'q2', tests.item('speak', 6, 6, 6, 7), 'q3', tests.item('speak', 7, 6, 6, 6))) as e \gset
select tests.assert(:'e'::jsonb->>'band' is null and :'e'::jsonb->>'criteria' is null and not (:'e'::jsonb->>'complete')::boolean and :'e'::jsonb->'missing' = '["q4"]'
  and :'e'::jsonb->'parts'->2->>'band' is null and (:'e'::jsonb->'parts'->1->>'band')::numeric = 6, 'nothing is invented');
select tests.assert(app.exam_estimate('speaking', :'speaking', jsonb_build_object('q1', tests.item('speak', 6, 7, 6, 6) #- '{criteria,1}'))->'parts'->0->>'marked' = '0', 'no pronunciation, no mark');
select tests.assert(app.exam_estimate(null, :'speaking', '{}') is null, 'homework has none');

\echo '83e. marking a test: the same queue, plan and budget'
\set v '{assess-2026-12.2}'
select id as js from assessment_jobs where submission_id = (select id from submissions where homework_id = :'sh' and student_id = :'st1') \gset
select id as jw from assessment_jobs where submission_id = (select id from submissions where homework_id = :'wh' and student_id = :'st1') \gset
select id as jw2 from assessment_jobs where submission_id = (select id from submissions where homework_id = :'wh' and student_id = :'st2') \gset
update assessment_jobs set run_after = now() + interval '1 day' where status = 'pending' and id <> :'js';
update center_ai_limits set plan_code = null, assessments_per_day = null, assessments_per_month = null, monthly_budget_usd = null where center_id = :'c';
:as_service_role
select tests.expect_count(format($$select * from assessment_claim('maker/reports-cost', true, p_versions => %L)$$, :'v'), 0);   -- no plan, no AI
:as_superuser
select tests.assert((select hold_reason = 'no_plan' from assessment_jobs where id = :'js'), 'held');
update center_ai_limits set plan_code = 'full', assessments_per_day = 50, assessments_per_month = 500, monthly_budget_usd = 20 where center_id = :'c';
update assessment_jobs set run_after = now() + interval '1 day' where status = 'pending' and id <> :'js';
:as_service_role
select token as ts, items as ni from assessment_claim('maker/reports-cost', true, p_versions => :'v') \gset
select tests.assert(:ni = 4, 'all four answers');
select tests.assert((assessment_input(:'js', :'ts')->'items'->2->>'task') = 'speaking_p2', 'the part is known');
-- 80 seconds or five minutes: the reservation is for the longest recording
select assessment_call_start(:'js', :'ts', 'q1', 'maker/reports-cost', 14000, 4524, true, 9600)->>'call' as c1 \gset
:as_superuser
select tests.assert((select reserved_usd = 0.1172 from ai_requests where id = :c1), 'one block and 9,600 audio tokens at $7');
-- (0090) the claim held what each question allows: its seconds and five more
select tests.assert((select abs(reserved_item_usd - (select avg(0.05 + 32 * (5 + (q->>'max_seconds')::int) * 7 / 1000000.0) from jsonb_array_elements(:'speaking'::jsonb) q)) < 0.0001
  and reserved_item_usd between 0.06 and 0.08 from assessment_jobs where id = :'js'), 'the claim held each question''s own limit');
:as_service_role
select tests.assert((assessment_item_save(:'js', :'ts', q, tests.item('speak', a, b, c, d))->>'ok')::boolean, q)
  from (values ('q1', 6, 7, 6, 6), ('q2', 6, 6, 6, 7), ('q3', 7, 6, 6, 6)) v(q, a, b, c, d);
select tests.assert((assessment_item_save(:'js', :'ts', 'q4', null, '{no_audio}')->>'ok')::boolean, 'one recording cannot be opened');
select assessment_complete(:'js', :'ts', '{"model":"maker/reports-cost"}');
:as_superuser
select id as vs from submission_assessments where job_id = :'js' \gset
select tests.assert((select band is null and final_score is null and 'incomplete' = any (flags) and 'no_audio' = any (flags) and exam->'missing' = '["q4"]' from submission_assessments where id = :'vs'), 'incomplete: a mentor decides');

update assessment_jobs set run_after = now() where id = :'jw';
:as_service_role
select token as tw from assessment_claim('maker/reports-cost', true, p_versions => :'v') \gset
select tests.assert(assessment_input(:'jw', :'tw')->'items'->0->>'material' like E'Visitors\nUnit: thousands\nYear | Samarkand | Bukhara\n2019 | 410 | 300%', 'the assessor has the figures');
select tests.assert(assessment_input(:'jw', :'tw')->'items'->1->>'material' is null, 'Task 2 has none');
select assessment_item_save(:'jw', :'tw', 'q1', tests.item('t1', 7, 7, 7, 7)), assessment_item_save(:'jw', :'tw', 'q2', tests.item('t2', 6, 6, 6, 6));
select assessment_complete(:'jw', :'tw', '{"model":"maker/reports-cost"}');
:as_superuser
select id as vw from submission_assessments where job_id = :'jw' \gset
select tests.assert((select band = 6 and final_score = 70.37 and exam->>'policy' = 'jamy-writing-test-1.0.0' and flags = '{}' from submission_assessments where id = :'vw'), 'band and score: Task 2 counts twice');
-- Task 2 never written: automatic release is allowed, and still nothing goes out
update center_ai_limits set auto_release_allowed = true where center_id = :'c'; update centers set assessment_policy = 'auto_release' where id = :'c';
update assessment_jobs set run_after = now() where id = :'jw2';
:as_service_role
select token as tw2 from assessment_claim('maker/reports-cost', true, p_versions => :'v') \gset
select assessment_item_save(:'jw2', :'tw2', 'q1', tests.item('t1', 7, 7, 7, 7));
select tests.assert(assessment_complete(:'jw2', :'tw2', '{"model":"maker/reports-cost"}')->>'released' = 'false', 'not released');
:as_superuser
update centers set assessment_policy = 'mentor_approval' where id = :'c';

\echo '83f. only released results reach the student and the parent'
select id as ss from submissions where homework_id = :'sh' and student_id = :'st1' \gset
select id as sw from submissions where homework_id = :'wh' and student_id = :'st1' \gset
select id as sw2 from submissions where homework_id = :'wh' and student_id = :'st2' \gset
:as_student
select tests.assert(not my_homework_result(:'wh') ? 'assessment', 'not before release');
select tests.expect_count('select * from submission_assessments', 0);
select tests.assert(not child_exam_results(:'st1') ?| array[:'wh', :'sh'], 'nothing released');
:as_parent
select tests.assert(not child_exam_results(:'st1') ?| array[:'wh', :'sh'], 'nor for the parent');
select tests.expect_fail(format($$select child_exam_results(%L)$$, :'st3'), 'forbidden');   -- somebody else's child
:as_student2 select tests.expect_fail(format($$select child_exam_results(%L)$$, :'st1'), 'forbidden');
:as_ownerB  select tests.expect_fail(format($$select child_exam_results(%L)$$, :'st1'), 'forbidden');
            select tests.expect_count(format($$select * from submission_assessments where id = %L$$, :'vw'), 0);
:as_anon    select tests.expect_fail(format($$select child_exam_results(%L)$$, :'st1'), 'permission denied');
:as_ownerA  select tests.expect_fail(format($$select release_assessment(%L, %L)$$, :'sw', :'vw'), 'forbidden');
:as_admin   select tests.expect_fail(format($$select review_submission(%L, 50, null, 5)$$, :'sw2'), 'forbidden');
:as_mentor2 select tests.expect_fail(format($$select review_submission(%L, 50, null, 5)$$, :'sw2'), 'forbidden');
:as_mentor
select tests.assert((select exam->>'complete' = 'false' from submission_assessments where id = :'vs'), 'the mentor sees what is missing');
select tests.expect_fail(format($$select release_assessment(%L, %L)$$, :'ss', :'vs'), 'Enter a score');
select release_assessment(:'ss', :'vs', 65, 'Good. We listened to Part 3 together.', null, 6);
select release_assessment(:'sw', :'vw');
select tests.expect_fail(format($$select review_submission(%L, 50, null, 5.2)$$, :'sw2'), 'steps of 0.5');
select review_submission(:'sw2', 50, 'Task 2 is missing.', 4.5);
:as_student
select tests.assert((select (x->>'band')::numeric = 6 and (x->'exam'->>'band')::numeric = 6 and jsonb_array_length(x->'exam'->'parts') = 2 from (select my_homework_result(:'wh')->'assessment' x) y), 'the student: band and parts');
select tests.assert((select (x->>'band')::numeric = 6 and not x ? 'exam' from (select my_homework_result(:'sh')->'assessment' x) y), 'the mentor''s band, without the AI''s incomplete estimate beside it (0111)');
:as_parent
select tests.assert((select x->:'wh'->'estimate'->>'complete' = 'true' and (x->:'sh'->>'band')::numeric = 6 from (select child_exam_results(:'st1') x) y), 'and the parent');
:as_student2
select tests.assert((select (x->>'band')::numeric = 4.5 and not x ? 'exam' from (select my_homework_result(:'wh')->'assessment' x) y), 'marked by hand, with a band');

\echo '83g. the reservation is a ceiling for the audio too'
:as_superuser
insert into ai_model_prices (model, effective_from, input_usd_per_mtok, output_usd_per_mtok, audio_usd_per_mtok) values
  ('maker/hears', '2026-01-01', 0.3, 2.5, 1), ('maker/dear', '2026-01-01', 1, 5, 20);
select tests.assert(app.ai_reservation('assessment', 'no/price', 14100, 4524, 0.05, true, 9600) = 0.1172, 'unlisted: $7');
select tests.assert(app.ai_reservation('assessment', 'maker/hears', 14100, 4524, 0.05, true, 9600) = 0.1172, 'the provider''s bill may differ from our list: $7');
select tests.assert(app.ai_reservation('assessment', 'maker/dear', 14100, 4524, 0.05, true, 9600) = 0.242, 'a dearer listed price counts');
select tests.assert(app.ai_reservation('assessment', 'maker/hears', 14100, 4524, 0.05, false, 9600) = 0.02226, 'our list is the bill: audio at the audio price');
select tests.assert(app.ai_reservation('assessment', 'maker/hears', 3000, 3024, 0.05, true) = 0.05, 'written answers as before');

\echo '83. SPEAKING AND WRITING TESTS PASSED'
