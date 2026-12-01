-- 0040: lessons keep coming after the first 12 weeks.
--
-- create_group (0007) generates 12 weeks of lessons and nothing extends them,
-- so attendance, the timetable and the parents' schedule go empty once a group
-- has run for 12 weeks. A daily job now keeps every active group's lessons
-- 12 weeks ahead, following its weekly slots, up to the group's end date.
--
-- groups.lessons_generated_until remembers the last day already generated.
-- The job only adds days after it, so a lesson that staff cancelled or moved
-- is never recreated in its old place. A slot that clashes with another
-- booking is skipped (and counted) instead of stopping the whole job.

alter table public.groups add column lessons_generated_until date;

-- Existing groups: the last day that already has a lesson, in the centre's time zone.
update public.groups g
   set lessons_generated_until = x.last_day
  from (select l.group_id, max((l.starts_at at time zone c.timezone)::date) as last_day
          from public.lessons l join public.centers c on c.id = l.center_id
         group by l.group_id) x
 where x.group_id = g.id;

-- Every way of creating lessons (create_group, generate_lessons, this job, and
-- timetable changes) moves the watermark forward. Moving a lesson is an
-- update, not an insert, so it never moves the watermark back.
create function app.lessons_bump_watermark()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.groups g
     set lessons_generated_until = greatest(coalesce(g.lessons_generated_until, date '-infinity'), x.last_day)
    from (select n.group_id, max((n.starts_at at time zone c.timezone)::date) as last_day
            from new_rows n join public.centers c on c.id = n.center_id
           group by n.group_id) x
   where g.id = x.group_id;
  return null;
end $$;
revoke execute on function app.lessons_bump_watermark() from public, anon, authenticated;

create trigger lessons_bump_watermark after insert on public.lessons
  referencing new table as new_rows
  for each statement execute function app.lessons_bump_watermark();

-- Generates one group's lessons for days after its watermark, up to p_until.
-- Internal: no role check, called by the daily job only.
create function app.extend_group_lessons(p_group uuid, p_until date)
returns table (created int, skipped int)
language plpgsql security definer set search_path = '' as $$
declare
  v_g public.groups; v_tz text; v_from date; v_to date; v_day date; v_slot record;
  v_created int := 0; v_skipped int := 0;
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
        v_skipped := v_skipped + 1;
      end;
    end loop;
  end loop;

  update public.groups set lessons_generated_until = v_to where id = p_group;
  return query select v_created, v_skipped;
end $$;

-- Daily job: every active group with a weekly timetable, 12 weeks ahead
-- (the same horizon as create_group). Returns lessons created.
create function app.extend_all_lessons()
returns int language plpgsql security definer set search_path = '' as $$
declare v_group record; v_r record; v_total int := 0; v_skipped int := 0;
begin
  for v_group in
    select g.id, c.timezone from public.groups g join public.centers c on c.id = g.center_id
     where g.status = 'active'
       and exists (select 1 from public.group_schedule_slots s where s.group_id = g.id)
  loop
    select * into v_r from app.extend_group_lessons(v_group.id, (now() at time zone v_group.timezone)::date + 83);
    v_total := v_total + v_r.created;
    v_skipped := v_skipped + v_r.skipped;
  end loop;
  if v_skipped > 0 then
    raise warning 'extend_all_lessons: % lesson(s) skipped because the room or mentor was already booked', v_skipped;
  end if;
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
