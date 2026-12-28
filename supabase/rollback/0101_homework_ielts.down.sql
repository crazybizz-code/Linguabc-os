-- Way back from 0101_homework_ielts.
-- Stops while a Library test (or a part of it) is set as homework, while a
-- timed test has only some tasks or parts, or while a Library test is General
-- Training: the older app cannot show or mark those. Criterion marks a mentor
-- gave stay in submission_assessments; the older app shows the band and score.
do $$
begin
  if exists (select 1 from public.assignments where library_test_id is not null) then
    raise exception '0101 rollback: Library tests are set as homework';
  end if;
  if exists (select 1 from public.assignments a where a.content->>'exam' = 'speaking' and not app.speaking_is_whole(a.content))
     or exists (select 1 from public.assignments a where a.content->>'exam' = 'writing' and cardinality(app.exam_parts(a.content)) < 2) then
    raise exception '0101 rollback: there are timed tests of single tasks or parts';
  end if;
  if exists (select 1 from public.library_tests where course = 'ielts_general') then
    raise exception '0101 rollback: there are General Training tests in the Library';
  end if;
end $$;
set local check_function_bodies = off;
drop function save_library_test(uuid,skill,text,cefr_level,jsonb,jsonb,jsonb,text);
drop function review_submission(uuid,numeric,text,numeric,jsonb);
drop function app.exam_minutes(text,jsonb);

CREATE OR REPLACE FUNCTION app.shown_items(p_assignment uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
           'type', e.value->'type', 'corrections', e.value->'corrections', 'feedback', e.value->'feedback', 'transcript', e.value->'transcript')
         || case when a.course <> 'general' and app.is_ielts_task(app.question_task(a.content, e.key))
              then jsonb_build_object('band', e.value->'band', 'criteria', e.value->'criteria')
              else jsonb_build_object('percent', e.value->'percent', 'criteria', (
                select jsonb_agg(jsonb_build_object('name', c->'name', 'percent', app.band_percent((c->>'band')::numeric), 'comment', c->'comment'))
                  from jsonb_array_elements(coalesce(e.value->'criteria', '[]')) c)) end)), '{}'::jsonb)
    from public.assignments a, jsonb_each(coalesce(p_items, '{}'::jsonb)) e where a.id = p_assignment;
$function$;

CREATE OR REPLACE FUNCTION app.library_allowance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.center_library_access where center_id = new.center_id)
     or exists (select 1 from public.centers where id = new.center_id and is_demo) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('library-items:' || new.center_id::text, 0));
  if (select count(*) from public.assignments where center_id = new.center_id and library_item_id is not null) >= 10 then
    raise exception 'Your centre has set 10 different Library items. Ask Jamy to open the whole Library for it.';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION app.library_audio_used(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.library_tests t, jsonb_array_elements(t.sections) s
                 where t.id = app.library_audio_test(p_name) and s->>'audio_path' = p_name);
$function$;

CREATE OR REPLACE FUNCTION app.academic_band(p_skill text, p_raw integer, p_total integer)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  with v as (select case when coalesce(p_total, 0) <= 0 then 0
                         when p_total = 40 then greatest(p_raw, 0)
                         else round(greatest(p_raw, 0) * 40.0 / p_total)::int end as raw),
  t(skill, min_raw, band) as (values
    ('listening',39,9.0),('listening',37,8.5),('listening',35,8.0),('listening',32,7.5),('listening',30,7.0),
    ('listening',26,6.5),('listening',23,6.0),('listening',18,5.5),('listening',16,5.0),('listening',13,4.5),
    ('listening',10,4.0),('listening',8,3.5),('listening',6,3.0),('listening',4,2.5),('listening',2,2.0),('listening',1,1.0),
    ('reading',39,9.0),('reading',37,8.5),('reading',35,8.0),('reading',33,7.5),('reading',30,7.0),
    ('reading',27,6.5),('reading',23,6.0),('reading',19,5.5),('reading',15,5.0),('reading',13,4.5),
    ('reading',10,4.0),('reading',8,3.5),('reading',6,3.0),('reading',4,2.5),('reading',2,2.0),('reading',1,1.0))
  select coalesce((select t.band from t, v where t.skill = p_skill and v.raw >= t.min_raw order by t.min_raw desc limit 1), 0.0);
$function$;

CREATE OR REPLACE FUNCTION app.finalize_attempt(p_attempt uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.mock_attempts; v_q jsonb; v_k jsonb; v_m jsonb; v_raw int; v_total int; v_band numeric;
begin
  select * into a from public.mock_attempts where id = p_attempt for update;
  if a.id is null or a.submitted_at is not null then return; end if;
  select coalesce(jsonb_agg(q order by s.o, t.o), '[]') into v_q
  from public.library_tests lt,
       jsonb_array_elements(lt.sections) with ordinality s(sec, o),
       jsonb_array_elements(coalesce(s.sec->'questions', '[]')) with ordinality t(q, o)
  where lt.id = a.test_id;
  select answers into v_k from public.library_test_keys where test_id = a.test_id;
  v_m := app.mark_map(v_q, coalesce(v_k, '{}'), a.answers);
  select coalesce(sum((x.value->>'earned')::int), 0), coalesce(sum((x.value->>'total')::int), 0)
    into v_raw, v_total from jsonb_each(v_m) x;
  v_band := app.academic_band(a.skill::text, v_raw, v_total);
  update public.mock_attempts
     set submitted_at = now(), raw_score = v_raw, total = v_total, band = v_band, marks = v_m
   where id = a.id;
  if a.skill = 'reading' then
    update public.mock_results set reading_band = v_band, reading_raw = least(v_raw, 40)
     where mock_session_id = a.mock_session_id and student_id = a.student_id;
  else
    update public.mock_results set listening_band = v_band, listening_raw = least(v_raw, 40)
     where mock_session_id = a.mock_session_id and student_id = a.student_id;
  end if;
  perform app.refresh_mock_status(a.mock_session_id);
end $function$;

CREATE OR REPLACE FUNCTION app.can_hear_library_audio(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.is_platform_admin()
      or (app.is_any_staff() and app.library_audio_used(p_name)
          and exists (select 1 from public.library_tests where id = app.library_audio_test(p_name) and status = 'published'))
      or (app.library_audio_used(p_name) and exists (
            select 1 from public.mock_attempts a
            join public.students s on s.id = a.student_id
            join public.memberships m on m.id = s.membership_id
            where a.test_id = app.library_audio_test(p_name) and a.submitted_at is null
              and now() <= a.deadline_at and m.id = app.acting_membership() and m.status = 'active'));
$function$;

CREATE OR REPLACE FUNCTION public.set_mock_tests(p_session uuid, p_reading uuid DEFAULT NULL::uuid, p_listening uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.mock_sessions;
begin
  select * into s from public.mock_sessions where id = p_session for update;
  if s.id is null or not app.can_run_mock(p_session) then perform app.forbid(); end if;
  if s.status in ('cancelled','completed') then raise exception 'This session is closed.'; end if;
  if p_reading is not null and (not 'reading' = any(s.modules) or not exists (
       select 1 from public.library_tests where id = p_reading and skill = 'reading' and status = 'published')) then
    raise exception 'Choose a published reading test for a session with Reading.';
  end if;
  if p_listening is not null and (not 'listening' = any(s.modules) or not exists (
       select 1 from public.library_tests where id = p_listening and skill = 'listening' and status = 'published')) then
    raise exception 'Choose a published listening test for a session with Listening.';
  end if;
  if (p_reading is distinct from s.reading_test_id and exists (select 1 from public.mock_attempts where mock_session_id = p_session and skill = 'reading'))
     or (p_listening is distinct from s.listening_test_id and exists (select 1 from public.mock_attempts where mock_session_id = p_session and skill = 'listening')) then
    raise exception 'Students have already started this test, so it can no longer be changed.';
  end if;
  update public.mock_sessions set reading_test_id = p_reading, listening_test_id = p_listening where id = p_session;
end $function$;

CREATE OR REPLACE FUNCTION app.check_exam(p_exam text, p_questions jsonb, p_skill skill)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare v_tasks text[];
begin
  if exists (select 1 from jsonb_array_elements(p_questions) q where q ? 'followup' and (p_exam is distinct from 'speaking' or q->'followup' <> 'true')) then
    raise exception 'Only a speaking test has follow-up questions.';
  end if;
  if p_exam is null then return; end if;
  if p_exam not in ('speaking', 'writing') or p_skill::text <> p_exam then raise exception 'unknown kind of test'; end if;
  select array_agg(coalesce(q->>'task', '') order by o) into v_tasks from jsonb_array_elements(p_questions) with ordinality t(q, o);
  if p_exam = 'writing' then
    if cardinality(v_tasks) <> 2 or v_tasks[1] not in ('writing_academic_t1', 'writing_general_t1') or v_tasks[2] <> 'writing_t2' then
      raise exception 'A writing test is Task 1 and then Task 2.';
    end if;
    return;
  end if;
  if not v_tasks <@ array['speaking_p1', 'speaking_p2', 'speaking_p3']
     or v_tasks <> (select array_agg(x order by x) from unnest(v_tasks) x)
     or not 'speaking_p1' = any (v_tasks) or not 'speaking_p3' = any (v_tasks)
     or cardinality(array_positions(v_tasks, 'speaking_p2')) <> 1 then
    raise exception 'A speaking test is Part 1 questions, one Part 2 card, then Part 3 questions.';
  end if;
  if exists (select 1 from (select q, lag(q) over (order by o) as before from jsonb_array_elements(p_questions) with ordinality t(q, o)) x
              where x.q ? 'followup' and (x.q->>'task' <> 'speaking_p3' or x.before is null or x.before ? 'followup' or x.before->>'task' = 'speaking_p1'))
     or not exists (select 1 from jsonb_array_elements(p_questions) q where q->>'task' = 'speaking_p3' and not q ? 'followup')
     or (select count(*) from jsonb_array_elements(p_questions) q where q ? 'followup') > 4 then
    raise exception 'A follow-up comes right after the Part 2 card or a Part 3 question, one each, and 4 at most.';
  end if;
  if cardinality(v_tasks) > 14 then raise exception 'Keep a speaking test to 14 questions or fewer.'; end if;
  if exists (select 1 from jsonb_array_elements(p_questions) q where coalesce((q->>'max_seconds')::int, 120) > 120) then
    raise exception 'An answer in a speaking test is 2 minutes at most.';
  end if;
  if (select sum(coalesce((q->>'max_seconds')::int, 120)) from jsonb_array_elements(p_questions) q) > 1200 then
    raise exception 'Keep the answers of a speaking test to 20 minutes in all.';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION app.exam_state(p_submission uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('status', s.status, 'exam', h.exam, 'title', h.exam_title, 'started_at', s.started_at,
           'deadline_at', s.deadline_at, 'server_now', clock_timestamp(), 'answers', s.answers)
         || case when s.status = 'in_progress' then jsonb_build_object('questions', app.asked_questions(s.id, a.content->'questions')) else '{}'::jsonb end
  from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
  where s.id = p_submission;
$function$;

CREATE OR REPLACE FUNCTION public.assessment_complete(p_job uuid, p_token uuid, p_result jsonb, p_usage jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.assessment_jobs; s public.submissions; v_assignment uuid; q record; r public.assessment_job_items;
        v_items jsonb := '{}'; v_percent jsonb := '{}'; v_flags text[] := '{}'; v_score jsonb; v_req bigint[];
        v_id uuid; v_version int; v_bands numeric[] := '{}'; v_band numeric; v_answered int := 0; v_released boolean := false;
        v_missing int := 0; v_skipped int := 0; v_final numeric; v_fb text[] := '{}'; v_feedback text; v_short text; v_model text; v_exam jsonb;
        v_policy public.assessment_policy; v_allowed boolean; f text;
begin
  select * into j from public.assessment_jobs where id = p_job;
  if j.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_job'); end if;
  -- lock order everywhere: submission, then job
  select * into s from public.submissions where id = j.submission_id for update;
  select * into j from public.assessment_jobs where id = p_job for update;
  v_req := app.assessment_usage(j, p_usage);
  if j.status <> 'processing' or j.lease_token is distinct from p_token then
    perform app.settle_lost_call(j.id, p_usage);
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if md5(s.answers::text) <> j.input_hash then
    update public.assessment_jobs set status = 'cancelled', last_error = 'answers_changed', lease_token = null, lease_until = null, finished_at = now() where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'answers_changed');
  end if;
  if p_result is not null and jsonb_typeof(p_result) <> 'object' then
    return public.assessment_fail(p_job, p_token, 'invalid_output', true, null);
  end if;

  if p_result->>'prompt_version' is not null and not coalesce(app.assessment_stamp_fits(p_result->>'prompt_version', j.engine_version), false) then
    return public.assessment_fail(p_job, p_token, 'version_mismatch', false, null);
  end if;

  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;
  for q in select * from app.assessment_questions(s.id) order by ord loop
    v_answered := v_answered + 1;
    select * into r from public.assessment_job_items i where i.job_id = j.id and i.question_id = q.id;
    if r.job_id is null then v_missing := v_missing + 1; continue; end if;
    foreach f in array r.flags loop
      if not f = any(v_flags) then v_flags := v_flags || f; end if;
    end loop;
    v_req := v_req || r.ai_request_ids;
    if r.item is null then v_skipped := v_skipped + 1; continue; end if;
    v_items := v_items || jsonb_build_object(q.id, r.item);
    v_percent := v_percent || jsonb_build_object(q.id, r.item->'percent');
    v_bands := v_bands || (r.item->>'band')::numeric;
    if coalesce(r.item->>'feedback', '') <> '' then
      v_short := btrim(regexp_replace(q.prompt, '\s+', ' ', 'g'));
      v_short := case when length(v_short) > 60 then left(v_short, 57) || '…' else v_short end;
      v_fb := v_fb || (v_short || E'\x1f' || (r.item->>'feedback'));
    end if;
  end loop;
  if v_missing > 0 then
    return public.assessment_fail(p_job, p_token, 'incomplete', true, null);
  end if;
  for f in select jsonb_array_elements_text(case when jsonb_typeof(p_result->'flags') = 'array' then p_result->'flags' else '[]' end) loop
    if f = any(app.assessment_flags()) and not f = any(v_flags) then v_flags := v_flags || f; end if;
  end loop;

  v_score := app.assessment_score(v_assignment, s.answers, v_percent);
  v_final := case when v_skipped = 0 then (v_score->>'final')::numeric end;
  if cardinality(v_bands) > 0 then v_band := floor((select avg(b) from unnest(v_bands) b) * 2) / 2; end if;
  v_feedback := nullif(btrim(p_result->>'feedback'), '');
  if v_feedback is null and cardinality(v_fb) > 0 then
    select string_agg(case when v_answered > 1 then split_part(x, E'\x1f', 1) || ': ' else '' end || split_part(x, E'\x1f', 2),
                      E'\n\n' order by n)
      into v_feedback from unnest(v_fb) with ordinality as t(x, n);
  end if;
  -- a test: its own estimate, or, with an answer missing or unmarked, no result at all
  select app.exam_estimate(a.content->>'exam', a.content->'questions', v_items) into v_exam from public.assignments a where a.id = v_assignment;
  if v_exam is not null then
    v_band := (v_exam->>'band')::numeric;
    if not (v_exam->>'complete')::boolean then v_final := null; v_flags := v_flags || 'incomplete'::text; end if;
    if v_exam->>'exam' = 'speaking' then v_feedback := null; end if;   -- too many for one note; each answer has its own
  end if;
  v_model := coalesce(left(p_result->>'model', 100),
                      (select r2.model from public.ai_requests r2 where r2.id = any(v_req) and r2.model <> '' order by r2.id limit 1));
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = s.id;
  insert into public.submission_assessments (center_id, submission_id, version, source, job_id, answers_hash, items, feedback, band,
         objective_earned, objective_total, subjective_earned, subjective_total, objective_weight, final_score, flags,
         model, prompt_version, ai_request_ids, exam)
  values (s.center_id, s.id, v_version, 'ai', j.id, j.input_hash, v_items, left(v_feedback, 2000), v_band,
         (v_score->>'objective_earned')::int, (v_score->>'objective_total')::int,
         case when v_skipped = 0 then (v_score->>'subjective_earned')::numeric end,
         (v_score->>'subjective_total')::int, (v_score->>'objective_weight')::smallint, v_final, v_flags,
         v_model, coalesce(left(p_result->>'prompt_version', 40), j.engine_version), v_req, v_exam)
  returning id into v_id;
  delete from public.assessment_job_items where job_id = j.id;
  update public.assessment_jobs set status = 'completed', last_error = null, lease_token = null, lease_until = null, finished_at = now()
   where id = j.id;

  select c.assessment_policy into v_policy from public.centers c where c.id = s.center_id;
  select l.auto_release_allowed into v_allowed from app.ai_limits(s.center_id) l;
  if v_policy = 'auto_release' and v_allowed and cardinality(v_flags) = 0 and s.status = 'submitted'
     and v_final is not null and j.requested_by is null then
    perform app.release_internal(s.id, v_id, 'auto', v_final, v_band, left(v_feedback, 2000), null);
    v_released := true;
  end if;
  return jsonb_build_object('ok', true, 'assessment_id', v_id, 'released', v_released, 'flags', to_jsonb(v_flags));
end $function$;

CREATE OR REPLACE FUNCTION public.my_homework_result(p_homework uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_h public.homework; v_s public.submissions; v_q jsonb; v_k jsonb; v_t text; v_r public.assessment_releases;
        v_a public.submission_assessments; v_extra jsonb := '{}'::jsonb;
begin
  select * into v_h from public.homework where id = p_homework;
  if v_h.id is null then perform app.forbid(); end if;
  select sub.* into v_s from public.submissions sub
  join public.students st on st.id = sub.student_id
  join public.memberships m on m.id = st.membership_id
  where sub.homework_id = p_homework and m.id = app.acting_membership() and m.status = 'active';
  if v_s.id is null or v_s.status not in ('submitted','reviewed') then return null; end if;

  select a.content->'questions', coalesce(k.answers, '{}'::jsonb), k.transcript into v_q, v_k, v_t
  from public.assignments a
  left join public.assignment_keys k on k.assignment_id = a.id
  where a.id = v_h.assignment_id;

  if v_s.status = 'submitted' and app.needs_review(v_h.assignment_id) then
    v_extra := jsonb_build_object('assessment_state',
      case when exists (select 1 from public.assessment_jobs j where j.submission_id = v_s.id and j.status in ('pending', 'processing'))
           then 'checking' else 'teacher' end);
  elsif v_s.status = 'reviewed' then
    v_r := app.current_release(v_s.id);
    if v_r.id is not null then
      select * into v_a from public.submission_assessments where id = v_r.assessment_id;
      v_extra := jsonb_build_object('assessment', jsonb_strip_nulls(jsonb_build_object(
        'band', v_r.band,
        'by_teacher', v_r.kind <> 'auto', 'exam', v_a.exam,
        'items', app.shown_items(v_h.assignment_id, v_a.items))));
    end if;
  end if;

  return jsonb_build_object(
    'status', v_s.status, 'score', v_s.score, 'feedback', v_s.feedback, 'answers', v_s.answers,
    'key', v_k, 'marks', app.mark_map(v_q, v_k, v_s.answers))
    || case when v_t is not null then jsonb_build_object('transcript', v_t) else '{}'::jsonb end
    || v_extra;
end $function$;

CREATE OR REPLACE FUNCTION public.start_exam(p_homework uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions := app.my_exam(p_homework);
begin
  perform 1 from public.homework h join public.assignments a on a.id = h.assignment_id where h.id = p_homework for share of a;
  if s.status = 'not_started' then
    update public.submissions set status = 'in_progress', started_at = now(),
           deadline_at = now() + make_interval(mins => app.exam_minutes((select exam from public.homework where id = p_homework)))
     where id = s.id;
  elsif s.status = 'in_progress' and s.deadline_at <= now() then
    perform app.finish_exam(s.id);
  end if;
  return app.exam_state(s.id);
end $function$;

CREATE OR REPLACE FUNCTION public.save_exam(p_homework uuid, p_answers jsonb DEFAULT '{}'::jsonb, p_submit boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions := app.my_exam(p_homework); h public.homework; q jsonb; v jsonb; v_new jsonb; v_gap boolean := false;
begin
  if s.status in ('submitted', 'reviewed') then return app.exam_state(s.id); end if;
  if s.status <> 'in_progress' then raise exception 'Start the test first.'; end if;
  if s.deadline_at <= now() then
    perform app.finish_exam(s.id);
    return app.exam_state(s.id) || jsonb_build_object('late', true);
  end if;
  if jsonb_typeof(coalesce(p_answers, '{}')) <> 'object' then raise exception 'answers must be an object'; end if;
  if length(p_answers::text) > 100000 then raise exception 'Your answers are too long.'; end if;
  select * into h from public.homework where id = p_homework;
  v_new := s.answers;
  for q in select x from public.assignments a, jsonb_array_elements(a.content->'questions') with ordinality t(x, o) where a.id = h.assignment_id order by o loop
    v := p_answers->(q->>'id');
    if h.exam = 'writing' then
      if jsonb_typeof(v) = 'string' and length(v #>> '{}') <= 20000 then v_new := v_new || jsonb_build_object(q->>'id', v); end if;
    elsif s.answers ? (q->>'id') then
      if v is not null and v <> s.answers->(q->>'id') then raise exception 'This answer is already saved and cannot be changed.'; end if;
    elsif v is null then
      v_gap := true;
    else
      if v_gap then raise exception 'Answer the questions in order.'; end if;
      if coalesce(btrim(v #>> '{}'), '') = '' then raise exception 'A recording is missing. Record your answer again.'; end if;
      v_new := v_new || jsonb_build_object(q->>'id', v);
    end if;
  end loop;
  if h.exam = 'speaking' then perform app.check_spoken_answers(h, s.student_id, v_new); end if;
  update public.submissions set answers = v_new where id = s.id and answers <> v_new;
  if p_submit then perform app.finish_exam(s.id); end if;
  return app.exam_state(s.id);
end $function$;

CREATE OR REPLACE FUNCTION public.child_exam_results(p_student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_student is null or not p_student in (select app.my_student_ids()) then perform app.forbid(); end if;
  return (select coalesce(jsonb_object_agg(s.homework_id, jsonb_build_object('exam', h.exam, 'band', r.band, 'estimate', a.exam)), '{}')
    from public.submissions s
    join public.homework h on h.id = s.homework_id and h.exam is not null
    cross join lateral app.current_release(s.id) r
    join public.submission_assessments a on a.id = r.assessment_id
    where s.student_id = p_student and s.status = 'reviewed');
end $function$;

CREATE OR REPLACE FUNCTION public.release_assessment(p_submission uuid, p_assessment uuid, p_score numeric DEFAULT NULL::numeric, p_feedback text DEFAULT NULL::text, p_expected_release uuid DEFAULT NULL::uuid, p_band numeric DEFAULT NULL::numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions; a public.submission_assessments; v_cur public.assessment_releases; v_me uuid;
        v_score numeric; v_feedback text; v_new uuid; v_version int; v_band numeric;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_mark_submission(p_submission) then perform app.forbid(); end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'nothing to review yet'; end if;
  select * into a from public.submission_assessments where id = p_assessment and submission_id = p_submission;
  if a.id is null then perform app.forbid(); end if;
  if a.created_at <= s.returned_at then raise exception 'This result was changed by someone else. Reload and try again.'; end if;
  if p_score is not null and (p_score < 0 or p_score > 100) then raise exception 'Enter a score from 0 to 100.'; end if;
  if length(p_feedback) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  if p_band is not null and (p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2)) then
    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  if p_band is not null and not app.submission_has_band(p_submission) then
    raise exception 'This is not an IELTS task, so it has no band. Give a score only.';
  end if;
  v_band := coalesce(p_band, a.band);
  v_score := coalesce(round(p_score, 2), a.final_score);
  if v_score is null then raise exception 'Enter a score from 0 to 100.'; end if;
  v_feedback := app.plain_note(coalesce(p_feedback, a.feedback));
  v_cur := app.current_release(p_submission);
  if v_cur.created_at <= s.returned_at then v_cur := null; end if;
  -- the same thing again (a double click): nothing to do
  if v_cur.id is not null and v_cur.score = v_score and app.plain_note(v_cur.feedback) is not distinct from v_feedback
     and v_cur.band is not distinct from v_band
     and (v_cur.assessment_id = a.id or exists (select 1 from public.submission_assessments x where x.id = v_cur.assessment_id and x.based_on = a.id)) then
    return v_cur.id;
  end if;
  if v_cur.id is distinct from p_expected_release then
    raise exception 'This result was changed by someone else. Reload and try again.';
  end if;
  v_me := app.my_staff_membership(s.center_id);
  if v_score = a.final_score and v_band is not distinct from a.band
     and v_feedback is not distinct from app.plain_note(a.feedback) then
    return app.release_internal(s.id, a.id, 'approved', v_score, a.band, v_feedback, v_me);
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = s.id;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, items, feedback, band,
         objective_earned, objective_total, subjective_earned, subjective_total, objective_weight, final_score, created_by, exam)
  values (s.center_id, s.id, v_version, 'mentor', a.id, a.answers_hash, a.items, v_feedback, v_band,
          a.objective_earned, a.objective_total, a.subjective_earned, a.subjective_total, a.objective_weight, v_score, v_me, a.exam)
  returning id into v_new;
  return app.release_internal(s.id, v_new,
    case when v_score = a.final_score and v_band is not distinct from a.band then 'approved' else 'override' end::public.assessment_release_kind,
    v_score, v_band, v_feedback, v_me);
end $function$;

CREATE OR REPLACE FUNCTION app.homework_exam()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  select a.content->>'exam', case when a.content->>'exam' is not null then a.title end into new.exam, new.exam_title
    from public.assignments a where a.id = new.assignment_id;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION app.finish_exam(p_submission uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions;
begin
  update public.submissions set status = 'submitted', submitted_at = now()
   where id = p_submission and status = 'in_progress' returning * into s;
  if s.id is null then return; end if;
  perform app.add_activity(s.center_id, s.student_id, 'homework', 'Homework submitted',
    (select h.exam_title from public.homework h where h.id = s.homework_id), null, s.homework_id);
end $function$;

CREATE OR REPLACE FUNCTION app.exam_estimate(p_exam text, p_questions jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  with q as (
    select o, x->>'id' as id, x->>'task' as task, p_items->(x->>'id') as it
      from jsonb_array_elements(p_questions) with ordinality t(x, o)
  ), c as (
    select q.task, e->>'name' as name, (e->>'band')::numeric as band, q.id
      from q cross join lateral jsonb_array_elements(q.it->'criteria') e where jsonb_typeof(q.it->'criteria') = 'array'
  ), ok as (   -- a marked answer: a band and four criteria
    select q.* , jsonb_typeof(q.it->'band') = 'number' and (select count(*) from c where c.id = q.id) = 4 as marked from q
  ), part as (
    select task, min(o) as o, count(*) as answers, count(*) filter (where marked) as marked,
           case when bool_and(coalesce(marked, false)) then
             (select floor(sum(c.band) * 2 / count(*)) / 2 from c where c.task = ok.task) end as band
      from ok group by task
  ), t as (select coalesce(bool_and(coalesce(marked, false)), false) as complete from ok)
  select jsonb_build_object(
    'exam', p_exam, 'policy', 'jamy-' || p_exam || '-test-1.0.0', 'complete', t.complete,
    'band', case when not t.complete then null
                 when p_exam = 'writing' then (select floor((sum(case when task = 'writing_t2' then 2 else 1 end * band)) * 2 / 3) / 2 from part)
                 else (select floor(sum(band) * 2 / count(*)) / 2 from c) end,
    'missing', (select coalesce(jsonb_agg(id order by o), '[]') from ok where not coalesce(marked, false)),
    'criteria', case when t.complete and p_exam = 'speaking' then
       (select jsonb_agg(jsonb_build_object('name', y.name, 'band', y.b) order by y.n) from (
          select c.name, round(avg(c.band), 2) as b,
                 array_position(array['Fluency and Coherence', 'Lexical Resource', 'Grammatical Range and Accuracy', 'Pronunciation'], c.name) as n
            from c group by c.name) y) end,
    'parts', (select jsonb_agg(jsonb_build_object('task', task, 'answers', answers, 'marked', marked, 'band', band) order by o) from part))
  from t where p_exam in ('speaking', 'writing');
$function$;

CREATE OR REPLACE FUNCTION app.has_band(p_assignment uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select a.course <> 'general' and coalesce((
           select bool_and(app.is_ielts_task(app.question_task(a.content, q->>'id')))
             from jsonb_array_elements(coalesce(a.content->'questions', '[]')) q where q->>'type' in ('open', 'speak')), false)
    from public.assignments a where a.id = p_assignment;
$function$;

CREATE OR REPLACE FUNCTION public.update_custom_assignment(p_assignment uuid, p_title text, p_skill skill, p_level cefr_level, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text, p_course text DEFAULT NULL::text, p_revision integer DEFAULT NULL::integer, p_files jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.assignments; n public.assignments; v_new uuid;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if a.id is null or not app.can_edit_assignment(p_assignment) then perform app.forbid(); end if;
  if p_revision is not null and p_revision <> a.revision then raise exception 'Someone else changed this assignment. Reload the page.'; end if;
  if a.status = 'archived' then raise exception 'This assignment is archived. Bring it back first.'; end if;
  if exists (select 1 from public.submissions s join public.homework h on h.id = s.homework_id where h.assignment_id = a.id and s.status <> 'not_started') then
    raise exception 'Students have already started this. Save your changes as a copy.';
  end if;
  if not app.is_academic_manager(a.center_id) and exists (select 1 from public.homework h where h.assignment_id = a.id and h.withdrawn_at is null) then
    raise exception 'This is already set as homework. Save your changes as a copy, or withdraw the homework first.';
  end if;
  -- every check and the shape of the content are create_custom_assignment's
  v_new := public.create_custom_assignment(a.center_id, p_title, p_skill, p_level, a.source, p_passage, p_questions, p_answers, p_groups, p_audio_url, p_audio_path,
                                           a.content->>'exam', p_course, p_files);
  select * into n from public.assignments where id = v_new;
  update public.assignments set title = n.title, skill = n.skill, level = n.level, course = n.course, content = n.content, status = n.status,
         approved_by = n.approved_by, approved_at = n.approved_at, revision = a.revision + 1 where id = a.id;
  update public.assignment_keys k set answers = x.answers, transcript = x.transcript from public.assignment_keys x where k.assignment_id = a.id and x.assignment_id = v_new;
  delete from public.assignments where id = v_new;
  update public.homework set exam_title = n.title where assignment_id = a.id and exam is not null;
  return a.id;
end $function$;

CREATE OR REPLACE FUNCTION public.save_library_test(p_id uuid, p_skill skill, p_title text, p_level cefr_level, p_sections jsonb, p_answers jsonb, p_transcripts jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid := p_id; v_questions jsonb; v_groups jsonb; v_sec jsonb; v_status text;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_skill not in ('reading','listening') then raise exception 'A library test is reading or listening.'; end if;
  if coalesce(length(btrim(p_title)), 0) < 3 then raise exception 'Give the test a title.'; end if;
  if jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) = 0 then raise exception 'Add at least one section.'; end if;
  if jsonb_array_length(p_sections) > 4 then raise exception 'A test has at most four sections.'; end if;
  if length(p_sections::text) > 400000 then raise exception 'The test is too long.'; end if;
  if jsonb_typeof(coalesce(p_transcripts, '{}')) <> 'object' then raise exception 'transcripts must be an object'; end if;
  if v_id is not null then
    select status into v_status from public.library_tests where id = v_id for update;
    if v_status is null then raise exception 'Test not found.'; end if;
    if v_status = 'published' then raise exception 'Unpublish the test before editing it.'; end if;
  end if;

  for v_sec in select * from jsonb_array_elements(p_sections) loop
    if p_skill = 'reading' and coalesce(v_sec->>'audio_path', '') <> '' then raise exception 'Reading sections have no audio.'; end if;
    if coalesce(v_sec->>'audio_path', '') <> '' and (app.library_audio_test(v_sec->>'audio_path') is distinct from v_id
        or not exists (select 1 from storage.objects where bucket_id = 'library-audio' and name = v_sec->>'audio_path')) then
      raise exception 'A recording was not found. Record that section again.';
    end if;
    if length(coalesce(v_sec->>'passage', '')) > 20000 then raise exception 'A passage is too long (20,000 characters at most).'; end if;
  end loop;

  select coalesce(jsonb_agg(q order by s.o, t.o), '[]'), coalesce((select jsonb_agg(g) from jsonb_array_elements(p_sections) s2, jsonb_array_elements(coalesce(s2->'groups', '[]')) g), '[]')
    into v_questions, v_groups
  from jsonb_array_elements(p_sections) with ordinality s(sec, o),
       jsonb_array_elements(coalesce(s.sec->'questions', '[]')) with ordinality t(q, o);
  if (select count(distinct x->>'id') from jsonb_array_elements(v_groups) x) <> jsonb_array_length(v_groups) then
    raise exception 'Two question groups share an id.';
  end if;
  perform app.check_questions(v_questions, p_answers, v_groups);

  if v_id is null then
    insert into public.library_tests (skill, title, level, sections, question_count, created_by)
    values (p_skill, btrim(p_title), p_level, p_sections, jsonb_array_length(v_questions), app.current_uid())
    returning id into v_id;
    insert into public.library_test_keys (test_id, answers, transcripts) values (v_id, p_answers, coalesce(p_transcripts, '{}'));
  else
    update public.library_tests
       set skill = p_skill, title = btrim(p_title), level = p_level, sections = p_sections,
           question_count = jsonb_array_length(v_questions), updated_at = now()
     where id = v_id;
    update public.library_test_keys set answers = p_answers, transcripts = coalesce(p_transcripts, '{}') where test_id = v_id;
  end if;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION app.exam_minutes(p_exam text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select case p_exam when 'writing' then 60 when 'speaking' then 45 end $function$;

CREATE OR REPLACE FUNCTION public.review_submission(p_submission uuid, p_score numeric, p_feedback text, p_band numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_s public.submissions; v_h public.homework; a public.submission_assessments; v_me uuid; v_new uuid; v_version int;
begin
  select * into v_s from public.submissions where id = p_submission for update;
  select * into v_h from public.homework where id = v_s.homework_id;
  if v_s.id is null or not app.can_mark_submission(p_submission) then
    perform app.forbid();
  end if;
  if v_s.status not in ('submitted','reviewed') then raise exception 'nothing to review yet'; end if;
  if p_score is null or p_score < 0 or p_score > 100 then raise exception 'Enter a score from 0 to 100.'; end if;
  if p_band is not null and (p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2)) then
    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  if p_band is not null and not app.submission_has_band(p_submission) then
    raise exception 'This is not an IELTS task, so it has no band. Give a score only.';
  end if;
  v_me := app.my_staff_membership(v_h.center_id);
  select * into a from public.submission_assessments where submission_id = p_submission and source = 'ai' and created_at > coalesce(v_s.returned_at, '-infinity') order by version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = p_submission;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, feedback, band, final_score, created_by)
  values (v_s.center_id, p_submission, v_version, 'mentor', a.id, md5(v_s.answers::text), left(nullif(btrim(p_feedback), ''), 2000), p_band, round(p_score, 2), v_me)
  returning id into v_new;
  perform app.release_internal(p_submission, v_new, case when a.id is null then 'manual' when round(p_score, 2) = a.final_score then 'approved' else 'override' end::public.assessment_release_kind,
                               p_score, p_band, p_feedback, v_me);
end $function$;
revoke all on function save_library_test(uuid,skill,text,cefr_level,jsonb,jsonb,jsonb) from public, anon;
grant execute on function save_library_test(uuid,skill,text,cefr_level,jsonb,jsonb,jsonb) to authenticated;
revoke all on function app.exam_minutes(text) from public, anon;
revoke all on function review_submission(uuid,numeric,text,numeric) from public, anon;
grant execute on function review_submission(uuid,numeric,text,numeric) to authenticated;

drop trigger assignments_library_allowance on public.assignments;
create trigger assignments_library_allowance before insert on public.assignments for each row when (new.library_item_id is not null) execute function app.library_allowance();
drop function app.objective_band(text,text,integer,integer);
drop function assign_library_test(uuid,uuid,text,uuid,timestamp with time zone,text,uuid[]);
drop function homework_test_results(uuid);
drop function app.exam_parts(jsonb);
drop function app.speaking_is_whole(jsonb);
drop function app.plays_library_audio(jsonb,text);
drop function app.test_result(uuid);
drop function app.task_criteria(text);
drop function app.hand_items(uuid,jsonb);
drop function app.items_band(uuid,jsonb,boolean);
drop function app.hand_estimate(uuid,jsonb);
drop function app.can_hear_homework_library(text);

alter table public.assignments drop column library_test_id, drop column library_test_section;
alter table public.homework drop column exam_parts;
alter table public.homework drop constraint homework_exam_check;
alter table public.homework add constraint homework_exam_check check (exam in ('speaking', 'writing'));
alter table public.library_tests drop column course;
