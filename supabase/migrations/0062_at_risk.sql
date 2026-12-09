-- 0062: students who may leave.
--
-- Five signals, each from the last four weeks in the centre's time zone:
--   absences   the student missed their last 2 or more marked lessons in a row
--              (excused absences do not count and do not break the run)
--   attendance at least 4 lessons marked and under 60% attended
--   homework   at least 2 pieces due and not handed in, and at least half of them
--   payment    an invoice still unpaid 10 days after its due date
--   mock       the latest released mock is lower than the one before
--              (IELTS: 0.5 band or more; Multilevel: 5 points or more)
-- A student is listed with 2 or more signals, or 3 missed lessons in a row.
-- Owners and admins see every signal. Academic managers and teachers do not
-- see payment (as elsewhere: finance is owner and admin only), and teachers
-- see only students in groups they teach.
-- Each Monday at 09:00 Tashkent every owner, admin, academic manager and
-- teacher with someone on their list gets one in-app notice.
--
-- Rollback: supabase/rollback/0062_at_risk.down.sql

create function app.risk_rows(p_center uuid, p_today date, p_finance boolean)
returns table (student_id uuid, full_name text, group_id uuid, group_name text, mentor_id uuid,
               signals text[], absent_run int, attended int, marked int, hw_missed int, hw_due int,
               overdue_balance bigint, overdue_days int, mock_from numeric, mock_to numeric, mock_exam text)
language sql stable security definer set search_path = '' as $$
  with c as (
    select coalesce(timezone, 'Asia/Tashkent') as tz from public.centers where id = p_center
  ), w as (
    select (p_today - 28)::timestamp at time zone c.tz as since, (p_today + 1)::timestamp at time zone c.tz as till from c
  ), st as (
    select distinct on (s.id) s.id, s.full_name, e.group_id, g.name as group_name, g.mentor_id
    from public.students s
    join public.enrollments e on e.student_id = s.id and e.status = 'active'
    join public.groups g on g.id = e.group_id
    where s.center_id = p_center and s.status = 'active'
    order by s.id, e.start_date desc
  ), att as (
    select st.id,
      -- consecutive absences from the latest marked lesson back (excused skipped)
      (select count(*) from (
         select a.status, sum(case when a.status in ('present', 'late') then 1 else 0 end)
                over (order by l.starts_at desc rows unbounded preceding) as seen_present
         from public.attendance_records a join public.lessons l on l.id = a.lesson_id
         where a.student_id = st.id and l.status = 'held' and a.status <> 'excused'
         order by l.starts_at desc limit 10) x
       where x.seen_present = 0 and x.status = 'absent')::int as absent_run,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id, w
        where a.student_id = st.id and l.status = 'held' and a.status <> 'excused'
          and l.starts_at >= w.since and l.starts_at < w.till)::int as marked,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id, w
        where a.student_id = st.id and l.status = 'held' and a.status in ('present', 'late')
          and l.starts_at >= w.since and l.starts_at < w.till)::int as attended
    from st
  ), hw as (
    select st.id,
      count(*)::int as due,
      count(*) filter (where not exists (select 1 from public.submissions sb
                        where sb.homework_id = h.id and sb.student_id = st.id and sb.status in ('submitted', 'reviewed')))::int as missed
    from st
    join public.homework h on h.group_id = st.group_id, w
    where h.due_at >= w.since and h.due_at < least(w.till, now())
    group by st.id
  ), pay as (
    select b.student_id, sum(b.balance)::bigint as balance, max(p_today - b.due_date)::int as days
    from public.invoice_balances b
    where p_finance and b.center_id = p_center and b.payment_status not in ('void', 'paid')
      and b.balance > 0 and b.due_date < p_today - 10
    group by b.student_id
  ), mk as (
    select st.id, x.exam,
      (array_agg(x.v order by x.released_at desc))[2] as prev,
      (array_agg(x.v order by x.released_at desc))[1] as last
    from st
    join lateral (
      select ms.exam::text as exam, r.released_at,
             case when ms.exam::text = 'multilevel' then r.overall_score::numeric else r.overall_band end as v
      from public.mock_result_scores r join public.mock_sessions ms on ms.id = r.mock_session_id
      where r.student_id = st.id and r.status = 'completed' and r.released_at is not null
      order by r.released_at desc limit 2) x on true
    group by st.id, x.exam
  ), mock_drop as (
    -- only when both of the last two results are of the same exam
    select mk.id, mk.exam, mk.prev, mk.last from mk
    where mk.prev is not null and mk.last is not null
      and mk.id not in (select id from mk group by id having count(*) > 1)
      and mk.last <= mk.prev - case when mk.exam = 'multilevel' then 5 else 0.5 end
      and exists (select 1 from public.mock_result_scores r where r.student_id = mk.id and r.released_at >= (select since from w))
  ), sig as (
    select st.*, att.absent_run, att.attended, att.marked, coalesce(hw.missed, 0) as hw_missed, coalesce(hw.due, 0) as hw_due,
           pay.balance, pay.days, md.prev, md.last, md.exam,
           array_remove(array[
             case when att.absent_run >= 2 then 'absences' end,
             case when att.marked >= 4 and att.attended * 10 < att.marked * 6 then 'attendance' end,
             case when coalesce(hw.missed, 0) >= 2 and hw.missed * 2 >= hw.due then 'homework' end,
             case when pay.balance is not null then 'payment' end,
             case when md.id is not null then 'mock' end], null) as signals
    from st
    join att on att.id = st.id
    left join hw on hw.id = st.id
    left join pay on pay.student_id = st.id
    left join mock_drop md on md.id = st.id
  )
  select id, full_name, group_id, group_name, mentor_id, signals, absent_run, attended, marked, hw_missed, hw_due,
         balance, days, prev, last, exam
  from sig
  where cardinality(signals) >= 2 or absent_run >= 3
  order by cardinality(signals) desc, absent_run desc, full_name;
$$;
revoke execute on function app.risk_rows(uuid, date, boolean) from public, anon, authenticated;

-- For the Progress page: the caller's own view of the list.
create function public.students_at_risk(p_center uuid)
returns table (student_id uuid, full_name text, group_id uuid, group_name text,
               signals text[], absent_run int, attended int, marked int, hw_missed int, hw_due int,
               overdue_balance bigint, overdue_days int, mock_from numeric, mock_to numeric, mock_exam text)
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean := app.is_staff(p_center); v_fin boolean := app.is_admin(p_center); v_me uuid;
begin
  if not v_all then
    select id into v_me from public.memberships
     where center_id = p_center and user_id = auth.uid() and status = 'active' and role = 'mentor';
    if v_me is null then perform app.forbid(); end if;
  end if;
  return query
    select r.student_id, r.full_name, r.group_id, r.group_name, r.signals, r.absent_run, r.attended, r.marked,
           r.hw_missed, r.hw_due, r.overdue_balance, r.overdue_days, r.mock_from, r.mock_to, r.mock_exam
    from app.risk_rows(p_center, app.center_today_of(p_center), v_fin) r
    where v_all or r.mentor_id = v_me;
end $$;
revoke execute on function public.students_at_risk(uuid) from public, anon;
grant execute on function public.students_at_risk(uuid) to authenticated;

-- Monday notice: one per person with someone on their list, once a week.
create function app.send_risk_digest(p_center uuid, p_today date)
returns int language plpgsql security definer set search_path = '' as $$
declare m record; v_n int; v_sent int := 0; v_week text := p_today::text;
begin
  for m in select id, role from public.memberships
           where center_id = p_center and status = 'active' and role in ('owner', 'admin', 'academic_manager', 'mentor') loop
    if m.role = 'mentor' then
      select count(*) into v_n from app.risk_rows(p_center, p_today, false) r where r.mentor_id = m.id;
    else
      select count(*) into v_n from app.risk_rows(p_center, p_today, m.role in ('owner', 'admin')) r;
    end if;
    continue when v_n = 0;
    continue when exists (select 1 from public.notifications n where n.recipient_id = m.id
                          and n.data->>'kind' = 'at_risk' and n.data->>'week' = v_week);
    perform app.notify(p_center, array[m.id], 'at_risk', 'Students who may leave',
      format('%s student(s) missed lessons, homework or payments in the last four weeks.', v_n),
      jsonb_build_object('week', v_week, 'count', v_n));
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end $$;

create function app.run_risk_digest()
returns int language plpgsql security definer set search_path = '' as $$
declare c record; v_today date; v_total int := 0;
begin
  for c in select id, timezone from public.centers loop
    v_today := (now() at time zone coalesce(c.timezone, 'Asia/Tashkent'))::date;
    continue when extract(isodow from v_today) <> 1;
    begin
      v_total := v_total + app.send_risk_digest(c.id, v_today);
    exception when others then
      raise warning 'risk digest failed for centre %: %', c.id, sqlerrm;
    end;
  end loop;
  return v_total;
end $$;
revoke execute on function app.send_risk_digest(uuid, date), app.run_risk_digest() from public, anon, authenticated;

-- Mondays 04:00 UTC = 09:00 Tashkent. Skipped where pg_cron is not available.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('risk-digest', '0 4 * * 1', 'select app.run_risk_digest()');
  end if;
end $$;
