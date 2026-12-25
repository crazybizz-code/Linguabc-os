-- Rollback of 0083_speaking_exam. Restores the schema exactly as it was
-- after 0082 (checked by supabase/tests/40b_speaking_exam_ops.sh). Revert the app
-- first: the newer app calls start_exam, save_exam and child_exam_results.
--
-- AFTER THIS a test is ordinary homework: no time limit, its questions are
-- readable before it is started, answers can be recorded again, and a spoken
-- answer's reservation counts its audio at the text price.
--
-- DATA LOSS: the whole-test estimates and the deadlines of running tests.
-- Answers, recordings, marks, bands and releases stay.

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('close-exams');
  end if;
end $$;
alter policy assignments_select on public.assignments using (
  app.is_staff(center_id) or app.has_role(center_id, '{mentor}')
  or exists (select 1 from public.homework h where h.assignment_id = assignments.id and app.can_see_group(h.group_id)));
drop trigger homework_exam on public.homework;
drop function public.start_exam(uuid), public.save_exam(uuid, jsonb, boolean), public.child_exam_results(uuid);
drop function app.close_expired_exams(), app.exam_state(uuid), app.finish_exam(uuid), app.my_exam(uuid), app.exam_opened(uuid),
  app.exam_minutes(text), app.homework_exam(), app.exam_estimate(text, jsonb, jsonb);
drop function public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text, text);
drop function public.review_submission(uuid, numeric, text, numeric);
drop function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean, int);
drop function app.ai_reservation(text, text, int, int, numeric, boolean, int);

-- the 0082 definitions

CREATE OR REPLACE FUNCTION app.ai_reservation(p_kind text, p_model text, p_max_input integer, p_max_output integer, p_item_usd numeric, p_cost_reported boolean)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when y.priced is null then y.block
              when coalesce(p_cost_reported, false) then greatest(y.priced, y.block)
              else y.priced end
  from (select coalesce(case when p_max_input > 0 then p_max_input end, case p_kind when 'extract' then 24000 when 'audio' then 24000 else 6000 end) as i,
               coalesce(case when p_max_output >= 0 then p_max_output end, case p_kind when 'extract' then 14000 when 'audio' then 0 else 9000 end) as o) x,
       lateral (select app.ai_cost(p_model, x.i, x.o, 0, 0, now()) as priced,
                       greatest(p_item_usd, 0.05) * greatest(1, ceil(x.i / 7500.0), ceil(x.o / 5000.0)) as block) y;
$function$
;

CREATE OR REPLACE FUNCTION app.check_questions(p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  q jsonb; n int := 0; v_id text; v_type text; v_opts int; v_ans jsonb; v_grp text; v_pool int;
begin
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then raise exception 'Add at least one question.'; end if;
  if jsonb_array_length(p_questions) > 60 then raise exception 'Keep it to 60 questions or fewer.'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}')) <> 'object' then raise exception 'answers must be an object'; end if;
  if jsonb_typeof(coalesce(p_groups, '[]')) <> 'array' then raise exception 'groups must be an array'; end if;

  for q in select * from jsonb_array_elements(p_questions) loop
    n := n + 1;
    v_id := q->>'id';
    v_type := coalesce(q->>'type', 'mc');
    if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'Question % has no valid id.', n; end if;
    if coalesce(length(btrim(q->>'prompt')), 0) < 1 then raise exception 'Question % needs a prompt.', n; end if;
    if length(q->>'prompt') > 2000 then raise exception 'Question % is too long.', n; end if;
    v_ans := p_answers->v_id->'answer';

    if v_type in ('open', 'speak') then
      if q->>'marks' is not null and (q->>'marks' !~ '^\d{1,3}$' or (q->>'marks')::int not between 1 and 100) then
        raise exception 'Question % needs marks between 1 and 100.', n;
      end if;
      if q->>'task' is not null and q->>'task' <> all (case when v_type = 'open'
           then array['writing_academic_t1', 'writing_general_t1', 'writing_t2', 'writing_practice']
           else array['speaking_p1', 'speaking_p2', 'speaking_p3'] end) then
        raise exception 'Question % has an unknown task type.', n;
      end if;
    end if;

    -- a question may only point at a group that exists
    v_grp := q->>'group';
    v_pool := null;
    if v_grp is not null then
      select coalesce(jsonb_array_length(g->'options'), 0) into v_pool
      from jsonb_array_elements(p_groups) g where g->>'id' = v_grp;
      if v_pool is null then raise exception 'Question % refers to a group that does not exist.', n; end if;
    end if;

    if v_type in ('mc', 'multi') then
      v_opts := coalesce(jsonb_array_length(q->'options'), 0);
      if v_opts < 2 or v_opts > 10 then raise exception 'Question % needs 2 to 10 options.', n; end if;
      if exists (select 1 from jsonb_array_elements_text(q->'options') o where btrim(o) = '') then
        raise exception 'Question % has an empty option.', n;
      end if;
      if v_type = 'mc' then
        if v_ans is null or jsonb_typeof(v_ans) <> 'number' or (v_ans #>> '{}')::int not between 0 and v_opts - 1 then
          raise exception 'Mark the correct option for question %.', n;
        end if;
      else
        if v_ans is null or jsonb_typeof(v_ans) <> 'array' or jsonb_array_length(v_ans) < 2 then
          raise exception 'Question % needs at least two correct options.', n;
        end if;
        if jsonb_array_length(v_ans) >= v_opts then raise exception 'Question % cannot have every option correct.', n; end if;
        if exists (select 1 from jsonb_array_elements(v_ans) y
                   where jsonb_typeof(y) <> 'number' or (y #>> '{}')::int not between 0 and v_opts - 1) then
          raise exception 'Question % has a correct option that does not exist.', n;
        end if;
        if (select count(distinct y) from jsonb_array_elements(v_ans) y) <> jsonb_array_length(v_ans) then
          raise exception 'Question % lists the same correct option twice.', n;
        end if;
      end if;

    elsif v_type in ('tfng', 'ynng') then
      if v_ans is null or (v_ans #>> '{}') <> all (case when v_type = 'tfng'
            then array['true','false','not_given'] else array['yes','no','not_given'] end) then
        raise exception 'Choose the correct answer for question %.', n;
      end if;

    elsif v_type in ('matching', 'headings') then
      if v_grp is null then raise exception 'Question % must belong to a group with the options.', n; end if;
      if v_pool < 2 or v_pool > 14 then raise exception 'The group for question % needs 2 to 14 options.', n; end if;
      if v_ans is null or jsonb_typeof(v_ans) <> 'number' or (v_ans #>> '{}')::int not between 0 and v_pool - 1 then
        raise exception 'Mark the correct option for question %.', n;
      end if;

    elsif v_type = 'gap' then
      if coalesce((q->>'max_words')::int, 3) not between 1 and 5 then raise exception 'Question % has an odd word limit.', n; end if;
      if coalesce(jsonb_array_length(p_answers->v_id->'accepted'), 0) = 0 then
        raise exception 'Question % needs at least one accepted answer.', n;
      end if;
      if exists (select 1 from jsonb_array_elements_text(p_answers->v_id->'accepted') acc where btrim(acc) = '') then
        raise exception 'Question % has an empty accepted answer.', n;
      end if;
      if exists (select 1 from jsonb_array_elements_text(p_answers->v_id->'accepted') acc
                 where app.word_count(app.norm_answer(acc)) > coalesce((q->>'max_words')::int, 3)) then
        raise exception 'An accepted answer for question % is longer than its own word limit.', n;
      end if;

    elsif v_type = 'speak' then
      -- answered with a recording; max_seconds is how long the recorder runs
      if coalesce((q->>'max_seconds')::int, 120) not between 15 and 300 then
        raise exception 'Question % needs a recording limit between 15 and 300 seconds.', n;
      end if;

    elsif v_type <> 'open' then
      raise exception 'Question % has an unknown type.', n;
    end if;
  end loop;

  if (select count(distinct x->>'id') from jsonb_array_elements(p_questions) x) <> n then raise exception 'Question ids must be unique.'; end if;
  if (select count(distinct g->>'id') from jsonb_array_elements(p_groups) g) <> jsonb_array_length(p_groups) then
    raise exception 'Group ids must be unique.';
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.create_custom_assignment(p_center uuid, p_title text, p_skill skill, p_level cefr_level, p_source assignment_source, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_me uuid; v_staff boolean := app.is_academic_manager(p_center);
        v_passage text := nullif(btrim(coalesce(p_passage, '')), '');
begin
  if not app.can_author(p_center) then perform app.forbid(); end if;
  if p_source not in ('upload','ai') then raise exception 'unsupported source'; end if;
  if coalesce(length(btrim(p_title)), 0) < 3 then raise exception 'Give the assignment a title.'; end if;
  if length(p_title) > 200 then raise exception 'Keep the title under 200 characters.'; end if;
  if length(coalesce(p_passage, '')) > 30000 then raise exception 'The passage is too long (30,000 characters at most).'; end if;
  if p_audio_url is not null and p_audio_url !~ '^https://' then raise exception 'The audio link must be https.'; end if;
  if p_audio_path is not null then
    if p_audio_url is not null then raise exception 'Use either an audio link or generated audio, not both.'; end if;
    if app.audio_center(p_audio_path) is distinct from p_center
       or not exists (select 1 from storage.objects where bucket_id = 'listening-audio' and name = p_audio_path) then
      raise exception 'The audio file was not found. Generate the audio again.';
    end if;
    if exists (select 1 from public.assignments where center_id = p_center and content->>'audio_path' = p_audio_path) then
      raise exception 'That audio is already used by another assignment. Generate the audio again.';
    end if;
  end if;
  perform app.check_questions(p_questions, p_answers, coalesce(p_groups, '[]'));
  v_me := app.my_staff_membership(p_center);

  insert into public.assignments (center_id, title, skill, level, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_source,
          jsonb_strip_nulls(jsonb_build_object(
            'passage', case when p_audio_path is null then v_passage end,
            'audio_url', p_audio_url,
            'audio_path', p_audio_path,
            'groups', coalesce(p_groups, '[]'),
            'questions', (
              select jsonb_agg(jsonb_strip_nulls(
                       jsonb_build_object('id', x->>'id', 'type', coalesce(x->>'type', 'mc'),
                                          'prompt', btrim(x->>'prompt'), 'group', x->>'group',
                                          'options', x->'options', 'max_words', x->'max_words',
                                          'marks', case when x->>'type' in ('open', 'speak') then x->'marks' end,
                                          'task', case when x->>'type' in ('open', 'speak') then x->'task' end,
                                          'max_seconds', case when x->>'type' = 'speak' then x->'max_seconds' end,
                                          'select', case when coalesce(x->>'type','mc') = 'multi'
                                                    then to_jsonb(jsonb_array_length(p_answers->(x->>'id')->'answer')) end))
                     order by o)
              from jsonb_array_elements(p_questions) with ordinality t(x, o)))),
          case when v_staff then 'approved' else 'pending_approval' end::public.assignment_status,
          v_me, case when v_staff then v_me end, case when v_staff then now() end)
  returning id into v_id;

  insert into public.assignment_keys (assignment_id, center_id, answers, transcript)
  values (v_id, p_center, coalesce(p_answers, '{}'), case when p_audio_path is not null then v_passage end);
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.save_submission(p_homework uuid, p_answers jsonb, p_submit boolean DEFAULT false)
 RETURNS submission_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_h public.homework; v_student uuid; v_s public.submissions; v_title text; v_score numeric;
begin
  select * into v_h from public.homework where id = p_homework;
  if v_h.id is null then perform app.forbid(); end if;
  select s.id into v_student from public.students s
  join public.memberships m on m.id = s.membership_id
  where s.center_id = v_h.center_id and m.id = app.acting_membership() and m.status = 'active';
  if v_student is null or not exists (select 1 from public.enrollments
      where student_id = v_student and group_id = v_h.group_id and status = 'active') then
    perform app.forbid();
  end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'answers must be an object'; end if;
  if length(coalesce(p_answers, '{}'::jsonb)::text) > 100000 then raise exception 'Your answers are too long.'; end if;
  perform app.check_spoken_answers(v_h, v_student, coalesce(p_answers, '{}'::jsonb));

  insert into public.submissions (center_id, homework_id, student_id)
  values (v_h.center_id, p_homework, v_student)
  on conflict (homework_id, student_id) do nothing;

  select * into v_s from public.submissions
  where homework_id = p_homework and student_id = v_student for update;
  if v_s.status in ('submitted','reviewed') then raise exception 'already submitted'; end if;

  -- written or spoken parts: no score until the teacher reviews (it would
  -- count only the automatically marked questions)
  if p_submit and not app.needs_review(v_h.assignment_id) then
    v_score := app.grade_answers(v_h.assignment_id, coalesce(p_answers, '{}'::jsonb));
  end if;

  update public.submissions
     set answers = coalesce(p_answers, '{}'::jsonb),
         status = case when p_submit then 'submitted' else 'in_progress' end::public.submission_status,
         started_at = coalesce(started_at, now()),
         submitted_at = case when p_submit then now() end,
         score = case when p_submit then v_score end
   where id = v_s.id
  returning * into v_s;

  if p_submit then
    select a.title into v_title from public.assignments a where a.id = v_h.assignment_id;
    perform app.add_activity(v_h.center_id, v_student, 'homework', 'Homework submitted',
      v_title || coalesce(' · ' || round(v_score)::text || '%', ''), null, p_homework);
  end if;
  return v_s.status;
end $function$
;

CREATE OR REPLACE FUNCTION app.can_record_speaking(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from app.speak_path(p_name) p
    join public.homework h on h.id = p.homework_id and h.center_id = p.center_id
    join public.assignments a on a.id = h.assignment_id and a.center_id = h.center_id
    join public.students s on s.id = p.student_id and s.center_id = p.center_id
    join public.memberships m on m.id = s.membership_id
    where m.id = app.acting_membership() and m.status = 'active'
      and exists (select 1 from public.enrollments e
                  where e.student_id = s.id and e.group_id = h.group_id and e.status = 'active')
      and exists (select 1 from jsonb_array_elements(coalesce(a.content->'questions', '[]')) q
                  where q->>'id' = p.question_id and q->>'type' = 'speak')
      and not exists (select 1 from public.submissions sb
                      where sb.homework_id = h.id and sb.student_id = s.id and sb.status in ('submitted', 'reviewed')));
$function$
;

CREATE OR REPLACE FUNCTION public.assessment_claim(p_model text, p_cost_reported boolean DEFAULT false, p_limit integer DEFAULT 1, p_lease_seconds integer DEFAULT 240, p_versions text[] DEFAULT NULL::text[])
 RETURNS TABLE(job uuid, token uuid, attempt smallint, items integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.assessment_jobs; v_status public.submission_status; v_enabled boolean; v_tz text;
        lim record; v_day timestamptz; v_month timestamptz; v_hold text; v_until timestamptz;
        v_used int; v_spent numeric; v_other numeric; v_left int; v_batch int; v_reserve numeric;
        v_write_usd numeric; v_speak_usd numeric;
        v_n int := 0; v_max int := least(greatest(coalesce(p_limit, 1), 1), 20);
        v_lease interval := make_interval(secs => least(greatest(coalesce(p_lease_seconds, 240), 60), 900));
        c_batch constant int := 6;
begin
  for j in select * from public.assessment_jobs where status = 'processing' and lease_until < now()
           for update skip locked loop
    update public.ai_requests set finished_at = now(), ok = false, cost_status = 'unknown'
     where job_id = j.id and finished_at is null and question_id is not null;
    if j.reserved_usd > 0 and not j.calls_tracked then
      insert into public.ai_requests (center_id, user_id, kind, job_id, reserved_usd, ok, cost_status, finished_at)
      values (j.center_id, null, 'assessment', j.id, least(j.reserved_usd, j.reserved_item_usd), false, 'unknown', now());
    end if;
    if j.attempts >= j.max_attempts then
      update public.assessment_jobs set status = 'failed', last_error = 'lease_expired', lease_token = null,
             lease_until = null, finished_at = now() where id = j.id;
    else
      update public.assessment_jobs set status = 'pending', last_error = 'lease_expired', lease_token = null,
             lease_until = null, run_after = now() where id = j.id;
    end if;
  end loop;

  -- estimated cost of one question: typical tokens for this prompt with the
  -- worker's output caps; the platform's per-item figure when the price is unknown
  v_write_usd := case when p_cost_reported then app.ai_reservation('assessment', p_model, 4000, 3024, (select d.reserve_usd_per_item from public.ai_limit_defaults d where d.id), true)
                      else app.ai_cost(p_model, 4000, 3000, 1024, 0, now()) end;
  v_speak_usd := case when p_cost_reported then app.ai_reservation('assessment', p_model, 7500, 4524, (select d.reserve_usd_per_item from public.ai_limit_defaults d where d.id), true)
                      else app.ai_cost(p_model, 7500, 4500, 1024, 6000, now()) end;

  for j in select * from public.assessment_jobs where status = 'pending' and run_after <= now() and engine_version = any (coalesce(p_versions, '{}'))
           order by run_after limit v_max * 5 for update skip locked loop
    exit when v_n >= v_max;
    select s.status into v_status from public.submissions s where s.id = j.submission_id;
    select c.assessment_enabled, coalesce(c.timezone, 'Asia/Tashkent') into v_enabled, v_tz from public.centers c where c.id = j.center_id;
    if v_status = 'reviewed' and j.requested_by is null then
      update public.assessment_jobs set status = 'cancelled', last_error = 'already_reviewed', finished_at = now() where id = j.id;
      continue;
    end if;
    if not v_enabled then
      update public.assessment_jobs set status = 'cancelled', last_error = 'disabled', finished_at = now() where id = j.id;
      continue;
    end if;
    -- one claim at a time per centre (counts and reservations); another
    -- worker holding it means this job is taken on the next run
    continue when not pg_try_advisory_xact_lock(hashtextextended('assessment-limits:' || j.center_id::text, 0));

    select * into lim from app.ai_limits(j.center_id);
    v_day := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
    v_month := date_trunc('month', now() at time zone v_tz) at time zone v_tz;
    v_hold := null;
    v_hold := app.ai_blocked(j.center_id, 'assessment');
    if v_hold is not null then v_until := now() + interval '1 hour'; end if;
    if v_hold is null and j.first_claimed_at is null then   -- a retry of a started job is not a new assessment
      select count(*) into v_used from public.assessment_jobs where center_id = j.center_id and first_claimed_at >= v_day;
      if v_used >= lim.per_day then v_hold := 'limit_day'; v_until := v_day + interval '1 day'; end if;
      if v_hold is null then
        select count(*) into v_used from public.assessment_jobs where center_id = j.center_id and first_claimed_at >= v_month;
        if v_used >= lim.per_month then v_hold := 'limit_month'; v_until := (v_month at time zone v_tz + interval '1 month') at time zone v_tz; end if;
      end if;
    end if;

    -- the questions still to mark, and the batch that fits in the budget
    select count(*) into v_left from app.assessment_questions(j.submission_id) q
     where not exists (select 1 from public.assessment_job_items i where i.job_id = j.id and i.question_id = q.id);
    v_batch := least(v_left, c_batch); v_reserve := 0;
    if v_hold is null and lim.budget_usd is not null then
      select x.spent, x.held into v_spent, v_other from app.ai_spend(j.center_id) x;   -- drafting included
      if v_spent >= lim.budget_usd then
        v_hold := 'budget'; v_until := (v_month at time zone v_tz + interval '1 month') at time zone v_tz;
      elsif not coalesce(p_cost_reported, false) and (app.ai_price(p_model, now())).model is null then
        v_hold := 'price_unknown'; v_until := now() + interval '1 hour';
      elsif v_left > 0 then
        select count(*), coalesce(max(t.cum), 0) into v_batch, v_reserve from (
          select sum(case when q.type = 'speak' then coalesce(v_speak_usd, lim.reserve_usd_per_item)
                          else coalesce(v_write_usd, lim.reserve_usd_per_item) end) over (order by q.ord) as cum
          from app.assessment_questions(j.submission_id) q
          where not exists (select 1 from public.assessment_job_items i where i.job_id = j.id and i.question_id = q.id)
          order by q.ord limit c_batch) t
         where t.cum <= lim.budget_usd - v_spent - v_other;
        if v_batch = 0 then
          if v_other > 0 then v_hold := 'budget_reserved'; v_until := now() + interval '15 minutes';
          else v_hold := 'budget'; v_until := (v_month at time zone v_tz + interval '1 month') at time zone v_tz; end if;
        end if;
      end if;
    end if;
    if v_hold is not null then
      update public.assessment_jobs set hold_reason = v_hold, run_after = v_until where id = j.id;
      continue;
    end if;

    update public.assessment_jobs
       set status = 'processing', attempts = attempts + 1, lease_token = gen_random_uuid(), lease_until = now() + v_lease,
           hold_reason = null, calls_tracked = false, first_claimed_at = coalesce(first_claimed_at, now()), started_at = now(),
           reserved_usd = v_reserve, reserved_item_usd = case when v_batch > 0 then round(v_reserve / v_batch, 6) else 0 end
     where id = j.id
    returning id, lease_token, attempts into job, token, attempt;
    items := v_batch;
    v_n := v_n + 1;
    return next;
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.assessment_call_start(p_job uuid, p_token uuid, p_question text, p_model text, p_max_input integer, p_max_output integer, p_cost_reported boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.assessment_jobs; lim record; s record; v_need numeric; v_extra numeric; v_id bigint;
begin
  select * into j from public.assessment_jobs where id = p_job for update;
  if j.id is null or j.status <> 'processing' or j.lease_token is distinct from p_token or j.lease_until <= now() then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if not exists (select 1 from app.assessment_questions(j.submission_id) q where q.id = p_question) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_question');
  end if;
  if (select count(*) from public.ai_requests r where r.job_id = j.id and r.question_id = p_question
        and r.cost_status = 'unknown' and coalesce(r.prompt_tokens, 0) = 0) >= 2 then
    return jsonb_build_object('ok', false, 'reason', 'calls_lost');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assessment-limits:' || j.center_id::text, 0));
  select * into lim from app.ai_limits(j.center_id);
  v_need := round(app.ai_reservation('assessment', p_model, p_max_input, p_max_output, lim.reserve_usd_per_item, p_cost_reported), 6);
  v_extra := greatest(v_need - j.reserved_item_usd, 0);
  if lim.budget_usd is not null and v_extra > 0 then
    select * into s from app.ai_spend(j.center_id);
    if s.spent + s.held + v_extra > lim.budget_usd then
      update public.assessment_jobs
         set status = 'pending', attempts = greatest(attempts - 1, 0), lease_token = null, lease_until = null,
             hold_reason = case when s.held > j.reserved_usd then 'budget_reserved' else 'budget' end,
             run_after = case when s.held > j.reserved_usd then now() + interval '15 minutes'
                              else (app.ai_month_start(j.center_id) at time zone c.timezone + interval '1 month') at time zone c.timezone end
        from (select coalesce(timezone, 'Asia/Tashkent') as timezone from public.centers where id = j.center_id) c
       where id = j.id;
      return jsonb_build_object('ok', false, 'reason', 'held');
    end if;
  end if;
  update public.assessment_jobs set calls_tracked = true where id = j.id and not calls_tracked;
  insert into public.ai_requests (center_id, user_id, kind, job_id, question_id, reserved_usd)
  values (j.center_id, null, 'assessment', j.id, p_question, v_need) returning id into v_id;
  return jsonb_build_object('ok', true, 'call', v_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.assessment_input(p_job uuid, p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.assessment_jobs; s public.submissions; a public.assignments; q record; v_items jsonb := '[]'::jsonb;
begin
  select * into j from public.assessment_jobs where id = p_job;
  if j.id is null or j.status <> 'processing' or j.lease_token is distinct from p_token then raise exception 'stale lease'; end if;
  select * into s from public.submissions where id = j.submission_id;
  select a2.* into a from public.homework h join public.assignments a2 on a2.id = h.assignment_id where h.id = s.homework_id;
  for q in select * from app.assessment_questions(s.id) order by ord loop
    if q.type = 'open' then
      v_items := v_items || jsonb_build_object('id', q.id, 'type', 'open', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt, 'answer', left(q.answer, 20000));
    else
      v_items := v_items || jsonb_build_object('id', q.id, 'type', 'speak', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt,
                                               'audio_path', case when q.audio_ok then q.answer end);
    end if;
  end loop;
  return jsonb_build_object('center_id', s.center_id, 'submission_id', s.id, 'level', a.level, 'skill', a.skill,
                            'passage', left(a.content->>'passage', 6000), 'answers_hash', j.input_hash, 'engine_version', j.engine_version, 'items', v_items,
                            'done', coalesce((select jsonb_agg(i.question_id) from public.assessment_job_items i where i.job_id = j.id), '[]'::jsonb));
end $function$
;

CREATE OR REPLACE FUNCTION public.assessment_complete(p_job uuid, p_token uuid, p_result jsonb, p_usage jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.assessment_jobs; s public.submissions; v_assignment uuid; q record; r public.assessment_job_items;
        v_items jsonb := '{}'; v_percent jsonb := '{}'; v_flags text[] := '{}'; v_score jsonb; v_req bigint[];
        v_id uuid; v_version int; v_bands numeric[] := '{}'; v_band numeric; v_answered int := 0; v_released boolean := false;
        v_missing int := 0; v_skipped int := 0; v_final numeric; v_fb text[] := '{}'; v_feedback text; v_short text; v_model text;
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
  v_model := coalesce(left(p_result->>'model', 100),
                      (select r2.model from public.ai_requests r2 where r2.id = any(v_req) and r2.model <> '' order by r2.id limit 1));
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = s.id;
  insert into public.submission_assessments (center_id, submission_id, version, source, job_id, answers_hash, items, feedback, band,
         objective_earned, objective_total, subjective_earned, subjective_total, objective_weight, final_score, flags,
         model, prompt_version, ai_request_ids)
  values (s.center_id, s.id, v_version, 'ai', j.id, j.input_hash, v_items, left(v_feedback, 2000), v_band,
         (v_score->>'objective_earned')::int, (v_score->>'objective_total')::int,
         case when v_skipped = 0 then (v_score->>'subjective_earned')::numeric end,
         (v_score->>'subjective_total')::int, (v_score->>'objective_weight')::smallint, v_final, v_flags,
         v_model, coalesce(left(p_result->>'prompt_version', 40), j.engine_version), v_req)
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
end $function$
;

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
  if p_score is not null and (p_score < 0 or p_score > 100) then raise exception 'Enter a score from 0 to 100.'; end if;
  if length(p_feedback) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  if p_band is not null and (p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2)) then
    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  v_band := coalesce(p_band, a.band);
  v_score := coalesce(round(p_score, 2), a.final_score);
  if v_score is null then raise exception 'Enter a score from 0 to 100.'; end if;
  v_feedback := app.plain_note(coalesce(p_feedback, a.feedback));
  v_cur := app.current_release(p_submission);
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
         objective_earned, objective_total, subjective_earned, subjective_total, objective_weight, final_score, created_by)
  values (s.center_id, s.id, v_version, 'mentor', a.id, a.answers_hash, a.items, v_feedback, v_band,
          a.objective_earned, a.objective_total, a.subjective_earned, a.subjective_total, a.objective_weight, v_score, v_me)
  returning id into v_new;
  return app.release_internal(s.id, v_new,
    case when v_score = a.final_score and v_band is not distinct from a.band then 'approved' else 'override' end::public.assessment_release_kind,
    v_score, v_band, v_feedback, v_me);
end $function$
;

CREATE OR REPLACE FUNCTION public.review_submission(p_submission uuid, p_score numeric, p_feedback text)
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
  v_me := app.my_staff_membership(v_h.center_id);
  select * into a from public.submission_assessments where submission_id = p_submission and source = 'ai' order by version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = p_submission;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, feedback, final_score, created_by)
  values (v_s.center_id, p_submission, v_version, 'mentor', a.id, md5(v_s.answers::text), left(nullif(btrim(p_feedback), ''), 2000), round(p_score, 2), v_me)
  returning id into v_new;
  perform app.release_internal(p_submission, v_new, case when a.id is null then 'manual' when round(p_score, 2) = a.final_score then 'approved' else 'override' end::public.assessment_release_kind,
                               p_score, null, p_feedback, v_me);
end $function$
;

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
        'by_teacher', v_r.kind <> 'auto',
        'items', (select coalesce(jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
                    'type', e.value->'type', 'band', e.value->'band', 'criteria', e.value->'criteria',
                    'corrections', e.value->'corrections', 'feedback', e.value->'feedback', 'transcript', e.value->'transcript'))), '{}'::jsonb)
                  from jsonb_each(coalesce(v_a.items, '{}'::jsonb)) e))));
    end if;
  end if;

  return jsonb_build_object(
    'status', v_s.status, 'score', v_s.score, 'feedback', v_s.feedback, 'answers', v_s.answers,
    'key', v_k, 'marks', app.mark_map(v_q, v_k, v_s.answers))
    || case when v_t is not null then jsonb_build_object('transcript', v_t) else '{}'::jsonb end
    || v_extra;
end $function$
;

drop function app.check_exam(text, jsonb, public.skill), app.task_data_text(jsonb), app.check_task_data(jsonb, int);

revoke execute on function app.ai_reservation(text, text, int, int, numeric, boolean) from public, anon, authenticated;
revoke execute on function public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text) to authenticated;
revoke execute on function public.review_submission(uuid, numeric, text) from public, anon;
grant execute on function public.review_submission(uuid, numeric, text) to authenticated;
revoke execute on function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean) from public, anon, authenticated;
grant execute on function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean) to service_role;

alter table public.submission_assessments drop column exam;
alter table public.submissions drop column deadline_at;
alter table public.homework drop column exam, drop column exam_title;
