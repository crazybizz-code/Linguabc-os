-- 0056: a weekly report to parents, every Saturday at 10:00 Tashkent.
--
-- One notice per child to each of the child's parents: lessons attended of
-- those held this week, homework handed in of the homework due this week,
-- coins earned (when the centre uses coins) and the latest mock result sent
-- this week (IELTS overall band, or Multilevel score and CEFR level). It
-- reaches the parent portal at once and Telegram through the outbox (0031),
-- which now accepts the "weekly_report" kind. A child with no lesson held,
-- no homework due and no mock this week gets no report. Nobody gets two
-- reports for the same week. The week reported runs Saturday to Friday, so
-- Saturday lessons are in the next report, never lost. On by default for new
-- centres; existing centres start with it off until the owner switches it on.
--
-- Rollback: supabase/rollback/0056_weekly_report.down.sql

alter table public.centers add column weekly_report boolean not null default false;
alter table public.centers alter column weekly_report set default true;

create or replace function app.tg_kind_wanted(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('attendance', 'payment_due', 'payment_overdue', 'payment',
                    'lesson_cancelled', 'lesson_moved', 'mock_released', 'weekly_report');
$$;

-- Builds and sends the week's reports for one centre. p_week_end is the
-- last day of the week reported (centre time); the week is the 7 days up to it.
create function app.send_weekly_reports(p_center uuid, p_week_end date)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_tz text; v_coins boolean; v_from timestamptz; v_to timestamptz; v_week text; r record; v_parents uuid[]; v_sent int := 0;
begin
  select timezone, coins_enabled into v_tz, v_coins from public.centers where id = p_center and weekly_report;
  if v_tz is null then return 0; end if;
  v_from := (p_week_end - 6)::timestamp at time zone v_tz;
  v_to := (p_week_end + 1)::timestamp at time zone v_tz;
  v_week := (p_week_end - 6)::text;
  for r in
    select s.id, s.full_name,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id
        where a.student_id = s.id and l.status = 'held' and l.starts_at >= v_from and l.starts_at < v_to)::int as marked,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id
        where a.student_id = s.id and a.status in ('present', 'late') and l.status = 'held' and l.starts_at >= v_from and l.starts_at < v_to)::int as attended,
      (select count(*) from public.submissions sb join public.homework h on h.id = sb.homework_id
        where sb.student_id = s.id and h.due_at >= v_from and h.due_at < v_to)::int as hw_due,
      (select count(*) from public.submissions sb join public.homework h on h.id = sb.homework_id
        where sb.student_id = s.id and h.due_at >= v_from and h.due_at < v_to and sb.status in ('submitted', 'reviewed'))::int as hw_done,
      case when v_coins then (select coalesce(sum(c.amount), 0) from public.coin_ledger c
        where c.student_id = s.id and c.kind not in ('redemption', 'refund') and c.created_at >= v_from and c.created_at < v_to) end::int as coins,
      m.name as mock_name, m.overall_band, m.overall_score, m.cefr_level
    from public.students s
    left join lateral (
      select ms.name, x.overall_band, x.overall_score, x.cefr_level from public.mock_result_scores x
      join public.mock_sessions ms on ms.id = x.mock_session_id
      where x.student_id = s.id and x.status = 'completed' and x.released_at >= v_from and x.released_at < v_to
      order by x.released_at desc limit 1) m on true
    where s.center_id = p_center and s.status = 'active'
    order by s.id
  loop
    continue when r.marked = 0 and r.hw_due = 0 and r.mock_name is null;
    select coalesce(array_agg(distinct g.membership_id), '{}') into v_parents from public.guardians g
     where g.student_id = r.id and g.membership_id is not null
       and not exists (select 1 from public.notifications n where n.recipient_id = g.membership_id
                        and n.data->>'kind' = 'weekly_report' and n.data->>'student_id' = r.id::text and n.data->>'week' = v_week);
    continue when cardinality(v_parents) = 0;
    -- Uzbek text for Telegram (parents use Uzbek by default); the portal renders its own language from data.
    perform app.notify(p_center, v_parents, 'weekly_report', 'Haftalik hisobot: ' || r.full_name,
      concat_ws(' · ',
        case when r.marked > 0 then format('Darslar: %s/%s', r.attended, r.marked) end,
        case when r.hw_due > 0 then format('Uy vazifasi: %s/%s', r.hw_done, r.hw_due) end,
        case when r.coins is not null and r.coins <> 0 then format('Tangalar: %s', r.coins) end,
        case when r.overall_band is not null then format('%s: %s', r.mock_name, r.overall_band)
             when r.overall_score is not null then format('%s: %s (%s)', r.mock_name, r.overall_score, r.cefr_level) end),
      jsonb_build_object('student', r.full_name, 'student_id', r.id, 'week', v_week,
        'attended', r.attended, 'lessons', r.marked, 'hw_done', r.hw_done, 'hw_due', r.hw_due, 'coins', r.coins,
        'mock', r.mock_name, 'band', r.overall_band, 'score', r.overall_score, 'level', r.cefr_level));
    v_sent := v_sent + cardinality(v_parents);
  end loop;
  return v_sent;
end $$;

-- Daily job: on Saturdays, report the week ending today in each centre.
create function app.run_weekly_reports()
returns int language plpgsql security definer set search_path = '' as $$
declare c record; v_today date; v_total int := 0;
begin
  for c in select id, timezone from public.centers where weekly_report loop
    v_today := (now() at time zone c.timezone)::date;
    continue when extract(isodow from v_today) <> 6;
    begin
      v_total := v_total + app.send_weekly_reports(c.id, v_today - 1);   -- Saturday to Friday
    exception when others then
      raise warning 'run_weekly_reports: centre % failed: %', c.id, sqlerrm;
    end;
  end loop;
  return v_total;
end $$;

create function public.set_weekly_report(p_center uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  if p_on is null then raise exception 'choose on or off'; end if;
  update public.centers set weekly_report = p_on where id = p_center;
end $$;

revoke execute on function app.send_weekly_reports(uuid, date), app.run_weekly_reports() from public, anon, authenticated;
revoke execute on function public.set_weekly_report(uuid, boolean) from public, anon;
grant execute on function public.set_weekly_report(uuid, boolean) to authenticated;

-- Saturdays at 05:00 UTC = 10:00 in Tashkent. Skipped where pg_cron is not
-- available (the local test database); there the function is called directly.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('weekly-reports', '0 5 * * 6', 'select app.run_weekly_reports()');
  end if;
end $$;
