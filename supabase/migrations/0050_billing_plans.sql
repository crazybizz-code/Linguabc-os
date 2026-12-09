-- 0050: billing plans besides monthly — lesson packages and whole-course prices.
--
-- Every enrolment still starts monthly (enroll_student, the wizard, leads and
-- the Excel import are unchanged). An owner or admin then switches it with
-- set_billing_plan:
--
--   monthly  as before: one invoice per calendar month (auto-billing, "Bill
--            <month>"). Nothing about monthly billing changes.
--   package  a price for N lessons. The first package is invoiced when the
--            plan starts; the next one when the student has `package_notice`
--            lessons left (centre setting, default 2). Which lessons use up
--            a package is a centre setting: every held lesson, held lessons
--            except excused absences (default), or only lessons attended.
--   course   one price for the whole course, as one invoice or split into
--            up to 12 monthly instalments, all issued when the plan starts.
--
-- Switching voids this enrolment's unpaid invoices from the switch month on,
-- with the reason; earlier invoices stay owed. Invoices that
-- already carry money (payments or credits) are kept and listed, so the
-- owner can refund or credit them; nothing with money is ever voided here.
-- The enrolment's discount applies to plan prices too.
--
-- Rollback: supabase/rollback/0050_billing_plans.down.sql

create type public.billing_mode as enum ('monthly','package','course');
create type public.package_counting as enum ('held','held_except_excused','attended');

alter table public.centers
  add column package_counting public.package_counting not null default 'held_except_excused',
  add column package_notice smallint not null default 2 check (package_notice between 0 and 10);

alter table public.enrollments
  add column billing_mode    public.billing_mode not null default 'monthly',
  add column plan_price      bigint check (plan_price between 1 and 100000000000),
  add column package_lessons smallint check (package_lessons between 1 and 200),
  add column instalments     smallint check (instalments between 1 and 12),
  add column plan_started_on date,
  add column plan_set_at     timestamptz,
  add constraint enrollments_plan_check check (case billing_mode
    when 'monthly' then true
    when 'package' then plan_price is not null and package_lessons is not null and plan_started_on is not null and plan_set_at is not null
    when 'course'  then plan_price is not null and instalments is not null and plan_started_on is not null and plan_set_at is not null
  end);

-- Package and course invoices can share a month with each other, so the
-- one-invoice-per-month rule now applies to monthly invoices only.
alter table public.invoices
  add column kind    public.billing_mode not null default 'monthly',
  add column seq     smallint,             -- package number or instalment number
  add column of_n    smallint,             -- instalments in the course plan
  add column lessons smallint,             -- lessons a package covers
  -- voided by a plan change: the month can be billed again if the student comes back to monthly
  add column superseded boolean not null default false,
  add constraint invoices_kind_check check (
    (kind = 'monthly' and seq is null and of_n is null and lessons is null)
    or (kind = 'package' and seq is not null and of_n is null and lessons is not null)
    or (kind = 'course'  and seq is not null and of_n is not null and lessons is null));
alter table public.invoices drop constraint invoices_enrollment_id_period_key;
create unique index invoices_monthly_period on public.invoices (enrollment_id, period) where kind = 'monthly' and not superseded;
create unique index invoices_plan_seq on public.invoices (enrollment_id, kind, seq) where kind <> 'monthly';

-- Same columns as 0048, plus what the invoice is for (appended at the end).
create or replace view public.invoice_balances with (security_invoker = true) as
select i.id, i.center_id, i.student_id, i.enrollment_id, i.period, i.due_date, i.amount,
       coalesce(p.net_paid, 0)                         as paid,
       i.amount - coalesce(p.net_paid, 0) - c.credited as balance,
       case
         when i.status = 'void'                                   then 'void'
         when coalesce(p.net_paid, 0) + c.credited >= i.amount    then 'paid'
         when i.due_date < current_date                           then 'overdue'
         when coalesce(p.net_paid, 0) + c.credited > 0            then 'partial'
         else 'pending'
       end as payment_status,
       c.credited,
       i.kind, i.seq, i.of_n, i.lessons
from public.invoices i
left join lateral (
  select sum(case when kind = 'payment' then amount else -amount end) as net_paid
  from public.payments where invoice_id = i.id
) p on true
cross join lateral (select app.invoice_credited(i.id) as credited) c;

-- ------------------------------------------------------------- monthly
-- 0008's issue_invoice, unchanged except: an enrolment on another plan gets
-- no monthly invoice, the conflict target names the monthly-only index, and
-- 0035's rule is kept when 0035 is present: no invoice for a month already
-- billed before a transfer (checked dynamically so either merge order works).
create or replace function app.issue_invoice(p_enrollment uuid, p_period date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_e public.enrollments; v_id uuid; v_period date := date_trunc('month', p_period)::date; v_billed boolean;
begin
  select * into v_e from public.enrollments where id = p_enrollment;
  if v_e.billing_mode <> 'monthly' then return null; end if;
  if to_regprocedure('app.period_billed_via_transfer(uuid,date)') is not null then
    execute 'select app.period_billed_via_transfer($1, $2)' into v_billed using p_enrollment, v_period;
    if v_billed then return null; end if;
  end if;
  insert into public.invoices (center_id, student_id, enrollment_id, period, amount, due_date)
  values (v_e.center_id, v_e.student_id, v_e.id, v_period,
          round(v_e.monthly_fee * (100 - v_e.discount_percent) / 100)::bigint,
          greatest(v_period + (v_e.due_day - 1), v_e.start_date))
  on conflict (enrollment_id, period) where kind = 'monthly' and not superseded do nothing
  returning id into v_id;
  return v_id;
end $$;

-- A fee change (0045) is a monthly idea; other plans change their plan.
create function app.fee_change_monthly_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select billing_mode from public.enrollments where id = new.enrollment_id) <> 'monthly' then
    raise exception 'this student is on a package or course plan: change the billing plan instead';
  end if;
  return new;
end $$;
create trigger enrollment_fee_changes_monthly_only before insert on public.enrollment_fee_changes
  for each row execute function app.fee_change_monthly_only();

-- ------------------------------------------------------------- packages
create function app.center_today_of(p_center uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select timezone from public.centers where id = p_center), 'Asia/Tashkent'))::date;
$$;

-- Lessons used and lessons paid for on the current package plan.
create function app.package_usage(p_enrollment uuid)
returns table (used int, covered int, lessons_left int)
language sql stable security definer set search_path = '' as $$
  with e as (
    select e.*, c.timezone as tz, c.package_counting as counting
    from public.enrollments e join public.centers c on c.id = e.center_id
    where e.id = p_enrollment and e.billing_mode = 'package'
  ),
  u as (
    select count(*)::int as n from e
    join public.lessons l on l.group_id = e.group_id and l.status = 'held'
     and (l.starts_at at time zone e.tz)::date >= greatest(e.start_date, e.plan_started_on)
     and (e.end_date is null or (l.starts_at at time zone e.tz)::date <= e.end_date)
    left join public.attendance_records a on a.lesson_id = l.id and a.student_id = e.student_id
    where case e.counting
            when 'held' then true
            when 'held_except_excused' then a.status is distinct from 'excused'
            else a.status in ('present','late') end
  ),
  c as (
    select coalesce(sum(i.lessons), 0)::int as n from e
    join public.invoices i on i.enrollment_id = e.id and i.kind = 'package' and i.status <> 'void'
     and i.created_at >= e.plan_set_at
  )
  select u.n, c.n, c.n - u.n from u, c where exists (select 1 from e);
$$;

-- Issue the next package when the student is down to the notice threshold.
-- At most one package per call; called after each held lesson and attendance mark.
create function app.bill_package(p_enrollment uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_e public.enrollments; v_u record; v_notice int; v_today date; v_seq int; v_id uuid;
begin
  select * into v_e from public.enrollments where id = p_enrollment for update;
  if v_e.id is null or v_e.billing_mode <> 'package' or v_e.status <> 'active' then return null; end if;
  select * into v_u from app.package_usage(p_enrollment);
  -- never so high that a fresh package is already "running out"
  select least(package_notice, v_e.package_lessons - 1) into v_notice from public.centers where id = v_e.center_id;
  if v_u.covered > 0 and v_u.lessons_left > v_notice then return null; end if;
  v_today := app.center_today_of(v_e.center_id);
  select coalesce(max(seq), 0) + 1 into v_seq from public.invoices where enrollment_id = v_e.id and kind = 'package';
  insert into public.invoices (center_id, student_id, enrollment_id, period, amount, due_date, kind, seq, lessons)
  values (v_e.center_id, v_e.student_id, v_e.id, date_trunc('month', v_today)::date,
          round(v_e.plan_price * (100 - v_e.discount_percent) / 100)::bigint,
          greatest(v_today, v_e.plan_started_on) + 3, 'package', v_seq, v_e.package_lessons)
  returning id into v_id;
  perform app.add_activity(v_e.center_id, v_e.student_id, 'payment', 'Package invoiced',
    format('Package %s · %s lessons · %s UZS', v_seq, v_e.package_lessons,
           round(v_e.plan_price * (100 - v_e.discount_percent) / 100)::bigint), null, v_id);
  return v_id;
end $$;

create function app.bill_packages_after_lesson() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_e uuid;
begin
  for v_e in select e.id from public.enrollments e
              where e.group_id = new.group_id and e.status = 'active' and e.billing_mode = 'package'
              order by e.id loop
    perform app.bill_package(v_e);
  end loop;
  return null;
end $$;
create trigger lessons_bill_packages after insert or update of status on public.lessons
  for each row when (new.status = 'held') execute function app.bill_packages_after_lesson();

create function app.bill_package_after_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_e uuid;
begin
  for v_e in select e.id from public.enrollments e join public.lessons l on l.group_id = e.group_id
              where l.id = new.lesson_id and l.status = 'held' and e.student_id = new.student_id
                and e.status = 'active' and e.billing_mode = 'package' loop
    perform app.bill_package(v_e);
  end loop;
  return null;
end $$;
create trigger attendance_bill_packages after insert or update of status on public.attendance_records
  for each row execute function app.bill_package_after_attendance();

-- ------------------------------------------------------------- course
create function app.issue_course(p_enrollment uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v_e public.enrollments; v_total bigint; v_each bigint; v_seq int; v_period date; i int;
begin
  select * into v_e from public.enrollments where id = p_enrollment;
  v_total := round(v_e.plan_price * (100 - v_e.discount_percent) / 100)::bigint;
  v_each := v_total / v_e.instalments;
  select coalesce(max(seq), 0) into v_seq from public.invoices where enrollment_id = v_e.id and kind = 'course';
  for i in 1 .. v_e.instalments loop
    v_period := (date_trunc('month', v_e.plan_started_on) + make_interval(months => i - 1))::date;
    insert into public.invoices (center_id, student_id, enrollment_id, period, amount, due_date, kind, seq, of_n)
    values (v_e.center_id, v_e.student_id, v_e.id, v_period,
            case when i = 1 then v_total - v_each * (v_e.instalments - 1) else v_each end,
            greatest(v_period + (v_e.due_day - 1), v_e.plan_started_on), 'course', v_seq + i, v_e.instalments);
  end loop;
  return v_e.instalments;
end $$;

-- ------------------------------------------------------------- RPCs
create function public.set_billing_plan(
  p_enrollment uuid, p_mode public.billing_mode, p_price bigint, p_reason text,
  p_package_lessons smallint default null, p_instalments smallint default null, p_start date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_e public.enrollments; v_by uuid; v_start date; v_from date; v_today date;
  v_inv record; v_voided int := 0; v_kept jsonb := '[]'; v_issued int := 0; v_group text;
begin
  select * into v_e from public.enrollments where id = p_enrollment for update;
  if v_e.id is null or not app.is_admin(v_e.center_id) then perform app.forbid(); end if;
  if v_e.status <> 'active' then raise exception 'only an active enrolment can change its billing plan'; end if;
  if p_mode is null then raise exception 'choose a billing plan'; end if;
  if p_mode = 'monthly' and v_e.billing_mode = 'monthly' then
    raise exception 'already monthly: change the fee instead';
  end if;
  if p_price is null or p_price < 1 or p_price > 100000000000 then raise exception 'enter the price'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'give a reason'; end if;
  if p_mode = 'package' and (p_package_lessons is null or p_package_lessons not between 1 and 200) then
    raise exception 'a package has 1 to 200 lessons';
  end if;
  if p_mode = 'course' and (p_instalments is null or p_instalments not between 1 and 12) then
    raise exception 'split the course into 1 to 12 payments';
  end if;
  v_today := app.center_today_of(v_e.center_id);
  if coalesce(p_start, v_today) < date_trunc('month', v_today)::date then raise exception 'a plan can start this month at the earliest'; end if;
  v_start := greatest(coalesce(p_start, v_today), v_e.start_date);
  if v_start > v_today + 92 then raise exception 'a plan can start at most three months ahead'; end if;
  v_from := date_trunc('month', v_start)::date;
  v_by := app.my_staff_membership(v_e.center_id);

  -- Unpaid invoices from the switch month on are voided; earlier ones stay
  -- owed. Anything with money on it is kept and reported.
  for v_inv in
    select b.id, b.period, b.kind, b.seq, b.amount, b.paid, b.credited from public.invoice_balances b
     where b.enrollment_id = v_e.id and b.payment_status <> 'void'
       and b.period >= v_from
     order by b.period, b.seq
  loop
    if v_inv.paid = 0 and v_inv.credited = 0 then
      update public.invoices
         set status = 'void', void_reason = left('Billing plan changed: ' || trim(p_reason), 300), voided_at = now(), voided_by = v_by,
             superseded = true
       where id = v_inv.id;
      -- lessons already held in a voided monthly invoice's month must be paid for by the new plan
      if v_inv.kind = 'monthly' and v_inv.period < v_start then v_start := greatest(v_inv.period, v_e.start_date); end if;
      v_voided := v_voided + 1;
    else
      v_kept := v_kept || jsonb_build_object('invoice_id', v_inv.id, 'period', v_inv.period, 'kind', v_inv.kind,
                                             'seq', v_inv.seq, 'amount', v_inv.amount, 'paid', v_inv.paid + v_inv.credited);
    end if;
  end loop;

  update public.enrollments set
    billing_mode = p_mode,
    monthly_fee = case when p_mode = 'monthly' then p_price else monthly_fee end,
    plan_price = case when p_mode = 'monthly' then null else p_price end,
    package_lessons = case when p_mode = 'package' then p_package_lessons end,
    instalments = case when p_mode = 'course' then p_instalments end,
    plan_started_on = case when p_mode = 'monthly' then null else v_start end,
    plan_set_at = case when p_mode = 'monthly' then null else now() end
  where id = v_e.id;

  if p_mode = 'monthly' then
    -- the switch month, unless an invoice kept from the old plan (it has money on it)
    -- or a live monthly one already covers it; invoices voided by a plan change do not count
    if not exists (select 1 from public.invoices i where i.enrollment_id = v_e.id and i.period = v_from and i.status = 'open')
       and app.issue_invoice(v_e.id, v_from) is not null then
      v_issued := 1;
    end if;
  elsif p_mode = 'package' then
    if app.bill_package(v_e.id) is not null then v_issued := 1; end if;
  else
    v_issued := app.issue_course(v_e.id);
  end if;

  select name into v_group from public.groups where id = v_e.group_id;
  perform app.add_activity(v_e.center_id, v_e.student_id, 'payment', 'Billing plan changed',
    v_group || ' · ' || case p_mode when 'monthly' then 'monthly ' || p_price || ' UZS'
                                    when 'package' then p_package_lessons || ' lessons for ' || p_price || ' UZS'
                                    else 'course ' || p_price || ' UZS in ' || p_instalments || ' payment(s)' end,
    v_by, v_e.id);
  return jsonb_build_object('voided', v_voided, 'issued', v_issued, 'kept', v_kept);
end $$;

-- Lessons left on a package, for staff and the family.
create function public.package_balance(p_enrollment uuid)
returns table (used int, covered int, lessons_left int)
language plpgsql stable security definer set search_path = '' as $$
declare v_student uuid;
begin
  select student_id into v_student from public.enrollments where id = p_enrollment;
  if v_student is null or not app.can_see_finance(v_student) then perform app.forbid(); end if;
  return query select * from app.package_usage(p_enrollment);
end $$;

create function public.set_package_rules(p_center uuid, p_counting public.package_counting, p_notice smallint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if p_counting is null or p_notice is null or p_notice not between 0 and 10 then
    raise exception 'choose how lessons count and when to bill the next package (0 to 10 lessons before the end)';
  end if;
  update public.centers set package_counting = p_counting, package_notice = p_notice where id = p_center;
end $$;

revoke execute on function app.fee_change_monthly_only(), app.center_today_of(uuid), app.package_usage(uuid),
  app.bill_package(uuid), app.bill_packages_after_lesson(), app.bill_package_after_attendance(),
  app.issue_course(uuid) from public, anon, authenticated;
revoke execute on function public.set_billing_plan(uuid, public.billing_mode, bigint, text, smallint, smallint, date),
  public.package_balance(uuid), public.set_package_rules(uuid, public.package_counting, smallint) from public, anon;
grant execute on function public.set_billing_plan(uuid, public.billing_mode, bigint, text, smallint, smallint, date),
  public.package_balance(uuid), public.set_package_rules(uuid, public.package_counting, smallint) to authenticated;

-- Enrolments created without a date get the centre's today, not the server's
-- (UTC): at 03:00 in Tashkent on the 1st, UTC is still the previous month.
create function app.enrollment_local_start() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.start_date = current_date then new.start_date := app.center_today_of(new.center_id); end if;
  return new;
end $$;
create trigger enrollments_local_start before insert on public.enrollments
  for each row execute function app.enrollment_local_start();
revoke execute on function app.enrollment_local_start() from public, anon, authenticated;
