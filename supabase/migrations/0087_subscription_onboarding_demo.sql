-- =====================================================================
-- 0087: a centre's subscription to Jamy, the onboarding checklist, and demo
-- workspaces
--
-- A. Subscription. Jamy platform admins define plans, give a centre a trial
--    or a plan up to a last day, and record payments received by hand
--    (append-only; no online payment in V1). The state comes from dates:
--      trial / active   up to the last day
--      grace            7 days more, nothing changes but a notice
--      expired          no new students, groups or invitations. Nothing is
--                       hidden or deleted; sign-in, reading, attendance,
--                       payments and exports go on.
--    A centre without a row is "not set": no limits at all, as before.
--    A plan may name an AI plan. It is then given through
--    save_center_ai_plan (0081), so the AI rules stay exactly as they are,
--    and it ends with the grace period.
--    No plan or price ships here: Jamy types them in.
-- B. Onboarding: a checklist computed from the centre's own data.
-- C. Demo workspaces: centers.is_demo, set when the centre is created and
--    never changed. Fictional data, no Telegram, no paid AI, not in the
--    platform's totals. Only a demo can be reset or deleted.
--
-- Rollback: supabase/rollback/0087_subscription_onboarding_demo.down.sql
-- =====================================================================

-- Same technique as 0075 and 0079-0082; dropped at the end.
create function app.p7_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0087: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

alter table public.centers
  add column is_demo boolean not null default false,
  add column onboarding_dismissed_at timestamptz;

-- =====================================================================
-- A. Subscription
-- =====================================================================
create table public.subscription_plans (
  code          text primary key check (code ~ '^[a-z0-9_-]{1,40}$'),
  name          text not null check (length(btrim(name)) between 1 and 80),
  monthly_price bigint not null check (monthly_price between 0 and 10000000000),   -- whole UZS
  student_limit int check (student_limit > 0),                                      -- active students; null: no limit
  ai_plan_code  text references public.ai_plans(code) on update cascade,            -- null: AI is arranged separately
  active        boolean not null default true,                                      -- offered to centres that do not have it yet
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid
);

create table public.center_subscriptions (
  center_id    uuid primary key references public.centers(id) on delete cascade,
  plan_code    text references public.subscription_plans(code) on update cascade,
  is_trial     boolean not null default false,
  period_start date not null,
  period_end   date not null,          -- the last day, in the centre's time zone
  note         text check (length(note) <= 500),
  updated_at   timestamptz not null default now(),
  updated_by   uuid,
  check (period_end >= period_start),
  check (is_trial or plan_code is not null)
);
create index center_subscriptions_plan_idx on public.center_subscriptions (plan_code);

create table public.subscription_payments (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null references public.centers(id) on delete cascade,
  plan_code   text not null references public.subscription_plans(code) on update cascade,
  amount      bigint not null check (abs(amount) between 1 and 100000000000),   -- whole UZS; below zero only in a correction
  months      smallint not null check (months between 0 and 36),
  paid_on     date not null,
  period_from date,                    -- what this payment added
  period_to   date,
  note        text check (length(note) <= 500),
  corrects    uuid unique,             -- takes back that payment (its amount, not the period)
  recorded_by uuid not null,
  created_at  timestamptz not null default now(),
  unique (id, center_id),
  check ((corrects is null) = (amount > 0)),
  check ((corrects is null) = (period_from is not null and period_to is not null and months > 0)),
  foreign key (corrects, center_id) references public.subscription_payments(id, center_id)
);
create index subscription_payments_center_idx on public.subscription_payments (center_id, created_at desc);

create trigger subscription_payments_append_only before update or delete on public.subscription_payments
  for each row execute function app.block_mutation();
create trigger subscription_payments_audit after insert on public.subscription_payments
  for each row execute function app.audit();
create trigger center_subscriptions_audit after insert or update or delete on public.center_subscriptions
  for each row execute function app.audit();
create trigger subscription_plans_audit after insert or update on public.subscription_plans
  for each row execute function app.audit();

-- No client reads or writes these directly: the functions below do.
do $$ declare t text; begin
  foreach t in array array['subscription_plans', 'center_subscriptions', 'subscription_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('create policy aal_required on public.%I as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()))', t);
  end loop;
end $$;

-- state null: not set
create function app.subscription_state(p_center uuid)
returns table (state text, plan_code text, is_trial boolean, period_start date, period_end date, grace_end date, student_limit int)
language sql stable security definer set search_path = '' as $$
  select case when app.center_today(s.center_id) <= s.period_end then case when s.is_trial then 'trial' else 'active' end
              when app.center_today(s.center_id) <= s.period_end + 7 then 'grace' else 'expired' end,
         s.plan_code, s.is_trial, s.period_start, s.period_end, s.period_end + 7, p.student_limit
  from public.center_subscriptions s left join public.subscription_plans p on p.code = s.plan_code
  where s.center_id = p_center;
$$;

-- The only thing a subscription ever refuses. A trigger, so that every way
-- in is covered: the forms, imports, a converted lead, the Telegram link.
create function app.subscription_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  select * into s from app.subscription_state(new.center_id);
  if s.state is null then return new; end if;
  if tg_op = 'INSERT' and s.state = 'expired' then
    raise exception 'Your centre''s subscription to Jamy has ended. New students, groups and invitations wait until it is renewed.' using hint = 'subscription';
  end if;
  if tg_table_name = 'students' and s.student_limit is not null then
    if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
      -- one at a time, so that two people cannot both take the last place
      perform pg_advisory_xact_lock(hashtextextended('subscription-students:' || new.center_id::text, 0));
      if (select count(*) from public.students where center_id = new.center_id and status = 'active') >= s.student_limit then
        raise exception 'Your plan''s limit of active students is reached. Ask Jamy for a larger plan.' using hint = 'subscription';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger students_subscription before insert or update of status on public.students
  for each row execute function app.subscription_guard();
create trigger groups_subscription before insert on public.groups
  for each row execute function app.subscription_guard();
create trigger memberships_subscription before insert on public.memberships
  for each row when (new.status = 'invited') execute function app.subscription_guard();

-- The plan's AI plan, through the 0081 function: the centre's own limits,
-- features and budget stay as a Jamy admin set them; only the plan and its
-- end date follow the subscription.
create function app.subscription_ai(p_center uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ai text; v_end date; l public.center_ai_limits; v_tz text;
begin
  select p.ai_plan_code, s.period_end + 8 into v_ai, v_end
    from public.center_subscriptions s join public.subscription_plans p on p.code = s.plan_code where s.center_id = p_center;
  if v_ai is null then return; end if;
  select * into l from public.center_ai_limits where center_id = p_center;
  select timezone into v_tz from public.centers where id = p_center;
  perform public.save_center_ai_plan(p_center, v_ai, l.assessments_per_day, l.assessments_per_month, l.monthly_budget_usd,
    coalesce(l.no_budget_cap, false), coalesce(l.auto_release_allowed, false), l.features, v_end::timestamp at time zone v_tz);
end $$;

create function app.subscription_center(p_center uuid) returns void   -- a Jamy admin, and a real centre; locked
language plpgsql security definer set search_path = '' as $$
declare v_demo boolean;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  select is_demo into v_demo from public.centers where id = p_center for update;
  if v_demo is null then perform app.forbid(); end if;
  if v_demo then raise exception 'A demo workspace has no subscription.' using hint = 'subscription'; end if;
end $$;

create function public.platform_save_plan(p_code text, p_name text, p_monthly_price bigint, p_student_limit int, p_ai_plan text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if coalesce(p_code, '') !~ '^[a-z0-9_-]{1,40}$' then raise exception 'A plan code is lower-case letters, digits, - or _.' using hint = 'subscription'; end if;
  if coalesce(length(btrim(p_name)), 0) not between 1 and 80 then raise exception 'Give the plan a name.' using hint = 'subscription'; end if;
  if p_monthly_price is null or p_monthly_price not between 0 and 10000000000 then raise exception 'Give the monthly price in whole UZS.' using hint = 'subscription'; end if;
  if p_student_limit <= 0 then raise exception 'The student limit is a whole number above 0, or empty.' using hint = 'subscription'; end if;
  if nullif(btrim(p_ai_plan), '') is not null and not exists (select 1 from public.ai_plans where code = btrim(p_ai_plan)) then
    raise exception 'There is no AI plan with that code.' using hint = 'subscription';
  end if;
  insert into public.subscription_plans (code, name, monthly_price, student_limit, ai_plan_code, active, updated_by)
  values (p_code, btrim(p_name), p_monthly_price, p_student_limit, nullif(btrim(p_ai_plan), ''), coalesce(p_active, true), app.current_uid())
  on conflict (code) do update set name = excluded.name, monthly_price = excluded.monthly_price, student_limit = excluded.student_limit,
    ai_plan_code = excluded.ai_plan_code, active = excluded.active, updated_at = now(), updated_by = excluded.updated_by;
end $$;

-- Give a trial or a plan up to and including p_period_end, or change it.
create function public.platform_set_subscription(p_center uuid, p_plan text, p_trial boolean, p_period_start date, p_period_end date, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_plan text := nullif(btrim(p_plan), ''); v_start date := coalesce(p_period_start, app.center_today(p_center));
begin
  perform app.subscription_center(p_center);
  if v_plan is null and not coalesce(p_trial, false) then raise exception 'Choose a plan, or a trial.' using hint = 'subscription'; end if;
  if v_plan is not null and not exists (select 1 from public.subscription_plans where code = v_plan and active)
     and not exists (select 1 from public.center_subscriptions where center_id = p_center and plan_code = v_plan) then
    raise exception 'That plan is not offered.' using hint = 'subscription';
  end if;
  if p_period_end is null or p_period_end < v_start or p_period_end > app.center_today(p_center) + 1830 then
    raise exception 'Choose the last day: after the first day, at most five years ahead.' using hint = 'subscription';
  end if;
  insert into public.center_subscriptions (center_id, plan_code, is_trial, period_start, period_end, note, updated_by)
  values (p_center, v_plan, coalesce(p_trial, false), v_start, p_period_end, nullif(btrim(p_note), ''), app.current_uid())
  on conflict (center_id) do update set plan_code = excluded.plan_code, is_trial = excluded.is_trial, period_start = excluded.period_start,
    period_end = excluded.period_end, note = excluded.note, updated_at = now(), updated_by = excluded.updated_by;
  perform app.subscription_ai(p_center);
end $$;

-- Back to "not set": no limits. The payments stay.
create function public.platform_remove_subscription(p_center uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.subscription_center(p_center);
  delete from public.center_subscriptions where center_id = p_center;
end $$;

-- Money received (cash, transfer): adds whole months after the current last
-- day, or from today when the subscription had expired. A trial becomes the plan.
create function public.platform_record_subscription_payment(p_center uuid, p_amount bigint, p_months int, p_paid_on date, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.center_subscriptions; v_today date := app.center_today(p_center); v_from date; v_to date; v_id uuid;
begin
  perform app.subscription_center(p_center);
  select * into s from public.center_subscriptions where center_id = p_center for update;
  if s.plan_code is null then raise exception 'Choose the centre''s plan first.' using hint = 'subscription'; end if;
  if p_amount is null or p_amount not between 1 and 100000000000 then raise exception 'Give the amount in whole UZS.' using hint = 'subscription'; end if;
  if p_months is null or p_months not between 1 and 36 then raise exception 'Give 1 to 36 months.' using hint = 'subscription'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 366 then raise exception 'Give the day the money came: not in the future.' using hint = 'subscription'; end if;
  v_from := case when v_today > s.period_end + 7 then v_today else s.period_end + 1 end;
  v_to := (v_from + make_interval(months => p_months))::date - 1;
  insert into public.subscription_payments (center_id, plan_code, amount, months, paid_on, period_from, period_to, note, recorded_by)
  values (p_center, s.plan_code, p_amount, p_months, p_paid_on, v_from, v_to, nullif(btrim(p_note), ''), app.current_uid())
  returning id into v_id;
  update public.center_subscriptions
     set is_trial = false, period_end = v_to, updated_at = now(), updated_by = app.current_uid(),
         period_start = case when is_trial or v_today > s.period_end + 7 then v_from else period_start end
   where center_id = p_center;
  perform app.subscription_ai(p_center);
  return v_id;
end $$;

-- A payment typed by mistake: a second row takes the amount back. The last
-- day is set by hand (platform_set_subscription), since only a person knows it.
create function public.platform_correct_subscription_payment(p_payment uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.subscription_payments; v_id uuid;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  select * into v from public.subscription_payments where id = p_payment;
  if v.id is null then perform app.forbid(); end if;
  if v.corrects is not null or exists (select 1 from public.subscription_payments where corrects = v.id) then
    raise exception 'That payment is already corrected.' using hint = 'subscription';
  end if;
  if coalesce(length(btrim(p_reason)), 0) < 3 then raise exception 'Say what was wrong.' using hint = 'subscription'; end if;
  insert into public.subscription_payments (center_id, plan_code, amount, months, paid_on, note, corrects, recorded_by)
  values (v.center_id, v.plan_code, -v.amount, 0, app.center_today(v.center_id), left(btrim(p_reason), 500), v.id, app.current_uid())
  returning id into v_id;
  return v_id;
end $$;

-- For the centre itself. Owner and admin: state, dates, use. Owner only: price and payments.
create function public.subscription_view(p_center uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s record; v_owner boolean := app.has_role(p_center, '{owner}');
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  select * into s from app.subscription_state(p_center);
  return jsonb_build_object(
      'demo', (select is_demo from public.centers where id = p_center),
      'state', s.state, 'trial', s.is_trial, 'period_start', s.period_start, 'period_end', s.period_end, 'grace_end', s.grace_end,
      'days_left', s.period_end - app.center_today(p_center),
      'student_limit', s.student_limit,
      'students', (select count(*) from public.students where center_id = p_center and status = 'active'))
    || case when v_owner then jsonb_build_object(
      'plan', (select jsonb_build_object('name', p.name, 'monthly_price', p.monthly_price, 'ai_plan', a.name)
               from public.subscription_plans p left join public.ai_plans a on a.code = p.ai_plan_code where p.code = s.plan_code),
      'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'amount', y.amount, 'months', y.months, 'paid_on', y.paid_on,
                     'period_from', y.period_from, 'period_to', y.period_to, 'plan', p.name, 'correction', y.corrects is not null) order by y.created_at desc, y.id), '[]')
                   from public.subscription_payments y join public.subscription_plans p on p.code = y.plan_code where y.center_id = p_center)) else '{}' end;
end $$;

-- For /platform: plans, every centre with its state, and totals without demos.
create function public.platform_centers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  return (
    with c as (
      select c.id, c.name, c.slug, c.created_at, c.is_demo, s.state, s.plan_code, s.is_trial, s.period_start, s.period_end, s.student_limit,
             (select n.note from public.center_subscriptions n where n.center_id = c.id) as note,
             (select count(*) from public.students st where st.center_id = c.id and st.status = 'active') as students,
             (select m.full_name from public.memberships m where m.center_id = c.id and m.role = 'owner' and m.status = 'active' order by m.created_at limit 1) as owner
      from public.centers c left join lateral app.subscription_state(c.id) s on true)
    select jsonb_build_object(
      'plans', (select coalesce(jsonb_agg(to_jsonb(p) - 'updated_by' order by p.monthly_price, p.code), '[]') from public.subscription_plans p),
      'centers', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('payments', (
          select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'amount', y.amount, 'months', y.months, 'paid_on', y.paid_on, 'period_from', y.period_from,
              'period_to', y.period_to, 'plan_code', y.plan_code, 'note', y.note, 'corrects', y.corrects,
              'corrected', exists (select 1 from public.subscription_payments z where z.corrects = y.id)) order by y.created_at desc, y.id), '[]')
          from public.subscription_payments y where y.center_id = c.id)) order by c.is_demo, c.name), '[]') from c),
      'totals', (select jsonb_build_object('centers', count(*), 'students', coalesce(sum(c.students), 0),
          'active', count(*) filter (where c.state = 'active'), 'trial', count(*) filter (where c.state = 'trial'),
          'grace', count(*) filter (where c.state = 'grace'), 'expired', count(*) filter (where c.state = 'expired'),
          'not_set', count(*) filter (where c.state is null),
          'received', (select coalesce(sum(y.amount), 0) from public.subscription_payments y join c r on r.id = y.center_id and not r.is_demo
                        where y.paid_on >= date_trunc('month', now() at time zone 'Asia/Tashkent')::date))
        from c where not c.is_demo)));
end $$;

-- =====================================================================
-- B. Onboarding
-- =====================================================================
create function public.onboarding_status(p_center uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  return (select jsonb_build_object(
    'dismissed', c.onboarding_dismissed_at is not null,
    'branch',     exists (select 1 from public.branches where center_id = c.id),
    'room',       exists (select 1 from public.rooms where center_id = c.id),
    'course',     exists (select 1 from public.courses where center_id = c.id),
    'staff',      exists (select 1 from public.memberships m where m.center_id = c.id and m.role in ('admin', 'academic_manager', 'mentor') and m.status <> 'suspended'
                    and not exists (select 1 from public.memberships o where o.center_id = c.id and o.role = 'owner' and o.user_id = m.user_id)),   -- not the owner's own second role
    'group',      exists (select 1 from public.groups where center_id = c.id),
    'students',   exists (select 1 from public.students where center_id = c.id),
    'telegram',   exists (select 1 from public.telegram_links where center_id = c.id and revoked_at is null),
    'attendance', exists (select 1 from public.attendance_records where center_id = c.id))
    from public.centers c where c.id = p_center);
end $$;

create function public.dismiss_onboarding(p_center uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  update public.centers set onboarding_dismissed_at = now() where id = p_center and onboarding_dismissed_at is null;
end $$;

-- =====================================================================
-- C. Demo workspaces
-- =====================================================================
-- Decided when the centre is made. Nobody can turn a real centre into a
-- demo (and then delete it), or a demo into a real one.
create function app.is_demo_fixed() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'a centre cannot become a demo or stop being one' using errcode = '42501';
end $$;
create trigger centers_is_demo_fixed before update on public.centers
  for each row when (old.is_demo is distinct from new.is_demo) execute function app.is_demo_fixed();

-- no Telegram
do $p$ begin
  perform app.p7_patch('app.tg_queue_notification()', $o$if not app.tg_kind_wanted(new.data->>'kind') then return new; end if;$o$,
    $n$if not app.tg_kind_wanted(new.data->>'kind') then return new; end if;
  if exists (select 1 from public.centers where id = new.center_id and is_demo) then return new; end if;   -- 0087$n$);
  perform app.p7_patch('public.issue_telegram_link(uuid)', $o$not app.is_admin(g.center_id) then perform app.forbid(); end if;$o$,
    $n$not app.is_admin(g.center_id) then perform app.forbid(); end if;
  if exists (select 1 from public.centers where id = g.center_id and is_demo) then
    raise exception 'A demo workspace does not send Telegram messages.' using hint = 'subscription';
  end if;$n$);
  -- no paid AI, whatever the default plan is: every claim asks ai_limits
  perform app.p7_patch('app.ai_limits(uuid)', $o$case when not x.configured then 'no_plan'$o$,
    $n$case when not x.configured or exists (select 1 from public.centers dc where dc.id = p_center and dc.is_demo) then 'no_plan'$n$);
  -- not in the platform's figures
  perform app.p7_patch('public.platform_ai_usage(date, date)', $o$cross join lateral app.ai_limits(c.id) e) x$o$,
    $n$cross join lateral app.ai_limits(c.id) e where not c.is_demo) x$n$);
end $p$;

-- True only inside app.demo_wipe, for that demo's own rows.
create function app.demo_wiping(p_center uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(current_setting('app.demo_wipe', true), '') = p_center::text
     and exists (select 1 from public.centers where id = p_center and is_demo);
$$;
-- Payments and expenses can never be deleted; a demo's fictional ones can, with the demo.
do $p$ begin
  perform app.p7_patch('app.block_mutation()', $o$begin
  raise$o$, $n$begin
  if tg_op = 'DELETE' and tg_table_name = 'payments' then
    if app.demo_wiping(old.center_id) then return old; end if;   -- 0087
  end if;
  raise$n$);
  perform app.p7_patch('app.expenses_guard()', $o$if tg_op = 'DELETE' then raise$o$,
    $n$if tg_op = 'DELETE' and app.demo_wiping(old.center_id) then return old; end if;   -- 0087
  if tg_op = 'DELETE' then raise$n$);
end $p$;

-- Everything of one demo except its centers row and the audit log. Every
-- statement is "where center_id = this demo"; that it is a demo is checked
-- first, on a locked row. Tables are found by their center_id column, so a
-- later feature's table is covered; the order is found by trying.
create function app.demo_wipe(p_center uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_demo boolean; t text; v_n bigint; v_gone bigint; v_stuck text[];
begin
  select is_demo into v_demo from public.centers where id = p_center for update;
  if v_demo is distinct from true then perform app.forbid('this is not a demo workspace'); end if;
  perform set_config('app.cleanup', 'on', true), set_config('app.demo_wipe', p_center::text, true);
  for i in 1..15 loop
    v_gone := 0; v_stuck := '{}';
    for t in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'center_id' and not a.attisdropped
              where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not in ('centers', 'audit_log') order by c.relname loop
      begin
        execute format('delete from public.%I where center_id = $1', t) using p_center;
        get diagnostics v_n = row_count;
        v_gone := v_gone + v_n;
      exception when foreign_key_violation then
        v_stuck := v_stuck || t;
      end;
    end loop;
    exit when v_gone = 0;
  end loop;
  perform set_config('app.cleanup', '', true), set_config('app.demo_wipe', '', true);
  if v_gone > 0 or cardinality(v_stuck) > 0 then raise exception 'the demo could not be emptied: %', array_to_string(v_stuck, ', '); end if;
end $$;

-- Fictional data. p_user is the owner, and has the other staff roles too, so
-- the role switcher shows each of them.
create function app.demo_fill(p_center uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := app.center_today(p_center); v_tz text; v_name text;
  m_owner uuid; m_admin uuid; m_acad uuid; m_me uuid; m_two uuid; m_three uuid;
  b1 uuid; b2 uuid; r uuid[]; c_ielts uuid; c_top uuid; c_general uuid; g uuid[]; v_g uuid; v_s uuid; v_e uuid; v_inv record;
  v_mentor uuid; v_days int[]; v_start time; v_fee bigint; v_n int := 0; v_seq int := 0; v_a uuid; v_hw uuid; v_mock uuid; i int; k int;
  v_first text[] := array['Aziza','Bekzod','Charos','Doniyor','Elnora','Farrux','Gulnoza','Husan','Iroda','Jahongir','Kamola','Laziz','Madina','Nodir',
                          'Oysha','Pulat','Rayhona','Sardor','Tahmina','Umid','Vazira','Yulduz','Zafar','Shahlo','Anvar','Barno','Diyor','Feruza'];
begin
  select timezone into v_tz from public.centers where id = p_center;
  update public.centers set coins_enabled = true, weekly_report = false, assessment_enabled = false, receipt_seq = 0,
         onboarding_dismissed_at = now(), address = 'Fictional address, Tashkent' where id = p_center;
  select coalesce(nullif(btrim(full_name), ''), 'Jamy demo') into v_name from public.profiles where id = p_user;
  v_name := coalesce(v_name, 'Jamy demo');
  insert into public.memberships (center_id, user_id, role, status, full_name) values (p_center, p_user, 'owner', 'active', v_name) returning id into m_owner;
  insert into public.memberships (center_id, user_id, role, status, full_name) values (p_center, p_user, 'admin', 'active', v_name) returning id into m_admin;
  insert into public.memberships (center_id, user_id, role, status, full_name) values (p_center, p_user, 'academic_manager', 'active', v_name) returning id into m_acad;
  insert into public.memberships (center_id, user_id, role, status, full_name) values (p_center, p_user, 'mentor', 'active', v_name) returning id into m_me;
  -- fictional colleagues: never signed in, and without a code nobody can
  insert into public.memberships (center_id, role, status, full_name, invited_by) values (p_center, 'mentor', 'invited', 'Nodira (demo mentor)', m_owner) returning id into m_two;
  insert into public.memberships (center_id, role, status, full_name, invited_by) values (p_center, 'mentor', 'invited', 'Jasur (demo mentor)', m_owner) returning id into m_three;

  insert into public.branches (center_id, name, address) values (p_center, 'Chilonzor (demo)', 'Fictional street 1') returning id into b1;
  insert into public.branches (center_id, name, address) values (p_center, 'Yunusobod (demo)', 'Fictional street 2') returning id into b2;
  with x as (insert into public.rooms (center_id, branch_id, name, capacity) values
    (p_center, b1, 'Room 1', 12), (p_center, b1, 'Room 2', 10), (p_center, b2, 'Room 3', 14) returning id, name) select array_agg(id order by name) into r from x;
  insert into public.courses (center_id, name, code, level, duration_weeks, default_monthly_fee) values (p_center, 'IELTS Foundation (demo)', 'DEMO-IELTS', 'B1', 24, 600000) returning id into c_ielts;
  insert into public.courses (center_id, name, code, level, duration_weeks, default_monthly_fee) values (p_center, 'IELTS 7.0 (demo)', 'DEMO-IELTS7', 'B2', 16, 800000) returning id into c_top;
  insert into public.courses (center_id, name, code, level, duration_weeks, default_monthly_fee) values (p_center, 'General English (demo)', 'DEMO-GE', 'A2', 24, 450000) returning id into c_general;

  for k in 1..4 loop
    v_mentor := case k when 3 then m_two when 4 then m_three else m_me end;
    v_days := case when k % 2 = 1 then array[1, 3, 5] else array[2, 4, 6] end;
    v_start := case k when 1 then '09:00' when 2 then '18:00' when 3 then '15:00' else '10:00' end::time;
    v_fee := case k when 1 then 600000 when 2 then 800000 when 3 then 450000 else 600000 end;
    insert into public.groups (center_id, branch_id, course_id, mentor_id, room_id, name, capacity, start_date)
    values (p_center, case when k = 3 then b2 else b1 end, case k when 2 then c_top when 3 then c_general else c_ielts end, v_mentor,
            case k when 3 then r[3] when 4 then r[2] else r[1] end,
            case k when 1 then 'IELTS Morning' when 2 then 'IELTS 7.0 Evening' when 3 then 'General English' else 'IELTS Weekend' end || ' (demo)', 10, v_today - 60)
    returning id into v_g;
    g := g || v_g;
    insert into public.group_schedule_slots (center_id, group_id, weekday, start_time, end_time)
      select p_center, v_g, d, v_start, v_start + interval '90 minutes' from unnest(v_days) d;
    insert into public.lessons (center_id, group_id, mentor_id, room_id, starts_at, ends_at, status)
      select p_center, v_g, v_mentor, gr.room_id, (d.day + v_start) at time zone v_tz, (d.day + v_start + interval '90 minutes') at time zone v_tz, 'held'
        from public.groups gr, generate_series((v_today - 35)::timestamp, (v_today - 1)::timestamp, interval '1 day') d(day)
       where gr.id = v_g and extract(isodow from d.day)::int = any (v_days);
    perform app.extend_group_lessons(v_g, v_today + 27);

    for i in 1..7 loop
      v_n := v_n + 1;
      insert into public.students (center_id, branch_id, full_name, phone, status, joined_on)
      values (p_center, case when k = 3 then b2 else b1 end, v_first[v_n] || ' (demo)', '+998 00 000 00 ' || lpad(v_n::text, 2, '0'), 'active', v_today - 45)
      returning id into v_s;
      insert into public.guardians (center_id, student_id, full_name, phone, relationship, is_primary)
      values (p_center, v_s, 'Parent of ' || v_first[v_n] || ' (demo)', '+998 00 000 01 ' || lpad(v_n::text, 2, '0'), case when v_n % 2 = 0 then 'father' else 'mother' end, true);
      insert into public.enrollments (center_id, student_id, group_id, monthly_fee, discount_percent, due_day, start_date)
      values (p_center, v_s, v_g, v_fee, case when v_n % 9 = 0 then 10 else 0 end, 5, v_today - 45) returning id into v_e;
      perform app.add_activity(p_center, v_s, 'enrollment', 'Enrolled', (select name from public.groups where id = v_g), m_admin, v_e);
      -- last month paid by nearly everyone, this month by about half
      perform app.issue_invoice(v_e, (date_trunc('month', v_today) - interval '1 month')::date);
      perform app.issue_invoice(v_e, v_today);
      for v_inv in select x.id, x.amount, x.period from public.invoices x where x.enrollment_id = v_e order by x.period loop
        if (case when v_inv.period < date_trunc('month', v_today)::date then v_n % 8 <> 0 else v_n % 2 = 0 end) then
          v_seq := v_seq + 1;
          insert into public.payments (center_id, student_id, invoice_id, kind, amount, method, receipt_no, received_by, note, paid_at)
          values (p_center, v_s, v_inv.id, 'payment', v_inv.amount, case v_n % 3 when 0 then 'cash' when 1 then 'card' else 'bank_transfer' end::public.payment_method,
                  'R-' || lpad(v_seq::text, 6, '0'), m_admin, 'Demo payment', least(v_inv.period + 3 + v_n % 5 + time '11:00', now() at time zone v_tz) at time zone v_tz);
        end if;
      end loop;
    end loop;

    -- mostly present; the third student of each group stopped coming
    insert into public.attendance_records (center_id, lesson_id, student_id, status, marked_by, marked_at)
      select p_center, l.id, e.student_id,
             case when e.rn = 3 and l.ln <= 4 then 'absent' when (e.rn * 5 + l.ln) % 11 = 0 then 'absent' when (e.rn * 3 + l.ln) % 9 = 0 then 'late'
                  when (e.rn + l.ln) % 17 = 0 then 'excused' else 'present' end::public.attendance_status,
             v_mentor, l.ends_at
        from (select id, ends_at, row_number() over (order by starts_at desc) as ln from public.lessons where group_id = v_g and status = 'held') l,
             (select en.student_id, row_number() over (order by s.phone) as rn from public.enrollments en join public.students s on s.id = en.student_id where en.group_id = v_g) e;
  end loop;
  update public.centers set receipt_seq = v_seq where id = p_center;

  -- homework: one marked by the key, one written and waiting for the mentor
  for k in 1..2 loop
    insert into public.assignments (center_id, title, skill, level, source, content, status, created_by, approved_by, approved_at)
    values (p_center, 'Reading: a market town (demo ' || k || ')', 'reading', 'B1', 'upload', jsonb_build_object('groups', '[]'::jsonb,
        'passage', 'Every Sunday the square of a small invented town fills with stalls. Farmers bring melons, bread and honey, and visitors come from the villages around it.',
        'questions', jsonb_build_array(jsonb_build_object('id', 'q1', 'type', 'tfng', 'prompt', 'The market is held every day.'),
                                       jsonb_build_object('id', 'q2', 'type', 'gap', 'prompt', 'Farmers bring melons, ____ and honey.', 'max_words', 1))),
      'approved', m_me, m_acad, now() - interval '12 days') returning id into v_a;
    insert into public.assignment_keys (assignment_id, center_id, answers) values (v_a, p_center, '{"q1": {"answer": "false"}, "q2": {"accepted": ["bread"]}}');
    insert into public.homework (center_id, assignment_id, group_id, assigned_by, assigned_at, due_at)
      values (p_center, v_a, g[k], m_me, now() - interval '10 days', now() - interval '5 days') returning id into v_hw;
    insert into public.submissions (center_id, homework_id, student_id, status, answers, score, started_at, submitted_at, reviewed_at)
      select p_center, v_hw, x.student_id, case when x.rn = 3 then 'not_started' else 'reviewed' end::public.submission_status,
             case when x.rn = 3 then '{}'::jsonb else jsonb_build_object('q1', case when x.rn % 3 = 1 then 'true' else 'false' end, 'q2', 'bread') end,
             case when x.rn = 3 then null when x.rn % 3 = 1 then 50 else 100 end,
             case when x.rn <> 3 then now() - interval '7 days' end, case when x.rn <> 3 then now() - interval '6 days' end, case when x.rn <> 3 then now() - interval '6 days' end
        from (select student_id, row_number() over (order by student_id) as rn from public.enrollments where group_id = g[k]) x;

    insert into public.assignments (center_id, title, skill, level, source, content, status, created_by, approved_by, approved_at)
    values (p_center, 'Writing: my town (demo ' || k || ')', 'writing', 'B1', 'upload', jsonb_build_object('groups', '[]'::jsonb,
        'questions', jsonb_build_array(jsonb_build_object('id', 'w1', 'type', 'open', 'prompt', 'Describe the town where you live. Write at least 120 words.', 'marks', 10, 'task', 'writing_practice'))),
      'approved', m_me, m_acad, now() - interval '3 days') returning id into v_a;
    insert into public.assignment_keys (assignment_id, center_id, answers) values (v_a, p_center, '{}');
    insert into public.homework (center_id, assignment_id, group_id, assigned_by, assigned_at, due_at)
      values (p_center, v_a, g[k], m_me, now() - interval '2 days', now() + interval '3 days') returning id into v_hw;
    insert into public.submissions (center_id, homework_id, student_id, status, answers, started_at, submitted_at)
      select p_center, v_hw, x.student_id, case when x.rn <= 3 then 'submitted' else 'not_started' end::public.submission_status,
             case when x.rn <= 3 then '{"w1": "My town is small and green. There is a river, an old bridge and a park where my friends and I walk in the evening. (Demo answer)"}'::jsonb else '{}'::jsonb end,
             case when x.rn <= 3 then now() - interval '1 day' end, case when x.rn <= 3 then now() - interval '20 hours' end
        from (select student_id, row_number() over (order by student_id) as rn from public.enrollments where group_id = g[k]) x;

    -- mocks: one with results sent, one next week
    insert into public.mock_sessions (center_id, group_id, name, modules, scheduled_at, room_id, examiner_id, status)
      values (p_center, g[k], 'Mock test (demo ' || k || ')', '{reading,listening,writing,speaking}', now() - interval '9 days', r[1], m_me, 'completed') returning id into v_mock;
    insert into public.mock_results (center_id, mock_session_id, student_id, status, reading_band, listening_band, writing_band, speaking_band, notes, released_at)
      select p_center, v_mock, x.student_id, 'completed', 5 + k * 0.5 + (x.rn % 3) * 0.5, 5.5 + k * 0.5 + (x.rn % 2) * 0.5, 5 + k * 0.5, 5 + k * 0.5 + (x.rn % 4) * 0.5,
             'Demo result', now() - interval '7 days'
        from (select student_id, row_number() over (order by student_id) as rn from public.enrollments where group_id = g[k]) x;
    insert into public.mock_sessions (center_id, group_id, name, modules, scheduled_at, room_id, examiner_id, status)
      values (p_center, g[k], 'Next mock (demo ' || k || ')', '{reading,listening,writing,speaking}', now() + interval '6 days', r[1], m_me, 'scheduled') returning id into v_mock;
    insert into public.mock_results (center_id, mock_session_id, student_id) select p_center, v_mock, student_id from public.enrollments where group_id = g[k];
  end loop;

  insert into public.leads (center_id, branch_id, full_name, phone, source, stage, lost_reason, course_id, next_follow_up_on, created_at) values
    (p_center, b1, 'Kamron (demo lead)',  '+998 00 000 02 01', 'instagram', 'new', null, c_ielts, v_today, now() - interval '1 day'),
    (p_center, b1, 'Lola (demo lead)',    '+998 00 000 02 02', 'telegram', 'contacted', null, c_top, v_today + 1, now() - interval '3 days'),
    (p_center, b2, 'Murod (demo lead)',   '+998 00 000 02 03', 'referral', 'contacted', null, c_general, v_today - 1, now() - interval '6 days'),
    (p_center, b2, 'Nilufar (demo lead)', '+998 00 000 02 04', 'walk_in', 'trial_attended', null, c_general, v_today, now() - interval '8 days'),
    (p_center, b1, 'Otabek (demo lead)',  '+998 00 000 02 05', 'website', 'lost', 'schedule', c_ielts, null, now() - interval '20 days');
  insert into public.expenses (center_id, spent_on, category, amount, description, created_by) values
    (p_center, greatest(date_trunc('month', v_today)::date, date '2020-01-01'), 'rent', 6000000, 'Demo: rent of both branches', m_owner),
    (p_center, v_today, 'supplies', 450000, 'Demo: books and paper', m_owner),
    (p_center, v_today, 'marketing', 900000, 'Demo: Instagram advertising', m_owner);
  insert into public.chat_messages (center_id, thread_id, sender_id, sender_name, sender_role, body)
    select p_center, t.id, m_me, v_name, 'mentor', 'Welcome to the group! Homework is in the Homework tab; write here if a task is not clear. (Demo message)'
      from public.chat_threads t where t.group_id = any (g[1:2]);
  update public.chat_threads t set last_seq = m.seq, last_message_at = m.created_at from public.chat_messages m where m.thread_id = t.id and t.center_id = p_center;
end $$;

create function public.platform_create_demo(p_name text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := coalesce(nullif(btrim(p_name), ''), 'Jamy demo');
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if length(v_name) not between 2 and 100 then raise exception 'Enter a name of 2 to 100 characters.' using hint = 'subscription'; end if;
  insert into public.centers (name, slug, is_demo)
  values (v_name, 'demo-' || encode(extensions.gen_random_bytes(5), 'hex'), true) returning id into v_id;
  perform app.demo_fill(v_id, app.current_uid());
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (v_id, app.current_uid(), 'centers', v_id, 'demo_create', jsonb_build_object('name', v_name));
  return v_id;
end $$;

-- Back to the first day's data, for the same owner.
create function public.platform_reset_demo(p_center uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  select user_id into v_user from public.memberships where center_id = p_center and role = 'owner' and status = 'active' order by created_at limit 1;
  perform app.demo_wipe(p_center);
  perform app.demo_fill(p_center, coalesce(v_user, app.current_uid()));
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action) values (p_center, app.current_uid(), 'centers', p_center, 'demo_reset');
end $$;

create function public.platform_delete_demo(p_center uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  perform app.demo_wipe(p_center);
  delete from public.centers where id = p_center and is_demo;
  get diagnostics v_n = row_count;
  if v_n <> 1 then perform app.forbid('this is not a demo workspace'); end if;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action) values (p_center, app.current_uid(), 'centers', p_center, 'demo_delete');
end $$;

-- =====================================================================
-- Access
-- =====================================================================
revoke all on function app.subscription_state(uuid), app.subscription_guard(), app.subscription_ai(uuid), app.subscription_center(uuid),
  app.is_demo_fixed(), app.demo_wiping(uuid), app.demo_wipe(uuid), app.demo_fill(uuid, uuid) from public, anon, authenticated;
do $$ declare f regprocedure; begin
  foreach f in array array[
    'public.platform_save_plan(text, text, bigint, int, text, boolean)', 'public.platform_set_subscription(uuid, text, boolean, date, date, text)',
    'public.platform_remove_subscription(uuid)', 'public.platform_record_subscription_payment(uuid, bigint, int, date, text)',
    'public.platform_correct_subscription_payment(uuid, text)', 'public.subscription_view(uuid)', 'public.platform_centers()',
    'public.onboarding_status(uuid)', 'public.dismiss_onboarding(uuid)', 'public.platform_create_demo(text)',
    'public.platform_reset_demo(uuid)', 'public.platform_delete_demo(uuid)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

drop function app.p7_patch(regprocedure, text, text);
