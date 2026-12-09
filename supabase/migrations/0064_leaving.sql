-- 0064: a student leaves a group, and the retention report.
--
-- Until now nothing in the app ended an enrolment: a student who stopped
-- coming stayed active and auto-billing kept invoicing them.
--
-- end_enrollment (owner and admin, because it voids invoices):
--   * the enrolment becomes 'dropped' with its last day, a reason from a
--     fixed list and an optional note;
--   * unpaid invoices for months (or packages, instalments) after the last
--     day are voided with that reason. The month of the last day stays
--     owed: the owner can credit or void it from Payments. Invoices with
--     money on them are kept and returned, to refund or credit;
--   * with no other active group, the student becomes 'left'.
--   Enrolling them again later (0043) makes them active again.
--
-- retention_report (owner, admin, academic manager): for a period, per group
-- and per teacher, how many students it had on the first day, how many of
-- those had left by the last day, how many joined, and the reasons given.
-- Only leavings recorded here count: a transfer is not a student leaving.
--
-- Rollback: supabase/rollback/0064_leaving.down.sql

alter table public.enrollments
  add column left_reason text check (left_reason in ('price', 'schedule', 'results', 'teacher', 'moved', 'other_centre', 'finished', 'break', 'other')),
  add column left_note   text check (length(left_note) <= 500),
  add column ended_by    uuid,
  add column ended_at    timestamptz,
  add constraint enrollments_ended_by_fkey foreign key (ended_by, center_id) references public.memberships(id, center_id),
  add constraint enrollments_left_ended_check check (left_reason is null or (status = 'dropped' and end_date is not null));

create function public.end_enrollment(p_enrollment uuid, p_last_day date, p_reason text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_e public.enrollments; v_today date; v_by uuid; v_inv record; v_voided int := 0; v_kept jsonb := '[]';
  v_group text; v_label text; v_left boolean;
begin
  select * into v_e from public.enrollments where id = p_enrollment for update;
  if v_e.id is null or not app.is_admin(v_e.center_id) then perform app.forbid(); end if;
  if v_e.status <> 'active' then raise exception 'this enrolment has already ended'; end if;
  if p_reason is null or p_reason not in ('price', 'schedule', 'results', 'teacher', 'moved', 'other_centre', 'finished', 'break', 'other') then
    raise exception 'choose why the student is leaving';
  end if;
  if p_reason = 'other' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'say why in the note'; end if;
  v_today := app.center_today_of(v_e.center_id);
  if p_last_day is null then raise exception 'choose the last day'; end if;
  if p_last_day < v_e.start_date then raise exception 'the last day is before the student joined'; end if;
  if p_last_day < v_today - 92 then raise exception 'the last day can be at most three months ago'; end if;
  if p_last_day > v_today + 62 then raise exception 'the last day can be at most two months ahead'; end if;
  v_by := app.my_staff_membership(v_e.center_id);
  select name into v_group from public.groups where id = v_e.group_id;
  v_label := 'Left ' || coalesce(v_group, 'the group') || ': ' || p_reason
             || coalesce(' (' || nullif(trim(p_note), '') || ')', '');

  -- Unpaid invoices after the last day are voided; with money they are kept.
  for v_inv in
    select b.id, b.period, b.kind, b.seq, b.amount, b.paid, b.credited from public.invoice_balances b
     where b.enrollment_id = v_e.id and b.payment_status <> 'void'
       and b.period > p_last_day
       and (b.kind <> 'monthly' or b.period >= (date_trunc('month', p_last_day) + interval '1 month')::date)
     order by b.period, b.seq
  loop
    if v_inv.paid = 0 and v_inv.credited = 0 then
      update public.invoices
         set status = 'void', void_reason = left(v_label, 300), voided_at = now(), voided_by = v_by
       where id = v_inv.id;
      v_voided := v_voided + 1;
    else
      v_kept := v_kept || jsonb_build_object('invoice_id', v_inv.id, 'period', v_inv.period, 'kind', v_inv.kind,
                                             'seq', v_inv.seq, 'amount', v_inv.amount, 'paid', v_inv.paid + v_inv.credited);
    end if;
  end loop;

  update public.enrollments
     set status = 'dropped', end_date = p_last_day, left_reason = p_reason, left_note = nullif(trim(p_note), ''),
         ended_by = v_by, ended_at = now()
   where id = v_e.id;

  v_left := not exists (select 1 from public.enrollments where student_id = v_e.student_id and status = 'active');
  if v_left then
    update public.students set status = 'left' where id = v_e.student_id and status in ('active', 'paused');
  end if;

  perform app.add_activity(v_e.center_id, v_e.student_id, 'enrollment', 'Left ' || coalesce(v_group, 'the group'),
    concat_ws(' · ', 'last day ' || p_last_day::text, p_reason, nullif(trim(p_note), '')), v_by, v_e.id);

  return jsonb_build_object('voided', v_voided, 'kept', v_kept, 'student_left', v_left);
end $$;
revoke execute on function public.end_enrollment(uuid, date, text, text) from public, anon;
grant execute on function public.end_enrollment(uuid, date, text, text) to authenticated;

create function public.retention_report(p_center uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not app.is_staff(p_center) then perform app.forbid(); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'choose a period of up to a year'; end if;
  with e as (
    select e.*, g.name as group_name, g.mentor_id, m.full_name as mentor_name
    from public.enrollments e
    join public.groups g on g.id = e.group_id
    left join public.memberships m on m.id = g.mentor_id
    where e.center_id = p_center
  ), per_group as (
    select group_id, group_name, mentor_id, mentor_name,
      count(*) filter (where start_date <= p_from and (end_date is null or end_date >= p_from)
                         and (status <> 'dropped' or end_date is not null))::int as at_start,
      count(*) filter (where start_date <= p_from and left_reason is not null and end_date between p_from and p_to)::int as left_of_start,
      count(*) filter (where start_date > p_from and start_date <= p_to)::int as joined,
      count(*) filter (where left_reason is not null and end_date between p_from and p_to)::int as left_total
    from e group by group_id, group_name, mentor_id, mentor_name
  )
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('group_id', group_id, 'group', group_name, 'mentor', mentor_name,
                 'at_start', at_start, 'left_of_start', left_of_start, 'joined', joined, 'left', left_total)
               order by group_name) from per_group where at_start + joined + left_total > 0), '[]'),
    'teachers', coalesce((select jsonb_agg(jsonb_build_object('mentor_id', mentor_id, 'mentor', mentor_name,
                 'at_start', a, 'left_of_start', l, 'joined', j, 'left', lt) order by mentor_name)
               from (select mentor_id, mentor_name, sum(at_start)::int a, sum(left_of_start)::int l, sum(joined)::int j, sum(left_total)::int lt
                     from per_group where mentor_id is not null group by mentor_id, mentor_name) t where a + j + lt > 0), '[]'),
    'reasons', coalesce((select jsonb_object_agg(left_reason, n) from (
                 select left_reason, count(*)::int n from e
                 where left_reason is not null and end_date between p_from and p_to group by left_reason) r), '{}'),
    'at_start', (select coalesce(sum(at_start), 0) from per_group),
    'left_of_start', (select coalesce(sum(left_of_start), 0) from per_group),
    'joined', (select coalesce(sum(joined), 0) from per_group),
    'left', (select coalesce(sum(left_total), 0) from per_group))
  into v;
  return v;
end $$;
revoke execute on function public.retention_report(uuid, date, date) from public, anon;
grant execute on function public.retention_report(uuid, date, date) to authenticated;
