-- Reads only. Lessons first marked after the payroll of their month was
-- approved, with no automatic adjustment (0096 makes those from the day it is
-- applied and leaves the older ones alone: they may have been settled by
-- hand). Go through them with the owner; what is still owed is a bonus in the
-- open month. A lesson moved to another day after it was paid for can be listed
-- too. "by_hand" counts the teacher's own bonuses and deductions since.
select l.center_id, (l.starts_at at time zone c.timezone)::date as day, g.name as "group", t.full_name as teacher,
       r.kind as pay_rule, r.rate, x.first_mark, pm.approved_at,
       (select count(*) from public.pay_adjustments p where p.center_id = l.center_id and p.member_id = t.id and p.voided_at is null
           and p.created_at > pm.approved_at and p.late_month is null) as by_hand
  from public.lessons l
  join public.centers c on c.id = l.center_id
  join public.groups g on g.id = l.group_id
  join public.payroll_months pm on pm.center_id = l.center_id and pm.month = date_trunc('month', l.starts_at at time zone c.timezone)::date
  join public.payroll_groups f on f.group_id = l.group_id and f.month = pm.month
  left join public.memberships t on t.id = coalesce(l.mentor_id, f.mentor_id)
  cross join lateral (select min(coalesce(
      (select min(u.at) from public.audit_log u where u.table_name = 'attendance_records' and u.row_id = a.id), a.marked_at)) as first_mark
    from public.attendance_records a where a.lesson_id = l.id) x
  left join lateral (select pr.kind, pr.rate from public.pay_rules pr where pr.member_id = t.id and pr.starts_on <= pm.month and (pr.group_id = l.group_id or pr.group_id is null)
    order by (pr.group_id is null), pr.starts_on desc, pr.created_at desc limit 1) r on true
 where l.status = 'held' and x.first_mark > pm.approved_at
   and not exists (select 1 from public.pay_adjustments p where p.late_group_id = l.group_id and p.late_month = pm.month
                    and (l.starts_at at time zone c.timezone)::date = any (p.late_days))
 order by 1, 2;
