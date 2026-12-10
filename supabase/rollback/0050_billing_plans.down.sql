-- Undo 0050. Run in one transaction, as the database owner.
-- Package and course invoices stay as rows but lose their kind: void or
-- export them first. Enrolments on other plans go back to monthly billing.
begin;
drop trigger enrollments_local_start on public.enrollments;
drop function app.enrollment_local_start();
drop function public.set_package_rules(uuid, public.package_counting, smallint);
drop function public.package_balance(uuid);
drop function public.set_billing_plan(uuid, public.billing_mode, bigint, text, smallint, smallint, date);
drop function app.issue_course(uuid);
drop trigger attendance_bill_packages on public.attendance_records;
drop function app.bill_package_after_attendance();
drop trigger lessons_bill_packages on public.lessons;
drop function app.bill_packages_after_lesson();
drop function app.bill_package(uuid);
drop function app.package_usage(uuid);
drop function app.center_today_of(uuid);
drop trigger enrollment_fee_changes_monthly_only on public.enrollment_fee_changes;
drop function app.fee_change_monthly_only();

-- issue_invoice as it was before 0050: 0035's version when 0035 is applied
-- (it skips months billed before a transfer), otherwise 0008's.
do $do$
begin
  if to_regprocedure('app.period_billed_via_transfer(uuid,date)') is not null then
    execute $f$
create or replace function app.issue_invoice(p_enrollment uuid, p_period date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_e public.enrollments; v_id uuid; v_period date := date_trunc('month', p_period)::date;
begin
  select * into v_e from public.enrollments where id = p_enrollment;
  if app.period_billed_via_transfer(p_enrollment, v_period) then return null; end if;
  insert into public.invoices (center_id, student_id, enrollment_id, period, amount, due_date)
  values (v_e.center_id, v_e.student_id, v_e.id, v_period,
          round(v_e.monthly_fee * (100 - v_e.discount_percent) / 100)::bigint,
          greatest(v_period + (v_e.due_day - 1), v_e.start_date))
  on conflict (enrollment_id, period) do nothing
  returning id into v_id;
  return v_id;
end $$;
    $f$;
  else
    execute $f$
create or replace function app.issue_invoice(p_enrollment uuid, p_period date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_e public.enrollments; v_id uuid; v_period date := date_trunc('month', p_period)::date;
begin
  select * into v_e from public.enrollments where id = p_enrollment;
  insert into public.invoices (center_id, student_id, enrollment_id, period, amount, due_date)
  values (v_e.center_id, v_e.student_id, v_e.id, v_period,
          round(v_e.monthly_fee * (100 - v_e.discount_percent) / 100)::bigint,
          greatest(v_period + (v_e.due_day - 1), v_e.start_date))
  on conflict (enrollment_id, period) do nothing
  returning id into v_id;
  return v_id;
end $$;
    $f$;
  end if;
end $do$;

-- The view without the appended columns (as in 0048); student_overview depends on it.
drop view public.student_overview;
drop view public.invoice_balances;
create view public.invoice_balances with (security_invoker = true) as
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
       c.credited
from public.invoices i
left join lateral (
  select sum(case when kind = 'payment' then amount else -amount end) as net_paid
  from public.payments where invoice_id = i.id
) p on true
cross join lateral (select app.invoice_credited(i.id) as credited) c;
create view public.student_overview with (security_invoker = true) as
select s.id, s.center_id, s.branch_id, s.full_name, s.phone, s.status, s.joined_on,
       att.attended, att.total_marked,
       case when att.total_marked > 0
            then round(100.0 * att.attended / att.total_marked) end as attendance_pct,
       hw.assigned as hw_assigned, hw.completed as hw_completed,
       fin.open_balance, fin.overdue_count,
       mk.last_overall_band,
       act.last_activity_at
from public.students s
left join lateral (
  select count(*) filter (where a.status in ('present','late')) as attended,
         count(*) filter (where a.status <> 'excused')         as total_marked
  from public.attendance_records a where a.student_id = s.id
) att on true
left join lateral (
  select count(*) as assigned,
         count(*) filter (where sb.status in ('submitted','reviewed')) as completed
  from public.submissions sb where sb.student_id = s.id
) hw on true
left join lateral (
  select sum(b.balance) filter (where b.payment_status in ('pending','partial','overdue')) as open_balance,
         count(*)       filter (where b.payment_status = 'overdue')                        as overdue_count
  from public.invoice_balances b where b.student_id = s.id
) fin on true
left join lateral (
  select app.overall_band(r.reading_band, r.listening_band, r.writing_band, r.speaking_band) as last_overall_band
  from public.mock_results r join public.mock_sessions ms on ms.id = r.mock_session_id
  where r.student_id = s.id and r.status = 'completed'
  order by ms.scheduled_at desc limit 1
) mk on true
left join lateral (
  select max(occurred_at) as last_activity_at from public.activities x where x.student_id = s.id
) act on true;
revoke all on public.invoice_balances, public.student_overview from anon;
grant select on public.invoice_balances, public.student_overview to authenticated;

-- Package/course invoices and monthly ones voided by a plan change would break
-- the old one-invoice-a-month rule. Those with no money on them are removed;
-- if any with money remain in a clash, stop and let a person decide.
delete from public.invoices i
 where (i.kind <> 'monthly' or i.superseded)
   and not exists (select 1 from public.payments p where p.invoice_id = i.id)
   and not exists (select 1 from public.invoice_credits c where c.invoice_id = i.id);
do $$
begin
  if exists (select 1 from public.invoices group by enrollment_id, period having count(*) > 1) then
    raise exception 'plan invoices with payments share a month with another invoice: settle or move them before rolling back 0050';
  end if;
end $$;
drop index public.invoices_plan_seq;
drop index public.invoices_monthly_period;
alter table public.invoices drop constraint invoices_kind_check;
alter table public.invoices drop column superseded, drop column lessons, drop column of_n, drop column seq, drop column kind;
alter table public.invoices add constraint invoices_enrollment_id_period_key unique (enrollment_id, period);
alter table public.enrollments drop constraint enrollments_plan_check;
alter table public.enrollments drop column plan_set_at, drop column plan_started_on, drop column instalments,
  drop column package_lessons, drop column plan_price, drop column billing_mode;
alter table public.centers drop column package_notice, drop column package_counting;
drop type public.package_counting;
drop type public.billing_mode;
commit;
