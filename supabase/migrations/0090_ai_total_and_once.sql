-- 0090: one limit over all AI spending, and no paid request twice
-- (docs/ASSESSMENT-ENGINE.md, "The overall limit" and "The same request twice")
--
--  1. A limit in US dollars over every paid AI call of this database, of
--     every feature, provider and centre, checked in the same transaction
--     that registers the call. It starts at $30 in all, does not reset with
--     a new month or year, counts what was spent before this migration, and
--     deleting a centre does not give its spending back. Calibration runs
--     outside the app ask here too (claim_calibration_ai). Jamy's own library
--     work is outside it: that has its own monthly budget (0082), and is
--     switched OFF here until a Jamy admin switches it on.
--  2. claim_ai_once: the same person asking for the same thing while it is
--     being made is refused; asking again within a day gets the stored
--     answer, also after a reload or on another device. Only an explicit
--     "make a new one" is paid for again.
--  3. A call of unknown cost keeps the provider's reference, so the real
--     figure can be read later.
--  4. The marking worker is told which test the work is (its own key).
--  5. A spoken answer is reserved at the longest its question allows, not
--     always at five minutes. The call itself is still checked with the
--     recording's real length.
--
-- DEPLOY ORDER: after 0089; this migration first, then the app that uses it.
-- The older app keeps working: its claims are checked against the limit too.
-- On production, set the limit (/platform/ai) before opening to centres.

-- Same technique as 0075 and 0079-0083; dropped at the end.
create function app.p6_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0090: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================
-- 1. The overall limit
-- =====================================================================
create table app.ai_total (
  id         boolean primary key default true check (id),
  cap_usd    numeric(12,2) not null default 30 check (cap_usd between 0 and 1000000),
  period     text not null default 'total' check (period in ('total', 'month')),   -- month: Tashkent's calendar month
  library_on boolean not null default false,   -- may Jamy's own library work use AI and voices at all
  updated_at timestamptz not null default now()
);
insert into app.ai_total default values;

-- Spending with no ai_requests row: rows deleted with their centre, and
-- paid work this database never saw, entered by a Jamy admin.
create table app.ai_other_spend (
  id   bigint generated always as identity primary key,
  at   timestamptz not null default now(),
  usd  numeric(12,6) not null,
  note text not null
);
revoke all on app.ai_total, app.ai_other_spend from public, anon, authenticated, service_role;
create index ai_requests_created_idx on public.ai_requests (created_at);

-- What a request counts as: its cost; until that is known, and when it never
-- will be, its reservation (rows older than 0081 have none: $0.05).
create function app.ai_counted(r public.ai_requests) returns numeric
language sql immutable set search_path = '' as $$
  select case when r.center_id is null and r.kind in ('test', 'audio') then 0   -- the Jamy library
              else coalesce(r.cost_usd, nullif(r.reserved_usd, 0), 0.05) end;
$$;

create function app.ai_total_since() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select case when t.period = 'month' then app.ai_platform_month() else '-infinity'::timestamptz end from app.ai_total t where t.id;
$$;
create function app.ai_total_spent() returns numeric
language sql stable security definer set search_path = '' as $$
  select (select coalesce(sum(app.ai_counted(r)), 0) from public.ai_requests r where r.created_at >= app.ai_total_since())
       + (select coalesce(sum(o.usd), 0) from app.ai_other_spend o where o.at >= app.ai_total_since());
$$;
-- Is there room for this much more? Requests ask one at a time, so together
-- they cannot pass the limit. This lock is always the last one taken.
create function app.ai_total_room(p_usd numeric) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ai-total', 0));
  return coalesce((select app.ai_total_spent() + p_usd <= t.cap_usd from app.ai_total t where t.id), false);
end $$;

-- Every paid call is a row here before it is sent, so this is the one gate.
create function app.ai_total_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- a record of a call that already happened is always kept
  if new.finished_at is not null or (new.kind = 'assessment' and new.question_id is null) then return new; end if;
  if new.center_id is null and new.kind in ('test', 'audio') then
    if not coalesce((select t.library_on from app.ai_total t where t.id), false) then
      raise exception 'AI for the Jamy library is switched off. Switch it on on the Jamy AI page.' using hint = 'ai_plan';
    end if;
    return new;
  end if;
  if not app.ai_total_room(coalesce(nullif(new.reserved_usd, 0), 0.05)) then
    raise exception 'Jamy''s overall AI limit is reached, so AI is paused. Tell Jamy.' using hint = 'ai_plan';
  end if;
  return new;
end $$;
create trigger ai_total_guard before insert on public.ai_requests for each row execute function app.ai_total_guard();

create function app.ai_total_keep() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('app.ai_settled', true), '') <> 'on' and app.ai_counted(old) <> 0 then
    insert into app.ai_other_spend (at, usd, note) values (old.created_at, app.ai_counted(old), 'deleted request ' || old.id);
  end if;
  return null;
end $$;
create trigger ai_total_keep after delete on public.ai_requests for each row execute function app.ai_total_keep();
-- (this one replaces a guess with the call's real row: nothing to keep. Set in
-- its body: Supabase's postgres may not attach such a setting to a function.)
do $p$
declare l constant regprocedure := 'app.settle_lost_call(uuid, jsonb)';
begin
  perform app.p6_patch(l, $o$  delete from public.ai_requests where jsonb_typeof(p_usage)$o$,
    $n$  select set_config('app.ai_settled', 'on', true);
  delete from public.ai_requests where jsonb_typeof(p_usage)$n$);
  perform app.p6_patch(l, $o$r.question_id is null order by r.id limit 1)$o$,
    $n$r.question_id is null order by r.id limit 1);
  select set_config('app.ai_settled', '', true);$n$);
end $p$;

do $p$
declare c constant regprocedure := 'public.assessment_call_start(uuid, uuid, text, text, int, int, boolean, int)';
        g constant regprocedure := 'public.assessment_claim(text, boolean, int, int, text[])';
        w constant regprocedure := 'app.ai_cost_watch()';
begin
  -- marking: no room puts the job back in the queue; it uses no attempt
  perform app.p6_patch(c, $o$  update public.assessment_jobs set calls_tracked = true where id = j.id and not calls_tracked;$o$,
    $n$  if not app.ai_total_room(v_need) then
    update public.assessment_jobs
       set status = 'pending', attempts = greatest(attempts - 1, 0), lease_token = null, lease_until = null,
           hold_reason = 'ai_total', run_after = now() + interval '1 hour'
     where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'held');
  end if;
  update public.assessment_jobs set calls_tracked = true where id = j.id and not calls_tracked;$n$);
  perform app.p6_patch(g, $o$    if v_hold is not null then v_until := now() + interval '1 hour'; end if;$o$,
    $n$    if v_hold is null and (select app.ai_total_spent() + 0.05 > t.cap_usd from app.ai_total t where t.id) then v_hold := 'ai_total'; end if;
    if v_hold is not null then v_until := now() + interval '1 hour'; end if;$n$);
  perform app.p6_patch('app.wake_held_jobs(uuid)', $o$'price_unknown')$o$, $n$'price_unknown', 'ai_total')$n$);
  perform app.p6_patch(w, $o$    union all
    select 'unknown:'$o$, $n$    union all
    select format('total:%s:%s:%s', t.period, app.ai_total_since(), t.cap_usd) || case when x.spent >= t.cap_usd * 0.95 then ':95' else ':80' end,
           format('All AI together has used $%s of its overall limit of $%s (%s%%). At the limit every centre''s AI stops.', round(x.spent, 2), t.cap_usd, floor(x.spent * 100 / t.cap_usd))
      from app.ai_total t cross join lateral (select app.ai_total_spent() as spent) x where t.id and t.cap_usd > 0 and x.spent >= t.cap_usd * 0.8
    union all
    select 'unknown:'$n$);

  -- a spoken answer: as long as its question allows (and the recorder's few seconds)
  perform app.p6_patch(g, $o$sum(case when q.type = 'speak' then coalesce(v_speak_usd, lim.reserve_usd_per_item)$o$,
    $n$sum(case when q.type = 'speak' then coalesce(case when p_cost_reported then app.ai_speaking_reservation(p_model, j.submission_id, q.id, lim.reserve_usd_per_item) end,
                                                                 v_speak_usd, lim.reserve_usd_per_item)$n$);
  -- calibration is not library work
  perform app.p6_patch('app.ai_platform_spend()', $o$where r.center_id is null and$o$, $n$where r.center_id is null and r.kind <> 'calibration' and$n$);
  perform app.p6_patch('public.assessment_input(uuid, uuid)', $o$'engine_version', j.engine_version,$o$, $n$'engine_version', j.engine_version, 'exam', a.content->>'exam',$n$);
end $p$;
create trigger wake_held_jobs after update on app.ai_total for each statement execute function app.wake_held_jobs_tg();

create function app.ai_speaking_reservation(p_model text, p_submission uuid, p_question text, p_item_usd numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select app.ai_reservation('assessment', p_model, 7500 + x.audio, 4524, p_item_usd, true, x.audio)
  from (select 32 * least(300, 5 + coalesce((select case when q->>'max_seconds' ~ '^\d{1,4}$' then (q->>'max_seconds')::int end
           from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id,
                jsonb_array_elements(a.content->'questions') q
          where s.id = p_submission and q->>'id' = p_question limit 1), 120)) as audio) x;
$$;

-- For /platform/ai.
create function public.ai_total() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  return (select jsonb_build_object('cap_usd', t.cap_usd, 'period', t.period, 'library_on', t.library_on, 'spent_usd', app.ai_total_spent(),
            'unknown_usd', (select coalesce(sum(app.ai_counted(r)), 0) from public.ai_requests r where r.cost_status = 'unknown' and r.created_at >= app.ai_total_since()),
            'other_usd', (select coalesce(sum(o.usd), 0) from app.ai_other_spend o where o.at >= app.ai_total_since()))
          from app.ai_total t where t.id);
end $$;

create function public.set_ai_total(p_cap_usd numeric, p_period text, p_library_on boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_cap_usd is null or p_cap_usd < 0 or p_cap_usd > 1000000 or p_period is null or p_period not in ('total', 'month') then
    raise exception 'Give the limit in US dollars, and say whether it is for each month or in all.';
  end if;
  update app.ai_total set cap_usd = p_cap_usd, period = p_period, library_on = coalesce(p_library_on, false), updated_at = now() where id;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (null, app.current_uid(), 'ai_total', null, 'ai_total', jsonb_build_object('cap_usd', p_cap_usd, 'period', p_period, 'library_on', coalesce(p_library_on, false)));
end $$;

-- Calibration (scripts/assessment-calibration.mjs) calls the provider from
-- outside the app. It registers each call here first, like everything else.
alter table public.ai_requests drop constraint ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check
  check (kind = any (array['generate', 'extract', 'audio', 'test', 'feedback', 'speaking', 'assessment', 'calibration']));
create function public.claim_calibration_ai(p_model text, p_max_input int, p_max_output int, p_max_audio int default 0) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if p_model is null or coalesce(p_max_input, 0) <= 0 or coalesce(p_max_output, 0) <= 0 or coalesce(p_max_audio, 0) < 0 then raise exception 'unknown AI request'; end if;
  insert into public.ai_requests (center_id, user_id, kind, model, reserved_usd)
  select null, null, 'calibration', left(p_model, 100),
         round(app.ai_reservation('assessment', p_model, p_max_input, p_max_output, d.reserve_usd_per_item, true, coalesce(p_max_audio, 0)), 6)
    from public.ai_limit_defaults d where d.id returning id into v_id;
  return v_id;
end $$;

-- Paid AI work this database never saw, so that the limit counts it. A minus corrects a mistake.
create function public.add_ai_other_spend(p_usd numeric, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_usd is null or p_usd = 0 or abs(p_usd) > 10000 or length(btrim(coalesce(p_note, ''))) not between 3 and 200 then
    raise exception 'Give an amount in US dollars and what it was for.';
  end if;
  insert into app.ai_other_spend (usd, note) values (round(p_usd, 6), btrim(p_note));
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (null, app.current_uid(), 'ai_other_spend', null, 'ai_other_spend', jsonb_build_object('usd', p_usd, 'note', btrim(p_note)));
end $$;

-- =====================================================================
-- 2. The same request twice
-- =====================================================================
-- fingerprint: SHA-256 of what is asked for, made by the server. attempt: one
-- press of the button in the browser; it is renewed when an answer arrives.
-- A repeat is recognised by the fingerprint alone, so a reloaded page, a
-- second tab or another device cannot pay again by accident.
create table app.ai_once (
  request_id  bigint primary key references public.ai_requests(id) on delete cascade,
  center_id   uuid references public.centers(id) on delete cascade,   -- null: the Jamy library
  user_id     uuid not null,
  kind        text not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  attempt     uuid not null,
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  result      jsonb        -- what a repeat is given; kept a day
);
create unique index ai_once_live_idx on app.ai_once (center_id, user_id, kind, fingerprint) nulls not distinct where finished_at is null;
create index ai_once_created_idx on app.ai_once (created_at);
revoke all on app.ai_once from public, anon, authenticated, service_role;

-- run:     reserved; make the call and report with finish_ai_usage and finish_ai_once
-- running: the same thing is being made right now
-- done:    this was already made in the last day; here is the answer
-- p_fresh:  the person asked for another one. Only then is something that has
--           an answer made again, and only once for each attempt.
create function public.claim_ai_once(p_center uuid, p_kind text, p_fingerprint text, p_attempt uuid, p_model text,
                                     p_max_input int, p_max_output int, p_cost_reported boolean default false, p_fresh boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me uuid := app.current_uid(); v_id bigint; o app.ai_once; v_live boolean;
begin
  if p_center is null then
    if not app.is_platform_admin() then perform app.forbid(); end if;
  elsif not (app.is_staff(p_center) or app.has_role(p_center, '{mentor}')) then
    perform app.forbid();
  end if;
  if p_attempt is null or coalesce(p_fingerprint, '') !~ '^[0-9a-f]{64}$' or p_model is null then raise exception 'unknown AI request'; end if;
  -- the lock both claims take first: a person's requests come one at a time
  perform pg_advisory_xact_lock(hashtextextended('ai-user:' || v_me::text, 0));
  delete from app.ai_once where created_at < now() - interval '1 day' and (finished_at is not null or created_at < now() - interval '2 days');

  select * into o from app.ai_once x where x.center_id is not distinct from p_center and x.user_id = v_me and x.kind = p_kind
     and x.fingerprint = p_fingerprint and x.finished_at is null;
  if o.request_id is not null then
    -- (longer than any request may run: the server that made it is gone)
    v_live := o.created_at > now() - interval '15 minutes' and exists (select 1 from public.ai_requests r where r.id = o.request_id and r.finished_at is null);
    if v_live then return jsonb_build_object('state', 'running'); end if;
    update app.ai_once set finished_at = now() where request_id = o.request_id;
  end if;

  select * into o from app.ai_once x where x.center_id is not distinct from p_center and x.user_id = v_me and x.kind = p_kind
     and x.fingerprint = p_fingerprint and (x.attempt = p_attempt or not coalesce(p_fresh, false)) and x.result is not null
     and x.created_at > now() - interval '1 day' order by x.request_id desc limit 1;
  if o.request_id is not null then return jsonb_build_object('state', 'done', 'result', o.result); end if;

  v_id := case when p_center is null then public.claim_admin_ai_request(p_kind, p_model, p_max_input, p_max_output, p_cost_reported)
               else public.claim_ai_request(p_center, p_kind, p_model, p_max_input, p_max_output, p_cost_reported) end;
  insert into app.ai_once (request_id, center_id, user_id, kind, fingerprint, attempt) values (v_id, p_center, v_me, p_kind, p_fingerprint, p_attempt);
  return jsonb_build_object('state', 'run', 'id', v_id);
end $$;

-- p_result null: it failed, and may be asked for again.
create function public.finish_ai_once(p_id bigint, p_result jsonb default null) returns void
language sql security definer set search_path = '' as $$
  update app.ai_once set finished_at = now(), result = case when length(p_result::text) <= 500000 then p_result end
   where request_id = p_id and finished_at is null;
$$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('ai-once-cleanup', '37 * * * *', $c$delete from app.ai_once where created_at < now() - interval '1 day'$c$);
  end if;
end $$;

-- =====================================================================
-- 3. Unknown costs, read later
-- =====================================================================
alter table public.ai_requests add column provider_ref text check (length(provider_ref) <= 200);

create function public.note_ai_ref(p_id bigint, p_ref text) returns void
language sql security definer set search_path = '' as $$
  update public.ai_requests set provider_ref = p_ref where id = p_id and provider_ref is null and p_ref ~ '^[\w.:-]{1,200}$';
$$;
create function public.ai_unknown_costs(p_limit int default 50) returns table (id bigint, ref text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.provider_ref from public.ai_requests r
   where r.cost_status = 'unknown' and r.provider_ref is not null and r.created_at > now() - interval '30 days'
   order by r.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
create function public.reconcile_ai_cost(p_id bigint, p_cost_usd numeric) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_cost_usd is null or p_cost_usd < 0 or p_cost_usd > 1000 then return false; end if;
  update public.ai_requests set cost_usd = p_cost_usd, cost_status = 'provider' where id = p_id and cost_status = 'unknown';
  return found;
end $$;

-- =====================================================================
-- 4. Access
-- =====================================================================
revoke execute on function app.ai_counted(public.ai_requests), app.ai_total_since(), app.ai_total_spent(), app.ai_total_room(numeric), app.ai_total_guard(),
  app.ai_total_keep(), app.ai_speaking_reservation(text, uuid, text, numeric) from public, anon, authenticated;
revoke execute on function public.ai_total(), public.set_ai_total(numeric, text, boolean), public.add_ai_other_spend(numeric, text),
  public.claim_ai_once(uuid, text, text, uuid, text, int, int, boolean, boolean) from public, anon;
grant execute on function public.ai_total(), public.set_ai_total(numeric, text, boolean), public.add_ai_other_spend(numeric, text),
  public.claim_ai_once(uuid, text, text, uuid, text, int, int, boolean, boolean) to authenticated;
revoke execute on function public.finish_ai_once(bigint, jsonb), public.claim_calibration_ai(text, int, int, int), public.note_ai_ref(bigint, text), public.ai_unknown_costs(int),
  public.reconcile_ai_cost(bigint, numeric) from public, anon, authenticated;
grant execute on function public.finish_ai_once(bigint, jsonb), public.claim_calibration_ai(text, int, int, int), public.note_ai_ref(bigint, text), public.ai_unknown_costs(int),
  public.reconcile_ai_cost(bigint, numeric) to service_role;

drop function app.p6_patch(regprocedure, text, text);
