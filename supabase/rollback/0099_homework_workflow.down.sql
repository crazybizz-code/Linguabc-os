-- Rollback of 0099_homework_workflow. Restores the schema exactly as it was
-- before (checked by supabase/tests/49h_homework_workflow.sh). Put the older
-- app back first.
--
-- DATA LOSS: earlier attempts of returned work, drafts of assignments, who
-- withdrew homework and why. Every homework, submission and score stays.
-- It STOPS while homework set for chosen students or withdrawn homework
-- exists: the older app would show it to the whole group. Look at them first:
--   select id, audience, withdrawn_at from homework where audience <> 'group' or withdrawn_at is not null;
do $$ begin
  if exists (select 1 from public.homework where audience <> 'group' or withdrawn_at is not null) then
    raise exception '0099 rollback: homework for chosen students or withdrawn homework exists. See the note at the top of this file.';
  end if;
  if exists (select 1 from public.submissions where attempt > 1) then
    raise notice '0099 rollback: earlier attempts of returned work are deleted';
  end if;
end $$;

set local check_function_bodies = off;
alter policy homework_select on public.homework using (((center_id = ( SELECT app.my_center('{owner,admin,academic_manager}'::member_role[]) AS my_center)) OR (group_id = ANY (ARRAY( SELECT app.my_taught_group_ids() AS my_taught_group_ids))) OR (group_id = ANY (ARRAY( SELECT app.my_class_group_ids() AS my_class_group_ids)))));
drop trigger homework_audit on public.homework;
drop function assign_library_item(uuid,text,uuid,timestamp with time zone,text,uuid[]);
drop function save_submission(uuid,jsonb,boolean,integer);

CREATE OR REPLACE FUNCTION public.assign_homework(p_assignment uuid, p_group uuid, p_due_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_a public.assignments; v_g public.groups; v_id uuid; v_by uuid;
begin
  select * into v_a from public.assignments where id = p_assignment;
  select * into v_g from public.groups where id = p_group;
  if v_a.id is null or v_g.id is null or v_a.center_id <> v_g.center_id then perform app.forbid(); end if;
  if not app.can_teach_group(p_group) then perform app.forbid(); end if;
  if v_a.status <> 'approved' then raise exception 'assignment must be approved first'; end if;
  if p_due_at <= now() then raise exception 'due date must be in the future'; end if;

  v_by := app.my_staff_membership(v_g.center_id);
  insert into public.homework (center_id, assignment_id, group_id, assigned_by, due_at)
  values (v_g.center_id, p_assignment, p_group, v_by, p_due_at)
  returning id into v_id;

  insert into public.submissions (center_id, homework_id, student_id)
  select v_g.center_id, v_id, e.student_id from public.enrollments e
  where e.group_id = p_group and e.status = 'active';

  insert into public.activities (center_id, student_id, type, title, detail, actor_id, ref_id)
  select v_g.center_id, e.student_id, 'homework', 'Homework assigned', v_a.title, v_by, v_id
  from public.enrollments e where e.group_id = p_group and e.status = 'active';
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION app.can_hear_audio(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.can_make_audio(p_name) or exists (
    select 1 from public.assignments a
    join public.homework h on h.assignment_id = a.id and h.center_id = a.center_id
    where a.center_id = app.audio_center(p_name)
      and a.content->>'audio_path' = p_name
      and app.can_see_group(h.group_id));
$function$;

CREATE OR REPLACE FUNCTION app.audio_unused(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select not exists (select 1 from public.assignments a
                     where a.center_id = app.audio_center(p_name) and a.content->>'audio_path' = p_name);
$function$;

CREATE OR REPLACE FUNCTION public.assign_assignment(p_assignment uuid, p_group uuid, p_due_at timestamp with time zone, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_hw uuid;
begin
  v_hw := public.assign_homework(p_assignment, p_group, p_due_at);
  if length(coalesce(p_note, '')) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  update public.homework set note = nullif(trim(p_note), '') where id = v_hw;
  return v_hw;
end $function$;

CREATE OR REPLACE FUNCTION public.tg_child_homework(p_tg_user bigint, p_student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.tg_guard(p_tg_user, p_student);
  return jsonb_build_object(
    'timezone', (select c.timezone from public.students s join public.centers c on c.id = s.center_id where s.id = p_student),
    'items', coalesce((
      select jsonb_agg(x order by x->>'due' desc) from (
        select jsonb_build_object('title', a.title, 'skill', a.skill, 'due', h.due_at,
                 'status', coalesce(sb.status::text, 'not_started'),
                 'late', sb.submitted_at is null and h.due_at < now(),
                 'score', case when sb.status in ('submitted','reviewed') then round(sb.score) end) as x
        from public.homework h
        join public.assignments a on a.id = h.assignment_id
        left join public.submissions sb on sb.homework_id = h.id and sb.student_id = p_student
        where h.group_id in (select e.group_id from public.enrollments e where e.student_id = p_student and e.status = 'active')
          and h.due_at >= now() - interval '30 days'
        order by h.due_at desc limit 12) t), '[]'));
end $function$;

CREATE OR REPLACE FUNCTION public.tg_child_results(p_tg_user bigint, p_student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.tg_guard(p_tg_user, p_student);
  return jsonb_build_object(
    'mocks', coalesce((
      select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('name', ms.name, 'at', ms.scheduled_at, 'status', r.status,
                 'reading', r.reading_band, 'listening', r.listening_band, 'writing', r.writing_band,
                 'speaking', r.speaking_band, 'overall', r.overall_band) as x
        from public.mock_result_scores r join public.mock_sessions ms on ms.id = r.mock_session_id
        where r.student_id = p_student and r.released_at is not null
        order by ms.scheduled_at desc limit 5) t), '[]'),
    'homework_avg_30d', (select round(avg(sb.score)) from public.submissions sb
                         where sb.student_id = p_student and sb.status in ('submitted','reviewed')
                           and sb.score is not null and sb.submitted_at >= now() - interval '30 days'),
    'homework_done_30d', (select jsonb_build_object('set', count(*), 'done', count(sb.id) filter (where sb.status in ('submitted','reviewed')))
                          from public.homework h
                          left join public.submissions sb on sb.homework_id = h.id and sb.student_id = p_student
                          where h.group_id in (select e.group_id from public.enrollments e where e.student_id = p_student and e.status = 'active')
                            and h.due_at >= now() - interval '30 days' and h.due_at < now()));
end $function$;

CREATE OR REPLACE FUNCTION public.mentor_kpis(p_center uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tz text; v_from timestamptz; v_to timestamptz; v_prev timestamptz;
  v_me uuid := app.my_membership(p_center, 'mentor');
  v_all boolean := app.is_staff(p_center);
begin
  if not v_all and v_me is null then perform app.forbid(); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'Choose a period of up to about a year.';
  end if;
  select timezone into v_tz from public.centers where id = p_center;
  v_from := p_from::timestamp at time zone v_tz;
  v_to   := (p_to + 1)::timestamp at time zone v_tz;
  v_prev := v_from - (v_to - v_from);

  return jsonb_build_object('from', p_from, 'to', p_to, 'timezone', v_tz, 'mentors', coalesce((
    select jsonb_agg(row_to_json(k)::jsonb order by k.name)
    from (
      select m.id as mentor_id, m.full_name as name, m.status,
        (select count(*) from public.groups g where g.mentor_id = m.id and g.status = 'active') as groups,
        (select count(distinct e.student_id) from public.enrollments e join public.groups g on g.id = e.group_id
          where g.mentor_id = m.id and g.status = 'active' and e.status = 'active') as active_students,
        l.lessons_due, l.lessons_cancelled, l.attendance_recorded,
        case when l.lessons_due > 0 then round(100.0 * l.attendance_recorded / l.lessons_due) end as attendance_completion,
        h.homework_set, h.homework_expected, h.homework_submitted,
        case when h.homework_expected > 0 then round(100.0 * h.homework_submitted / h.homework_expected) end as homework_completion,
        r.reviews_needed, r.reviews_done,
        case when r.reviews_needed > 0 then round(100.0 * r.reviews_done / r.reviews_needed) end as review_completion,
        r.review_hours_avg,
        b.mock_band_avg, b.mock_band_prev
      from public.memberships m
      cross join lateral (
        select count(*) filter (where ls.status <> 'cancelled' and ls.starts_at < now()) as lessons_due,
               count(*) filter (where ls.status = 'cancelled') as lessons_cancelled,
               count(*) filter (where ls.status <> 'cancelled' and ls.starts_at < now()
                                  and exists (select 1 from public.attendance_records a where a.lesson_id = ls.id)) as attendance_recorded
        from public.lessons ls
        where ls.center_id = p_center and ls.mentor_id = m.id and ls.starts_at >= v_from and ls.starts_at < v_to) l
      cross join lateral (
        select count(*) filter (where hw.assigned_at >= v_from and hw.assigned_at < v_to) as homework_set,
               coalesce(sum(hw.expected) filter (where hw.due_at >= v_from and hw.due_at < v_to and hw.due_at < now()), 0) as homework_expected,
               coalesce(sum(hw.handed_in) filter (where hw.due_at >= v_from and hw.due_at < v_to and hw.due_at < now()), 0) as homework_submitted
        from (
          select h.assigned_at, h.due_at,
                 (select count(*) from public.enrollments e where e.group_id = h.group_id and e.status = 'active') as expected,
                 (select count(*) from public.submissions s join public.enrollments e2 on e2.student_id = s.student_id
                   and e2.group_id = h.group_id and e2.status = 'active'
                   where s.homework_id = h.id and s.status in ('submitted','reviewed')) as handed_in
          from public.homework h join public.groups g on g.id = h.group_id
          where h.center_id = p_center and g.mentor_id = m.id) hw) h
      cross join lateral (
        select count(*) as reviews_needed,
               count(*) filter (where s.status = 'reviewed') as reviews_done,
               round((avg(extract(epoch from s.reviewed_at - s.submitted_at)) filter (where s.status = 'reviewed' and s.reviewed_at >= s.submitted_at)) / 3600, 1) as review_hours_avg
        from public.submissions s join public.homework h on h.id = s.homework_id join public.groups g on g.id = h.group_id
        where s.center_id = p_center and g.mentor_id = m.id
          and s.submitted_at >= v_from and s.submitted_at < v_to
          and (s.status = 'reviewed' or (s.status = 'submitted' and s.score is null))
          and s.reviewed_via is distinct from 'auto') r
      cross join lateral (
        select round(avg(x.overall_band) filter (where x.scheduled_at >= v_from and x.scheduled_at < v_to) * 2) / 2 as mock_band_avg,
               round(avg(x.overall_band) filter (where x.scheduled_at >= v_prev and x.scheduled_at < v_from) * 2) / 2 as mock_band_prev
        from (select ms.scheduled_at, rs.overall_band
              from public.mock_result_scores rs join public.mock_sessions ms on ms.id = rs.mock_session_id
              join public.groups g on g.id = ms.group_id
              where ms.center_id = p_center and g.mentor_id = m.id and rs.released_at is not null and rs.overall_band is not null) x) b
      where m.center_id = p_center and m.role = 'mentor' and m.status in ('active','invited')
        and (v_all or m.id = v_me)
    ) k), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION app.close_study_week(p_center uuid, p_week_start date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION app.send_weekly_reports(p_center uuid, p_week_end date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        where c.student_id = s.id and c.kind not in ('redemption', 'refund', 'expiry') and c.created_at >= v_from and c.created_at < v_to) end::int as coins,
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
end $function$;

CREATE OR REPLACE FUNCTION app.risk_rows(p_center uuid, p_today date, p_finance boolean)
 RETURNS TABLE(student_id uuid, full_name text, group_id uuid, group_name text, mentor_id uuid, signals text[], absent_run integer, attended integer, marked integer, hw_missed integer, hw_due integer, overdue_balance bigint, overdue_days integer, mock_from numeric, mock_to numeric, mock_exam text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  ), att as materialized (
    select st.id,
      -- consecutive absences from the latest marked lesson back (excused skipped)
      (select count(*) from (
         select a.status, sum(case when a.status in ('present', 'late') then 1 else 0 end)
                over (order by l.starts_at desc rows unbounded preceding) as seen_present
         from public.attendance_records a join public.lessons l on l.id = a.lesson_id
         where a.student_id = st.id and l.status = 'held' and a.status <> 'excused'
         order by l.starts_at desc limit 10) x
       where x.seen_present = 0 and x.status = 'absent')::int as absent_run,
      p.marked, p.attended
    from st
    cross join lateral (
      select count(*)::int as marked, (count(*) filter (where a.status in ('present', 'late')))::int as attended
      from public.attendance_records a join public.lessons l on l.id = a.lesson_id, w
      where a.student_id = st.id and l.status = 'held' and a.status <> 'excused'
        and l.starts_at >= w.since and l.starts_at < w.till) p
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
$function$;

CREATE OR REPLACE FUNCTION public.start_exam(p_homework uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions := app.my_exam(p_homework);
begin
  if s.status = 'not_started' then
    update public.submissions set status = 'in_progress', started_at = now(),
           deadline_at = now() + make_interval(mins => app.exam_minutes((select exam from public.homework where id = p_homework)))
     where id = s.id;
  elsif s.status = 'in_progress' and s.deadline_at <= now() then
    perform app.finish_exam(s.id);
  end if;
  return app.exam_state(s.id);
end $function$;

CREATE OR REPLACE FUNCTION public.speaking_audio_due(p_limit integer DEFAULT 50)
 RETURNS TABLE(submission_id uuid, paths text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.id, array_agg(s.answers->>(q->>'id'))
  from public.submissions s
  join public.homework h on h.id = s.homework_id
  join public.assignments a on a.id = h.assignment_id
  cross join lateral jsonb_array_elements(coalesce(a.content->'questions', '[]'::jsonb)) q
  where s.status = 'reviewed'
    and (select audio_retention_days from public.ai_limit_defaults where id) is not null
    and s.reviewed_at < now() - make_interval(days => (select audio_retention_days from public.ai_limit_defaults where id))
    and q->>'type' = 'speak' and jsonb_typeof(s.answers->(q->>'id')) = 'string'
    and not exists (select 1 from public.speaking_audio_purges p where p.submission_id = s.id)
  group by s.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$function$;

CREATE OR REPLACE FUNCTION public.speaking_audio_purged(p_submission uuid, p_paths text[])
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into public.speaking_audio_purges (submission_id, center_id, paths)
  select s.id, s.center_id, coalesce(p_paths, '{}') from public.submissions s where s.id = p_submission
  on conflict (submission_id) do nothing;
$function$;

CREATE OR REPLACE FUNCTION app.can_record_speaking(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from app.speak_path(p_name) p
    join public.homework h on h.id = p.homework_id and h.center_id = p.center_id
    join public.assignments a on a.id = h.assignment_id and a.center_id = h.center_id
    join public.students s on s.id = p.student_id and s.center_id = p.center_id
    join public.memberships m on m.id = s.membership_id
    where m.id = app.acting_membership() and m.status = 'active'
      and exists (select 1 from public.enrollments e
                  where e.student_id = s.id and e.group_id = h.group_id and e.status = 'active')
      and exists (select 1 from jsonb_array_elements(coalesce(a.content->'questions', '[]')) q
                  where q->>'id' = p.question_id and q->>'type' = 'speak')
      and not exists (select 1 from public.submissions sb
                      where sb.homework_id = h.id and sb.student_id = s.id and sb.status in ('submitted', 'reviewed'))
      and (h.exam is null or exists (select 1 from public.submissions sb
                      where sb.homework_id = h.id and sb.student_id = s.id and sb.status = 'in_progress'
                        and sb.deadline_at > now() and not sb.answers ? p.question_id)));
$function$;

CREATE OR REPLACE FUNCTION app.close_expired_exams()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; n int := 0;
begin
  for r in select id from public.submissions where status = 'in_progress' and deadline_at < now() - interval '15 seconds'
            order by deadline_at limit 500 for update skip locked loop
    perform app.finish_exam(r.id); n := n + 1;
  end loop;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.release_assessment(p_submission uuid, p_assessment uuid, p_score numeric DEFAULT NULL::numeric, p_feedback text DEFAULT NULL::text, p_expected_release uuid DEFAULT NULL::uuid, p_band numeric DEFAULT NULL::numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions; a public.submission_assessments; v_cur public.assessment_releases; v_me uuid;
        v_score numeric; v_feedback text; v_new uuid; v_version int; v_band numeric;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_mark_submission(p_submission) then perform app.forbid(); end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'nothing to review yet'; end if;
  select * into a from public.submission_assessments where id = p_assessment and submission_id = p_submission;
  if a.id is null then perform app.forbid(); end if;
  if p_score is not null and (p_score < 0 or p_score > 100) then raise exception 'Enter a score from 0 to 100.'; end if;
  if length(p_feedback) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  if p_band is not null and (p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2)) then
    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  if p_band is not null and not app.submission_has_band(p_submission) then
    raise exception 'This is not an IELTS task, so it has no band. Give a score only.';
  end if;
  v_band := coalesce(p_band, a.band);
  v_score := coalesce(round(p_score, 2), a.final_score);
  if v_score is null then raise exception 'Enter a score from 0 to 100.'; end if;
  v_feedback := app.plain_note(coalesce(p_feedback, a.feedback));
  v_cur := app.current_release(p_submission);
  -- the same thing again (a double click): nothing to do
  if v_cur.id is not null and v_cur.score = v_score and app.plain_note(v_cur.feedback) is not distinct from v_feedback
     and v_cur.band is not distinct from v_band
     and (v_cur.assessment_id = a.id or exists (select 1 from public.submission_assessments x where x.id = v_cur.assessment_id and x.based_on = a.id)) then
    return v_cur.id;
  end if;
  if v_cur.id is distinct from p_expected_release then
    raise exception 'This result was changed by someone else. Reload and try again.';
  end if;
  v_me := app.my_staff_membership(s.center_id);
  if v_score = a.final_score and v_band is not distinct from a.band
     and v_feedback is not distinct from app.plain_note(a.feedback) then
    return app.release_internal(s.id, a.id, 'approved', v_score, a.band, v_feedback, v_me);
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = s.id;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, items, feedback, band,
         objective_earned, objective_total, subjective_earned, subjective_total, objective_weight, final_score, created_by, exam)
  values (s.center_id, s.id, v_version, 'mentor', a.id, a.answers_hash, a.items, v_feedback, v_band,
          a.objective_earned, a.objective_total, a.subjective_earned, a.subjective_total, a.objective_weight, v_score, v_me, a.exam)
  returning id into v_new;
  return app.release_internal(s.id, v_new,
    case when v_score = a.final_score and v_band is not distinct from a.band then 'approved' else 'override' end::public.assessment_release_kind,
    v_score, v_band, v_feedback, v_me);
end $function$;

CREATE OR REPLACE FUNCTION public.review_submission(p_submission uuid, p_score numeric, p_feedback text, p_band numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_s public.submissions; v_h public.homework; a public.submission_assessments; v_me uuid; v_new uuid; v_version int;
begin
  select * into v_s from public.submissions where id = p_submission for update;
  select * into v_h from public.homework where id = v_s.homework_id;
  if v_s.id is null or not app.can_mark_submission(p_submission) then
    perform app.forbid();
  end if;
  if v_s.status not in ('submitted','reviewed') then raise exception 'nothing to review yet'; end if;
  if p_score is null or p_score < 0 or p_score > 100 then raise exception 'Enter a score from 0 to 100.'; end if;
  if p_band is not null and (p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2)) then
    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  if p_band is not null and not app.submission_has_band(p_submission) then
    raise exception 'This is not an IELTS task, so it has no band. Give a score only.';
  end if;
  v_me := app.my_staff_membership(v_h.center_id);
  select * into a from public.submission_assessments where submission_id = p_submission and source = 'ai' order by version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = p_submission;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, feedback, band, final_score, created_by)
  values (v_s.center_id, p_submission, v_version, 'mentor', a.id, md5(v_s.answers::text), left(nullif(btrim(p_feedback), ''), 2000), p_band, round(p_score, 2), v_me)
  returning id into v_new;
  perform app.release_internal(p_submission, v_new, case when a.id is null then 'manual' when round(p_score, 2) = a.final_score then 'approved' else 'override' end::public.assessment_release_kind,
                               p_score, p_band, p_feedback, v_me);
end $function$;

CREATE OR REPLACE FUNCTION app.my_exam(p_homework uuid)
 RETURNS submissions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare h public.homework; v_student uuid; s public.submissions;
begin
  select * into h from public.homework where id = p_homework;
  if h.id is null then perform app.forbid(); end if;
  select st.id into v_student from public.students st join public.memberships m on m.id = st.membership_id
   where st.center_id = h.center_id and m.id = app.acting_membership() and m.status = 'active';
  if v_student is null or not exists (select 1 from public.enrollments
      where student_id = v_student and group_id = h.group_id and status = 'active') then
    perform app.forbid();
  end if;
  if h.exam is null then raise exception 'This homework is not a test.'; end if;
  insert into public.submissions (center_id, homework_id, student_id) values (h.center_id, h.id, v_student)
  on conflict (homework_id, student_id) do nothing;
  select * into s from public.submissions where homework_id = h.id and student_id = v_student for update;
  return s;
end $function$;

CREATE OR REPLACE FUNCTION app.notify_homework()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_title text;
begin
  select a.title into v_title from public.assignments a where a.id = new.assignment_id;
  perform app.notify(new.center_id, app.group_audience(new.group_id, false), 'homework_new', 'New homework',
    format('%s, due %s.', v_title, app.tz_text(new.due_at)),
    jsonb_build_object('title', v_title, 'homework_id', new.id, 'due', new.due_at));
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.create_custom_assignment(p_center uuid, p_title text, p_skill skill, p_level cefr_level, p_source assignment_source, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text, p_exam text DEFAULT NULL::text, p_course text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_me uuid; v_staff boolean := app.is_academic_manager(p_center);
        v_passage text := nullif(btrim(coalesce(p_passage, '')), '');
begin
  if not app.can_author(p_center) then perform app.forbid(); end if;
  if p_source not in ('upload','ai') then raise exception 'unsupported source'; end if;
  if coalesce(length(btrim(p_title)), 0) < 3 then raise exception 'Give the assignment a title.'; end if;
  if length(p_title) > 200 then raise exception 'Keep the title under 200 characters.'; end if;
  if length(coalesce(p_passage, '')) > 30000 then raise exception 'The passage is too long (30,000 characters at most).'; end if;
  if p_audio_url is not null and p_audio_url !~ '^https://' then raise exception 'The audio link must be https.'; end if;
  if p_audio_path is not null then
    if p_audio_url is not null then raise exception 'Use either an audio link or generated audio, not both.'; end if;
    if app.audio_center(p_audio_path) is distinct from p_center
       or not exists (select 1 from storage.objects where bucket_id = 'listening-audio' and name = p_audio_path) then
      raise exception 'The audio file was not found. Generate the audio again.';
    end if;
    if exists (select 1 from public.assignments where center_id = p_center and content->>'audio_path' = p_audio_path) then
      raise exception 'That audio is already used by another assignment. Generate the audio again.';
    end if;
  end if;
  perform app.check_questions(p_questions, p_answers, coalesce(p_groups, '[]'));
  perform app.check_exam(p_exam, p_questions, p_skill);
  perform app.check_course(p_course, p_exam, p_questions);
  v_me := app.my_staff_membership(p_center);

  insert into public.assignments (center_id, title, skill, level, course, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_course, p_source,
          jsonb_strip_nulls(jsonb_build_object(
            'passage', case when p_audio_path is null then v_passage end,
            'exam', p_exam,
            'audio_url', p_audio_url,
            'audio_path', p_audio_path,
            'groups', coalesce(p_groups, '[]'),
            'questions', (
              select jsonb_agg(jsonb_strip_nulls(
                       jsonb_build_object('id', x->>'id', 'type', coalesce(x->>'type', 'mc'),
                                          'prompt', btrim(x->>'prompt'), 'group', x->>'group',
                                          'options', x->'options', 'max_words', x->'max_words',
                                          'marks', case when x->>'type' in ('open', 'speak') then x->'marks' end,
                                          'task', case when p_course = 'general' and x->>'type' = 'open' then '"writing_practice"'::jsonb
                                                       when x->>'type' in ('open', 'speak') then x->'task' end,
                                          'data', case when x->>'type' = 'open' then x->'data' end,
                                          'max_seconds', case when x->>'type' = 'speak' then x->'max_seconds' end,
                                          'followup', x->'followup',
                                          'select', case when coalesce(x->>'type','mc') = 'multi'
                                                    then to_jsonb(jsonb_array_length(p_answers->(x->>'id')->'answer')) end))
                     order by o)
              from jsonb_array_elements(p_questions) with ordinality t(x, o)))),
          case when v_staff then 'approved' else 'pending_approval' end::public.assignment_status,
          v_me, case when v_staff then v_me end, case when v_staff then now() end)
  returning id into v_id;

  insert into public.assignment_keys (assignment_id, center_id, answers, transcript)
  values (v_id, p_center, coalesce(p_answers, '{}'), case when p_audio_path is not null then v_passage end);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.assign_library_item(p_center uuid, p_item text, p_group uuid, p_due_at timestamp with time zone, p_instructions text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_item public.library_items; v_assignment uuid; v_me uuid; v_hw uuid;
begin
  if not (app.is_academic_manager(p_center)
          or (app.is_mentor_of_group(p_group)
              and exists (select 1 from public.groups where id = p_group and center_id = p_center))) then
    perform app.forbid();
  end if;
  select * into v_item from public.library_items where id = p_item and status = 'published';
  if v_item.id is null then raise exception 'Library item not found.'; end if;
  if jsonb_array_length(v_item.questions) = 0 then raise exception 'This item has no questions yet.'; end if;
  v_me := app.my_staff_membership(p_center);

  select id into v_assignment from public.assignments
  where center_id = p_center and library_item_id = p_item;

  if v_assignment is null then
    insert into public.assignments (center_id, title, skill, level, source, library_item_id, content,
                                    status, created_by, approved_by, approved_at)
    values (p_center, v_item.title, v_item.skill, v_item.level_min, 'library', v_item.id,
            jsonb_build_object('questions', v_item.questions),
            'approved', v_me, v_me, now())
    returning id into v_assignment;
    insert into public.assignment_keys (assignment_id, center_id, answers)
    select v_assignment, p_center, k.answers from public.library_answer_keys k where k.item_id = v_item.id;
  end if;

  v_hw := public.assign_homework(v_assignment, p_group, p_due_at);
  update public.homework set note = nullif(trim(p_instructions), '') where id = v_hw;
  return v_hw;
end $function$;

CREATE OR REPLACE FUNCTION public.save_submission(p_homework uuid, p_answers jsonb, p_submit boolean DEFAULT false)
 RETURNS submission_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_h public.homework; v_student uuid; v_s public.submissions; v_title text; v_score numeric;
begin
  select * into v_h from public.homework where id = p_homework;
  if v_h.id is null then perform app.forbid(); end if;
  select s.id into v_student from public.students s
  join public.memberships m on m.id = s.membership_id
  where s.center_id = v_h.center_id and m.id = app.acting_membership() and m.status = 'active';
  if v_student is null or not exists (select 1 from public.enrollments
      where student_id = v_student and group_id = v_h.group_id and status = 'active') then
    perform app.forbid();
  end if;
  if v_h.exam is not null then raise exception 'This is a test. Open it in the test screen.'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'answers must be an object'; end if;
  if length(coalesce(p_answers, '{}'::jsonb)::text) > 100000 then raise exception 'Your answers are too long.'; end if;
  perform app.check_spoken_answers(v_h, v_student, coalesce(p_answers, '{}'::jsonb));

  insert into public.submissions (center_id, homework_id, student_id)
  values (v_h.center_id, p_homework, v_student)
  on conflict (homework_id, student_id) do nothing;

  select * into v_s from public.submissions
  where homework_id = p_homework and student_id = v_student for update;
  if v_s.status in ('submitted','reviewed') then raise exception 'already submitted'; end if;

  -- written or spoken parts: no score until the teacher reviews (it would
  -- count only the automatically marked questions)
  if p_submit and not app.needs_review(v_h.assignment_id) then
    v_score := app.grade_answers(v_h.assignment_id, coalesce(p_answers, '{}'::jsonb));
  end if;

  update public.submissions
     set answers = coalesce(p_answers, '{}'::jsonb),
         status = case when p_submit then 'submitted' else 'in_progress' end::public.submission_status,
         started_at = coalesce(started_at, now()),
         submitted_at = case when p_submit then now() end,
         score = case when p_submit then v_score end
   where id = v_s.id
  returning * into v_s;

  if p_submit then
    select a.title into v_title from public.assignments a where a.id = v_h.assignment_id;
    perform app.add_activity(v_h.center_id, v_student, 'homework', 'Homework submitted',
      v_title || coalesce(' · ' || round(v_score)::text || '%', ''), null, p_homework);
  end if;
  return v_s.status;
end $function$;
revoke all on function assign_library_item(uuid,text,uuid,timestamp with time zone,text) from public, anon;
grant execute on function assign_library_item(uuid,text,uuid,timestamp with time zone,text) to authenticated;
revoke all on function save_submission(uuid,jsonb,boolean) from public, anon;
grant execute on function save_submission(uuid,jsonb,boolean) to authenticated;

set local search_path = public;
create or replace view public.student_overview with (security_invoker=true) as
 SELECT s.id,
    s.center_id,
    s.branch_id,
    s.full_name,
    s.phone,
    s.status,
    s.joined_on,
    att.attended,
    att.total_marked,
        CASE
            WHEN (att.total_marked > 0) THEN round(((100.0 * (att.attended)::numeric) / (att.total_marked)::numeric))
            ELSE NULL::numeric
        END AS attendance_pct,
    hw.assigned AS hw_assigned,
    hw.completed AS hw_completed,
    fin.open_balance,
    fin.overdue_count,
    mk.last_overall_band,
    act.last_activity_at
   FROM (((((students s
     LEFT JOIN LATERAL ( SELECT count(*) FILTER (WHERE (a.status = ANY (ARRAY['present'::attendance_status, 'late'::attendance_status]))) AS attended,
            count(*) FILTER (WHERE (a.status <> 'excused'::attendance_status)) AS total_marked
           FROM attendance_records a
          WHERE (a.student_id = s.id)) att ON (true))
     LEFT JOIN LATERAL ( SELECT count(*) AS assigned,
            count(*) FILTER (WHERE (sb.status = ANY (ARRAY['submitted'::submission_status, 'reviewed'::submission_status]))) AS completed
           FROM submissions sb
          WHERE (sb.student_id = s.id)) hw ON (true))
     LEFT JOIN LATERAL ( SELECT sum(b.balance) FILTER (WHERE (b.payment_status = ANY (ARRAY['pending'::text, 'partial'::text, 'overdue'::text]))) AS open_balance,
            count(*) FILTER (WHERE (b.payment_status = 'overdue'::text)) AS overdue_count
           FROM invoice_balances b
          WHERE (b.student_id = s.id)) fin ON (true))
     LEFT JOIN LATERAL ( SELECT app.overall_band(r.reading_band, r.listening_band, r.writing_band, r.speaking_band) AS last_overall_band
           FROM (mock_results r
             JOIN mock_sessions ms ON ((ms.id = r.mock_session_id)))
          WHERE ((r.student_id = s.id) AND (r.status = 'completed'::mock_result_status))
          ORDER BY ms.scheduled_at DESC
         LIMIT 1) mk ON (true))
     LEFT JOIN LATERAL ( SELECT max(x.occurred_at) AS last_activity_at
           FROM activities x
          WHERE (x.student_id = s.id)) act ON (true));
set local search_path to default;

drop function app.homework_asked(uuid,uuid);
drop function app.homework_expected(uuid,uuid);
drop function app.homework_for_me(uuid);
drop function set_homework(uuid,uuid,timestamp with time zone,text,uuid[]);
drop function app.homework_waiting(uuid);
drop function change_homework(uuid,timestamp with time zone,text);
drop function withdraw_homework(uuid,text);
drop function return_submission(uuid,text);
drop function app.can_edit_assignment(uuid);
drop function update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,integer);
drop function archive_assignment(uuid,boolean);
drop function save_assignment_draft(uuid,uuid,assignment_source,jsonb);
drop function delete_assignment_draft(uuid);
drop table public.assignment_drafts;
drop table public.submission_attempts;
alter table public.submissions drop column attempt, drop column returned_at, drop column return_note, drop column first_submitted_at;
alter table public.assignments drop column revision;
alter table public.homework drop column audience, drop column withdrawn_at, drop column withdrawn_by, drop column withdrawn_reason;
