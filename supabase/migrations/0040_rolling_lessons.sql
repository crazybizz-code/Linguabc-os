-- 0040: lessons keep coming after the first 12 weeks.
--
-- create_group (0007) generates 12 weeks of lessons and nothing extends them,
-- so attendance, the timetable and the parents' schedule go empty once a group
-- has run for 12 weeks. A daily job now keeps every active group's lessons
-- 12 weeks ahead, following its weekly slots, up to the group's end date.
--
-- groups.lessons_generated_until remembers the last day already generated.
-- The job only adds days after it, so a lesson that staff cancelled or moved
-- is never recreated in its old place. Only generate_lessons and the job move
-- it: a lesson added by hand far ahead must not make the job skip weeks.
-- A slot that clashes with another booking is skipped, and the centre's
-- owners and admins get an in-app notice naming the group and the days.

alter table public.groups add column lessons_generated_until date;

-- Existing groups: the end of the run of lessons that carries on from the
-- last past lesson (or the start date), with gaps of at most 14 days. A
-- lesson added by hand weeks after a group's lessons ran out is not part of
-- that run, so the job still fills the weeks before it. A moved or deleted
-- lesson leaves a gap of under 14 days, so the job does not recreate it.
do $$
declare v_g record; v_day date; v_cursor date; v_covered date; v_today date;
begin
  for v_g in select g.id, g.start_date, c.timezone from public.groups g join public.centers c on c.id = g.center_id loop
    v_today := (now() at time zone v_g.timezone)::date;
    select max((l.starts_at at time zone v_g.timezone)::date) into v_covered
      from public.lessons l where l.group_id = v_g.id and (l.starts_at at time zone v_g.timezone)::date < v_today;
    v_cursor := coalesce(v_covered, greatest(v_today, coalesce(v_g.start_date, v_today)) - 1);
    for v_day in select distinct (l.starts_at at time zone v_g.timezone)::date as d
                   from public.lessons l where l.group_id = v_g.id and (l.starts_at at time zone v_g.timezone)::date >= v_today
                  order by 1 loop
      exit when v_day - v_cursor > 14;
      v_covered := v_day;
      v_cursor := v_day;
    end loop;
    update public.groups set lessons_generated_until = v_covered where id = v_g.id;
  end loop;
end $$;

-- create_group and timetable changes make lessons through generate_lessons.
-- Same function as 0003, plus: the range it covered moves the watermark.
-- A lesson inserted by hand does not, so it cannot make the job skip weeks.
create or replace function public.generate_lessons(p_group uuid, p_from date, p_to date)
returns int language plpgsql security definer set search_path = '' as $$
declare v_g public.groups; v_tz text; v_count int := 0; v_day date; v_slot record; v_start timestamptz;
begin
  select * into v_g from public.groups where id = p_group;
  if v_g.id is null or not app.is_staff(v_g.center_id) then perform app.forbid(); end if;
  if p_to < p_from or p_to - p_from > 366 then raise exception 'invalid date range'; end if;
  select timezone into v_tz from public.centers where id = v_g.center_id;

  for v_day in select d::date from generate_series(p_from, p_to, interval '1 day') d loop
    for v_slot in select * from public.group_schedule_slots
                  where group_id = p_group and weekday = extract(isodow from v_day) loop
      v_start := (v_day + v_slot.start_time) at time zone v_tz;
      begin
        insert into public.lessons (center_id, group_id, mentor_id, room_id, starts_at, ends_at)
        values (v_g.center_id, p_group, v_g.mentor_id, coalesce(v_slot.room_id, v_g.room_id),
                v_start, (v_day + v_slot.end_time) at time zone v_tz)
        on conflict (group_id, starts_at) do nothing;
        if found then v_count := v_count + 1; end if;
      exception when exclusion_violation then
        raise exception 'schedule conflict on % at %: room or mentor already booked',
          v_day, v_slot.start_time using errcode = '23P01';
      end;
    end loop;
  end loop;
  -- Every day up to p_to is now covered, so the daily job carries on after it.
  -- Only a range that joins on to what is already covered moves the watermark:
  -- a range months ahead must not make the job skip the weeks before it.
  -- (The job never makes days before today, so "joins on" means by today too.)
  if p_from <= greatest(coalesce(v_g.lessons_generated_until + 1, date '-infinity'),
                        (now() at time zone v_tz)::date, coalesce(v_g.start_date, date '-infinity')) then
    update public.groups set lessons_generated_until = greatest(coalesce(lessons_generated_until, p_to), p_to)
     where id = p_group;
  end if;
  return v_count;
end $$;

-- Generates one group's lessons for days after its watermark, up to p_until.
-- Internal: no role check, called by the daily job only.
create function app.extend_group_lessons(p_group uuid, p_until date)
returns table (created int, skipped int)
language plpgsql security definer set search_path = '' as $$
declare
  v_g public.groups; v_tz text; v_from date; v_to date; v_day date; v_slot record;
  v_created int := 0; v_skipped date[] := '{}';
begin
  select * into v_g from public.groups where id = p_group for update;
  if v_g.id is null then return query select 0, 0; return; end if;
  select timezone into v_tz from public.centers where id = v_g.center_id;

  v_from := greatest(coalesce(v_g.lessons_generated_until, date '-infinity') + 1,
                     (now() at time zone v_tz)::date,
                     coalesce(v_g.start_date, date '-infinity'));
  v_to := least(p_until, coalesce(v_g.end_date, p_until));
  if v_to < v_from then return query select 0, 0; return; end if;

  for v_day in select d::date from generate_series(v_from, v_to, interval '1 day') d loop
    for v_slot in select * from public.group_schedule_slots
                  where group_id = p_group and weekday = extract(isodow from v_day) loop
      begin
        insert into public.lessons (center_id, group_id, mentor_id, room_id, starts_at, ends_at)
        values (v_g.center_id, p_group, v_g.mentor_id, coalesce(v_slot.room_id, v_g.room_id),
                (v_day + v_slot.start_time) at time zone v_tz, (v_day + v_slot.end_time) at time zone v_tz)
        on conflict (group_id, starts_at) do nothing;
        if found then v_created := v_created + 1; end if;
      exception when exclusion_violation then
        v_skipped := v_skipped || v_day;
      end;
    end loop;
  end loop;

  update public.groups set lessons_generated_until = v_to where id = p_group;

  if cardinality(v_skipped) > 0 then
    perform app.notify(v_g.center_id,
      array(select m.id from public.memberships m
             where m.center_id = v_g.center_id and m.status = 'active' and m.role in ('owner', 'admin')),
      'lessons_skipped', 'Lessons not created',
      format('%s: %s lesson(s) were not created because the room or mentor was already booked. Add them on the timetable.',
             v_g.name, cardinality(v_skipped)),
      jsonb_build_object('group', v_g.name, 'group_id', p_group, 'count', cardinality(v_skipped), 'days', to_jsonb(v_skipped)));
  end if;
  return query select v_created, cardinality(v_skipped);
end $$;

-- Daily job: every active group with a weekly timetable, 12 weeks ahead
-- (the same horizon as create_group). Returns lessons created. One group's
-- error is logged and the job moves on, so other centres still get lessons.
create function app.extend_all_lessons()
returns int language plpgsql security definer set search_path = '' as $$
declare v_group record; v_r record; v_total int := 0;
begin
  for v_group in
    select g.id, c.timezone from public.groups g join public.centers c on c.id = g.center_id
     where g.status = 'active'
       and exists (select 1 from public.group_schedule_slots s where s.group_id = g.id)
  loop
    begin
      select * into v_r from app.extend_group_lessons(v_group.id, (now() at time zone v_group.timezone)::date + 83);
      v_total := v_total + v_r.created;
    exception when others then
      raise warning 'extend_all_lessons: group % failed: %', v_group.id, sqlerrm;
    end;
  end loop;
  return v_total;
end $$;

revoke execute on function app.extend_group_lessons(uuid, date), app.extend_all_lessons()
  from public, anon, authenticated;

-- Daily at 01:00 UTC = 06:00 in Tashkent. Skipped where pg_cron is not
-- available (local tests call app.extend_all_lessons() directly).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('extend-lessons', '0 1 * * *', 'select app.extend_all_lessons()');
  end if;
end $$;
