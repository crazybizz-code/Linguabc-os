-- Rollback of 0090_ai_total_and_once. Restores the schema exactly as it was
-- after 0089 (checked by supabase/tests/48_ai_total_and_once.sh). Revert the
-- app first: the newer app drafts and records only through claim_ai_once.
--
-- AFTER THIS nothing limits AI spending as a whole: only each centre's
-- monthly budget, Jamy's own, and the limits set at the providers. The Jamy
-- library's AI is on again (set its monthly budget to 0 to keep it off), and
-- calibration runs are refused (their claim is gone).
--
-- DATA LOSS: the overall limit, the spending entered by hand or kept from
-- deleted centres, stored answers of repeated requests, provider references.
-- Every AI request and its cost stays.

create function app.p6_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0090 rollback: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('ai-once-cleanup');
  end if;
end $$;
drop trigger ai_total_guard on public.ai_requests;
drop trigger ai_total_keep on public.ai_requests;
drop trigger wake_held_jobs on app.ai_total;
update public.assessment_jobs set hold_reason = null, run_after = now() where hold_reason = 'ai_total' and status = 'pending';

-- the patches, undone
do $p$
declare c constant regprocedure := 'public.assessment_call_start(uuid, uuid, text, text, int, int, boolean, int)';
        g constant regprocedure := 'public.assessment_claim(text, boolean, int, int, text[])';
        w constant regprocedure := 'app.ai_cost_watch()';
begin
  perform app.p6_patch('app.settle_lost_call(uuid, jsonb)', $o$  select set_config('app.ai_settled', 'on', true);
$o$, '');
  perform app.p6_patch('app.settle_lost_call(uuid, jsonb)', $o$;
  select set_config('app.ai_settled', '', true);$o$, '');
  perform app.p6_patch(c, $o$  if not app.ai_total_room(v_need) then
    update public.assessment_jobs
       set status = 'pending', attempts = greatest(attempts - 1, 0), lease_token = null, lease_until = null,
           hold_reason = 'ai_total', run_after = now() + interval '1 hour'
     where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'held');
  end if;
  update public.assessment_jobs set calls_tracked = true where id = j.id and not calls_tracked;$o$,
    $n$  update public.assessment_jobs set calls_tracked = true where id = j.id and not calls_tracked;$n$);
  perform app.p6_patch(g, $o$    if v_hold is null and (select app.ai_total_spent() + 0.05 > t.cap_usd from app.ai_total t where t.id) then v_hold := 'ai_total'; end if;
    if v_hold is not null then v_until := now() + interval '1 hour'; end if;$o$,
    $n$    if v_hold is not null then v_until := now() + interval '1 hour'; end if;$n$);
  perform app.p6_patch('app.wake_held_jobs(uuid)', $o$'price_unknown', 'ai_total')$o$, $n$'price_unknown')$n$);
  perform app.p6_patch(w, $o$    union all
    select format('total:%s:%s:%s', t.period, app.ai_total_since(), t.cap_usd) || case when x.spent >= t.cap_usd * 0.95 then ':95' else ':80' end,
           format('All AI together has used $%s of its overall limit of $%s (%s%%). At the limit every centre''s AI stops.', round(x.spent, 2), t.cap_usd, floor(x.spent * 100 / t.cap_usd))
      from app.ai_total t cross join lateral (select app.ai_total_spent() as spent) x where t.id and t.cap_usd > 0 and x.spent >= t.cap_usd * 0.8
    union all
    select 'unknown:'$o$, $n$    union all
    select 'unknown:'$n$);

  perform app.p6_patch(g, $o$sum(case when q.type = 'speak' then coalesce(case when p_cost_reported then app.ai_speaking_reservation(p_model, j.submission_id, q.id, lim.reserve_usd_per_item) end,
                                                                 v_speak_usd, lim.reserve_usd_per_item)$o$,
    $n$sum(case when q.type = 'speak' then coalesce(v_speak_usd, lim.reserve_usd_per_item)$n$);
  perform app.p6_patch('app.ai_platform_spend()', $o$where r.center_id is null and r.kind <> 'calibration' and$o$, $n$where r.center_id is null and$n$);
  perform app.p6_patch('public.assessment_input(uuid, uuid)', $o$'engine_version', j.engine_version, 'exam', a.content->>'exam',$o$, $n$'engine_version', j.engine_version,$n$);
end $p$;

drop function public.claim_ai_once(uuid, text, text, uuid, text, int, int, boolean, boolean), public.claim_calibration_ai(text, int, int, int), public.finish_ai_once(bigint, jsonb), public.note_ai_ref(bigint, text),
  public.ai_unknown_costs(int), public.reconcile_ai_cost(bigint, numeric), public.ai_total(), public.set_ai_total(numeric, text, boolean), public.add_ai_other_spend(numeric, text);
drop function app.ai_speaking_reservation(text, uuid, text, numeric), app.ai_total_guard(), app.ai_total_keep(), app.ai_total_room(numeric), app.ai_total_spent(),
  app.ai_total_since(), app.ai_counted(public.ai_requests);
drop table app.ai_once, app.ai_other_spend, app.ai_total;
drop index public.ai_requests_created_idx;
-- calibration calls stay, as marking calls without a centre
update public.ai_requests set kind = 'assessment' where kind = 'calibration';
alter table public.ai_requests drop constraint ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check
  check (kind = any (array['generate', 'extract', 'audio', 'test', 'feedback', 'speaking', 'assessment']));
alter table public.ai_requests drop column provider_ref;
drop function app.p6_patch(regprocedure, text, text);
