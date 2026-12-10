-- Undo 0069: back to 0022's notify_review, 0056's tg_kind_wanted and 0031's tg_may_deliver.
drop function if exists public.send_announcement(uuid, uuid, text);
drop table if exists public.announcements;

create or replace function app.notify_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_title text; v_me uuid;
begin
  if new.status <> 'reviewed' or old.status = 'reviewed' then return new; end if;
  select a.title into v_title from public.homework h join public.assignments a on a.id = h.assignment_id where h.id = new.homework_id;
  select membership_id into v_me from public.students where id = new.student_id;
  perform app.notify(new.center_id, array[v_me], 'homework_reviewed', 'Homework reviewed',
    format('%s: %s%%.', v_title, coalesce(round(new.score)::text, '—')),
    jsonb_build_object('title', v_title, 'homework_id', new.homework_id, 'score', round(new.score)));
  return new;
end $$;

create or replace function app.tg_kind_wanted(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('attendance', 'payment_due', 'payment_overdue', 'payment',
                    'lesson_cancelled', 'lesson_moved', 'mock_released', 'weekly_report');
$$;

create or replace function app.tg_may_deliver(p_link uuid, p_data jsonb)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.telegram_links l
    join public.memberships m on m.id = l.membership_id and m.center_id = l.center_id
    where l.id = p_link and l.revoked_at is null and l.blocked_at is null
      and m.role = 'parent' and m.status <> 'suspended'
      and case
        when p_data ? 'student_id' then
          app.tg_can_see_student(l.telegram_user_id, app.tg_uuid(p_data->>'student_id'))
        when p_data ? 'group_id' then exists (
          select 1 from public.guardians g
          join public.enrollments e on e.student_id = g.student_id and e.center_id = g.center_id
          join public.students s on s.id = g.student_id and s.center_id = g.center_id
          where g.membership_id = m.id and g.center_id = m.center_id
            and e.group_id = app.tg_uuid(p_data->>'group_id') and e.status = 'active'
            and s.status in ('lead','active','paused'))
        else false
      end);
$$;
