-- Rollback of 0078_assessment_engine. Restores the schema exactly as it was
-- after 0077 (checked by supabase/tests/22_assessment_engine.sh).
--
-- DATA LOSS: assessment jobs, every assessment version and release record,
-- assignment weights, AI plans and limits, model prices and the speaking-audio purge
-- list are deleted, and the AI usage rows of automatic assessments
-- (kind 'assessment'). Submissions keep their scores, feedback and status.
-- Export those tables first if they are needed.

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('assessment-dispatch', 'assessment-retention');
  end if;
end $$;

-- functions first (some read the tables)
drop function if exists public.assessment_claim(text, boolean, int, int);
drop function if exists public.assessment_renew(uuid, uuid, int);
drop function if exists public.assessment_input(uuid, uuid);
drop function if exists public.assessment_complete(uuid, uuid, jsonb, jsonb);
drop function if exists public.assessment_fail(uuid, uuid, text, boolean, jsonb);
drop function if exists public.assessment_item_save(uuid, uuid, text, jsonb, text[], jsonb);
drop function if exists public.assessment_yield(uuid, uuid, jsonb);
drop function if exists public.set_ai_plan(text, text, int, int, numeric, boolean);
drop function if exists public.retry_assessment(uuid);
drop function if exists public.release_assessment(uuid, uuid, numeric, text, uuid, numeric);
drop function if exists public.set_assessment_settings(uuid, boolean, public.assessment_policy);
drop function if exists public.assessment_settings(uuid);
drop function if exists public.set_center_ai_limits(uuid, text, int, int, numeric, boolean, boolean);
drop function if exists public.set_ai_limit_defaults(text, numeric, smallint, int, int, numeric, numeric);
drop function if exists public.set_ai_model_price(text, date, numeric, numeric, numeric, numeric, text);
drop function if exists public.set_assignment_weight(uuid, smallint);
drop function if exists public.assessment_stats(uuid, date, date);
drop function if exists public.platform_ai_usage(date, date);
drop function if exists public.speaking_audio_due(int);
drop function if exists public.speaking_audio_purged(uuid, text[]);
drop function if exists public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean);
drop trigger if exists submissions_enqueue_assessment on public.submissions;
drop function if exists app.enqueue_assessment();
drop function if exists app.assessment_dispatch_tick(text);
drop function if exists app.assessment_retention_tick();
drop function if exists app.release_internal(uuid, uuid, public.assessment_release_kind, numeric, numeric, text, uuid);
drop function if exists app.current_release(uuid);
drop function if exists app.assessment_usage(public.assessment_jobs, jsonb);
drop function if exists app.clean_assessment_item(text, jsonb);
drop function if exists app.assessment_score(uuid, jsonb, jsonb);
drop function if exists app.subjective_marks(jsonb);
drop function if exists app.band_percent(numeric);
drop function if exists app.record_ai_usage(bigint, text, int, int, int, int, numeric, boolean);
drop function if exists app.ai_cost(text, int, int, int, int, timestamptz);
drop function if exists app.ai_price(text, timestamptz);
drop function if exists app.ai_limits(uuid);
drop function if exists app.assessment_questions(uuid);
drop function if exists app.assessment_flags();

-- mentor KPIs back to counting every review
do $$
declare v_def text; v_new text;
begin
  select pg_get_functiondef('public.mentor_kpis(uuid, date, date)'::regprocedure) into v_def;
  v_new := replace(v_def,
    'and (s.status = ''reviewed'' or (s.status = ''submitted'' and s.score is null))
          and s.reviewed_via is distinct from ''auto'') r',
    'and (s.status = ''reviewed'' or (s.status = ''submitted'' and s.score is null))) r');
  if v_new = v_def then raise exception 'rollback 0078: mentor_kpis did not change'; end if;
  execute v_new;
end $$;

set local app.cleanup = 'on';
drop table if exists public.speaking_audio_purges;
drop table if exists public.assessment_releases;
drop table if exists public.submission_assessments;
drop table if exists public.assessment_job_items;
drop table if exists public.assessment_jobs;
drop function if exists app.assessment_job_reservation();
drop table if exists public.assignment_weights;
drop table if exists public.center_ai_limits;
drop table if exists public.ai_limit_defaults;
drop table if exists public.ai_plans;
drop table if exists public.ai_model_prices;
drop function if exists app.assessment_history_guard();
drop function if exists app.can_review_submission(uuid);

-- AI usage: back to the 0060 shape
delete from public.ai_requests where kind = 'assessment' or user_id is null and center_id is not null;
alter table public.ai_requests alter column user_id set not null;
drop index if exists public.ai_requests_center_kind_idx;
alter table public.ai_requests drop constraint ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check
  check (kind in ('generate', 'extract', 'audio', 'test', 'feedback', 'speaking'));
alter table public.ai_requests drop column reasoning_tokens, drop column audio_tokens, drop column cost_status,
                               drop column job_id, drop column finished_at;
grant execute on function public.finish_ai_request(bigint, text, int, int, numeric, boolean) to authenticated;

alter table public.submissions drop constraint submissions_id_center_key, drop column reviewed_via;
alter table public.centers drop column assessment_enabled, drop column assessment_policy;
drop type public.assessment_release_kind;
drop type public.assessment_policy;
drop type public.assessment_job_status;

-- the three functions 0078 replaced, exactly as they were
CREATE OR REPLACE FUNCTION public.review_submission(p_submission uuid, p_score numeric, p_feedback text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_s public.submissions; v_h public.homework;
begin
  select * into v_s from public.submissions where id = p_submission for update;
  select * into v_h from public.homework where id = v_s.homework_id;
  if v_s.id is null or not (app.is_staff(v_h.center_id) or app.is_mentor_of_group(v_h.group_id)) then
    perform app.forbid();
  end if;
  if v_s.status not in ('submitted','reviewed') then raise exception 'nothing to review yet'; end if;
  update public.submissions
     set status = 'reviewed', score = p_score, feedback = p_feedback,
         reviewed_by = app.my_staff_membership(v_h.center_id), reviewed_at = now()
   where id = p_submission;
  perform app.add_activity(v_h.center_id, v_s.student_id, 'homework', 'Homework reviewed',
                           'Score ' || p_score, app.my_staff_membership(v_h.center_id), v_h.id);
end $function$;
CREATE OR REPLACE FUNCTION public.my_homework_result(p_homework uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_h public.homework; v_s public.submissions; v_q jsonb; v_k jsonb; v_t text;
begin
  select * into v_h from public.homework where id = p_homework;
  if v_h.id is null then perform app.forbid(); end if;
  select sub.* into v_s from public.submissions sub
  join public.students st on st.id = sub.student_id
  join public.memberships m on m.id = st.membership_id
  where sub.homework_id = p_homework and m.user_id = app.current_uid() and m.status = 'active';
  if v_s.id is null or v_s.status not in ('submitted','reviewed') then return null; end if;

  select a.content->'questions', coalesce(k.answers, '{}'::jsonb), k.transcript into v_q, v_k, v_t
  from public.assignments a
  left join public.assignment_keys k on k.assignment_id = a.id
  where a.id = v_h.assignment_id;

  return jsonb_build_object(
    'status', v_s.status, 'score', v_s.score, 'feedback', v_s.feedback, 'answers', v_s.answers,
    'key', v_k, 'marks', app.mark_map(v_q, v_k, v_s.answers))
    || case when v_t is not null then jsonb_build_object('transcript', v_t) else '{}'::jsonb end;
end $function$;
CREATE OR REPLACE FUNCTION public.claim_ai_request(p_center uuid, p_kind text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id bigint;
begin
  if not (app.is_staff(p_center) or app.has_role(p_center, '{mentor}')) then perform app.forbid(); end if;
  if (select count(*) from public.ai_requests where user_id = app.current_uid() and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'AI limit reached: 20 requests per hour. Try again a little later.';
  end if;
  if (select count(*) from public.ai_requests where center_id = p_center and created_at > now() - interval '1 day') >= 200 then
    raise exception 'AI limit reached for your centre today (200 requests).';
  end if;
  insert into public.ai_requests (center_id, user_id, kind) values (p_center, app.current_uid(), p_kind) returning id into v_id;
  return v_id;
end $function$;
