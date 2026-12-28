-- Way back from 0103_visual_and_beta.
-- Stops while a beta release is in use or marked anything, or while its privacy
-- records or accepted checks exist: those say who allowed what, and are not thrown away.
-- Switch the beta off and copy those records first (docs/ASSESSMENT-ENGINE.md, "Beta").
do $$
begin
  if exists (select 1 from public.assessment_engines where stage = 'beta' and is_current)
     or exists (select 1 from public.assessment_jobs j join public.assessment_engines e on e.version = j.engine_version where e.stage = 'beta') then
    raise exception '0103 rollback: a beta release of the AI is in use or has marked work';
  end if;
  if exists (select 1 from public.ai_beta_centers) or exists (select 1 from public.ai_quality_checks where accepted_at is not null) then
    raise exception '0103 rollback: there are privacy records or accepted quality checks of the beta';
  end if;
  if exists (select 1 from public.submission_assessments where flags && array['visual_missing', 'visual_unreadable'])
     or exists (select 1 from public.assessment_job_items where flags && array['visual_missing', 'visual_unreadable']) then
    raise exception '0103 rollback: there are answers the AI did not mark because of their picture';
  end if;
end $$;
drop trigger assessment_releases_no_auto_beta on public.assessment_releases;
set local check_function_bodies = off;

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
        'by_teacher', v_r.kind <> 'auto', 'exam', v_a.exam, 'by_hand', case when v_a.source = 'mentor' and v_a.based_on is null then true end,
        'items', app.shown_items(v_h.assignment_id, v_a.items))));
    end if;
  end if;

  return jsonb_build_object(
    'status', v_s.status, 'score', v_s.score, 'feedback', v_s.feedback, 'answers', v_s.answers,
    'key', v_k, 'marks', app.mark_map(v_q, v_k, v_s.answers))
    || case when v_h.exam in ('reading', 'listening') then jsonb_build_object('test', app.test_result(v_s.id)) else '{}'::jsonb end
    || case when v_t is not null then jsonb_build_object('transcript', v_t) else '{}'::jsonb end
    || v_extra;
end $function$;

CREATE OR REPLACE FUNCTION app.enqueue_assessment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_assignment uuid; v_max smallint;
begin
  if new.status <> 'submitted' or old.status = 'submitted' or new.score is not null then return null; end if;
  select h.assignment_id into v_assignment from public.homework h where h.id = new.homework_id;
  if not app.needs_review(v_assignment) then return null; end if;
  if not app.speaking_ai_on() and app.has_spoken_answer(new.id) then return null; end if;
  if not coalesce((select assessment_enabled from public.centers where id = new.center_id), false) then return null; end if;
  select l.max_attempts into v_max from app.ai_limits(new.center_id) l;
  insert into public.assessment_jobs (center_id, submission_id, input_hash, max_attempts)
  values (new.center_id, new.id, md5(new.answers::text), coalesce(v_max, 3))
  on conflict (submission_id) where status in ('pending', 'processing') do nothing;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION app.assessment_retention_tick()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_days int; n int;
begin
  select text_retention_days into v_days from public.ai_limit_defaults where id;
  if v_days is null then return 0; end if;
  perform set_config('app.retention', 'on', true);
  update public.submission_assessments a
     set items = (select coalesce(jsonb_object_agg(e.key, jsonb_build_object(
                    'type', e.value->'type', 'band', e.value->'band', 'percent', e.value->'percent',
                    'criteria', (select coalesce(jsonb_agg(jsonb_build_object('name', c->'name', 'band', c->'band')), '[]'::jsonb)
                                 from jsonb_array_elements(coalesce(e.value->'criteria', '[]'::jsonb)) c))), '{}'::jsonb)
                  from jsonb_each(a.items) e),
         feedback = case when a.source = 'ai' then null else a.feedback end,
         redacted_at = now()
   where a.redacted_at is null and a.created_at < now() - make_interval(days => v_days)
     and a.id in (select id from public.submission_assessments where redacted_at is null
                  and created_at < now() - make_interval(days => v_days) limit 5000);
  get diagnostics n = row_count;
  perform set_config('app.retention', 'off', true);
  -- results of jobs that never completed (failed, cancelled) hold AI text too
  delete from public.assessment_job_items i using public.assessment_jobs j
   where j.id = i.job_id and j.status in ('failed', 'cancelled') and j.finished_at < now() - interval '30 days';
  return n;
end $function$;

CREATE OR REPLACE FUNCTION app.assessment_flags()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select array['too_short', 'off_topic', 'not_english', 'suspected_injection', 'unverified_quotes',
               'inconsistent', 'outlier', 'unassessable', 'no_audio', 'audio_too_long'];
$function$;

CREATE OR REPLACE FUNCTION public.assessment_item_save(p_job uuid, p_token uuid, p_question text, p_item jsonb, p_flags text[] DEFAULT '{}'::text[], p_usage jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.assessment_jobs; q record; v_clean jsonb; v_req bigint[]; v_flags text[] := '{}'; f text; v_saved boolean;
begin
  select * into j from public.assessment_jobs where id = p_job for update;
  if j.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_job'); end if;
  v_req := app.assessment_usage(j, p_usage);
  if j.status <> 'processing' or j.lease_token is distinct from p_token then
    perform app.settle_lost_call(j.id, p_usage);
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  select * into q from app.assessment_questions(j.submission_id) x where x.id = p_question;
  if q.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_question'); end if;
  foreach f in array coalesce(p_flags, '{}') loop
    if f = any(app.assessment_flags()) and not f = any(v_flags) then v_flags := v_flags || f; end if;
  end loop;
  if p_item is null then
    if not (v_flags && array['no_audio', 'audio_too_long', 'unassessable']) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_output');
    end if;
  else
    if (select e.scale from public.assessment_engines e where e.version = j.engine_version) = 'level' then
      if coalesce(p_item->>'feedback', '') <> '' then
        v_clean := app.level_item(q.type, (select a.level::text from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id where s.id = j.submission_id), p_item);
      end if;
    else
      v_clean := app.clean_assessment_item(q.type, p_item);
    end if;
    if v_clean is null then return jsonb_build_object('ok', false, 'reason', 'invalid_output'); end if;
  end if;
  insert into public.assessment_job_items (job_id, center_id, question_id, attempt, item, flags, ai_request_ids)
  values (j.id, j.center_id, q.id, j.attempts, v_clean, v_flags, v_req)
  on conflict (job_id, question_id) do nothing;
  v_saved := found;
  if v_saved then
    update public.assessment_jobs set reserved_usd = greatest(reserved_usd - reserved_item_usd, 0) where id = j.id;
  end if;
  return jsonb_build_object('ok', true, 'saved', v_saved);
end $function$;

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
  if cardinality(v_bands) > 0 then v_band := app.items_band(v_assignment, v_items, false); end if;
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

CREATE OR REPLACE FUNCTION public.assessment_call_start(p_job uuid, p_token uuid, p_question text, p_model text, p_max_input integer, p_max_output integer, p_cost_reported boolean DEFAULT false, p_max_audio integer DEFAULT 0)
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
  if not app.speaking_ai_on() and app.has_spoken_answer(j.submission_id) then
    update public.assessment_jobs set status = 'cancelled', last_error = 'speaking_off', finished_at = now(), lease_token = null, lease_until = null where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if (select count(*) from public.ai_requests r where r.job_id = j.id and r.question_id = p_question
        and r.cost_status = 'unknown' and coalesce(r.prompt_tokens, 0) = 0) >= 2 then
    return jsonb_build_object('ok', false, 'reason', 'calls_lost');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assessment-limits:' || j.center_id::text, 0));
  select * into lim from app.ai_limits(j.center_id);
  v_need := round(app.ai_reservation('assessment', p_model, p_max_input, p_max_output, lim.reserve_usd_per_item, p_cost_reported, p_max_audio), 6);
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
  if not app.ai_total_room(v_need) then
    update public.assessment_jobs
       set status = 'pending', attempts = greatest(attempts - 1, 0), lease_token = null, lease_until = null,
           hold_reason = 'ai_total', run_after = now() + interval '1 hour'
     where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'held');
  end if;
  update public.assessment_jobs set calls_tracked = true where id = j.id and not calls_tracked;
  insert into public.ai_requests (center_id, user_id, kind, job_id, question_id, reserved_usd)
  values (j.center_id, null, 'assessment', j.id, p_question, v_need) returning id into v_id;
  return jsonb_build_object('ok', true, 'call', v_id);
end $function$;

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
      v_items := v_items || jsonb_build_object('id', q.id, 'type', 'open', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt, 'answer', left(q.answer, 20000),
        'material', (select nullif(concat_ws(E'\n', app.task_data_text(x->'data'), 'Picture, described by the teacher: ' || nullif(btrim(x->'image'->>'alt'), '')), '') from jsonb_array_elements(a.content->'questions') x where x->>'id' = q.id limit 1));
    else
      v_items := v_items || jsonb_build_object('id', q.id, 'type', 'speak', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt,
                                               'audio_path', case when q.audio_ok then q.answer end);
    end if;
  end loop;
  return jsonb_build_object('center_id', s.center_id, 'submission_id', s.id, 'level', a.level, 'skill', a.skill,
                            'passage', left(a.content->>'passage', 6000), 'answers_hash', j.input_hash, 'engine_version', j.engine_version, 'exam', a.content->>'exam', 'items', v_items,
                            'done', coalesce((select jsonb_agg(i.question_id) from public.assessment_job_items i where i.job_id = j.id), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.retry_assessment(p_submission uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions; v_assignment uuid; v_id uuid; v_max smallint;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_mark_submission(p_submission) then perform app.forbid(); end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'nothing to assess yet'; end if;
  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;
  if not app.needs_review(v_assignment) then raise exception 'This homework has no written or spoken answers.'; end if;
  if not app.speaking_ai_on() and app.has_spoken_answer(s.id) then
    raise exception 'AI does not mark speaking yet. Listen to the recordings and mark this work yourself.';
  end if;
  if not (select assessment_enabled from public.centers where id = s.center_id) then
    raise exception 'Automatic assessment is off for this centre.';
  end if;
  select id into v_id from public.assessment_jobs where submission_id = s.id and status in ('pending', 'processing');
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.assessment_jobs where submission_id = s.id and requested_by is not null) >= 5 then
    raise exception 'AI assessment was asked for 5 times for this work. Mark it yourself.';
  end if;
  select l.max_attempts into v_max from app.ai_limits(s.center_id) l;
  insert into public.assessment_jobs (center_id, submission_id, input_hash, max_attempts, requested_by)
  values (s.center_id, s.id, md5(s.answers::text), coalesce(v_max, 3), app.my_staff_membership(s.center_id))
  returning id into v_id;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.review_submission(p_submission uuid, p_score numeric, p_feedback text, p_band numeric DEFAULT NULL::numeric, p_items jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_s public.submissions; v_h public.homework; a public.submission_assessments; v_me uuid; v_new uuid; v_version int; v_items jsonb; v_band numeric := p_band;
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
    raise exception '%', case when app.speaking_is_whole((select w.content from public.assignments w join public.homework y on y.assignment_id = w.id join public.submissions z on z.homework_id = y.id where z.id = p_submission))
      then 'This is not an IELTS task, so it has no band. Give a score only.' else 'Speaking has a band only when all three parts are in the homework. Give a score only.' end;
  end if;
  v_items := app.hand_items(v_h.assignment_id, p_items);
  if v_band is null and v_items is not null and app.submission_has_band(p_submission) then v_band := app.items_band(v_h.assignment_id, v_items, true); end if;
  v_me := app.my_staff_membership(v_h.center_id);
  select * into a from public.submission_assessments where submission_id = p_submission and source = 'ai' and created_at > coalesce(v_s.returned_at, '-infinity') order by version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = p_submission;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, feedback, band, final_score, created_by, items, exam)
  values (v_s.center_id, p_submission, v_version, 'mentor', a.id, md5(v_s.answers::text), left(nullif(btrim(p_feedback), ''), 2000), v_band, round(p_score, 2), v_me, coalesce(v_items, '{}'), app.hand_estimate(v_h.assignment_id, v_items))
  returning id into v_new;
  perform app.release_internal(p_submission, v_new, case when a.id is null then 'manual' when round(p_score, 2) = a.final_score then 'approved' else 'override' end::public.assessment_release_kind,
                               p_score, v_band, p_feedback, v_me);
end $function$;

CREATE OR REPLACE FUNCTION app.assessment_job_pin()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'INSERT' then
    -- (with no current release the job simply waits; a hand-in never fails for it)
    -- General English goes to the level release once there is a current one; IELTS never does
    new.engine_version := (select e.version from public.assessment_engines e where e.is_current and (e.scale = 'band' or exists (
        select 1 from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
         where s.id = new.submission_id and a.course = 'general')) order by e.scale = 'level' desc limit 1);
  elsif new.engine_version is distinct from old.engine_version then
    raise exception 'an assessment job keeps the engine release it was created with';
  end if;
  return new;
end $function$;
drop function app.beta_allows(text,uuid,text[]);
drop function app.item_numbers(jsonb);
drop function app.ai_pairs();
drop function app.clean_visual(jsonb);
drop function app.engine_for(uuid);
drop function app.no_automatic_beta();
drop function app.quality_passes(ai_quality_checks);
drop function app.question_visual(jsonb,text);
drop function app.stop_beta_jobs();
drop function app.submission_scopes(uuid);
drop function app.visual_state(jsonb,text,boolean,boolean);
drop function accept_ai_quality_check(bigint,text);
drop function ai_calibration_export(text);
drop function homework_ai(uuid);
drop function platform_ai_agreement();
drop function platform_ai_beta();
drop function set_ai_beta(text,boolean,text);
drop function set_ai_beta_center(uuid,text[],date,text);
drop function record_ai_quality_check(jsonb);
alter table public.submission_assessments drop column by_criteria;
drop table public.ai_beta_centers;
drop table public.ai_quality_checks;
drop function app.beta_scopes();
-- the guard protects releases that marked work; these never did (checked above)
alter table public.assessment_engines disable trigger assessment_engines_guard;
delete from public.assessment_engines where stage = 'beta';
alter table public.assessment_engines enable trigger assessment_engines_guard;
alter table public.assessment_engines drop column stage, drop column sees_pictures;
