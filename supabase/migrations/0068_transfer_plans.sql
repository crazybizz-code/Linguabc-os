-- 0068: moving a student who pays by package or by course is refused with an
-- explanation. 0035's transfer_student always made a monthly enrolment, which
-- dropped the plan and billed a month on top of the prepaid package or course.
create or replace function public.transfer_student(p_enrollment uuid, p_to_group uuid, p_date date, p_keep_fee boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare e public.enrollments%rowtype; g public.groups%rowtype; v_taken int; v_fee bigint; v_id uuid; v_from text;
begin
  select * into e from public.enrollments where id = p_enrollment for update;
  if e.id is null or not app.is_admin(e.center_id) then perform app.forbid(); end if;
  if e.status <> 'active' then raise exception 'This enrolment is not active.'; end if;
  -- A move creates a monthly enrolment; a package or course plan (0050) would be
  -- dropped and a month billed on top of what was prepaid. Until plans carry
  -- over, staff end the plan in the old group and set it again in the new one.
  if e.billing_mode <> 'monthly' then
    raise exception 'This student pays by package or course. Set the plan to monthly first (Change billing plan on the student page), move them, then set the plan again in the new group.';
  end if;
  select * into g from public.groups where id = p_to_group for update;
  if g.id is null or g.center_id <> e.center_id then perform app.forbid(); end if;
  if g.status <> 'active' then raise exception 'group is archived'; end if;
  if g.id = e.group_id then raise exception 'The student is already in this group.'; end if;
  if exists (select 1 from public.enrollments where group_id = g.id and student_id = e.student_id and status = 'active') then
    raise exception 'student is already enrolled in this group';
  end if;
  select count(*) into v_taken from public.enrollments where group_id = g.id and status = 'active';
  if g.capacity is not null and v_taken >= g.capacity then raise exception 'group is full (% / %)', v_taken, g.capacity; end if;
  if p_date is null or p_date < e.start_date then raise exception 'The transfer date is before the start date.'; end if;
  -- V1: no scheduled transfers. A future date would take the student out of
  -- the current group today (rosters, attendance) although they still attend.
  if p_date > app.centre_local_date(e.center_id) then raise exception 'A transfer cannot be dated in the future; do it on the day.'; end if;

  update public.enrollments set status = 'completed', end_date = p_date where id = e.id;
  select case when p_keep_fee then e.monthly_fee else c.default_monthly_fee end into v_fee
  from public.courses c where c.id = g.course_id;
  insert into public.enrollments (center_id, student_id, group_id, monthly_fee, discount_percent, due_day, start_date, transferred_from)
  values (e.center_id, e.student_id, g.id, v_fee, e.discount_percent, e.due_day, p_date, e.id)
  returning id into v_id;
  -- bills the transfer month only if no enrolment in the chain already did
  perform app.issue_invoice(v_id, p_date);
  select name into v_from from public.groups where id = e.group_id;
  perform app.add_activity(e.center_id, e.student_id, 'enrollment', 'Moved to another group',
    format('%s → %s', v_from, g.name), app.my_staff_membership(e.center_id), v_id);
  return v_id;
end $$;
