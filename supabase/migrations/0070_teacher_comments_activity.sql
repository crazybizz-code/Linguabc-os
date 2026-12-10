-- 0070: teacher comments for parents, and a log of what teachers do
-- (Firdavs, 2026-12-10).
--
-- 1. A teacher may write a short comment about one of their students for the
--    parents ("Speaking improved, needs more vocabulary"). Optional, never
--    required. Parents get it in the app and on Telegram. Staff (owner,
--    admin, academic manager) may write one too. At most 3 per student per
--    author a day.
-- 2. staff_activity: what each teacher did in a period (attendance marked,
--    homework set and checked, comments, announcements, coins given by
--    hand), newest first, for owner, admin and academic manager only.

create table public.student_comments (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null references public.centers(id) on delete cascade,
  student_id uuid not null,
  author_id  uuid not null,
  body       text not null check (length(trim(body)) between 3 and 1000),
  created_at timestamptz not null default now(),
  foreign key (student_id, center_id) references public.students(id, center_id) on delete cascade,
  foreign key (author_id, center_id)  references public.memberships(id, center_id)
);
create index student_comments_student_idx on public.student_comments (student_id, created_at desc);
create index student_comments_author_idx on public.student_comments (center_id, author_id, created_at desc);
alter table public.student_comments enable row level security;

-- Staff see all; a teacher sees comments on the students they teach.
-- Parents read them through their notifications, not this table.
create policy student_comments_select on public.student_comments for select to authenticated
  using (app.is_staff(center_id) or app.is_mentor_of_student(student_id));
grant select on public.student_comments to authenticated;

create function public.add_student_comment(p_student uuid, p_body text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_center uuid; v_name text; v_me uuid; v_author text; v_body text := trim(coalesce(p_body, ''));
  v_id uuid; v_to uuid[];
begin
  select center_id, full_name into v_center, v_name from public.students where id = p_student;
  if v_center is null or not (app.is_staff(v_center) or app.is_mentor_of_student(p_student)) then perform app.forbid(); end if;
  v_me := app.my_staff_membership(v_center);
  if v_me is null then perform app.forbid(); end if;
  if length(v_body) < 3 then raise exception 'comment is too short'; end if;
  if length(v_body) > 1000 then raise exception 'comment is too long'; end if;
  perform 1 from public.students where id = p_student for update;
  if (select count(*) from public.student_comments c
      where c.student_id = p_student and c.author_id = v_me and c.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'daily limit reached: 3 comments a day for one student';
  end if;
  select full_name into v_author from public.memberships where id = v_me;

  insert into public.student_comments (center_id, student_id, author_id, body)
  values (v_center, p_student, v_me, v_body) returning id into v_id;
  v_to := app.family_of(p_student, false);   -- parents only
  perform app.notify(v_center, v_to, 'teacher_comment', 'Comment from the teacher', v_body,
    jsonb_build_object('comment_id', v_id, 'student', v_name, 'student_id', p_student, 'author', v_author, 'body', v_body));
  return coalesce(array_length(v_to, 1), 0);
end $$;
revoke execute on function public.add_student_comment(uuid, text) from public, anon;
grant execute on function public.add_student_comment(uuid, text) to authenticated;

create or replace function app.tg_kind_wanted(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('attendance', 'payment_due', 'payment_overdue', 'payment',
                    'lesson_cancelled', 'lesson_moved', 'mock_released', 'weekly_report',
                    'homework_reviewed', 'announcement', 'teacher_comment');
$$;

-- ------------------------------------------------------- activity log
-- One row per thing done. Attendance counts once per lesson (the first
-- mark). p_mentor narrows to one person; p_days is 1-90.
create function public.staff_activity(p_center uuid, p_mentor uuid default null, p_days int default 14)
returns table (at timestamptz, member_id uuid, member_name text, kind text, detail text, student text, group_name text, score numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz;
begin
  if not app.is_staff(p_center) then perform app.forbid(); end if;
  if p_days is null or p_days < 1 or p_days > 90 then raise exception 'choose 1 to 90 days'; end if;
  v_from := now() - make_interval(days => p_days);
  return query
  select x.at, x.member_id, m.full_name, x.kind, x.detail, x.student, x.group_name, x.score
  from (
    -- attendance: one row per lesson, by whoever marked first
    select min(a.marked_at) as at, (array_agg(a.marked_by order by a.marked_at))[1] as member_id, 'attendance'::text as kind,
           format('%s present, %s absent, %s late',
                  count(*) filter (where a.status = 'present'), count(*) filter (where a.status = 'absent'),
                  count(*) filter (where a.status = 'late')) as detail,
           null::text as student, g.name as group_name, null::numeric as score
    from public.attendance_records a
    join public.lessons l on l.id = a.lesson_id
    join public.groups g on g.id = l.group_id
    where a.center_id = p_center and a.marked_at >= v_from and a.marked_by is not null
    group by a.lesson_id, g.name
    union all
    select h.assigned_at, h.assigned_by, 'homework_set', a.title, null, g.name, null
    from public.homework h join public.assignments a on a.id = h.assignment_id join public.groups g on g.id = h.group_id
    where h.center_id = p_center and h.assigned_at >= v_from
    union all
    select s.reviewed_at, s.reviewed_by, 'homework_reviewed', a.title, st.full_name, g.name, s.score
    from public.submissions s
    join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
    join public.groups g on g.id = h.group_id join public.students st on st.id = s.student_id
    where s.center_id = p_center and s.status = 'reviewed' and s.reviewed_at >= v_from and s.reviewed_by is not null
    union all
    select c.created_at, c.author_id, 'comment', c.body, st.full_name, null, null
    from public.student_comments c join public.students st on st.id = c.student_id
    where c.center_id = p_center and c.created_at >= v_from
    union all
    select an.created_at, an.created_by, 'announcement', an.body, null, g.name, null
    from public.announcements an left join public.groups g on g.id = an.group_id
    where an.center_id = p_center and an.created_at >= v_from
    union all
    select cl.created_at, cl.created_by, 'coins', coalesce(cl.note, ''), st.full_name, null, cl.amount
    from public.coin_ledger cl join public.students st on st.id = cl.student_id
    where cl.center_id = p_center and cl.created_at >= v_from and cl.created_by is not null
  ) x
  join public.memberships m on m.id = x.member_id and m.center_id = p_center
  where p_mentor is null or x.member_id = p_mentor
  order by x.at desc
  limit 300;
end $$;
revoke execute on function public.staff_activity(uuid, uuid, int) from public, anon;
grant execute on function public.staff_activity(uuid, uuid, int) to authenticated;
