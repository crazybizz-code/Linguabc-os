-- 0045: change a student's fee or discount after enrolment (CRM plan, phase 1, item 3).
--
-- Until now the monthly fee and discount were fixed when the student joined
-- a group. Owners and admins can now change them with a reason (a sibling
-- joined, a scholarship, a price change, a correction). The change applies
-- to every invoice issued afterwards. If asked, this month's invoice is
-- re-priced too, but only while nothing has been paid on it, so a payment
-- never ends up attached to a different amount than the one paid against.
-- Every change is kept in enrollment_fee_changes, which is never edited,
-- and shows on the student's timeline.

create type public.fee_change_reason as enum ('sibling', 'scholarship', 'loyalty', 'price_change', 'correction', 'other');

create table public.enrollment_fee_changes (
  id                   uuid primary key default gen_random_uuid(),
  center_id            uuid not null,
  enrollment_id        uuid not null,
  old_fee              bigint not null,
  new_fee              bigint not null check (new_fee >= 0),
  old_discount         numeric(5,2) not null,
  new_discount         numeric(5,2) not null check (new_discount between 0 and 100),
  reason               public.fee_change_reason not null,
  note                 text,
  repriced_invoice_id  uuid,
  old_invoice_amount   bigint,
  actor_id             uuid,
  at                   timestamptz not null default now(),
  foreign key (enrollment_id, center_id)       references public.enrollments(id, center_id) on delete cascade,
  foreign key (repriced_invoice_id, center_id) references public.invoices(id, center_id),
  foreign key (actor_id, center_id)            references public.memberships(id, center_id)
);
create index enrollment_fee_changes_enrollment_idx on public.enrollment_fee_changes (enrollment_id, at);

create function app.fee_changes_never_edited()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'fee history is never edited';
end $$;
create trigger enrollment_fee_changes_no_update before update on public.enrollment_fee_changes
  for each row execute function app.fee_changes_never_edited();

alter table public.enrollment_fee_changes enable row level security;
create policy enrollment_fee_changes_select on public.enrollment_fee_changes for select to authenticated
  using (app.is_admin(center_id));
revoke all on public.enrollment_fee_changes from anon, authenticated;
grant select on public.enrollment_fee_changes to authenticated;

-- Returns the id of the history row.
create function public.change_enrollment_fee(
  p_enrollment uuid, p_monthly_fee bigint, p_discount_percent numeric, p_reason public.fee_change_reason,
  p_note text default null, p_reprice_current boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_e public.enrollments; v_tz text; v_period date; v_inv public.invoices;
  v_new_amount bigint; v_id uuid; v_by uuid; v_group text;
begin
  select * into v_e from public.enrollments where id = p_enrollment for update;
  if v_e.id is null or not app.is_admin(v_e.center_id) then perform app.forbid(); end if;
  if v_e.status <> 'active' then raise exception 'only an active enrolment can change its fee'; end if;
  if p_monthly_fee is null or p_monthly_fee < 0 then raise exception 'enter the monthly fee'; end if;
  if p_discount_percent is null or p_discount_percent < 0 or p_discount_percent > 100 then
    raise exception 'discount must be between 0 and 100';
  end if;
  if p_reason is null then raise exception 'choose a reason'; end if;
  if p_reason in ('other', 'correction') and coalesce(trim(p_note), '') = '' then
    raise exception 'write a note for this reason';
  end if;
  if p_monthly_fee = v_e.monthly_fee and p_discount_percent = v_e.discount_percent then
    raise exception 'nothing changed';
  end if;

  v_by := app.my_staff_membership(v_e.center_id);
  update public.enrollments set monthly_fee = p_monthly_fee, discount_percent = p_discount_percent where id = p_enrollment;
  v_new_amount := round(p_monthly_fee * (100 - p_discount_percent) / 100)::bigint;

  if p_reprice_current then
    select timezone into v_tz from public.centers where id = v_e.center_id;
    v_period := date_trunc('month', now() at time zone v_tz)::date;
    select * into v_inv from public.invoices
     where enrollment_id = p_enrollment and period = v_period and status <> 'void' for update;
    if v_inv.id is not null then
      if exists (select 1 from public.payments where invoice_id = v_inv.id) then
        raise exception 'this month''s invoice already has payments: change it from next month, or refund first';
      end if;
      update public.invoices set amount = v_new_amount where id = v_inv.id;
    end if;
  end if;

  insert into public.enrollment_fee_changes (center_id, enrollment_id, old_fee, new_fee, old_discount, new_discount,
                                             reason, note, repriced_invoice_id, old_invoice_amount, actor_id)
  values (v_e.center_id, p_enrollment, v_e.monthly_fee, p_monthly_fee, v_e.discount_percent, p_discount_percent,
          p_reason, nullif(trim(p_note), ''), v_inv.id, v_inv.amount, v_by)
  returning id into v_id;

  select name into v_group from public.groups where id = v_e.group_id;
  perform app.add_activity(v_e.center_id, v_e.student_id, 'payment', 'Fee changed',
    v_group || ' · ' || v_e.monthly_fee || ' → ' || p_monthly_fee || ' UZS'
      || case when p_discount_percent <> v_e.discount_percent
              then ' · ' || trim(to_char(v_e.discount_percent, 'FM990.99')) || '% → ' || trim(to_char(p_discount_percent, 'FM990.99')) || '%'
              else '' end
      || ' · ' || p_reason::text || coalesce(' · ' || nullif(trim(p_note), ''), ''),
    v_by, v_id);
  return v_id;
end $$;

-- Staff could change a fee by updating enrollments directly (RLS allowed
-- owners and admins), which left no record. Nothing in the app does that:
-- every change goes through security definer functions, which keep working.
revoke update on public.enrollments from anon, authenticated;

revoke execute on function app.fee_changes_never_edited() from public, anon, authenticated;
revoke execute on function public.change_enrollment_fee(uuid, bigint, numeric, public.fee_change_reason, text, boolean) from public, anon;
grant execute on function public.change_enrollment_fee(uuid, bigint, numeric, public.fee_change_reason, text, boolean) to authenticated;
