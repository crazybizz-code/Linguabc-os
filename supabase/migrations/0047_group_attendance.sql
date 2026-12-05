-- =====================================================================
-- LinguABC OS — attendance per group, counted in the database
-- The Groups page used to download every attendance record of every
-- active group and count them in the browser's server. Now it reads one
-- row per group. Same rule as before: excused absences do not count,
-- present and late count as came.
-- security_invoker = true: RLS on attendance_records and lessons applies,
-- so each role sees the same numbers it saw before.
-- =====================================================================

create view public.group_attendance with (security_invoker = true) as
select l.center_id, l.group_id,
       count(*)                                               as marked,
       count(*) filter (where a.status in ('present', 'late')) as came
  from public.attendance_records a
  join public.lessons l on l.id = a.lesson_id and l.center_id = a.center_id
 where a.status <> 'excused'
 group by l.center_id, l.group_id;

revoke all on public.group_attendance from anon, authenticated;
grant select on public.group_attendance to authenticated;
