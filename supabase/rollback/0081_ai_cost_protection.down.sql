-- Rollback of 0081_ai_cost_protection. Restores the schema exactly as it was
-- after 0080 (checked by supabase/tests/25_ai_cost_protection.sh). Revert the
-- app first: the Step 2.1 app's claims need 0081.
--
-- AFTER THIS a centre WITHOUT AN AI PLAN can spend on AI drafting again.
--
-- DATA LOSS: plan features and end dates (a plan that had ended is active
-- again), and the reservations of requests whose cost is unknown. Costs,
-- scores and releases stay. The Fish price row stays only if it was changed.

create function app.p4_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0081 rollback: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

drop function public.save_ai_plan(text, text, int, int, numeric, boolean, text[]);
drop function public.save_center_ai_plan(uuid, text, int, int, numeric, boolean, boolean, text[], timestamptz);
drop function public.ai_access(uuid);
do $p$
declare f regprocedure;
begin
  foreach f in array array['public.assessment_item_save(uuid, uuid, text, jsonb, text[], jsonb)'::regprocedure,
    'public.assessment_yield(uuid, uuid, jsonb)'::regprocedure,
    'public.assessment_complete(uuid, uuid, jsonb, jsonb)'::regprocedure,
    'public.assessment_fail(uuid, uuid, text, boolean, jsonb)'::regprocedure] loop
    perform app.p4_patch(f, $o$    perform app.settle_lost_call(j.id, p_usage);
    return jsonb_build_object('ok', false, 'reason', 'stale');$o$,
      $n$    return jsonb_build_object('ok', false, 'reason', 'stale');$n$);
  end loop;
end $p$;
drop function app.settle_lost_call(uuid, jsonb);

do $p$ begin
  perform app.p4_patch('public.review_submission(uuid, numeric, text)',
    $o$case when a.id is null then 'manual' when round(p_score, 2) = a.final_score then 'approved' else 'override' end$o$,
    $n$case when a.id is null then 'manual' else 'override' end$n$);
  perform app.p4_patch('public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)',
    $o$return app.release_internal(s.id, v_new,
    case when v_score = a.final_score and v_band is not distinct from a.band then 'approved' else 'override' end::public.assessment_release_kind,
    v_score, v_band, v_feedback, v_me);$o$,
    $n$return app.release_internal(s.id, v_new, 'override', v_score, v_band, v_feedback, v_me);$n$);
  perform app.p4_patch('public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)',
    $o$v_feedback is not distinct from app.plain_note(a.feedback)$o$,
    $n$v_feedback is not distinct from nullif(btrim(coalesce(a.feedback, '')), '')$n$);
  perform app.p4_patch('public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)',
    $o$app.plain_note(v_cur.feedback) is not distinct from v_feedback$o$,
    $n$v_cur.feedback is not distinct from v_feedback$n$);
  perform app.p4_patch('public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)',
    $o$v_feedback := app.plain_note(coalesce(p_feedback, a.feedback));$o$,
    $n$v_feedback := nullif(btrim(coalesce(p_feedback, a.feedback, '')), '');$n$);
  perform app.p4_patch('public.platform_ai_usage(date, date)',
    $o$           e.blocked, e.features as effective_features, l.features, l.valid_until,
           (select x.spent + x.held from app.ai_spend(c.id) x)
             - (select coalesce(sum(r.cost_usd), 0) from public.ai_requests r where r.center_id = c.id and r.created_at >= app.ai_month_start(c.id)) as reserved_usd,$o$,
    $n$           (select coalesce(sum(j.reserved_usd), 0) from public.assessment_jobs j
             where j.center_id = c.id and j.status = 'processing' and j.lease_until > now()) as reserved_usd,$n$);
  perform app.p4_patch('public.assessment_settings(uuid)',
    $o$    'blocked', lim.blocked, 'features', to_jsonb(lim.features), 'valid_until', lim.valid_until,
    'reserved_usd', (select x.spent + x.held from app.ai_spend(p_center) x)
                    - (select coalesce(sum(cost_usd), 0) from public.ai_requests where center_id = p_center and created_at >= v_month),$o$,
    $n$    'reserved_usd', (select coalesce(sum(reserved_usd), 0) from public.assessment_jobs
                     where center_id = p_center and status = 'processing' and lease_until > now()),$n$);
  perform app.p4_patch('public.assessment_claim(text, boolean, int, int, text[])',
    $o$           for update skip locked loop
    if j.reserved_usd > 0 then
      insert into public.ai_requests (center_id, user_id, kind, job_id, reserved_usd, ok, cost_status, finished_at)
      values (j.center_id, null, 'assessment', j.id, least(j.reserved_usd, j.reserved_item_usd), false, 'unknown', now());
    end if;
    if j.attempts >= j.max_attempts then$o$,
    $n$           for update skip locked loop
    if j.attempts >= j.max_attempts then$n$);
  perform app.p4_patch('public.assessment_claim(text, boolean, int, int, text[])',
    $o$      select x.spent, x.held into v_spent, v_other from app.ai_spend(j.center_id) x;   -- drafting included$o$,
    $n$      select coalesce(sum(r.cost_usd), 0) into v_spent from public.ai_requests r where r.center_id = j.center_id and r.created_at >= v_month;
      select coalesce(sum(x.reserved_usd), 0) into v_other from public.assessment_jobs x
       where x.center_id = j.center_id and x.status = 'processing' and x.lease_until > now() and x.id <> j.id;$n$);
  perform app.p4_patch('public.assessment_claim(text, boolean, int, int, text[])',
    $o$    v_hold := app.ai_blocked(j.center_id, 'assessment');
    if v_hold is not null then v_until := now() + interval '1 hour'; end if;$o$,
    $n$    if not lim.configured then v_hold := 'no_plan'; v_until := now() + interval '1 hour'; end if;$n$);
  perform app.p4_patch('app.assessment_usage(public.assessment_jobs, jsonb)',
    $o$coalesce((u->>'ok')::boolean, false), coalesce(u->>'unknown' = 'true', false));$o$,
    $n$coalesce((u->>'ok')::boolean, false));$n$);
  perform app.p4_patch('app.assessment_usage(public.assessment_jobs, jsonb)',
    $o$insert into public.ai_requests (center_id, user_id, kind, job_id, reserved_usd)
    values (p_job.center_id, null, 'assessment', p_job.id,
            coalesce(nullif(p_job.reserved_item_usd, 0), (select reserve_usd_per_item from public.ai_limit_defaults where id))) returning id into v_id;$o$,
    $n$insert into public.ai_requests (center_id, user_id, kind, job_id)
    values (p_job.center_id, null, 'assessment', p_job.id) returning id into v_id;$n$);
  if to_regprocedure('public.enqueue_audio_job(uuid, text, text, text, text, text, text, text, text, int)') is not null then
    perform app.p4_patch('public.enqueue_audio_job(uuid, text, text, text, text, text, text, text, text, int)',
    $o$ then raise exception 'forbidden'; end if;
  if p_center is not null and app.ai_blocked(p_center, 'audio') is not null then
    raise exception 'This AI feature is not in your centre''s plan. Ask Jamy to add it.' using hint = 'ai_plan';
  end if;$o$,
    $n$ then raise exception 'forbidden'; end if;$n$);
  end if;
  perform app.p4_patch('public.claim_admin_ai_request(text)',
    $o$  if p_kind not in ('test', 'audio') then raise exception 'unsupported kind'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-user:' || app.current_uid()::text, 0));$o$,
    $n$  if p_kind not in ('test', 'audio') then raise exception 'unsupported kind'; end if;$n$);
end $p$;

drop function public.claim_ai_request(uuid, text, text, int, int, boolean);
create function public.claim_ai_request(p_center uuid, p_kind text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (app.is_staff(p_center) or app.has_role(p_center, '{mentor}')) then perform app.forbid(); end if;
  if p_kind in ('assessment', 'feedback', 'speaking') then perform app.forbid(); end if;
  if (select count(*) from public.ai_requests where user_id = app.current_uid() and kind <> 'assessment'
      and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'AI limit reached: 20 requests per hour. Try again a little later.';
  end if;
  if (select count(*) from public.ai_requests where center_id = p_center and kind <> 'assessment'
      and created_at > now() - interval '1 day') >= 200 then
    raise exception 'AI limit reached for your centre today (200 requests).';
  end if;
  insert into public.ai_requests (center_id, user_id, kind) values (p_center, app.current_uid(), p_kind) returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.claim_ai_request(uuid, text) from public, anon;
grant execute on function public.claim_ai_request(uuid, text) to authenticated;

drop function public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean, boolean);
drop function app.record_ai_usage(bigint, text, int, int, int, int, numeric, boolean, boolean);
create function app.record_ai_usage(p_id bigint, p_model text, p_prompt int, p_completion int, p_reasoning int,
                                    p_audio int, p_provider_cost numeric, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cost numeric; v_status text; v_prompt int := least(greatest(coalesce(p_prompt, 0), 0), 10000000);
        v_completion int := least(greatest(coalesce(p_completion, 0), 0), 10000000);
begin
  if p_provider_cost is not null and p_provider_cost >= 0 then
    v_cost := p_provider_cost; v_status := 'provider';
  else
    v_cost := app.ai_cost(p_model, v_prompt, v_completion, p_reasoning, p_audio, now());
    v_status := case when v_cost is null then 'unknown' else 'computed' end;
  end if;
  update public.ai_requests
     set model = left(coalesce(p_model, ''), 100), prompt_tokens = v_prompt, completion_tokens = v_completion,
         reasoning_tokens = least(greatest(coalesce(p_reasoning, 0), 0), v_completion),
         audio_tokens = least(greatest(coalesce(p_audio, 0), 0), v_prompt),
         cost_usd = v_cost, cost_status = v_status, ok = coalesce(p_ok, false), finished_at = now()
   where id = p_id and finished_at is null and ok is null;
end $$;
revoke execute on function app.record_ai_usage(bigint, text, int, int, int, int, numeric, boolean) from public, anon, authenticated;
create function public.finish_ai_usage(p_id bigint, p_model text, p_prompt int, p_completion int, p_reasoning int,
                                       p_audio int, p_provider_cost numeric, p_ok boolean)
returns void language sql security definer set search_path = '' as $$
  select app.record_ai_usage(p_id, p_model, p_prompt, p_completion, p_reasoning, p_audio, p_provider_cost, p_ok);
$$;
revoke execute on function public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean) from public, anon, authenticated;
grant execute on function public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean) to service_role;

drop function app.ai_reservation(text, text, int, int, numeric), app.ai_spend(uuid), app.ai_month_start(uuid), app.ai_blocked(uuid, text), app.plain_note(text);
drop function app.ai_limits(uuid);
create function app.ai_limits(p_center uuid)
returns table (per_day int, per_month int, budget_usd numeric, auto_release_allowed boolean,
               max_attempts smallint, audio_days int, text_days int, plan_code text, plan_name text,
               configured boolean, reserve_usd_per_item numeric)
language sql stable security definer set search_path = '' as $$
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
         d.reserve_usd_per_item
  from public.ai_limit_defaults d
  left join public.center_ai_limits l on l.center_id = p_center
  left join public.ai_plans p on p.code = coalesce(l.plan_code, d.default_plan_code)
  where d.id;
$$;
revoke execute on function app.ai_limits(uuid) from public, anon, authenticated;

alter table public.ai_requests drop column reserved_usd;
alter table public.center_ai_limits drop column features, drop column valid_until;
alter table public.ai_plans drop column features;
delete from public.ai_model_prices where model = 'fish/s2.1-pro' and effective_from = '2026-01-01' and created_by is null and input_usd_per_mtok = 15;

drop function app.p4_patch(regprocedure, text, text);
