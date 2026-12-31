-- 0112: a day is always the centre's day, never the database's (UTC).
-- The database runs on UTC. From 00:00 to 05:00 in Tashkent its current_date is still yesterday, and on the 1st still
-- last month. These used it:
--   1. enroll_student without a start date. The enrolment itself was put right by a trigger, but the first invoice was
--      made for the UTC day: on the 1st the student owed LAST month, and the daily job then billed this month as well.
--   2. That trigger (enrollments_local_start) compared the date with current_date, so in those hours a start or a transfer
--      dated yesterday on purpose was silently moved to today. Now a date that is given is kept; only a missing one is filled in.
--   3. students.joined_on: a student added in those hours joined "yesterday" (reports, Telegram).
--   4. create_group without a start date, and "overdue" in invoice_balances, which began at 05:00 instead of midnight.
--   5. group_coin_ranking: its month began at 10:00 on the 1st, not 00:00 (a date and a timestamp in one coalesce were
--      moved by the time zone twice), so coins of that first morning were in the wrong month.
-- No row is changed: invoices already made stay as they are. To find wrong ones: docs/CENTRE-DATES.md.
-- Way back: supabase/rollback/0112_centre_dates.down.sql.

-- invoice_balances runs as the person reading it. This gives only a date.
grant execute on function app.center_today_of(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enroll_student(p_student uuid, p_group uuid, p_monthly_fee bigint DEFAULT NULL::bigint, p_discount_percent numeric DEFAULT 0, p_due_day smallint DEFAULT 5, p_start_date date DEFAULT NULL::date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_g public.groups; v_fee bigint; v_id uuid; v_taken int; v_start date;
begin
  select * into v_g from public.groups where id = p_group for update;
  if v_g.id is null or not app.is_admin(v_g.center_id) then perform app.forbid(); end if;
  v_start := coalesce(p_start_date, app.center_today_of(v_g.center_id));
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
  values (v_g.center_id, p_student, p_group, v_fee, p_discount_percent, p_due_day, v_start)
  returning id into v_id;

  -- A lead, or a student coming back after leaving, pausing or finishing, is active again.
  update public.students set status = 'active'
   where id = p_student and status in ('lead', 'left', 'paused', 'graduated');
  perform app.issue_invoice(v_id, v_start);
  perform app.add_activity(v_g.center_id, p_student, 'enrollment', 'Enrolled', v_g.name,
                           app.my_staff_membership(v_g.center_id), v_id);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.create_group(p_center uuid, p_name text, p_course uuid, p_branch uuid, p_mentor uuid DEFAULT NULL::uuid, p_room_name text DEFAULT NULL::text, p_capacity integer DEFAULT NULL::integer, p_start_date date DEFAULT NULL::date, p_weekdays smallint[] DEFAULT '{}'::smallint[], p_start_time time without time zone DEFAULT NULL::time without time zone, p_end_time time without time zone DEFAULT NULL::time without time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_room uuid; v_group uuid; v_day smallint; v_start date;
begin
  if not app.is_staff(p_center) then perform app.forbid(); end if;
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'Enter a group name.'; end if;
  if p_mentor is not null and not exists (
       select 1 from public.memberships
       where id = p_mentor and center_id = p_center and role = 'mentor' and status in ('active','invited')) then
    raise exception 'Choose a mentor from this centre.';
  end if;
  if cardinality(p_weekdays) > 0 and (p_start_time is null or p_end_time is null or p_end_time <= p_start_time) then
    raise exception 'Set a start and end time for the lessons.';
  end if;

  if coalesce(trim(p_room_name), '') <> '' then
    select id into v_room from public.rooms where branch_id = p_branch and lower(name) = lower(trim(p_room_name));
    if v_room is null then
      insert into public.rooms (center_id, branch_id, name) values (p_center, p_branch, trim(p_room_name))
      returning id into v_room;
    end if;
  end if;

  v_start := coalesce(p_start_date, app.center_today_of(p_center));
  insert into public.groups (center_id, branch_id, course_id, mentor_id, room_id, name, capacity, start_date)
  values (p_center, p_branch, p_course, p_mentor, v_room, trim(p_name), p_capacity, v_start)
  returning id into v_group;

  foreach v_day in array p_weekdays loop
    insert into public.group_schedule_slots (center_id, group_id, weekday, start_time, end_time)
    values (p_center, v_group, v_day, p_start_time, p_end_time);
  end loop;

  if cardinality(p_weekdays) > 0 then
    perform public.generate_lessons(v_group, v_start,
                                    v_start + 83);
  end if;
  return v_group;
end $function$;

CREATE OR REPLACE FUNCTION public.group_coin_ranking(p_group uuid, p_month date DEFAULT NULL::date)
 RETURNS TABLE(student_id uuid, name text, earned integer, rank integer, is_me boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_g public.groups; v_from timestamptz; v_to timestamptz; v_full boolean; v_tz text;
begin
  select * into v_g from public.groups where id = p_group;
  if v_g.id is null or not app.can_see_group(p_group) then perform app.forbid(); end if;
  if (select coin_rules->>'ranking' from public.centers where id = v_g.center_id) = 'off'
     and not app.is_staff(v_g.center_id) and not app.is_mentor_of_group(p_group) then
    return;
  end if;
  v_full := app.is_staff(v_g.center_id) or app.is_mentor_of_group(p_group);
  select timezone into v_tz from public.centers where id = v_g.center_id;
  v_from := date_trunc('month', coalesce(p_month::timestamp, now() at time zone v_tz)) at time zone v_tz;
  v_to := (v_from at time zone v_tz + interval '1 month') at time zone v_tz;
  return query
  with m as (
    select e.student_id, s.full_name from public.enrollments e join public.students s on s.id = e.student_id
     where e.group_id = p_group and e.status = 'active'
  ), x as (
    select m.student_id, m.full_name,
           coalesce((select sum(l.amount) from public.coin_ledger l
                      where l.student_id = m.student_id and l.kind not in ('redemption', 'refund', 'expiry')
                        and l.created_at >= v_from and l.created_at < v_to), 0)::int as earned
    from m
  )
  -- classmates get no ids, only a first name
  select case when v_full or x.student_id in (select app.my_student_ids()) then x.student_id end,
         case when v_full or x.student_id in (select app.my_student_ids()) then x.full_name
              else split_part(x.full_name, ' ', 1) end,
         x.earned, (rank() over (order by x.earned desc))::int,
         x.student_id in (select app.my_student_ids())
  from x order by x.earned desc, x.full_name;
end $function$;

-- One trigger for both tables: no date given = today at the centre.
create or replace function app.fill_centre_day() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'enrollments' then
    if new.start_date is null then new.start_date := app.center_today_of(new.center_id); end if;
  elsif new.joined_on is null then
    new.joined_on := app.center_today_of(new.center_id);
  end if;
  return new;
end $$;
revoke all on function app.fill_centre_day() from public, anon, authenticated;

drop trigger enrollments_local_start on public.enrollments;
drop function app.enrollment_local_start();
alter table public.enrollments alter column start_date drop default;
alter table public.students alter column joined_on drop default;
create trigger enrollments_local_start before insert on public.enrollments for each row execute function app.fill_centre_day();
create trigger students_local_joined before insert on public.students for each row execute function app.fill_centre_day();

create or replace view public.invoice_balances with (security_invoker = true) as
 SELECT i.id,
    i.center_id,
    i.student_id,
    i.enrollment_id,
    i.period,
    i.due_date,
    i.amount,
    COALESCE(p.net_paid, (0)::numeric) AS paid,
    (((i.amount)::numeric - COALESCE(p.net_paid, (0)::numeric)) - (c.credited)::numeric) AS balance,
        CASE
            WHEN (i.status = 'void'::public.invoice_status) THEN 'void'::text
            WHEN ((COALESCE(p.net_paid, (0)::numeric) + (c.credited)::numeric) >= (i.amount)::numeric) THEN 'paid'::text
            WHEN (i.due_date < app.center_today_of(i.center_id)) THEN 'overdue'::text
            WHEN ((COALESCE(p.net_paid, (0)::numeric) + (c.credited)::numeric) > (0)::numeric) THEN 'partial'::text
            ELSE 'pending'::text
        END AS payment_status,
    c.credited,
    i.kind,
    i.seq,
    i.of_n,
    i.lessons
   FROM ((public.invoices i
     LEFT JOIN LATERAL ( SELECT sum(
                CASE
                    WHEN (payments.kind = 'payment'::public.payment_kind) THEN payments.amount
                    ELSE (- payments.amount)
                END) AS net_paid
           FROM public.payments
          WHERE (payments.invoice_id = i.id)) p ON (true))
     CROSS JOIN LATERAL ( SELECT app.invoice_credited(i.id) AS credited) c);
