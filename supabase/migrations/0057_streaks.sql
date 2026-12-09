-- 0057: study-week streaks.
--
-- A study week is a Monday-to-Sunday week (centre time) in which the student
-- came to at least one held lesson and handed in every homework due that week.
-- Weeks with no held lessons and no homework for the student (holidays, breaks)
-- are skipped and do not break the streak. Each calendar month the student has
-- a number of free misses (default 2): a missed week uses one and the streak
-- holds. Without one, the streak goes back to 0.
--
-- Every 4th week in a row earns a bonus: streak_4 coins at week 4, then
-- streak_8 coins at week 8, 12, 16 and so on. Amounts are owner settings.
-- Streaks only run while coins are switched on.
--
-- The week is closed by a job on Monday 01:00 Tashkent time (Sunday 20:00 UTC).
--
-- Rollback: supabase/rollback/0057_streaks.down.sql

alter type public.coin_kind add value 'streak';

alter table public.centers alter column coin_rules set default '{
    "attendance": 2, "homework_on_time": 5, "homework_score": 3, "homework_score_min": 70,
    "mock_completed": 10, "personal_best": 20, "manual_weekly_cap": 100, "ranking": "group",
    "streak_4": 15, "streak_8": 30, "streak_freezes": 2}';
update public.centers set coin_rules = '{"streak_4": 15, "streak_8": 30, "streak_freezes": 2}'::jsonb || coin_rules;

create table public.study_weeks (
  center_id   uuid not null references public.centers(id) on delete cascade,
  student_id  uuid not null,
  week_start  date not null check (extract(isodow from week_start) = 1),
  status      text not null check (status in ('study', 'frozen', 'missed')),
  streak      int not null check (streak >= 0),
  attended    int not null default 0,
  lessons     int not null default 0,
  hw_done     int not null default 0,
  hw_due      int not null default 0,
  bonus_entry uuid,
  created_at  timestamptz not null default now(),
  primary key (student_id, week_start),
  foreign key (student_id, center_id) references public.students(id, center_id),
  foreign key (bonus_entry, center_id) references public.coin_ledger(id, center_id),
  check (status <> 'missed' or streak = 0)
);
create index study_weeks_center_idx on public.study_weeks (center_id, week_start);
alter table public.study_weeks enable row level security;
create policy study_weeks_select on public.study_weeks for select to authenticated using (app.can_see_student(student_id));
revoke all on public.study_weeks from anon;
grant select on public.study_weeks to authenticated;

-- Close one week for every active student of a centre. Safe to run twice:
-- a week already closed is left alone.
create function app.close_study_week(p_center uuid, p_week_start date)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_tz text; v_rules jsonb; v_from timestamptz; v_to timestamptz; r record;
  v_prev int; v_used int; v_free int; v_status text; v_streak int; v_bonus int; v_entry uuid; v_n int := 0;
begin
  if extract(isodow from p_week_start) <> 1 then raise exception 'a week starts on Monday'; end if;
  select timezone, coin_rules into v_tz, v_rules from public.centers where id = p_center and coins_enabled;
  if v_tz is null then return 0; end if;
  v_from := p_week_start::timestamp at time zone v_tz;
  v_to := (p_week_start + 7)::timestamp at time zone v_tz;
  v_free := coalesce((v_rules->>'streak_freezes')::int, 2);
  for r in
    select s.id,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id
        where a.student_id = s.id and l.status = 'held' and a.status <> 'excused'
          and l.starts_at >= v_from and l.starts_at < v_to)::int as lessons,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id
        where a.student_id = s.id and l.status = 'held' and a.status in ('present', 'late')
          and l.starts_at >= v_from and l.starts_at < v_to)::int as attended,
      -- homework counts only in groups the student is still in (rows can outlive a move)
      (select count(*) from public.submissions sb join public.homework h on h.id = sb.homework_id
        where sb.student_id = s.id and h.due_at >= v_from and h.due_at < v_to
          and exists (select 1 from public.enrollments e where e.student_id = s.id and e.group_id = h.group_id and e.status = 'active'))::int as hw_due,
      (select count(*) from public.submissions sb join public.homework h on h.id = sb.homework_id
        where sb.student_id = s.id and h.due_at >= v_from and h.due_at < v_to
          and exists (select 1 from public.enrollments e where e.student_id = s.id and e.group_id = h.group_id and e.status = 'active')
          and sb.status in ('submitted', 'reviewed') and sb.submitted_at <= h.due_at)::int as hw_done
    from public.students s
    where s.center_id = p_center and s.status = 'active'
      and not exists (select 1 from public.study_weeks w where w.student_id = s.id and w.week_start = p_week_start)
    order by s.id
  loop
    continue when r.lessons = 0 and r.hw_due = 0;
    select w.streak into v_prev from public.study_weeks w
     where w.student_id = r.id and w.week_start < p_week_start order by w.week_start desc limit 1;
    v_prev := coalesce(v_prev, 0);
    if (r.lessons = 0 or r.attended > 0) and r.hw_done = r.hw_due then
      v_status := 'study'; v_streak := v_prev + 1;
    else
      select count(*) into v_used from public.study_weeks w
       where w.student_id = r.id and w.status = 'frozen'
         and date_trunc('month', w.week_start) = date_trunc('month', p_week_start);
      if v_prev > 0 and v_used < v_free then
        v_status := 'frozen'; v_streak := v_prev;
      else
        v_status := 'missed'; v_streak := 0;
      end if;
    end if;
    v_entry := null;
    if v_status = 'study' and v_streak % 4 = 0 then
      v_bonus := coalesce((v_rules->>(case when v_streak = 4 then 'streak_4' else 'streak_8' end))::int, 0);
      if v_bonus > 0 then
        insert into public.coin_ledger (center_id, student_id, amount, kind, note)
        values (p_center, r.id, v_bonus, 'streak', v_streak::text)
        returning id into v_entry;
      end if;
    end if;
    insert into public.study_weeks (center_id, student_id, week_start, status, streak, attended, lessons, hw_done, hw_due, bonus_entry)
    values (p_center, r.id, p_week_start, v_status, v_streak, r.attended, r.lessons, r.hw_done, r.hw_due, v_entry);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create function app.run_study_weeks()
returns int language plpgsql security definer set search_path = '' as $$
declare c record; v_today date; v_total int := 0;
begin
  for c in select id, timezone from public.centers where coins_enabled loop
    v_today := (now() at time zone c.timezone)::date;
    begin
      -- the Monday of last week, whatever day the job runs
      v_total := v_total + app.close_study_week(c.id, v_today - (extract(isodow from v_today)::int - 1) - 7);
    exception when others then
      raise warning 'run_study_weeks: centre % failed: %', c.id, sqlerrm;
    end;
  end loop;
  return v_total;
end $$;

-- Current streak for one student: weeks in a row, free misses left this
-- month and the last 8 closed weeks. Anyone who can see the student.
create function public.student_streak(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_center uuid; v_tz text; v_rules jsonb; v_today date; v_used int; v_out jsonb;
begin
  if not app.can_see_student(p_student) then perform app.forbid(); end if;
  select s.center_id, c.timezone, c.coin_rules into v_center, v_tz, v_rules
    from public.students s join public.centers c on c.id = s.center_id where s.id = p_student and c.coins_enabled;
  if v_center is null then return null; end if;
  v_today := (now() at time zone v_tz)::date;
  select count(*) into v_used from public.study_weeks w
   where w.student_id = p_student and w.status = 'frozen' and date_trunc('month', w.week_start) = date_trunc('month', v_today);
  select jsonb_build_object(
    'streak', coalesce((select w.streak from public.study_weeks w where w.student_id = p_student order by w.week_start desc limit 1), 0),
    'best', coalesce((select max(w.streak) from public.study_weeks w where w.student_id = p_student), 0),
    'freezes_left', greatest(coalesce((v_rules->>'streak_freezes')::int, 2) - v_used, 0),
    'next_bonus_at', null,
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', x.week_start, 'status', x.status, 'streak', x.streak,
                                         'attended', x.attended, 'lessons', x.lessons, 'hw_done', x.hw_done, 'hw_due', x.hw_due)
                                         order by x.week_start)
                         from (select * from public.study_weeks w where w.student_id = p_student
                               order by w.week_start desc limit 8) x), '[]'::jsonb))
  into v_out;
  return jsonb_set(v_out, '{next_bonus_at}', to_jsonb(((v_out->>'streak')::int / 4 + 1) * 4));
end $$;

revoke execute on function app.close_study_week(uuid, date), app.run_study_weeks() from public, anon, authenticated;
revoke execute on function public.student_streak(uuid) from public, anon;
grant execute on function public.student_streak(uuid) to authenticated;

create or replace function public.set_coin_rules(p_center uuid, p_enabled boolean, p_rules jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb;
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  if p_enabled is null or p_rules is null or jsonb_typeof(p_rules) <> 'object' then raise exception 'choose the coin rules'; end if;
  for k, v in select * from jsonb_each(p_rules) loop
    if k = 'ranking' then
      if v #>> '{}' not in ('group', 'off') then raise exception 'ranking is group or off'; end if;
    elsif k in ('attendance', 'homework_on_time', 'homework_score', 'mock_completed', 'personal_best') then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 1000 or (v::text)::numeric <> trunc((v::text)::numeric) then
        raise exception '% must be a whole number from 0 to 1000', k;
      end if;
    elsif k = 'homework_score_min' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 100 then raise exception 'the homework bar is 0 to 100'; end if;
    elsif k in ('streak_4', 'streak_8') then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 1000 or (v::text)::numeric <> trunc((v::text)::numeric) then
        raise exception '% must be a whole number from 0 to 1000', k;
      end if;
    elsif k = 'streak_freezes' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not in (0, 1, 2, 3, 4) then raise exception 'free misses are 0 to 4 a month'; end if;
    elsif k = 'manual_weekly_cap' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 10000 then raise exception 'the weekly cap is 0 to 10000'; end if;
    else
      raise exception 'unknown coin rule %', k;
    end if;
  end loop;
  update public.centers set coins_enabled = p_enabled, coin_rules = coin_rules || p_rules where id = p_center;
end $$;

-- Mondays 01:00 Tashkent = Sundays 20:00 UTC. Skipped where pg_cron is not
-- available (the local test database); there the function is called directly.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('study-weeks', '0 20 * * 0', 'select app.run_study_weeks()');
  end if;
end $$;
