-- 0069: two more things parents hear about on Telegram (Firdavs, 2026-12-10).
--
-- 1. Homework scores. When a teacher reviews a submission, the parents now
--    get the score and the teacher's comment too (0022 told only the
--    student). Auto-marked work never reaches 'reviewed', so this is only
--    work a teacher looked at.
-- 2. Announcements. Staff (owner, admin, academic manager) write to the
--    whole centre or to one group; a mentor writes to their own groups.
--    Each student and parent gets an in-app notice; linked parents also get
--    it on Telegram. At most 20 a day per centre, so a slip cannot flood
--    families.

-- ------------------------------------------------------------ 1. homework
create or replace function app.notify_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_title text; v_name text;
begin
  if new.status <> 'reviewed' or old.status = 'reviewed' then return new; end if;
  select a.title into v_title from public.homework h join public.assignments a on a.id = h.assignment_id where h.id = new.homework_id;
  select s.full_name into v_name from public.students s where s.id = new.student_id;
  perform app.notify(new.center_id, app.family_of(new.student_id, true), 'homework_reviewed', 'Homework reviewed',
    format('%s: %s%%.', v_title, coalesce(round(new.score)::text, '—')),
    jsonb_build_object('title', v_title, 'homework_id', new.homework_id, 'score', round(new.score),
                       'student', v_name, 'student_id', new.student_id,
                       'feedback', nullif(left(trim(coalesce(new.feedback, '')), 300), '')));
  return new;
end $$;

-- ------------------------------------------------------- 2. announcements
create table public.announcements (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null references public.centers(id) on delete cascade,
  group_id   uuid,                              -- null: the whole centre
  body       text not null check (length(trim(body)) between 3 and 1000),
  created_by uuid not null,
  recipients int not null default 0,
  created_at timestamptz not null default now(),
  foreign key (group_id, center_id)   references public.groups(id, center_id) on delete cascade,
  foreign key (created_by, center_id) references public.memberships(id, center_id)
);
create index announcements_center_idx on public.announcements (center_id, created_at desc);
alter table public.announcements enable row level security;

-- Staff see every announcement of their centre; a mentor sees their own
-- and those for groups they teach.
create policy announcements_select on public.announcements for select to authenticated
  using (app.is_staff(center_id)
         or created_by = app.my_staff_membership(center_id)
         or (group_id is not null and app.is_mentor_of_group(group_id)));
grant select on public.announcements to authenticated;

create function public.send_announcement(p_center uuid, p_group uuid, p_body text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid; v_body text := trim(coalesce(p_body, '')); v_group text; v_centre text;
  v_to uuid[]; v_id uuid; v_n int;
begin
  if p_group is null then
    if not app.is_staff(p_center) then perform app.forbid('only staff can write to the whole centre'); end if;
  else
    if not exists (select 1 from public.groups g where g.id = p_group and g.center_id = p_center) then perform app.forbid(); end if;
    if not (app.is_staff(p_center) or app.is_mentor_of_group(p_group)) then perform app.forbid(); end if;
  end if;
  v_me := app.my_staff_membership(p_center);
  if v_me is null then perform app.forbid(); end if;
  if length(v_body) < 3 then raise exception 'message is too short'; end if;
  if length(v_body) > 1000 then raise exception 'message is too long'; end if;
  -- the lock makes two sends at the same moment count against each other
  perform 1 from public.centers where id = p_center for update;
  if (select count(*) from public.announcements a
      where a.center_id = p_center and a.created_at > now() - interval '24 hours') >= 20 then
    raise exception 'daily limit reached: 20 announcements in 24 hours';
  end if;

  select name into v_centre from public.centers where id = p_center;
  if p_group is null then
    -- every active, lead or paused student of the centre and their parents
    select coalesce(array_agg(distinct x), '{}') into v_to from (
      select s.membership_id as x from public.students s
      where s.center_id = p_center and s.status in ('lead','active','paused')
      union all
      select g.membership_id from public.guardians g
      join public.students s on s.id = g.student_id and s.center_id = g.center_id
      where g.center_id = p_center and s.status in ('lead','active','paused')
    ) t where x is not null;
  else
    select name into v_group from public.groups where id = p_group;
    v_to := app.group_audience(p_group, true);
  end if;

  insert into public.announcements (center_id, group_id, body, created_by)
  values (p_center, p_group, v_body, v_me) returning id into v_id;
  perform app.notify(p_center, v_to, 'announcement', 'Announcement', v_body,
    jsonb_build_object('announcement_id', v_id, 'body', v_body, 'centre', v_centre, 'group', v_group, 'group_id', p_group,
                       'scope', case when p_group is null then 'center' else 'group' end));
  select count(*) into v_n from public.notifications n
  where n.center_id = p_center and n.created_at >= now()   -- this transaction only
    and n.data->>'announcement_id' = v_id::text;
  update public.announcements set recipients = v_n where id = v_id;
  return v_n;
end $$;
revoke execute on function public.send_announcement(uuid, uuid, text) from public, anon;
grant execute on function public.send_announcement(uuid, uuid, text) to authenticated;

-- ------------------------------------------------------------- Telegram
create or replace function app.tg_kind_wanted(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('attendance', 'payment_due', 'payment_overdue', 'payment',
                    'lesson_cancelled', 'lesson_moved', 'mock_released', 'weekly_report',
                    'homework_reviewed', 'announcement');
$$;

-- As 0031, plus centre-wide announcements: delivered to a parent who still
-- has a current child in that centre.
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
        when p_data ? 'group_id' and p_data->>'group_id' is not null then exists (
          select 1 from public.guardians g
          join public.enrollments e on e.student_id = g.student_id and e.center_id = g.center_id
          join public.students s on s.id = g.student_id and s.center_id = g.center_id
          where g.membership_id = m.id and g.center_id = m.center_id
            and e.group_id = app.tg_uuid(p_data->>'group_id') and e.status = 'active'
            and s.status in ('lead','active','paused'))
        when p_data->>'kind' = 'announcement' and p_data->>'scope' = 'center' then exists (
          select 1 from public.guardians g
          join public.students s on s.id = g.student_id and s.center_id = g.center_id
          where g.membership_id = m.id and g.center_id = m.center_id
            and s.status in ('lead','active','paused'))
        else false
      end);
$$;
