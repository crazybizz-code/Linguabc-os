-- Undo 0040. Run in one transaction, as the database owner.
-- Keeps every lesson already generated; only stops new ones being added.
begin;
do $$
begin
  -- nested: cron.job only exists where pg_cron is installed
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'extend-lessons';
  end if;
end $$;
drop function app.extend_all_lessons(), app.extend_group_lessons(uuid, date);
-- generate_lessons as in 0003 (without the watermark update)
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
  return v_count;
end $$;
alter table public.groups drop column lessons_generated_until;
commit;
