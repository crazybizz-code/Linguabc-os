-- The mentor's approval (0111) on STAGING, proved in the database itself (docs/RELEASE-INTEGRATED.md, S6).
-- Staging has no AI marks, so no walk can press "Use these marks" there. This writes one marked Speaking work of its own, approves it,
-- corrects it, and ROLLS EVERYTHING BACK: nothing stays, nothing is sent, no AI is called.
--   psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/staging_approval.sql
-- It needs 0111 and one centre of tests/e2e/staging-qa.mjs. Ends with "MENTOR APPROVAL PASSED".
\set QUIET on
\pset tuples_only on
begin;
set local lock_timeout = '5s';
create function pg_temp.must(p boolean, what text) returns void language plpgsql as $$ begin if p is not true then raise exception 'FAILED: %', what; end if; raise notice 'PASS  %', what; end $$;
create function pg_temp.login(p uuid) returns void language sql as $$ select set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, true), set_config('request.jwt.claim.sub', coalesce(p::text, ''), true) $$;
select g.center_id as c, g.id as g, g.mentor_id as m, mm.user_id as mentor, s.id as st, sm.user_id as student
  from public.centers c join public.groups g on g.center_id = c.id join public.memberships mm on mm.id = g.mentor_id
  join public.enrollments e on e.group_id = g.id and e.status = 'active' join public.students s on s.id = e.student_id join public.memberships sm on sm.id = s.membership_id
 where c.name like 'QA staging % A' order by c.created_at desc limit 1 \gset
-- six answers; each criterion averages exactly 6.25, so the whole is band 6. Rounding each criterion to 6.5 first gave 6.5: the old fault
select jsonb_agg(jsonb_build_object('id', 's' || i, 'type', 'speak', 'task', t, 'prompt', 'Say', 'marks', 10) order by i) as q
  from unnest(array['speaking_p1', 'speaking_p1', 'speaking_p1', 'speaking_p2', 'speaking_p3', 'speaking_p3']) with ordinality x(t, i) \gset
insert into public.assignments (center_id, title, skill, level, source, course, content, created_by, approved_by, approved_at, status)
  values (:'c', 'QA approval', 'speaking', 'B1', 'upload', 'ielts_academic', jsonb_build_object('questions', :'q'::jsonb), :'m', :'m', now(), 'approved') returning id as a \gset
insert into public.assignment_keys (assignment_id, center_id, answers) values (:'a', :'c', '{}');
insert into public.homework (center_id, assignment_id, group_id, due_at, assigned_by) values (:'c', :'a', :'g', now() + interval '1 day', :'m') returning id as h \gset
insert into public.submissions (center_id, homework_id, student_id, status) values (:'c', :'h', :'st', 'not_started') on conflict do nothing;
update public.submissions set answers = (select jsonb_object_agg('s' || i, :'c' || '/' || :'h' || '/' || :'st' || '/s' || i || '-take0001.webm') from generate_series(1, 6) i), status = 'submitted', submitted_at = now()
 where homework_id = :'h' and student_id = :'st' returning id as s \gset
delete from public.assessment_jobs where submission_id = :'s';
insert into public.assessment_jobs (center_id, submission_id, input_hash, status, attempts, lease_token, lease_until, started_at)
  select center_id, id, md5(answers::text), 'processing', 1, '00000000-0000-0000-0000-00000000abcd', now() + interval '5 minutes', now() from public.submissions where id = :'s' returning id as j \gset
select pg_temp.must(bool_and((public.assessment_item_save(:'j', '00000000-0000-0000-0000-00000000abcd', 's' || i, jsonb_build_object('band', b, 'feedback', 'QA', 'transcript', 'hello there', 'words', 2, 'criteria',
         (select jsonb_agg(jsonb_build_object('name', n, 'band', b, 'comment', 'QA')) from unnest(app.task_criteria('speaking_p1')) n)))->>'ok')::boolean), 'made-up AI marks are stored')
  from (select i, case when i <= 3 then 6.5 else 6 end as b from generate_series(1, 6) i) x;
select public.assessment_complete(:'j', '00000000-0000-0000-0000-00000000abcd', '{"model":"synthetic"}') \g /dev/null
select id as ai, band as ai_band, final_score as ai_score, md5(items::text) as ai_items from public.submission_assessments where submission_id = :'s' and source = 'ai' \gset
select pg_temp.must(:ai_band = 6, 'the AI''s own band is 6');
select jsonb_agg(jsonb_build_object('name', n, 'ai', true) order by o) as kept from unnest(app.task_criteria('speaking_p1')) with ordinality t(n, o) \gset

set local role authenticated; select pg_temp.login(:'mentor') \g /dev/null
select public.correct_assessment(:'s', :'ai', jsonb_build_object(':speaking', jsonb_build_object('type', 'speak', 'criteria', :'kept'::jsonb))) as r1 \gset
reset role;
select pg_temp.must(r.kind = 'approved' and r.assessment_id = :'ai' and r.band = :ai_band and r.score = :ai_score, '"Use these marks", untouched: the AI''s band and score, stored as approved') from public.assessment_releases r where r.id = :'r1';
set local role authenticated; select pg_temp.login(:'student') \g /dev/null
select public.my_homework_result(:'h') as seen \gset
reset role;
select pg_temp.must((:'seen'::jsonb->'assessment'->>'band')::numeric = 6, 'the student sees band 6');
set local role authenticated; select pg_temp.login(:'mentor') \g /dev/null
select public.correct_assessment(:'s', :'ai', jsonb_build_object(':speaking', jsonb_build_object('type', 'speak', 'criteria', jsonb_set(:'kept'::jsonb, '{0}', (:'kept'::jsonb->0) - 'ai' || '{"band":8}'))), null, 'QA', :'r1') as r2 \gset
reset role;
-- (8 + 6.25 + 6.25 + 6.25) / 4 = 6.69: band 6.5
select pg_temp.must(r.kind = 'override' and r.band = 6.5 and x.source = 'mentor' and x.by_criteria and x.based_on = :'ai' and x.scoring_policy is not null, 'one criterion changed: an override of the mentor''s own, band 6.5') from public.assessment_releases r join public.submission_assessments x on x.id = r.assessment_id where r.id = :'r2';
select pg_temp.must(md5(items::text) = :'ai_items' and band = :ai_band and final_score = :ai_score, 'the AI''s own result keeps every byte') from public.submission_assessments where id = :'ai';
select pg_temp.must(not exists (select 1 from public.ai_requests where created_at >= now()), 'no AI request');
rollback;
select case when not exists (select 1 from public.assignments where title = 'QA approval') then 'MENTOR APPROVAL PASSED; everything was rolled back' else 'CHECK: something stayed' end;
