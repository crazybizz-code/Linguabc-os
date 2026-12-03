-- 0045: change a student's fee or discount after enrolment (CRM plan, phase 1, item 3).
--
-- Until now the monthly fee and discount were fixed when the student joined
-- a group. Owners and admins can now change them with a reason (a sibling
-- joined, a scholarship, a price change, a correction). The change applies
-- to every invoice issued afterwards. If asked, the invoices already issued
-- for this month and later months are re-priced too, but only while nothing
-- (net of refunds) has been paid on them, so a payment never ends up
-- attached to a different amount than the one paid against. Every change is
-- kept in enrollment_fee_changes, which is never edited or deleted. The
-- student's timeline (which parents can see) shows only the amounts; the
-- reason and note stay in the staff-only history.

create type public.fee_change_reason as enum ('sibling', 'scholarship', 'loyalty', 'price_change', 'correction', 'other');

create table public.enrollment_fee_changes (
  id                   uuid primary key default gen_random_uuid(),
  center_id            uuid not null references public.centers(id) on delete cascade,
  enrollment_id        uuid not null,
  old_fee              bigint not null,
  new_fee              bigint not null check (new_fee >= 0),
  old_discount         numeric(5,2) not null,
  new_discount         numeric(5,2) not null check (new_discount between 0 and 100),
  reason               public.fee_change_reason not null,
  note                 text,
  repriced             jsonb not null default '[]',  -- [{invoice_id, period, old_amount, new_amount}]
  actor_id             uuid,
  at                   timestamptz not null default now(),
  foreign key (enrollment_id, center_id)       references public.enrollments(id, center_id),
  foreign key (actor_id, center_id)            references public.memberships(id, center_id)
);
create index enrollment_fee_changes_enrollment_idx on public.enrollment_fee_changes (enrollment_id, at);

create function app.fee_changes_never_edited()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Only deleting a whole centre may remove history: its cascade, or the QA
  -- cleanup in docs/SECURITY.md, which runs with `set local app.cleanup = 'on'`.
  if tg_op = 'DELETE' and (not exists (select 1 from public.centers where id = old.center_id)
                           or current_setting('app.cleanup', true) = 'on') then
    return old;
  end if;
  raise exception 'fee history is never edited or deleted';
end $$;
create trigger enrollment_fee_changes_no_update before update or delete on public.enrollment_fee_changes
  for each row execute function app.fee_changes_never_edited();

alter table public.enrollment_fee_changes enable row level security;
create policy enrollment_fee_changes_select on public.enrollment_fee_changes for select to authenticated
  using (app.is_admin(center_id));
revoke all on public.enrollment_fee_changes from anon, authenticated;
grant select on public.enrollment_fee_changes to authenticated;

-- Returns the history row and how many invoices were re-priced. With
-- p_reprice_current and the same fee and discount, it only brings the issued
-- invoices in line with a change made earlier.
create function public.change_enrollment_fee(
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

-- Staff could change a fee by updating enrollments directly (RLS allowed
-- owners and admins); audit_log caught it, but with no reason. Nothing in the app does that:
-- every change goes through security definer functions, which keep working.
revoke update on public.enrollments from anon, authenticated;

revoke execute on function app.fee_changes_never_edited() from public, anon, authenticated;
revoke execute on function public.change_enrollment_fee(uuid, bigint, numeric, public.fee_change_reason, text, boolean) from public, anon;
grant execute on function public.change_enrollment_fee(uuid, bigint, numeric, public.fee_change_reason, text, boolean) to authenticated;
