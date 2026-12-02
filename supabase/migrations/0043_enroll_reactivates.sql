-- 0043: adding a student to a group makes them active again.
--
-- enroll_student (0003) only turned a lead into an active student. A student
-- who had left, paused or graduated and is added to a group again from
-- Student 360 got an active enrolment and an invoice but kept the old
-- status, which hides them from rosters and parent views (PR #38 sets these
-- statuses when the last enrolment ends). Same function, one line changed.

create or replace function public.enroll_student(
  p_student uuid, p_group uuid, p_monthly_fee bigint default null,
  p_discount_percent numeric default 0, p_due_day smallint default 5,
  p_start_date date default current_date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_g public.groups; v_fee bigint; v_id uuid; v_taken int;
begin
  select * into v_g from public.groups where id = p_group for update;
  if v_g.id is null or not app.is_admin(v_g.center_id) then perform app.forbid(); end if;
  if v_g.status <> 'active' then raise exception 'group is archived'; end if;

  if exists (select 1 from public.enrollments
             where group_id = p_group and student_id = p_student and status = 'active') then
    raise exception 'student is already enrolled in this group';
  end if;
  select count(*) into v_taken from public.enrollments where group_id = p_group and status = 'active';
  if v_g.capacity is not null and v_taken >= v_g.capacity then
    raise exception 'group is full (% / %)', v_taken, v_g.capacity;
  end if;

  select coalesce(p_monthly_fee, c.default_monthly_fee) into v_fee
  from public.courses c where c.id = v_g.course_id;

  insert into public.enrollments (center_id, student_id, group_id, monthly_fee, discount_percent, due_day, start_date)
  values (v_g.center_id, p_student, p_group, v_fee, p_discount_percent, p_due_day, p_start_date)
  returning id into v_id;

  -- A lead, or a student coming back after leaving, pausing or finishing, is active again.
  update public.students set status = 'active'
   where id = p_student and status in ('lead', 'left', 'paused', 'graduated');
  perform app.issue_invoice(v_id, p_start_date);
  perform app.add_activity(v_g.center_id, p_student, 'enrollment', 'Enrolled', v_g.name,
                           app.my_staff_membership(v_g.center_id), v_id);
  return v_id;
end $$;
