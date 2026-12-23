-- Rollback of 0082_ai_cost_blockers. Restores the schema exactly as it was
-- after 0081 (checked by supabase/tests/26_ai_cost_blockers.sh). Revert the
-- app first: the newer app registers marking calls with assessment_call_start.
--
-- AFTER THIS Jamy's own AI has no money cap again, and a crash can be billed
-- up to three times.
--
-- DATA LOSS: Jamy's own budget, the cost alerts, OpenRouter's last figure,
-- and which question each marking call was for. Costs stay.

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('ai-cost-alerts');
  end if;
end $$;
drop trigger wake_held_jobs on public.center_ai_limits;
drop trigger wake_held_jobs on public.ai_plans;
drop trigger wake_held_jobs on public.ai_limit_defaults;
drop trigger wake_held_jobs on public.ai_model_prices;
drop function app.wake_held_jobs_tg(), app.wake_held_jobs(uuid);
drop function public.platform_ai_costs(), public.set_platform_ai_budget(numeric), public.record_ai_bill(text, numeric, numeric);
drop function app.ai_alert_tick(), app.ai_cost_watch(), app.ai_reported_month(timestamptz);
drop table public.ai_alerts, public.ai_provider_bills;
drop function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean);
drop function public.claim_admin_ai_request(text, text, int, int, boolean);
drop function app.ai_platform_spend(), app.ai_platform_month();
drop function app.ai_reservation(text, text, int, int, numeric, boolean);

-- the 0081 definitions

CREATE OR REPLACE FUNCTION app.ai_reservation(p_kind text, p_model text, p_max_input integer, p_max_output integer, p_item_usd numeric)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(app.ai_cost(p_model, x.i, x.o, 0, 0, now()),
                  p_item_usd * greatest(1, ceil(x.i / 7500.0), ceil(x.o / 4500.0)))
  from (select coalesce(case when p_max_input > 0 then p_max_input end, case p_kind when 'extract' then 24000 when 'audio' then 24000 else 6000 end) as i,
               coalesce(case when p_max_output >= 0 then p_max_output end, case p_kind when 'extract' then 14000 when 'audio' then 0 else 9000 end) as o) x;
$function$

;

CREATE OR REPLACE FUNCTION app.ai_spend(p_center uuid, OUT spent numeric, OUT held numeric)
 RETURNS record
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(sum(case when r.cost_usd is not null then r.cost_usd
                           when r.finished_at is not null or r.created_at < now() - interval '15 minutes' then r.reserved_usd end), 0),
         coalesce(sum(r.reserved_usd) filter (where r.cost_usd is null and r.finished_at is null
                                                and r.created_at >= now() - interval '15 minutes'), 0)
         + (select coalesce(sum(j.reserved_usd), 0) from public.assessment_jobs j
            where j.center_id = p_center and j.status = 'processing' and j.lease_until > now())
  from public.ai_requests r where r.center_id = p_center and r.created_at >= app.ai_month_start(p_center);
$function$

;

CREATE OR REPLACE FUNCTION app.settle_lost_call(p_job uuid, p_usage jsonb)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from public.ai_requests where jsonb_typeof(p_usage) = 'array' and p_usage <> '[]' and id =
    (select r.id from public.ai_requests r where r.job_id = p_job and r.cost_status = 'unknown' and r.model is null order by r.id limit 1)
$function$

;

CREATE OR REPLACE FUNCTION app.assessment_usage(p_job assessment_jobs, p_usage jsonb)
 RETURNS bigint[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u jsonb; v_id bigint; v_ids bigint[] := '{}';
begin
  if p_usage is null or jsonb_typeof(p_usage) <> 'array' then return v_ids; end if;
  for u in select * from jsonb_array_elements(p_usage) limit 6 loop
    insert into public.ai_requests (center_id, user_id, kind, job_id, reserved_usd)
    values (p_job.center_id, null, 'assessment', p_job.id,
            coalesce(nullif(p_job.reserved_item_usd, 0), (select reserve_usd_per_item from public.ai_limit_defaults where id))) returning id into v_id;
    perform app.record_ai_usage(v_id, u->>'model',
      case when u->>'prompt' ~ '^\d{1,8}$' then (u->>'prompt')::int end,
      case when u->>'completion' ~ '^\d{1,8}$' then (u->>'completion')::int end,
      case when u->>'reasoning' ~ '^\d{1,8}$' then (u->>'reasoning')::int end,
      case when u->>'audio' ~ '^\d{1,8}$' then (u->>'audio')::int end,
      case when u->>'cost' ~ '^\d{1,4}(\.\d{1,9})?$' then (u->>'cost')::numeric end,
      coalesce((u->>'ok')::boolean, false), coalesce(u->>'unknown' = 'true', false));
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end $function$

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
    if j.reserved_usd > 0 then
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
  v_write_usd := app.ai_cost(p_model, 4000, 3000, 1024, 0, now());
  v_speak_usd := app.ai_cost(p_model, 7500, 4500, 1024, 6000, now());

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
           hold_reason = null, first_claimed_at = coalesce(first_claimed_at, now()), started_at = now(),
           reserved_usd = v_reserve, reserved_item_usd = case when v_batch > 0 then round(v_reserve / v_batch, 6) else 0 end
     where id = j.id
    returning id, lease_token, attempts into job, token, attempt;
    items := v_batch;
    v_n := v_n + 1;
    return next;
  end loop;
end $function$

;

CREATE OR REPLACE FUNCTION public.claim_ai_request(p_center uuid, p_kind text, p_model text DEFAULT NULL::text, p_max_input integer DEFAULT NULL::integer, p_max_output integer DEFAULT NULL::integer, p_cost_reported boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id bigint; lim record; v_why text; v_reserve numeric; s record;
begin
  if not (app.is_staff(p_center) or app.has_role(p_center, '{mentor}')) then perform app.forbid(); end if;
  if p_kind in ('assessment', 'feedback', 'speaking') then perform app.forbid(); end if;   -- the assessment queue only
  if p_kind is null or p_kind not in ('generate', 'extract', 'audio', 'test') then raise exception 'unknown AI request'; end if;

  -- one claim at a time per person and per centre: counts and money are
  -- exact however many requests arrive together. The centre's lock is the
  -- one assessment_claim takes.
  perform pg_advisory_xact_lock(hashtextextended('ai-user:' || app.current_uid()::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('assessment-limits:' || p_center::text, 0));

  select * into lim from app.ai_limits(p_center);
  v_why := app.ai_blocked(p_center, p_kind);
  if v_why is not null then
    raise exception '%', case v_why
      when 'no_plan' then 'Your centre has no AI plan yet. Ask Jamy to add one.'
      when 'plan_expired' then 'Your centre''s AI plan has ended. Ask Jamy to renew it.'
      else 'This AI feature is not in your centre''s plan. Ask Jamy to add it.' end using hint = 'ai_plan';
  end if;

  if (select count(*) from public.ai_requests where user_id = app.current_uid() and kind <> 'assessment'
      and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'AI limit reached: 20 requests per hour. Try again a little later.' using hint = 'ai_plan';
  end if;
  if (select count(*) from public.ai_requests where center_id = p_center and kind <> 'assessment'
      and created_at > now() - interval '1 day') >= 200 then
    raise exception 'AI limit reached for your centre today (200 requests).' using hint = 'ai_plan';
  end if;

  v_reserve := round(app.ai_reservation(p_kind, p_model, p_max_input, p_max_output, lim.reserve_usd_per_item), 6);
  if lim.budget_usd is not null then
    -- as in assessment_claim: never spend an amount nobody will report
    -- (p_model null: an older app; its reservation stays counted)
    if p_model is not null and not coalesce(p_cost_reported, false) and (app.ai_price(p_model, now())).model is null then
      raise exception 'The price of this AI service is not set yet, so it cannot be used. Ask Jamy.' using hint = 'ai_plan';
    end if;
    select * into s from app.ai_spend(p_center);
    if s.spent + v_reserve > lim.budget_usd then
      raise exception 'Your centre''s AI budget for this month is used up.' using hint = 'ai_plan';
    elsif s.spent + s.held + v_reserve > lim.budget_usd then
      raise exception 'Other AI work is using the rest of this month''s AI budget. Try again in a few minutes.' using hint = 'ai_plan';
    end if;
  end if;

  insert into public.ai_requests (center_id, user_id, kind, reserved_usd)
  values (p_center, app.current_uid(), p_kind, v_reserve) returning id into v_id;
  return v_id;
end $function$

;

CREATE OR REPLACE FUNCTION public.claim_admin_ai_request(p_kind text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id bigint;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_kind not in ('test', 'audio') then raise exception 'unsupported kind'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-user:' || app.current_uid()::text, 0));
  if (select count(*) from public.ai_requests where user_id = app.current_uid() and center_id is null
      and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'AI limit reached: 120 requests per hour. Try again a little later.';
  end if;
  insert into public.ai_requests (center_id, user_id, kind) values (null, app.current_uid(), p_kind) returning id into v_id;
  return v_id;
end $function$

;

revoke execute on function app.ai_reservation(text, text, int, int, numeric) from public, anon, authenticated;
revoke execute on function public.claim_admin_ai_request(text) from public, anon;
grant execute on function public.claim_admin_ai_request(text) to authenticated;

alter table public.ai_requests drop column question_id;
alter table public.assessment_jobs drop column calls_tracked;
alter table public.ai_limit_defaults drop column platform_budget_usd;
