-- Undo 0064. Enrolments already ended keep their status and end date; the
-- reason, note and who ended them are lost. Voided invoices stay void.
-- 0035's end_enrollment comes back.
begin;
drop function public.retention_report(uuid, date, date);
drop function public.end_enrollment(uuid, date, text, text, text);
alter table public.enrollments
  drop constraint enrollments_left_ended_check,
  drop constraint enrollments_ended_by_fkey,
  drop column ended_at, drop column ended_by, drop column left_note, drop column left_reason;
create function public.end_enrollment(p_enrollment uuid, p_status text, p_end_date date, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.enrollments%rowtype; v_group text;
begin
  select * into e from public.enrollments where id = p_enrollment for update;
  if e.id is null or not app.is_admin(e.center_id) then perform app.forbid(); end if;
  if e.status <> 'active' then raise exception 'This enrolment is not active.'; end if;
  if p_status not in ('dropped','completed','paused') then raise exception 'Choose why the student is leaving the group.'; end if;
  if p_end_date is null or p_end_date < e.start_date then raise exception 'The end date is before the start date.'; end if;
  update public.enrollments set status = p_status::public.enrollment_status, end_date = p_end_date where id = e.id;
  select name into v_group from public.groups where id = e.group_id;
  if not exists (select 1 from public.enrollments where student_id = e.student_id and status = 'active') then
    update public.students
    set status = case p_status when 'completed' then 'graduated' when 'paused' then 'paused' else 'left' end::public.student_status
    where id = e.student_id and status in ('active','paused');
  end if;
  perform app.add_activity(e.center_id, e.student_id, 'enrollment',
    case p_status when 'completed' then 'Finished the group' when 'paused' then 'Paused' else 'Left the group' end,
    concat_ws(' — ', v_group, nullif(trim(p_reason), '')), app.my_staff_membership(e.center_id), e.id);
end $$;
revoke execute on function public.end_enrollment(uuid, text, date, text) from public, anon;
grant execute on function public.end_enrollment(uuid, text, date, text) to authenticated;
commit;
