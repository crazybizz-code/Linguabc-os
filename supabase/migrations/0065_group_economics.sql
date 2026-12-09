-- 0065: groups, money and results side by side (owner and admin).
--
-- group_economics(centre, from, to) works in whole months, because payroll
-- does. For each group it returns:
--   * money: invoiced for months in the range (void invoices left out),
--     credited, paid so far, still owed;
--   * teacher pay: the group's share of each teacher's month. A payslip
--     already lists what each group earned under its rule; the general
--     fixed part and bonuses or deductions are split over the teacher's
--     groups by lessons held. Approved months use the payslips as approved,
--     the current month an estimate from the live calculation (flagged).
--     Pay that cannot be tied to a group (an admin's salary, a teacher with
--     no lessons) is returned as one total;
--   * margin: invoiced minus credits minus teacher pay. Rent and other
--     expenses are not split over groups;
--   * results: students, how many left (0064), attendance, average released
--     IELTS band and Multilevel score of the group's students.
-- Money is involved, so academic managers and teachers are refused.
--
-- Rollback: supabase/rollback/0065_group_economics.down.sql

create function public.group_economics(p_center uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m_from date; v_m_to date; v_now date; v_tz text; v_from_ts timestamptz; v_to_ts timestamptz;
  v jsonb;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'choose a period'; end if;
  v_m_from := date_trunc('month', p_from)::date;
  v_m_to := date_trunc('month', p_to)::date;
  if v_m_to > (v_m_from + interval '11 months')::date then raise exception 'choose at most 12 months'; end if;
  v_now := date_trunc('month', app.center_today_of(p_center))::date;
  if v_m_to > v_now then v_m_to := v_now; end if;
  select timezone into v_tz from public.centers where id = p_center;
  v_from_ts := v_m_from::timestamp at time zone v_tz;
  v_to_ts := ((v_m_to + interval '1 month')::date)::timestamp at time zone v_tz;

  with months as (
    select m::date as m, exists (select 1 from public.payroll_months pm where pm.center_id = p_center and pm.month = m::date) as approved
    from generate_series(v_m_from, greatest(v_m_from, v_m_to), interval '1 month') m
    where m::date <= v_now
  ),
  slips as (   -- one row per teacher and month: total pay and per-group parts
    select mo.m, mo.approved, p.member_id, p.amount, p.groups
    from months mo join public.payslips p on p.center_id = p_center and p.month = mo.m
    where mo.approved
    union all
    select mo.m, mo.approved, c.member_id, c.amount, c.groups
    from months mo cross join lateral app.payroll_compute(p_center, mo.m) c
    where not mo.approved
  ),
  parts as (
    select s.m, s.member_id, s.amount as total, (g->>'group_id')::uuid as group_id,
           coalesce((g->>'amount')::bigint, 0) as own, coalesce((g->>'lessons_held')::int, 0) as lessons
    from slips s cross join lateral jsonb_array_elements(s.groups) g
  ),
  per_teacher as (
    select s.m, s.member_id, s.amount as total,
           coalesce((select sum(p.own) from parts p where p.m = s.m and p.member_id = s.member_id), 0) as own_sum,
           coalesce((select sum(p.lessons) from parts p where p.m = s.m and p.member_id = s.member_id), 0) as lessons_sum
    from slips s
  ),
  pay_by_group as (
    select p.group_id,
           sum(p.own + case when t.lessons_sum > 0 then round((t.total - t.own_sum) * p.lessons::numeric / t.lessons_sum) else 0 end)::bigint as pay
    from parts p join per_teacher t on t.m = p.m and t.member_id = p.member_id
    group by p.group_id
  ),
  unassigned as (   -- whatever was not split over groups, rounding included
    select ((select coalesce(sum(amount), 0) from slips) - (select coalesce(sum(pay), 0) from pay_by_group))::bigint as pay
  ),
  money as (
    select e.group_id, sum(b.amount)::bigint as invoiced, sum(b.amount - b.paid - b.balance)::bigint as credited,
           sum(b.paid)::bigint as paid, sum(greatest(b.balance, 0))::bigint as owed
    from public.invoice_balances b join public.enrollments e on e.id = b.enrollment_id
    where b.center_id = p_center and b.payment_status <> 'void'
      and b.period >= v_m_from and b.period < (v_m_to + interval '1 month')::date
    group by e.group_id
  ),
  att as (
    select l.group_id,
           count(*) filter (where a.status in ('present', 'late'))::int as came,
           count(*) filter (where a.status <> 'excused')::int as counted
    from public.attendance_records a join public.lessons l on l.id = a.lesson_id
    where a.center_id = p_center and l.starts_at >= v_from_ts and l.starts_at < v_to_ts
    group by l.group_id
  ),
  roster as (
    select e.group_id,
           count(distinct e.student_id) filter (where e.start_date < (v_m_to + interval '1 month')::date
                                                and (e.end_date is null or e.end_date >= v_m_from)
                                                and (e.status <> 'dropped' or e.end_date is not null))::int as students,
           count(*) filter (where e.left_reason is not null and e.end_date >= v_m_from
                              and e.end_date < (v_m_to + interval '1 month')::date)::int as left_n
    from public.enrollments e where e.center_id = p_center
    group by e.group_id
  ),
  results as (   -- released results of the group's students while they were in it
    select e.group_id,
           round(avg(r.overall_band) filter (where s.exam = 'ielts') * 2) / 2 as band,
           count(*) filter (where s.exam = 'ielts' and r.overall_band is not null)::int as band_n,
           round(avg(r.overall_score) filter (where s.exam = 'multilevel'))::int as ml_score,
           count(*) filter (where s.exam = 'multilevel' and r.overall_score is not null)::int as ml_n
    from public.mock_result_scores r
    join public.mock_sessions s on s.id = r.mock_session_id
    join public.enrollments e on e.student_id = r.student_id and e.center_id = p_center
      and e.start_date <= (s.scheduled_at at time zone v_tz)::date
      and (e.end_date is null or e.end_date >= (s.scheduled_at at time zone v_tz)::date)
    where r.center_id = p_center and r.released_at is not null
      and s.scheduled_at >= v_from_ts and s.scheduled_at < v_to_ts
      and (r.overall_band is not null or r.overall_score is not null)
    group by e.group_id
  ),
  rows as (
    select g.id, g.name, m.full_name as mentor,
           coalesce(mo.invoiced, 0) as invoiced, coalesce(mo.credited, 0) as credited,
           coalesce(mo.paid, 0) as paid, coalesce(mo.owed, 0) as owed,
           coalesce(pg.pay, 0) as pay,
           coalesce(mo.invoiced, 0) - coalesce(mo.credited, 0) - coalesce(pg.pay, 0) as margin,
           coalesce(ro.students, 0) as students, coalesce(ro.left_n, 0) as left_n,
           case when a.counted > 0 then round(100.0 * a.came / a.counted)::int end as attendance,
           r.band, coalesce(r.band_n, 0) as band_n, r.ml_score, coalesce(r.ml_n, 0) as ml_n
    from public.groups g
    left join public.memberships m on m.id = g.mentor_id
    left join money mo on mo.group_id = g.id
    left join pay_by_group pg on pg.group_id = g.id
    left join roster ro on ro.group_id = g.id
    left join att a on a.group_id = g.id
    left join results r on r.group_id = g.id
    where g.center_id = p_center
  )
  select jsonb_build_object(
    'from', v_m_from, 'to', v_m_to,
    'estimated_months', coalesce((select jsonb_agg(m order by m) from months where not approved), '[]'),
    'payroll_used', exists (select 1 from public.pay_rules where center_id = p_center),
    'groups', coalesce((select jsonb_agg(jsonb_build_object(
        'group_id', id, 'group', name, 'mentor', mentor, 'invoiced', invoiced, 'credited', credited, 'paid', paid,
        'owed', owed, 'teacher_pay', pay, 'margin', margin, 'students', students, 'left', left_n,
        'attendance', attendance, 'band', band, 'band_n', band_n, 'ml_score', ml_score, 'ml_n', ml_n)
        order by margin desc, name)
      from rows where invoiced + pay + students > 0), '[]'),
    'unassigned_pay', (select pay from unassigned),
    'totals', (select jsonb_build_object('invoiced', coalesce(sum(invoiced), 0), 'credited', coalesce(sum(credited), 0),
        'paid', coalesce(sum(paid), 0), 'owed', coalesce(sum(owed), 0), 'teacher_pay', coalesce(sum(pay), 0),
        'margin', coalesce(sum(margin), 0)) from rows))
  into v;
  return v;
end $$;
revoke execute on function public.group_economics(uuid, date, date) from public, anon;
grant execute on function public.group_economics(uuid, date, date) to authenticated;
