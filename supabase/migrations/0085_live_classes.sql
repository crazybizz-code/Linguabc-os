-- 0085: live (online) classes.
--
-- A lesson is online when it has a meeting link: the group's usual link, or
-- one set for that lesson. A lesson can also be put back in the classroom
-- while its group is online. Jamy stores an https address only; the video
-- runs in Google Meet, Zoom, Teams, Telemost or any other service.
--   set      the group's mentor, the academic manager, the admin
--            (scheduling is operations); not the owner
--   see      owner, admin, academic manager and the group's mentor, always
--   students never read the link from a table. my_live_lessons says which of
--            their lessons are online and when they open; join_lesson gives
--            the link to an actively enrolled student from 15 minutes before
--            the start until the end, and records when they joined.
--   parents  nothing
-- The join log is a hint beside the attendance list. It never marks
-- attendance.
--
-- The group's students are told when the link of a lesson on the same day
-- changes. The notice does not contain the link.
--
-- Rollback: supabase/rollback/0085_live_classes.down.sql

create table public.live_links (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null,
  group_id   uuid not null,
  lesson_id  uuid,                -- null: the group's usual link
  url        text check (url is null or app.is_https_url(url)),   -- null on a lesson: in the classroom
  set_by     uuid not null,
  updated_at timestamptz not null default now(),
  unique (id, center_id),
  foreign key (group_id, center_id)  references public.groups(id, center_id) on delete cascade,
  foreign key (lesson_id, center_id) references public.lessons(id, center_id) on delete cascade,
  foreign key (set_by, center_id)    references public.memberships(id, center_id),
  check (lesson_id is not null or url is not null)
);
create unique index live_links_group_idx  on public.live_links (group_id) where lesson_id is null;
create unique index live_links_lesson_idx on public.live_links (lesson_id) where lesson_id is not null;

create table public.lesson_joins (
  center_id       uuid not null,
  lesson_id       uuid not null,
  student_id      uuid not null,
  first_joined_at timestamptz not null default now(),
  last_joined_at  timestamptz not null default now(),
  times           int not null default 1,
  primary key (lesson_id, student_id),
  foreign key (lesson_id, center_id)  references public.lessons(id, center_id) on delete cascade,
  foreign key (student_id, center_id) references public.students(id, center_id) on delete cascade
);
create index lesson_joins_student_idx on public.lesson_joins (student_id);

create function app.can_set_live_link(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.groups g where g.id = p_group and app.has_role(g.center_id, '{admin,academic_manager}'))
      or app.is_mentor_of_group(p_group);
$$;

create function app.can_view_lesson_work(p_lesson uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lessons l where l.id = p_lesson
                 and (app.can_view_group_work(l.group_id) or l.mentor_id = app.acting_membership()));
$$;

-- The link in force for a lesson; null when it is in the classroom. Internal.
create function app.lesson_live_url(p_lesson uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when o.id is not null then o.url else g.url end
  from public.lessons l
  left join public.live_links o on o.lesson_id = l.id
  left join public.live_links g on g.group_id = l.group_id and g.lesson_id is null
  where l.id = p_lesson;
$$;

-- Tell the group's students about one of today's lessons. Internal.
create function app.notify_live_link(p_lesson uuid, p_online boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lessons; v_group text; v_tz text;
begin
  select * into l from public.lessons where id = p_lesson;
  select g.name, c.timezone into v_group, v_tz from public.groups g join public.centers c on c.id = g.center_id where g.id = l.group_id;
  if l.status = 'cancelled' or l.ends_at <= now()
     or (l.starts_at at time zone v_tz)::date <> (now() at time zone v_tz)::date then return; end if;
  perform app.notify(l.center_id, app.group_audience(l.group_id, false), 'live_link_changed',
    case when p_online then 'Online lesson link changed' else 'Lesson in the classroom' end,
    format(case when p_online then 'The %s lesson on %s has a new link. Join from Jamy.' else 'The %s lesson on %s is in the classroom.' end,
           v_group, app.tz_text(l.starts_at)),
    jsonb_build_object('group', v_group, 'group_id', l.group_id, 'lesson_id', l.id, 'at', l.starts_at, 'online', p_online));
end $$;

revoke all on function app.can_set_live_link(uuid), app.can_view_lesson_work(uuid) from public, anon;
grant execute on function app.can_set_live_link(uuid), app.can_view_lesson_work(uuid) to authenticated;
revoke all on function app.lesson_live_url(uuid), app.notify_live_link(uuid, boolean) from public, anon, authenticated;

alter table public.live_links   enable row level security;
alter table public.lesson_joins enable row level security;
revoke all on public.live_links, public.lesson_joins from public, anon, authenticated;
grant select on public.live_links, public.lesson_joins to authenticated;
create policy aal_required on public.live_links as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy aal_required on public.lesson_joins as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy live_links_select on public.live_links for select to authenticated
  using (app.can_view_group_work(group_id));
create policy lesson_joins_select on public.lesson_joins for select to authenticated
  using (app.can_view_lesson_work(lesson_id));

-- The group's usual link; an empty one removes it. Lessons with their own
-- setting keep it.
create function public.set_group_live_link(p_group uuid, p_url text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_g public.groups; v_url text := nullif(btrim(coalesce(p_url, '')), ''); v_old text; v_tz text; v_lesson uuid;
begin
  if not app.can_set_live_link(p_group) then perform app.forbid(); end if;
  if v_url is not null and not app.is_https_url(v_url) then raise exception 'Enter a full link that starts with https://'; end if;
  select * into v_g from public.groups where id = p_group for update;
  select url into v_old from public.live_links where group_id = p_group and lesson_id is null;
  if v_url is not distinct from v_old then return; end if;
  if v_url is null then
    delete from public.live_links where group_id = p_group and lesson_id is null;
  else
    insert into public.live_links (center_id, group_id, url, set_by) values (v_g.center_id, p_group, v_url, app.my_staff_membership(v_g.center_id))
    on conflict (group_id) where lesson_id is null do update set url = excluded.url, set_by = excluded.set_by, updated_at = now();
  end if;
  -- today's next lesson that follows the usual link
  select timezone into v_tz from public.centers where id = v_g.center_id;
  select l.id into v_lesson from public.lessons l
  where l.group_id = p_group and l.status <> 'cancelled' and l.ends_at > now()
    and (l.starts_at at time zone v_tz)::date = (now() at time zone v_tz)::date
    and not exists (select 1 from public.live_links o where o.lesson_id = l.id)
  order by l.starts_at limit 1;
  if v_lesson is not null then perform app.notify_live_link(v_lesson, v_url is not null); end if;
end $$;

-- One lesson: 'default' follows the group, 'link' has its own link,
-- 'classroom' is not online.
create function public.set_lesson_live_link(p_lesson uuid, p_mode text, p_url text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.lessons; v_url text := nullif(btrim(coalesce(p_url, '')), ''); v_old text; v_new text;
begin
  select * into l from public.lessons where id = p_lesson;
  if l.id is null or not app.can_set_live_link(l.group_id) then perform app.forbid(); end if;
  perform 1 from public.groups where id = l.group_id for update;
  if l.status = 'cancelled' then raise exception 'This lesson was cancelled.'; end if;
  if l.ends_at <= now() then raise exception 'This lesson is over.'; end if;
  if p_mode is null or p_mode not in ('default', 'link', 'classroom') then raise exception 'Choose where the lesson takes place.'; end if;
  if p_mode = 'link' and not app.is_https_url(v_url) then raise exception 'Enter a full link that starts with https://'; end if;
  v_old := app.lesson_live_url(p_lesson);
  if p_mode = 'default' then
    delete from public.live_links where lesson_id = p_lesson;
  else
    insert into public.live_links (center_id, group_id, lesson_id, url, set_by)
    values (l.center_id, l.group_id, l.id, case when p_mode = 'link' then v_url end, app.my_staff_membership(l.center_id))
    on conflict (lesson_id) where lesson_id is not null do update set url = excluded.url, set_by = excluded.set_by, updated_at = now();
  end if;
  v_new := app.lesson_live_url(p_lesson);
  if v_new is distinct from v_old then perform app.notify_live_link(p_lesson, v_new is not null); end if;
end $$;

-- The signed-in student's online lessons of the next two weeks: when each
-- opens, never the link.
create function public.my_live_lessons()
returns table (lesson_id uuid, group_name text, starts_at timestamptz, ends_at timestamptz, opens_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select l.id, g.name, l.starts_at, l.ends_at, l.starts_at - interval '15 minutes'
  from public.enrollments e
  join public.lessons l on l.group_id = e.group_id
  join public.groups g on g.id = l.group_id
  where e.student_id = (app.my_student_row()).id and e.status = 'active'
    and l.status <> 'cancelled' and l.ends_at > now() and l.starts_at < now() + interval '14 days'
    and app.lesson_live_url(l.id) is not null
  order by l.starts_at;
$$;

create function public.join_lesson(p_lesson uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare l public.lessons; v_s public.students; v_url text; v_staff boolean;
begin
  select * into l from public.lessons where id = p_lesson;
  v_staff := l.id is not null and app.can_view_lesson_work(p_lesson);
  if l.id is null or not (v_staff or app.is_student_of_group(l.group_id)) then perform app.forbid(); end if;
  v_url := app.lesson_live_url(p_lesson);
  if v_staff then return v_url; end if;
  if l.status = 'cancelled' then raise exception 'This lesson was cancelled.'; end if;
  if v_url is null then raise exception 'This lesson is in the classroom.'; end if;
  if now() < l.starts_at - interval '15 minutes' then raise exception 'The lesson opens 15 minutes before it starts.'; end if;
  if now() > l.ends_at then raise exception 'This lesson is over.'; end if;
  v_s := app.my_student_row();
  insert into public.lesson_joins (center_id, lesson_id, student_id) values (l.center_id, l.id, v_s.id)
  on conflict (lesson_id, student_id) do update set last_joined_at = now(), times = public.lesson_joins.times + 1;
  return v_url;
end $$;

revoke all on function public.set_group_live_link(uuid, text), public.set_lesson_live_link(uuid, text, text),
  public.my_live_lessons(), public.join_lesson(uuid) from public, anon;
grant execute on function public.set_group_live_link(uuid, text), public.set_lesson_live_link(uuid, text, text),
  public.my_live_lessons(), public.join_lesson(uuid) to authenticated;
