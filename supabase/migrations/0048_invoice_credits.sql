-- 0048: one-off credits on an invoice (CRM plan, phase 1, item 3).
--
-- A credit lowers what a family owes on one invoice without any money
-- changing hands: lessons the centre cancelled, a promotion, goodwill, a
-- correction. It is a ledger row, never an edit: the invoice amount stays,
-- and undoing a credit adds a reversal row. Credits are not cash, so the
-- cash reports (collected, cash result) do not count them; balances,
-- payment status, reminders, the debtor list and the parent bot do.
--
-- Owners and admins only, with a reason. A credit can never exceed what is
-- still owed. Credits are readable by whoever can read the student's
-- payments (staff, the student, their parents), exactly like payments, so
-- every role sees the same balance. The app tells staff that families can
-- see the note.

create type public.credit_reason as enum ('cancelled_lessons', 'promotion', 'goodwill', 'correction', 'other');

create table public.invoice_credits (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null references public.centers(id) on delete cascade,
  invoice_id  uuid not null,
  student_id  uuid not null,
  amount      bigint not null check (amount > 0),
  reason      public.credit_reason not null,
  note        text,
  reverses    uuid references public.invoice_credits(id),
  actor_id    uuid,
  at          timestamptz not null default now(),
  foreign key (invoice_id, center_id) references public.invoices(id, center_id),
  foreign key (student_id, center_id) references public.students(id, center_id),
  foreign key (actor_id, center_id)   references public.memberships(id, center_id)
);
create index invoice_credits_invoice_idx on public.invoice_credits (invoice_id);
create unique index invoice_credits_one_reversal on public.invoice_credits (reverses) where reverses is not null;

create function app.credits_never_edited()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Same rule as fee history (0045): only deleting a whole centre removes rows.
  if tg_op = 'DELETE' and (not exists (select 1 from public.centers where id = old.center_id)
                           or current_setting('app.cleanup', true) = 'on') then
    return old;
  end if;
  raise exception 'credits are never edited or deleted: undo a credit instead';
end $$;
create trigger invoice_credits_no_update before update or delete on public.invoice_credits
  for each row execute function app.credits_never_edited();

alter table public.invoice_credits enable row level security;
create policy invoice_credits_select on public.invoice_credits for select to authenticated
  using (app.can_see_finance(student_id));
revoke all on public.invoice_credits from anon, authenticated;
grant select on public.invoice_credits to authenticated;

-- Net credits on an invoice (credits minus reversals). Runs with the
-- caller's rights, so RLS applies as it does to payments.
create function app.invoice_credited(p_invoice uuid)
returns bigint language sql stable set search_path = '' as $$
  select coalesce(sum(case when reverses is null then amount else -amount end), 0)::bigint
    from public.invoice_credits where invoice_id = p_invoice;
$$;

-- Cash net of refunds plus net credits: how much of the invoice is settled.
create function app.invoice_settled(p_invoice uuid)
returns bigint language sql stable set search_path = '' as $$
  select (coalesce((select sum(case when kind = 'payment' then amount else -amount end)
                      from public.payments where invoice_id = p_invoice), 0)
          + app.invoice_credited(p_invoice))::bigint;
$$;

create function public.credit_invoice(p_invoice uuid, p_amount bigint, p_reason public.credit_reason, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_inv public.invoices; v_left bigint; v_id uuid; v_by uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.id is null or not app.is_admin(v_inv.center_id) then perform app.forbid(); end if;
  if v_inv.status <> 'open' then raise exception 'invoice is void'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be positive'; end if;
  if p_reason is null then raise exception 'choose a reason'; end if;
  if p_reason in ('correction', 'other') and coalesce(trim(p_note), '') = '' then
    raise exception 'write a note for this reason';
  end if;
  v_left := v_inv.amount - app.invoice_settled(p_invoice);
  if p_amount > v_left then
    raise exception 'credit % exceeds the remaining balance %', p_amount, v_left;
  end if;

  v_by := app.my_staff_membership(v_inv.center_id);
  insert into public.invoice_credits (center_id, invoice_id, student_id, amount, reason, note, actor_id)
  values (v_inv.center_id, p_invoice, v_inv.student_id, p_amount, p_reason, nullif(trim(p_note), ''), v_by)
  returning id into v_id;
  perform app.add_activity(v_inv.center_id, v_inv.student_id, 'payment', 'Credit applied',
                           to_char(v_inv.period, 'YYYY-MM') || ' · ' || p_amount || ' UZS', v_by, v_id);
  return v_id;
end $$;

-- Undoing a credit adds a reversal row; the invoice is owed again.
create function public.undo_invoice_credit(p_credit uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_c public.invoice_credits; v_inv public.invoices; v_id uuid; v_by uuid;
begin
  select * into v_c from public.invoice_credits where id = p_credit;
  if v_c.id is null or not app.is_admin(v_c.center_id) then perform app.forbid(); end if;
  select * into v_inv from public.invoices where id = v_c.invoice_id for update;
  if v_c.reverses is not null then raise exception 'this row already undoes a credit'; end if;
  if exists (select 1 from public.invoice_credits where reverses = p_credit) then
    raise exception 'this credit is already undone';
  end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'write why the credit is undone'; end if;

  v_by := app.my_staff_membership(v_c.center_id);
  insert into public.invoice_credits (center_id, invoice_id, student_id, amount, reason, note, reverses, actor_id)
  values (v_c.center_id, v_c.invoice_id, v_c.student_id, v_c.amount, v_c.reason, trim(p_note), p_credit, v_by)
  returning id into v_id;
  perform app.add_activity(v_c.center_id, v_c.student_id, 'payment', 'Credit undone',
                           to_char(v_inv.period, 'YYYY-MM') || ' · ' || v_c.amount || ' UZS', v_by, v_id);
  return v_id;
end $$;

-- Balances count credits. "paid" stays cash only; "credited" is new, at the end.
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
       c.credited
from public.invoices i
left join lateral (
  select sum(case when kind = 'payment' then amount else -amount end) as net_paid
  from public.payments where invoice_id = i.id
) p on true
cross join lateral (select app.invoice_credited(i.id) as credited) c;

-- Payments, reminders and fee re-pricing now count credits. Each function
-- below is its earlier definition with only that check changed.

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

  v_paid := app.invoice_settled(p_invoice);  -- cash net of refunds, plus credits (0048)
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
  v_balance := v_i.amount - app.invoice_settled(v_i.id);  -- credits count (0048)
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
      if app.invoice_credited(v_inv.id) <> 0 then
        raise exception 'the % invoice has a credit: change it from the next month, or undo the credit first',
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

revoke execute on function app.credits_never_edited(), app.invoice_credited(uuid), app.invoice_settled(uuid) from public, anon;
grant execute on function app.invoice_credited(uuid), app.invoice_settled(uuid) to authenticated;
revoke execute on function public.credit_invoice(uuid, bigint, public.credit_reason, text) from public, anon;
grant execute on function public.credit_invoice(uuid, bigint, public.credit_reason, text) to authenticated;
revoke execute on function public.undo_invoice_credit(uuid, text) from public, anon;
grant execute on function public.undo_invoice_credit(uuid, text) to authenticated;
