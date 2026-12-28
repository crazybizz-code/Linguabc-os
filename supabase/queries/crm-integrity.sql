-- Reads only. Rows from before 0095 that its rules would refuse today. They
-- are history: nothing changes them by itself. Look at each with the centre;
-- late money in section 2 may mean a teacher is still owed a share (put it
-- right with a pay adjustment in the open month).
\echo '1. payments dated later than they were recorded'
select p.center_id, p.receipt_no, p.kind, p.amount, p.paid_at, p.created_at from public.payments p
 where p.paid_at > p.created_at + interval '5 minutes' order by p.created_at;
\echo '2. payments recorded after the payroll of their month was approved'
select p.center_id, p.receipt_no, p.kind, p.amount, p.paid_at, p.created_at, m.approved_at from public.payments p
  join public.centers c on c.id = p.center_id
  join public.payroll_months m on m.center_id = p.center_id and m.month = date_trunc('month', p.paid_at at time zone c.timezone)::date
 where p.created_at > m.approved_at order by p.created_at;
\echo '3. attendance for a lesson outside the time in the group (also normal after a back-dated leave)'
select a.center_id, a.lesson_id, a.student_id, a.status, (l.starts_at at time zone c.timezone)::date as day, a.marked_at from public.attendance_records a
  join public.lessons l on l.id = a.lesson_id join public.centers c on c.id = a.center_id
 where not exists (select 1 from public.enrollments e where e.student_id = a.student_id and e.group_id = l.group_id
                    and e.start_date <= (l.starts_at at time zone c.timezone)::date
                    and (e.end_date >= (l.starts_at at time zone c.timezone)::date or (e.end_date is null and e.status = 'active'))) order by a.marked_at;
