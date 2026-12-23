-- 0082: AI cost release blockers (docs/SECURITY.md)
--
--  1. Jamy's own AI (/platform) has a monthly budget, always, with the same
--     reservations as a centre's.
--  2. Every marking call is registered BEFORE it is sent. A crash leaves the
--     exact call behind, counted at its reservation, and a question whose
--     answer was lost is asked again only once (two calls at most per job).
--  3. A reservation is a ceiling: the app gives OpenRouter a highest price
--     (src/lib/ai/gemini.ts, MAX_PRICE), and marking checks each call's real
--     size against the budget before it is sent.
--  4. An alarm: hourly checks, sent to the ops Telegram chat (the vault
--     settings of 0074) and shown on /platform/ai; and OpenRouter's own
--     monthly figure beside ours.
--  5. Raising a budget, a limit or a plan wakes the marking it was holding.
--
-- DEPLOY ORDER: this migration first, then the app. The older app keeps
-- working: its marking calls are recorded as before, and its one-argument
-- admin claim reserves for the largest request of its kind.

-- Same technique as 0075 and 0079-0081; dropped at the end.
create function app.p4_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0082: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================
-- 1. The reservation as a ceiling
-- =====================================================================
-- A block is 7,500 tokens in and 5,000 out, and costs at most $0.05 at the
-- highest price the app accepts from OpenRouter ($2 and $7 per million).
-- That ceiling holds for a provider that reports its cost even when our
-- price list says less.
drop function app.ai_reservation(text, text, int, int, numeric);
create function app.ai_reservation(p_kind text, p_model text, p_max_input int, p_max_output int, p_item_usd numeric, p_cost_reported boolean)
returns numeric language sql stable security definer set search_path = '' as $$
  select case when y.priced is null then y.block
              when coalesce(p_cost_reported, false) then greatest(y.priced, y.block)
              else y.priced end
  from (select coalesce(case when p_max_input > 0 then p_max_input end, case p_kind when 'extract' then 24000 when 'audio' then 24000 else 6000 end) as i,
               coalesce(case when p_max_output >= 0 then p_max_output end, case p_kind when 'extract' then 14000 when 'audio' then 0 else 9000 end) as o) x,
       lateral (select app.ai_cost(p_model, x.i, x.o, 0, 0, now()) as priced,
                       greatest(p_item_usd, 0.05) * greatest(1, ceil(x.i / 7500.0), ceil(x.o / 5000.0)) as block) y;
$$;
do $p$ begin
  perform app.p4_patch('public.claim_ai_request(uuid, text, text, int, int, boolean)',
    'p_max_output, lim.reserve_usd_per_item)', 'p_max_output, lim.reserve_usd_per_item, p_cost_reported)');
end $p$;

-- =====================================================================
-- 2. Jamy's own AI: a budget
-- =====================================================================
alter table public.ai_limit_defaults
  add column platform_budget_usd numeric(10,2) not null default 20 check (platform_budget_usd between 0 and 100000);

create function app.ai_platform_month() returns timestamptz
language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent';
$$;
-- As app.ai_spend, for the requests that belong to no centre.
create function app.ai_platform_spend(out spent numeric, out held numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when r.cost_usd is not null then r.cost_usd
                           when r.finished_at is not null or r.created_at < now() - interval '15 minutes' then r.reserved_usd end), 0),
         coalesce(sum(r.reserved_usd) filter (where r.cost_usd is null and r.finished_at is null
                                                and r.created_at >= now() - interval '15 minutes'), 0)
  from public.ai_requests r where r.center_id is null and r.created_at >= app.ai_platform_month();
$$;

drop function public.claim_admin_ai_request(text);
create function public.claim_admin_ai_request(p_kind text, p_model text default null, p_max_input int default null,
                                              p_max_output int default null, p_cost_reported boolean default false)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_budget numeric; v_reserve numeric; s record;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_kind is null or p_kind not in ('test', 'audio') then raise exception 'unsupported kind'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-user:' || app.current_uid()::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('ai-platform-budget', 0));
  if (select count(*) from public.ai_requests where user_id = app.current_uid() and center_id is null
      and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'AI limit reached: 120 requests per hour. Try again a little later.';
  end if;
  -- (p_model null: an older app; its reservation stays counted)
  if p_model is not null and not coalesce(p_cost_reported, false) and (app.ai_price(p_model, now())).model is null then
    raise exception 'The price of this AI service is not set yet. Add it on the Jamy AI page.' using hint = 'ai_plan';
  end if;
  select d.platform_budget_usd, round(app.ai_reservation(p_kind, p_model, p_max_input, p_max_output, d.reserve_usd_per_item, p_cost_reported), 6)
    into v_budget, v_reserve from public.ai_limit_defaults d where d.id;
  if v_budget is null then raise exception 'The Jamy AI budget is not set.' using hint = 'ai_plan'; end if;
  select * into s from app.ai_platform_spend();
  if s.spent + v_reserve > v_budget then
    raise exception 'Jamy''s own AI budget for this month is used up. Raise it on the Jamy AI page.' using hint = 'ai_plan';
  elsif s.spent + s.held + v_reserve > v_budget then
    raise exception 'Other AI work is using the rest of this month''s AI budget. Try again in a few minutes.' using hint = 'ai_plan';
  end if;
  insert into public.ai_requests (center_id, user_id, kind, reserved_usd)
  values (null, app.current_uid(), p_kind, v_reserve) returning id into v_id;
  return v_id;
end $$;

create function public.set_platform_ai_budget(p_budget_usd numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_budget_usd is null then raise exception 'Give a monthly budget.'; end if;
  update public.ai_limit_defaults set platform_budget_usd = p_budget_usd, updated_at = now() where id;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (null, app.current_uid(), 'ai_limit_defaults', null, 'platform_budget', jsonb_build_object('platform_budget_usd', p_budget_usd));
end $$;

-- =====================================================================
-- 3. Marking: register the call, then send it
-- =====================================================================
alter table public.ai_requests add column question_id text;            -- marking: the question this call is for
alter table public.assessment_jobs add column calls_tracked boolean not null default false;  -- this lease registers its calls

-- A registered call of a running job is inside the job's own reservation;
-- only the part above it is extra.
create or replace function app.ai_spend(p_center uuid, out spent numeric, out held numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when r.cost_usd is not null then r.cost_usd
                           when r.finished_at is not null or r.created_at < now() - interval '15 minutes' then r.reserved_usd end), 0),
         coalesce(sum(case when live.id is null then r.reserved_usd else greatest(r.reserved_usd - live.reserved_item_usd, 0) end)
                  filter (where r.cost_usd is null and r.finished_at is null and r.created_at >= now() - interval '15 minutes'), 0)
         + (select coalesce(sum(j.reserved_usd), 0) from public.assessment_jobs j
            where j.center_id = p_center and j.status = 'processing' and j.lease_until > now())
  from public.ai_requests r
  left join public.assessment_jobs live on live.id = r.job_id and live.status = 'processing' and live.lease_until > now()
  where r.center_id = p_center and r.created_at >= app.ai_month_start(p_center);
$$;

-- Called right before each marking call, with its real size. ok: send it, and
-- report its outcome with this call's id. Otherwise nothing may be sent:
--   stale       the lease is gone
--   calls_lost  two calls for this question already ended without an answer
--               that anyone saw; each may have been billed
--   held        the call is larger than the budget has room for; the job
--               went back to the queue
create function public.assessment_call_start(p_job uuid, p_token uuid, p_question text, p_model text,
                                             p_max_input int, p_max_output int, p_cost_reported boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
end $$;

do $p$
declare f constant regprocedure := 'app.assessment_usage(public.assessment_jobs, jsonb)';
        g constant regprocedure := 'public.assessment_claim(text, boolean, int, int, text[])';
begin
  -- a registered call: fill in its row. One given up as lost gets its real
  -- cost after all; one already reported is never counted again.
  perform app.p4_patch(f, $o$    insert into public.ai_requests (center_id, user_id, kind, job_id, reserved_usd)
    values (p_job.center_id, null, 'assessment', p_job.id,
            coalesce(nullif(p_job.reserved_item_usd, 0), (select reserve_usd_per_item from public.ai_limit_defaults where id))) returning id into v_id;$o$,
    $n$    if u->>'call' ~ '^\d{1,18}$' then
      update public.ai_requests set finished_at = null, ok = null, cost_status = null
       where id = (u->>'call')::bigint and job_id = p_job.id and model is null returning id into v_id;
      if v_id is null then continue; end if;
    else
    insert into public.ai_requests (center_id, user_id, kind, job_id, reserved_usd)
    values (p_job.center_id, null, 'assessment', p_job.id,
            coalesce(nullif(p_job.reserved_item_usd, 0), (select reserve_usd_per_item from public.ai_limit_defaults where id))) returning id into v_id;
    end if;$n$);

  -- a worker that vanished: its open call may have been billed. Without
  -- registered calls (an older app, or it never got that far), keep one
  -- question's reservation, as in 0081.
  perform app.p4_patch(g, $o$    if j.reserved_usd > 0 then
      insert$o$, $n$    update public.ai_requests set finished_at = now(), ok = false, cost_status = 'unknown'
     where job_id = j.id and finished_at is null and question_id is not null;
    if j.reserved_usd > 0 and not j.calls_tracked then
      insert$n$);
  perform app.p4_patch(g, $o$hold_reason = null, first_claimed_at$o$, $n$hold_reason = null, calls_tracked = false, first_claimed_at$n$);
  perform app.p4_patch(g, $o$app.ai_cost(p_model, 4000, 3000, 1024, 0, now());$o$,
    $n$case when p_cost_reported then app.ai_reservation('assessment', p_model, 4000, 3024, (select d.reserve_usd_per_item from public.ai_limit_defaults d where d.id), true)
                      else app.ai_cost(p_model, 4000, 3000, 1024, 0, now()) end;$n$);
  perform app.p4_patch(g, $o$app.ai_cost(p_model, 7500, 4500, 1024, 6000, now());$o$,
    $n$case when p_cost_reported then app.ai_reservation('assessment', p_model, 7500, 4524, (select d.reserve_usd_per_item from public.ai_limit_defaults d where d.id), true)
                      else app.ai_cost(p_model, 7500, 4500, 1024, 6000, now()) end;$n$);
end $p$;

-- With registered calls the right row is already corrected: nothing to remove.
create or replace function app.settle_lost_call(p_job uuid, p_usage jsonb) returns void
language sql security definer set search_path = '' as $$
  delete from public.ai_requests where jsonb_typeof(p_usage) = 'array' and p_usage <> '[]'
     and not jsonb_path_exists(p_usage, '$[*].call') and id =
    (select r.id from public.ai_requests r where r.job_id = p_job and r.cost_status = 'unknown' and r.model is null
        and r.question_id is null order by r.id limit 1)
$$;

-- =====================================================================
-- 4. More budget wakes what was waiting for it
-- =====================================================================
-- The claim checks everything again, so waking too much is harmless.
create function app.wake_held_jobs(p_center uuid default null) returns void
language sql security definer set search_path = '' as $$
  update public.assessment_jobs set run_after = now()
   where status = 'pending' and run_after > now() and (p_center is null or center_id = p_center)
     and hold_reason in ('limit_day', 'limit_month', 'budget', 'budget_reserved', 'no_plan', 'plan_expired', 'not_in_plan', 'price_unknown');
$$;
create function app.wake_held_jobs_tg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'center_ai_limits' then perform app.wake_held_jobs(new.center_id); else perform app.wake_held_jobs(); end if;
  return null;
end $$;
create trigger wake_held_jobs after insert or update on public.center_ai_limits for each row execute function app.wake_held_jobs_tg();
create trigger wake_held_jobs after update on public.ai_plans for each statement execute function app.wake_held_jobs_tg();
create trigger wake_held_jobs after update on public.ai_limit_defaults for each statement execute function app.wake_held_jobs_tg();
create trigger wake_held_jobs after insert or update on public.ai_model_prices for each statement execute function app.wake_held_jobs_tg();

-- =====================================================================
-- 5. The alarm
-- =====================================================================
create table public.ai_alerts (
  id         bigint generated always as identity primary key,
  key        text not null unique,       -- one alert per matter and period
  message    text not null,
  created_at timestamptz not null default now(),
  sent_at    timestamptz                  -- handed to Telegram
);
-- What the provider says this month (UTC) has cost, as last read by the server.
create table public.ai_provider_bills (
  provider    text primary key check (provider in ('openrouter')),
  month_usd   numeric(12,6) not null check (month_usd >= 0),
  limit_usd   numeric(12,2),              -- null: the key has no spending limit
  checked_at  timestamptz not null default now()
);
alter table public.ai_alerts enable row level security;
alter table public.ai_provider_bills enable row level security;
revoke all on public.ai_alerts, public.ai_provider_bills from public, anon, authenticated;
create policy aal_required on public.ai_alerts as restrictive for all to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy aal_required on public.ai_provider_bills as restrictive for all to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));

create function public.record_ai_bill(p_provider text, p_month_usd numeric, p_limit_usd numeric) returns void
language sql security definer set search_path = '' as $$
  insert into public.ai_provider_bills as b (provider, month_usd, limit_usd) values (p_provider, p_month_usd, p_limit_usd)
  on conflict (provider) do update set month_usd = excluded.month_usd, limit_usd = excluded.limit_usd, checked_at = now();
$$;

-- Ours for the same period: what OpenRouter reported per request (since the
-- start of the UTC month, up to the moment the bill was read).
create function app.ai_reported_month(p_until timestamptz) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(cost_usd), 0) from public.ai_requests
   where cost_status = 'provider' and created_at >= date_trunc('month', p_until, 'UTC') and created_at <= p_until;
$$;

-- Writes an alert for each new matter; returns how many.
create function app.ai_cost_watch() returns int
language plpgsql security definer set search_path = '' as $$
declare v_day text := to_char(now() at time zone 'Asia/Tashkent', 'YYYY-MM-DD'); v_n int;
begin
  with b as (   -- every budget: each centre's and Jamy's own
    select 'c:' || c.id as who, 'Centre ' || c.slug as label, l.budget_usd as budget, s.spent, app.ai_month_start(c.id) as since
      from public.centers c cross join lateral app.ai_limits(c.id) l cross join lateral app.ai_spend(c.id) s
     where l.configured and l.budget_usd > 0
    union all
    select 'jamy', 'Jamy''s own AI', d.platform_budget_usd, s.spent, app.ai_platform_month()
      from public.ai_limit_defaults d cross join app.ai_platform_spend() s where d.id and d.platform_budget_usd > 0
  ), a as (
    -- (with the budget in the key: a raised budget can warn again)
    select format('budget:%s:%s:%s:%s', who, since::date, budget, case when spent >= budget * 0.95 then 95 else 80 end) as key,
           format('%s has used $%s of its $%s AI budget this month (%s%%).', label, round(spent, 2), round(budget, 2), floor(spent * 100 / budget)) as message
      from b where spent >= budget * 0.8
    union all
    select 'unknown:' || v_day, format('%s AI requests in the last 24 hours have an unknown cost. Their reservations are counted; compare with the provider''s bill.', count(*))
      from public.ai_requests where cost_status = 'unknown' and created_at > now() - interval '24 hours' having count(*) >= 3
    union all
    select 'over:' || v_day, format('%s AI requests in the last 24 hours cost more than was reserved for them ($%s in all). Check the model''s price.', count(*), round(sum(cost_usd - reserved_usd), 4))
      from public.ai_requests where reserved_usd > 0 and cost_usd > reserved_usd and created_at > now() - interval '24 hours' having count(*) > 0
    union all
    select 'bill:' || provider || ':' || v_day, format('OpenRouter counts $%s this month (UTC), Jamy recorded $%s. The key may also be used elsewhere.', round(month_usd, 2), round(app.ai_reported_month(checked_at), 2))
      from public.ai_provider_bills where checked_at > now() - interval '26 hours'
       and month_usd - app.ai_reported_month(checked_at) > greatest(1, month_usd * 0.1)
  )
  insert into public.ai_alerts (key, message) select key, message from a on conflict (key) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Every hour: look, then send what is new to the ops chat. Without the
-- vault settings the alerts wait and are shown on /platform/ai.
create function app.ai_alert_tick() returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text; v_chat text; v_msg text; v_ids bigint[];
begin
  perform app.ai_cost_watch();
  select array_agg(x.id), '💰 Jamy AI costs' || E'\n' || string_agg('• ' || x.message, E'\n' order by x.id) into v_ids, v_msg
    from (select id, message from public.ai_alerts where sent_at is null and created_at > now() - interval '3 days' order by id limit 15) x;
  if v_ids is null then return 'nothing new'; end if;
  begin
    execute $q$select max(decrypted_secret) filter (where name = 'ops_telegram_token'), max(decrypted_secret) filter (where name = 'ops_alert_chat')
               from vault.decrypted_secrets where name in ('ops_telegram_token', 'ops_alert_chat')$q$ into v_token, v_chat;
  exception when undefined_table or invalid_schema_name then
    return 'no vault';
  end;
  if v_token is null or v_chat is null or v_chat !~ '^-?\d{5,20}$' then return 'not configured'; end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 10000)'
      using 'https://api.telegram.org/bot' || v_token || '/sendMessage',
            jsonb_build_object('chat_id', v_chat, 'text', v_msg, 'disable_web_page_preview', true),
            '{"Content-Type": "application/json"}'::jsonb;
  exception when undefined_function or invalid_schema_name then
    return 'no pg_net';
  end;
  update public.ai_alerts set sent_at = now() where id = any (v_ids);
  return 'sent ' || cardinality(v_ids);
end $$;

-- The Jamy AI page: Jamy's own budget, the provider's figure, recent alerts.
create function public.platform_ai_costs() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  perform app.ai_cost_watch();   -- so the page is never behind the hourly check
  return (select jsonb_build_object(
    'budget_usd', d.platform_budget_usd, 'spent_usd', s.spent, 'held_usd', s.held,
    'bill', (select jsonb_build_object('month_usd', b.month_usd, 'limit_usd', b.limit_usd, 'checked_at', b.checked_at,
                                       'recorded_usd', app.ai_reported_month(b.checked_at)) from public.ai_provider_bills b where b.provider = 'openrouter'),
    'alerts', (select coalesce(jsonb_agg(jsonb_build_object('message', a.message, 'at', a.created_at, 'sent', a.sent_at is not null) order by a.id desc), '[]')
               from (select * from public.ai_alerts where created_at > now() - interval '7 days' order by id desc limit 10) a))
    from public.ai_limit_defaults d cross join app.ai_platform_spend() s where d.id);
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('ai-cost-alerts', '17 * * * *', 'select app.ai_alert_tick()');
  end if;
end $$;

-- =====================================================================
-- 6. Access
-- =====================================================================
revoke execute on function app.ai_reservation(text, text, int, int, numeric, boolean), app.ai_platform_month(), app.ai_platform_spend(),
  app.wake_held_jobs(uuid), app.wake_held_jobs_tg(), app.ai_reported_month(timestamptz), app.ai_cost_watch(), app.ai_alert_tick() from public, anon, authenticated;
revoke execute on function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean), public.record_ai_bill(text, numeric, numeric) from public, anon, authenticated;
grant execute on function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean), public.record_ai_bill(text, numeric, numeric) to service_role;
revoke execute on function public.claim_admin_ai_request(text, text, int, int, boolean), public.set_platform_ai_budget(numeric), public.platform_ai_costs() from public, anon;
grant execute on function public.claim_admin_ai_request(text, text, int, int, boolean), public.set_platform_ai_budget(numeric), public.platform_ai_costs() to authenticated;

drop function app.p4_patch(regprocedure, text, text);
