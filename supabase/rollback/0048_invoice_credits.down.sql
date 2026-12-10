-- Undo 0048. Run in one transaction, as the database owner.
-- Credits already given are lost from balances: undo them in the app first, or export invoice_credits.
begin;

-- The balance view goes back to cash only. Its column list shrinks, so drop and
-- recreate it, and student_overview, which is built on it (both as in 0004).
drop view public.student_overview;
drop view public.invoice_balances;
create view public.invoice_balances with (security_invoker = true) as
select i.id, i.center_id, i.student_id, i.enrollment_id, i.period, i.due_date, i.amount,
       coalesce(p.net_paid, 0)            as paid,
       i.amount - coalesce(p.net_paid, 0) as balance,
       case
         when i.status = 'void'                         then 'void'
         when coalesce(p.net_paid, 0) >= i.amount        then 'paid'
         when i.due_date < current_date                  then 'overdue'
         when coalesce(p.net_paid, 0) > 0                then 'partial'
         else 'pending'
       end as payment_status
from public.invoices i
left join lateral (
  select sum(case when kind = 'payment' then amount else -amount end) as net_paid
  from public.payments where invoice_id = i.id
) p on true;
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

-- Earlier definitions of the three functions 0048 changed.
create or replace function public.record_payment(
  p_invoice uuid, p_amount bigint, p_method public.payment_method,
  p_note text default null, p_provider_txn_id text default null,
  p_paid_at timestamptz default now())
returns table (payment_id uuid, receipt_no text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_inv public.invoices; v_paid bigint; v_seq bigint; v_receipt text; v_id uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.id is null then perform app.forbid(); end if;
  if not (app.is_admin(v_inv.center_id) or app.is_service()) then perform app.forbid(); end if;
  if v_inv.status <> 'open' then raise exception 'invoice is void'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be positive'; end if;

  -- Webhook retry: same provider transaction already recorded → return it.
  if p_provider_txn_id is not null then
    return query select p.id, p.receipt_no from public.payments p
                 where p.method = p_method and p.provider_txn_id = p_provider_txn_id;
    if found then return; end if;
  end if;

  select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
    into v_paid from public.payments where invoice_id = p_invoice;
  if p_amount > v_inv.amount - v_paid then
    raise exception 'amount % exceeds the remaining balance %', p_amount, v_inv.amount - v_paid;
  end if;

  update public.centers set receipt_seq = receipt_seq + 1 where id = v_inv.center_id
  returning receipt_seq into v_seq;
  v_receipt := 'R-' || lpad(v_seq::text, 6, '0');

  insert into public.payments (center_id, student_id, invoice_id, kind, amount, method,
                               provider_txn_id, receipt_no, received_by, note, paid_at)
  values (v_inv.center_id, v_inv.student_id, p_invoice, 'payment', p_amount, p_method,
          p_provider_txn_id, v_receipt, app.my_staff_membership(v_inv.center_id), p_note, p_paid_at)
  returning id into v_id;

  perform app.add_activity(v_inv.center_id, v_inv.student_id, 'payment', 'Payment received',
                           p_amount || ' UZS · ' || p_method || ' · ' || v_receipt,
                           app.my_staff_membership(v_inv.center_id), v_id);
  return query select v_id, v_receipt;
end $$;

create or replace function app.remind_invoice(p_invoice uuid, p_kind text)
returns int language plpgsql security definer set search_path = '' as $$
declare v_i public.invoices; v_name text; v_balance bigint; v_to uuid[];
begin
  select * into v_i from public.invoices where id = p_invoice for update;
  if v_i.id is null or v_i.status <> 'open' then return 0; end if;
  select v_i.amount - coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
    into v_balance from public.payments where invoice_id = v_i.id;
  if v_balance <= 0 then return 0; end if;

  select s.full_name into v_name from public.students s where s.id = v_i.student_id;
  v_to := app.family_of(v_i.student_id);
  perform app.notify(v_i.center_id, v_to, p_kind,
    case when p_kind = 'payment_overdue' then 'Payment overdue' else 'Payment due soon' end,
    case when p_kind = 'payment_overdue'
         then format('%s: %s UZS for %s was due on %s.', v_name, v_balance, to_char(v_i.period, 'Mon YYYY'), to_char(v_i.due_date, 'DD Mon'))
         else format('%s: %s UZS for %s is due on %s.', v_name, v_balance, to_char(v_i.period, 'Mon YYYY'), to_char(v_i.due_date, 'DD Mon')) end,
    jsonb_build_object('student', v_name, 'student_id', v_i.student_id, 'invoice_id', v_i.id, 'amount', v_balance,
                       'period', v_i.period, 'due', v_i.due_date));
  update public.invoices set last_reminded_at = now() where id = v_i.id;
  return coalesce(array_length(v_to, 1), 0);
end $$;

create or replace function public.change_enrollment_fee(
  p_enrollment uuid, p_monthly_fee bigint, p_discount_percent numeric, p_reason public.fee_change_reason,
  p_note text default null, p_reprice_current boolean default false)
returns table (change_id uuid, repriced int) language plpgsql security definer set search_path = '' as $$
declare
  v_e public.enrollments; v_tz text; v_period date; v_inv record;
  v_new_amount bigint; v_id uuid; v_by uuid; v_group text; v_done jsonb := '[]';
begin
  select * into v_e from public.enrollments where id = p_enrollment for update;
  if v_e.id is null or not app.is_admin(v_e.center_id) then perform app.forbid(); end if;
  if v_e.status <> 'active' then raise exception 'only an active enrolment can change its fee'; end if;
  if p_monthly_fee is null or p_monthly_fee < 0 then raise exception 'enter the monthly fee'; end if;
  if p_discount_percent is null or p_discount_percent < 0 or p_discount_percent > 100
     or p_discount_percent <> round(p_discount_percent, 2) then
    raise exception 'discount must be between 0 and 100, with at most two decimals';
  end if;
  if p_reason is null then raise exception 'choose a reason'; end if;
  if p_reason in ('other', 'correction') and coalesce(trim(p_note), '') = '' then
    raise exception 'write a note for this reason';
  end if;
  if p_monthly_fee = v_e.monthly_fee and p_discount_percent = v_e.discount_percent and not coalesce(p_reprice_current, false) then
    raise exception 'nothing changed';
  end if;

  v_by := app.my_staff_membership(v_e.center_id);
  update public.enrollments set monthly_fee = p_monthly_fee, discount_percent = p_discount_percent where id = p_enrollment;
  v_new_amount := round(p_monthly_fee * (100 - p_discount_percent) / 100)::bigint;

  if p_reprice_current then
    select timezone into v_tz from public.centers where id = v_e.center_id;
    v_period := date_trunc('month', now() at time zone v_tz)::date;
    for v_inv in select i.id, i.period, i.amount from public.invoices i
                  where i.enrollment_id = p_enrollment and i.period >= v_period and i.status <> 'void'
                  order by i.period for update loop
      if (select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
            from public.payments where invoice_id = v_inv.id) <> 0 then
        raise exception 'the % invoice already has payments: change it from the next month, or refund first',
          to_char(v_inv.period, 'YYYY-MM');
      end if;
      if v_inv.amount <> v_new_amount then
        update public.invoices set amount = v_new_amount where id = v_inv.id;
        v_done := v_done || jsonb_build_object('invoice_id', v_inv.id, 'period', v_inv.period,
                                               'old_amount', v_inv.amount, 'new_amount', v_new_amount);
      end if;
    end loop;
  end if;

  insert into public.enrollment_fee_changes (center_id, enrollment_id, old_fee, new_fee, old_discount, new_discount,
                                             reason, note, repriced, actor_id)
  values (v_e.center_id, p_enrollment, v_e.monthly_fee, p_monthly_fee, v_e.discount_percent, p_discount_percent,
          p_reason, nullif(trim(p_note), ''), v_done, v_by)
  returning id into v_id;

  -- Parents and students can read payment activities: amounts only, no reason or note.
  select name into v_group from public.groups where id = v_e.group_id;
  perform app.add_activity(v_e.center_id, v_e.student_id, 'payment', 'Fee changed',
    v_group || ' · ' || round(v_e.monthly_fee * (100 - v_e.discount_percent) / 100)::bigint || ' → ' || v_new_amount || ' UZS',
    v_by, v_id);
  return query select v_id, jsonb_array_length(v_done);
end $$;

drop function public.undo_invoice_credit(uuid, text);
drop function public.credit_invoice(uuid, bigint, public.credit_reason, text);
drop function app.invoice_settled(uuid);
drop function app.invoice_credited(uuid);
drop table public.invoice_credits;
drop function app.credits_never_edited();
drop type public.credit_reason;
commit;
