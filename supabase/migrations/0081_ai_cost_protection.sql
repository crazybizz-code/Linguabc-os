-- 0081: AI cost protection and exact scores (Step 2.1)
--
-- Until now an AI plan was needed for marking only. Making assignments
-- (generate, extract, audio, test) was limited by request counts, so a
-- centre without a plan could still spend. And a failed or timed-out call
-- was recorded as $0 even when the provider may have charged for it.
--
--  1. One entitlement for every paid AI call: a plan (or custom values) that
--     has not ended and includes the feature. Only Jamy platform admins
--     change it.
--  2. claim_ai_request checks the plan and reserves the request's highest
--     likely cost, under the same per-centre lock and monthly budget as
--     marking. Nothing is sent to a provider without a claim.
--  3. What a request really cost replaces its reservation. When nobody can
--     know (a timeout, a crash), the reservation stays counted.
--  4. A release is an 'override' only when the score or band changed.
--
-- AFTER THIS RUNS a centre without a plan has no AI drafting, and a plan
-- includes only 'assessment' until a platform admin adds the other features.
--
-- DEPLOY ORDER: this migration first, then the app. The older app keeps
-- working: its two-argument claim is checked against the plan and budget too.

-- Replaces one exact piece of a function's current definition, and fails if
-- it is not there exactly once (same technique as 0075, 0079 and 0080).
create function app.p4_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0081: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================
-- 1. Entitlement: features and an end date
-- =====================================================================
-- Features are the request kinds: 'assessment' (writing and speaking),
-- 'generate' (assignments), 'extract' (questions from a file), 'audio'
-- (recordings), 'test' (tests).
alter table public.ai_plans
  add column features text[] not null default '{assessment}'
  constraint ai_plans_features_check check (features <@ '{assessment,generate,extract,audio,test}'::text[]);
alter table public.center_ai_limits
  add column features text[]                     -- null: from the plan
  constraint center_ai_limits_features_check check (features <@ '{assessment,generate,extract,audio,test}'::text[]),
  add column valid_until timestamptz;            -- null: no end

-- blocked: why nothing may be spent (null: something may).
-- Custom values without a plan mean marking only, as before, unless
-- features says otherwise.
drop function app.ai_limits(uuid);
create function app.ai_limits(p_center uuid)
returns table (per_day int, per_month int, budget_usd numeric, auto_release_allowed boolean,
               max_attempts smallint, audio_days int, text_days int, plan_code text, plan_name text,
               configured boolean, reserve_usd_per_item numeric,
               features text[], valid_until timestamptz, blocked text)
language sql stable security definer set search_path = '' as $$
  select x.*, case when not x.configured then 'no_plan' when x.valid_until <= now() then 'plan_expired' end
  from (
    select coalesce(l.assessments_per_day, p.assessments_per_day),
           coalesce(l.assessments_per_month, p.assessments_per_month),
           case when coalesce(l.no_budget_cap, false) then null
                when l.monthly_budget_usd is not null then l.monthly_budget_usd
                else p.monthly_budget_usd end,
           coalesce(l.auto_release_allowed, false),
           d.max_attempts, d.audio_retention_days, d.text_retention_days, p.code, p.name,
           coalesce(l.assessments_per_day, p.assessments_per_day) is not null
             and coalesce(l.assessments_per_month, p.assessments_per_month) is not null
             and (coalesce(l.no_budget_cap, false) or l.monthly_budget_usd is not null or p.code is not null),
           d.reserve_usd_per_item,
           coalesce(l.features, p.features, '{assessment}'),
           l.valid_until
    from public.ai_limit_defaults d
    left join public.center_ai_limits l on l.center_id = p_center
    left join public.ai_plans p on p.code = coalesce(l.plan_code, d.default_plan_code)
    where d.id) x(per_day, per_month, budget_usd, auto_release_allowed, max_attempts, audio_days, text_days, plan_code,
                  plan_name, configured, reserve_usd_per_item, features, valid_until);
$$;

-- Why a centre may not use a feature: no_plan, plan_expired, not_in_plan; null when it may.
create function app.ai_blocked(p_center uuid, p_feature text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(l.blocked, case when not p_feature = any (l.features) then 'not_in_plan' end) from app.ai_limits(p_center) l;
$$;

-- For the pages that offer AI: {"generate": null, "audio": "not_in_plan", ...}. No money.
create function public.ai_access(p_center uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.is_staff(p_center) or app.has_role(p_center, '{mentor}')) then perform app.forbid(); end if;
  return (select jsonb_object_agg(f, app.ai_blocked(p_center, f)) from unnest('{assessment,generate,extract,audio,test}'::text[]) f);
end $$;

-- Platform admins: a plan with its features, and a centre's plan with its
-- features and end date. They add to set_ai_plan and set_center_ai_limits
-- (which keep the features and the end date as they are).
create function public.save_ai_plan(p_code text, p_name text, p_per_day int, p_per_month int,
                                    p_budget_usd numeric, p_no_budget_cap boolean, p_features text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  perform public.set_ai_plan(p_code, p_name, p_per_day, p_per_month, p_budget_usd, p_no_budget_cap);
  update public.ai_plans set features = coalesce(p_features, '{}') where code = p_code;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  select null, app.current_uid(), 'ai_plans', null, 'features', to_jsonb(p) from public.ai_plans p where p.code = p_code;
end $$;

create function public.save_center_ai_plan(p_center uuid, p_plan text, p_per_day int, p_per_month int,
                                           p_budget_usd numeric, p_no_budget_cap boolean, p_auto_release_allowed boolean,
                                           p_features text[], p_valid_until timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  perform public.set_center_ai_limits(p_center, p_plan, p_per_day, p_per_month, p_budget_usd, p_no_budget_cap, p_auto_release_allowed);
  update public.center_ai_limits set features = p_features, valid_until = p_valid_until where center_id = p_center;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  select p_center, app.current_uid(), 'center_ai_limits', p_center, 'ai_plan', to_jsonb(l) from public.center_ai_limits l where l.center_id = p_center;
end $$;

-- =====================================================================
-- 2. What is spent and what is held
-- =====================================================================
-- reserved_usd: the most this request was expected to cost. It counts
-- against the budget until the real cost is known.
alter table public.ai_requests
  add column reserved_usd numeric(12,6) not null default 0 check (reserved_usd >= 0);

create function app.ai_month_start(p_center uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select date_trunc('month', now() at time zone coalesce(c.timezone, 'Asia/Tashkent')) at time zone coalesce(c.timezone, 'Asia/Tashkent')
  from public.centers c where c.id = p_center;
$$;

-- This month, per centre. spent: known costs, and the reservation of every
-- request whose cost will never be known (finished without one, or no word
-- for 15 minutes; a request takes 5 at most). held: requests and marking
-- jobs running now.
create function app.ai_spend(p_center uuid, out spent numeric, out held numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when r.cost_usd is not null then r.cost_usd
                           when r.finished_at is not null or r.created_at < now() - interval '15 minutes' then r.reserved_usd end), 0),
         coalesce(sum(r.reserved_usd) filter (where r.cost_usd is null and r.finished_at is null
                                                and r.created_at >= now() - interval '15 minutes'), 0)
         + (select coalesce(sum(j.reserved_usd), 0) from public.assessment_jobs j
            where j.center_id = p_center and j.status = 'processing' and j.lease_until > now())
  from public.ai_requests r where r.center_id = p_center and r.created_at >= app.ai_month_start(p_center);
$$;

-- The most a drafting request can cost: its token limits at the model's
-- price, else the platform's per-question figure for every 7,500 tokens in
-- or 4,500 out (one spoken answer, the largest thing that figure stands
-- for). Without token limits (an older app), the largest request of its kind.
create function app.ai_reservation(p_kind text, p_model text, p_max_input int, p_max_output int, p_item_usd numeric)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(app.ai_cost(p_model, x.i, x.o, 0, 0, now()),
                  p_item_usd * greatest(1, ceil(x.i / 7500.0), ceil(x.o / 4500.0)))
  from (select coalesce(case when p_max_input > 0 then p_max_input end, case p_kind when 'extract' then 24000 when 'audio' then 24000 else 6000 end) as i,
               coalesce(case when p_max_output >= 0 then p_max_output end, case p_kind when 'extract' then 14000 when 'audio' then 0 else 9000 end) as o) x;
$$;

-- =====================================================================
-- 3. The claim: plan, feature, counts, money
-- =====================================================================
-- Every refusal the person can act on has the hint 'ai_plan'.
drop function public.claim_ai_request(uuid, text);
create function public.claim_ai_request(p_center uuid, p_kind text, p_model text default null, p_max_input int default null,
                                        p_max_output int default null, p_cost_reported boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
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
end $$;
revoke execute on function public.claim_ai_request(uuid, text, text, int, int, boolean) from public, anon;
grant execute on function public.claim_ai_request(uuid, text, text, int, int, boolean) to authenticated;

-- Jamy admins' own work has no centre and no plan; its hourly limit is now exact too.
do $p$ begin perform app.p4_patch('public.claim_admin_ai_request(text)',
  $o$  if p_kind not in ('test', 'audio') then raise exception 'unsupported kind'; end if;$o$,
  $n$  if p_kind not in ('test', 'audio') then raise exception 'unsupported kind'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-user:' || app.current_uid()::text, 0));$n$); end $p$;

-- A centre's recording by a voice worker needs the 'audio' feature. (No page
-- offers it today. 0029/0030 are not on every database.)
do $p$ begin
  if to_regprocedure('public.enqueue_audio_job(uuid, text, text, text, text, text, text, text, text, int)') is not null then
    perform app.p4_patch('public.enqueue_audio_job(uuid, text, text, text, text, text, text, text, text, int)',
      $o$ then raise exception 'forbidden'; end if;$o$,
      $n$ then raise exception 'forbidden'; end if;
  if p_center is not null and app.ai_blocked(p_center, 'audio') is not null then
    raise exception 'This AI feature is not in your centre''s plan. Ask Jamy to add it.' using hint = 'ai_plan';
  end if;$n$);
  end if;
end $p$;

-- =====================================================================
-- 4. The outcome: real cost, or the reservation when nobody can know
-- =====================================================================
-- p_charge_unknown: the provider may have charged, but gave no figure (a
-- timeout, a lost connection, an unreadable answer). Recorded as unknown,
-- never as zero.
do $p$
declare v_def text := pg_get_functiondef('app.record_ai_usage(bigint, text, int, int, int, int, numeric, boolean)'::regprocedure); v_new text;
begin
  v_new := replace(v_def, 'p_ok boolean)', 'p_ok boolean, p_charge_unknown boolean DEFAULT false)');
  if v_new = v_def then raise exception '0081: record_ai_usage has an unexpected signature'; end if;
  drop function public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean);
  drop function app.record_ai_usage(bigint, text, int, int, int, int, numeric, boolean);
  execute v_new;
  perform app.p4_patch('app.record_ai_usage(bigint, text, int, int, int, int, numeric, boolean, boolean)',
    $o$v_cost := p_provider_cost; v_status := 'provider';$o$,
    $n$v_cost := p_provider_cost; v_status := 'provider';
  elsif coalesce(p_charge_unknown, false) then
    v_status := 'unknown';$n$);
end $p$;
create function public.finish_ai_usage(p_id bigint, p_model text, p_prompt int, p_completion int, p_reasoning int,
                                       p_audio int, p_provider_cost numeric, p_ok boolean, p_charge_unknown boolean default false)
returns void language sql security definer set search_path = '' as $$
  select app.record_ai_usage(p_id, p_model, p_prompt, p_completion, p_reasoning, p_audio, p_provider_cost, p_ok, p_charge_unknown);
$$;
revoke execute on function public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean, boolean) from public, anon, authenticated;
grant execute on function public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean, boolean) to service_role;

-- Marking: each call keeps its share of the job's reservation, so a call of
-- unknown cost still counts.
do $p$ begin
  perform app.p4_patch('app.assessment_usage(public.assessment_jobs, jsonb)',
    $o$insert into public.ai_requests (center_id, user_id, kind, job_id)
    values (p_job.center_id, null, 'assessment', p_job.id) returning id into v_id;$o$,
    $n$insert into public.ai_requests (center_id, user_id, kind, job_id, reserved_usd)
    values (p_job.center_id, null, 'assessment', p_job.id,
            coalesce(nullif(p_job.reserved_item_usd, 0), (select reserve_usd_per_item from public.ai_limit_defaults where id))) returning id into v_id;$n$);
  perform app.p4_patch('app.assessment_usage(public.assessment_jobs, jsonb)',
    $o$coalesce((u->>'ok')::boolean, false));$o$,
    $n$coalesce((u->>'ok')::boolean, false), coalesce(u->>'unknown' = 'true', false));$n$);
end $p$;

-- The marking claim: plan end and feature, the shared budget, and a worker
-- that vanished in the middle of a call.
do $p$
declare f constant regprocedure := 'public.assessment_claim(text, boolean, int, int, text[])';
begin
  perform app.p4_patch(f, $o$    if not lim.configured then v_hold := 'no_plan'; v_until := now() + interval '1 hour'; end if;$o$,
    $n$    v_hold := app.ai_blocked(j.center_id, 'assessment');
    if v_hold is not null then v_until := now() + interval '1 hour'; end if;$n$);
  perform app.p4_patch(f,
    $o$      select coalesce(sum(r.cost_usd), 0) into v_spent from public.ai_requests r where r.center_id = j.center_id and r.created_at >= v_month;
      select coalesce(sum(x.reserved_usd), 0) into v_other from public.assessment_jobs x
       where x.center_id = j.center_id and x.status = 'processing' and x.lease_until > now() and x.id <> j.id;$o$,
    $n$      select x.spent, x.held into v_spent, v_other from app.ai_spend(j.center_id) x;   -- drafting included$n$);
  -- the call it was making may have been charged: keep one question's reservation counted
  perform app.p4_patch(f, $o$           for update skip locked loop
    if j.attempts >= j.max_attempts then$o$,
    $n$           for update skip locked loop
    if j.reserved_usd > 0 then
      insert into public.ai_requests (center_id, user_id, kind, job_id, reserved_usd, ok, cost_status, finished_at)
      values (j.center_id, null, 'assessment', j.id, least(j.reserved_usd, j.reserved_item_usd), false, 'unknown', now());
    end if;
    if j.attempts >= j.max_attempts then$n$);
end $p$;

-- That worker was only slow, and reports the call after all: its real cost has
-- just been recorded, so the row kept for it (no model) goes. Never both.
create function app.settle_lost_call(p_job uuid, p_usage jsonb) returns void
language sql security definer set search_path = '' as $$
  delete from public.ai_requests where jsonb_typeof(p_usage) = 'array' and p_usage <> '[]' and id =
    (select r.id from public.ai_requests r where r.job_id = p_job and r.cost_status = 'unknown' and r.model is null order by r.id limit 1)
$$;
revoke execute on function app.settle_lost_call(uuid, jsonb) from public, anon, authenticated;
do $p$
declare f regprocedure;
begin
  foreach f in array array['public.assessment_item_save(uuid, uuid, text, jsonb, text[], jsonb)'::regprocedure,
    'public.assessment_yield(uuid, uuid, jsonb)'::regprocedure,
    'public.assessment_complete(uuid, uuid, jsonb, jsonb)'::regprocedure,
    'public.assessment_fail(uuid, uuid, text, boolean, jsonb)'::regprocedure] loop
    perform app.p4_patch(f, $o$    return jsonb_build_object('ok', false, 'reason', 'stale');$o$,
      $n$    perform app.settle_lost_call(j.id, p_usage);
    return jsonb_build_object('ok', false, 'reason', 'stale');$n$);
  end loop;
end $p$;

-- The screens: reservations of drafting requests and of unknown costs show as reserved.
do $p$ begin
  perform app.p4_patch('public.assessment_settings(uuid)',
    $o$    'reserved_usd', (select coalesce(sum(reserved_usd), 0) from public.assessment_jobs
                     where center_id = p_center and status = 'processing' and lease_until > now()),$o$,
    $n$    'blocked', lim.blocked, 'features', to_jsonb(lim.features), 'valid_until', lim.valid_until,
    'reserved_usd', (select x.spent + x.held from app.ai_spend(p_center) x)
                    - (select coalesce(sum(cost_usd), 0) from public.ai_requests where center_id = p_center and created_at >= v_month),$n$);
  perform app.p4_patch('public.platform_ai_usage(date, date)',
    $o$           (select coalesce(sum(j.reserved_usd), 0) from public.assessment_jobs j
             where j.center_id = c.id and j.status = 'processing' and j.lease_until > now()) as reserved_usd,$o$,
    $n$           e.blocked, e.features as effective_features, l.features, l.valid_until,
           (select x.spent + x.held from app.ai_spend(c.id) x)
             - (select coalesce(sum(r.cost_usd), 0) from public.ai_requests r where r.center_id = c.id and r.created_at >= app.ai_month_start(c.id)) as reserved_usd,$n$);
end $p$;

-- Fish bills per million UTF-8 bytes, recorded in the input column; the
-- figure the app already used for its cache savings log. Without it every
-- recording's cost was 'unknown' and no budget could cover it.
insert into public.ai_model_prices (model, effective_from, input_usd_per_mtok, output_usd_per_mtok, source)
values ('fish/s2.1-pro', '2026-01-01', 15, 0, 'Fish Audio list price per million UTF-8 bytes (src/lib/ai/fish.ts); check at fish.audio')
on conflict do nothing;

-- =====================================================================
-- 5. Exact scores: an override is a changed score or band
-- =====================================================================
-- A form sends line breaks as CR LF; that is not an edit.
create function app.plain_note(p_text text) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim(replace(p_text, E'\r\n', E'\n'), E' \t\r\n'), '');
$$;

-- Unchanged score and band: 'approved', with the AI's exact figures. If only
-- the note was edited, a mentor version keeps it and the AI's own stays.
do $p$
declare f constant regprocedure := 'public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)';
begin
  perform app.p4_patch(f, $o$v_feedback := nullif(btrim(coalesce(p_feedback, a.feedback, '')), '');$o$,
                          $n$v_feedback := app.plain_note(coalesce(p_feedback, a.feedback));$n$);
  perform app.p4_patch(f, $o$v_cur.feedback is not distinct from v_feedback$o$, $n$app.plain_note(v_cur.feedback) is not distinct from v_feedback$n$);
  perform app.p4_patch(f, $o$v_feedback is not distinct from nullif(btrim(coalesce(a.feedback, '')), '')$o$,
                          $n$v_feedback is not distinct from app.plain_note(a.feedback)$n$);
  perform app.p4_patch(f, $o$return app.release_internal(s.id, v_new, 'override', v_score, v_band, v_feedback, v_me);$o$,
    $n$return app.release_internal(s.id, v_new,
    case when v_score = a.final_score and v_band is not distinct from a.band then 'approved' else 'override' end::public.assessment_release_kind,
    v_score, v_band, v_feedback, v_me);$n$);
  perform app.p4_patch('public.review_submission(uuid, numeric, text)',
    $o$case when a.id is null then 'manual' else 'override' end$o$,
    $n$case when a.id is null then 'manual' when round(p_score, 2) = a.final_score then 'approved' else 'override' end$n$);
end $p$;

-- =====================================================================
-- 6. Access
-- =====================================================================
revoke execute on function app.ai_limits(uuid), app.ai_blocked(uuid, text), app.ai_month_start(uuid), app.ai_spend(uuid),
  app.ai_reservation(text, text, int, int, numeric), app.plain_note(text),
  app.record_ai_usage(bigint, text, int, int, int, int, numeric, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.ai_access(uuid), public.save_ai_plan(text, text, int, int, numeric, boolean, text[]),
  public.save_center_ai_plan(uuid, text, int, int, numeric, boolean, boolean, text[], timestamptz) from public, anon;
grant execute on function public.ai_access(uuid), public.save_ai_plan(text, text, int, int, numeric, boolean, text[]),
  public.save_center_ai_plan(uuid, text, int, int, numeric, boolean, boolean, text[], timestamptz) to authenticated;

drop function app.p4_patch(regprocedure, text, text);
