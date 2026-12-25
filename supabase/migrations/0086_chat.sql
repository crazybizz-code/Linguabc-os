-- =====================================================================
-- 0086: chat
--
-- Two kinds of conversation, and no others (there is no private chat
-- between students):
--   group     one per group: its mentor, the academic manager and the
--             students with an active enrolment in it. A student who leaves
--             the group loses it at once: access is computed from the
--             enrolment on every read, never copied into a member list.
--   student   one per student: the student, their linked parents, the
--             mentors of their groups, and the centre's admin and academic
--             manager.
--
-- The conversation row is made by a trigger with the group or the student,
-- so every conversation has an id from the start and access has one
-- definition: app.my_chat_threads(), for the acting membership (0079).
--
-- Text only, 2,000 characters. Writes go through the functions below.
-- Deleting keeps the row as a tombstone; the text moves to audit_log
-- (readable by the owner).
--
-- Rollback: supabase/rollback/0086_chat.down.sql
-- =====================================================================

create table public.chat_threads (
  id                 uuid primary key default gen_random_uuid(),
  center_id          uuid not null references public.centers(id) on delete cascade,
  kind               text not null check (kind in ('group', 'student')),
  group_id           uuid unique,
  student_id         uuid unique,
  announcements_only boolean not null default false,   -- group: students read, staff write
  last_seq           bigint not null default 0,
  last_message_at    timestamptz,
  created_at         timestamptz not null default now(),
  unique (id, center_id),
  check ((kind = 'group') = (group_id is not null)),
  check ((kind = 'student') = (student_id is not null)),
  foreign key (group_id, center_id)   references public.groups(id, center_id) on delete cascade,
  foreign key (student_id, center_id) references public.students(id, center_id) on delete cascade
);
create index chat_threads_center_idx on public.chat_threads (center_id, last_message_at desc nulls last);

create table public.chat_messages (
  id          uuid primary key default gen_random_uuid(),
  seq         bigint generated always as identity unique,   -- order, paging and "read up to"
  center_id   uuid not null references public.centers(id) on delete cascade,
  thread_id   uuid not null,
  sender_id   uuid not null,
  sender_name text not null,          -- as it was: families cannot read staff memberships
  sender_role public.member_role not null,
  body        text check (char_length(btrim(body)) between 1 and 2000),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  deleted_by  uuid,
  unique (id, center_id),
  check ((deleted_at is null) = (body is not null)),
  check ((deleted_at is null) = (deleted_by is null)),
  -- no cascade: a group or student with messages cannot be deleted from under them
  foreign key (thread_id, center_id)  references public.chat_threads(id, center_id),
  foreign key (sender_id, center_id)  references public.memberships(id, center_id),
  foreign key (deleted_by, center_id) references public.memberships(id, center_id)
);
create index chat_messages_thread_idx on public.chat_messages (thread_id, seq desc);
create index chat_messages_sender_idx on public.chat_messages (sender_id, created_at desc);

create table public.chat_reads (
  thread_id     uuid not null,
  membership_id uuid not null,
  center_id     uuid not null references public.centers(id) on delete cascade,
  last_seq      bigint not null default 0,
  read_at       timestamptz not null default now(),
  primary key (thread_id, membership_id),
  foreign key (thread_id, center_id)     references public.chat_threads(id, center_id) on delete cascade,
  foreign key (membership_id, center_id) references public.memberships(id, center_id) on delete cascade
);
create index chat_reads_membership_idx on public.chat_reads (membership_id);

-- --------------------------------------------- one conversation for each
create function app.chat_thread_for_new() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'groups' then
    insert into public.chat_threads (center_id, kind, group_id) values (new.center_id, 'group', new.id);
  else
    insert into public.chat_threads (center_id, kind, student_id) values (new.center_id, 'student', new.id);
  end if;
  return null;
end $$;
create trigger groups_chat_thread after insert on public.groups
  for each row execute function app.chat_thread_for_new();
create trigger students_chat_thread after insert on public.students
  for each row execute function app.chat_thread_for_new();
insert into public.chat_threads (center_id, kind, group_id) select center_id, 'group', id from public.groups;
insert into public.chat_threads (center_id, kind, student_id) select center_id, 'student', id from public.students;

-- ------------------------------------------------ messages never change
-- The only change is the tombstone. Removing a row needs the centre gone, or
-- the cleanup of docs/SECURITY.md (set local app.cleanup = 'on').
create function app.chat_messages_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.centers where id = old.center_id) or current_setting('app.cleanup', true) = 'on' then
      return old;
    end if;
  elsif old.deleted_at is null and new.deleted_at is not null
        and (to_jsonb(new) - '{body,deleted_at,deleted_by}'::text[]) = (to_jsonb(old) - '{body,deleted_at,deleted_by}'::text[]) then
    return new;
  end if;
  raise exception 'messages cannot be edited' using errcode = '42501';
end $$;
create trigger chat_messages_guard before update or delete on public.chat_messages
  for each row execute function app.chat_messages_guard();
create trigger chat_messages_audit after update on public.chat_messages
  for each row execute function app.audit();
create trigger chat_threads_audit after update of announcements_only on public.chat_threads
  for each row when (old.announcements_only is distinct from new.announcements_only) execute function app.audit();

-- ---------------------------------------------------------------- access
-- The conversations of the acting membership. Every policy and function
-- below asks this one.
create function app.my_chat_threads() returns setof uuid
language sql stable security definer set search_path = '' as $$
  with me as (select m.id, m.center_id, m.role from public.memberships m
              where m.id = app.acting_membership() and m.status = 'active')
  select t.id from me join public.chat_threads t on t.center_id = me.center_id
   where case t.kind
     when 'group' then
       me.role = 'academic_manager'
       or (me.role = 'mentor' and t.group_id in (select g.id from public.groups g where g.mentor_id = me.id))
       or (me.role = 'student' and t.group_id in (
             select e.group_id from public.students s join public.enrollments e on e.student_id = s.id
              where s.membership_id = me.id and e.status = 'active'))
     else
       me.role in ('admin', 'academic_manager')
       or (me.role = 'mentor' and t.student_id in (
             select e.student_id from public.groups g join public.enrollments e on e.group_id = g.id
              where g.mentor_id = me.id and e.status = 'active'))
       or (me.role in ('student', 'parent') and t.student_id in (select app.my_student_ids()))
     end;
$$;

-- May the acting membership write here now? Staff always, except in an
-- archived group. Students: not in an announcements-only group. Families:
-- not after the student has left the centre (they keep reading).
create function app.chat_can_post(p_thread uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chat_threads t
    left join public.groups g on g.id = t.group_id
    left join public.students s on s.id = t.student_id
    join public.memberships me on me.id = app.acting_membership()
    where t.id = p_thread and t.id in (select app.my_chat_threads())
      and case when t.kind = 'group' then g.status = 'active' and (me.role <> 'student' or not t.announcements_only)
               else me.role in ('admin', 'academic_manager', 'mentor') or s.status in ('lead', 'active', 'paused') end);
$$;

revoke all on function app.chat_thread_for_new(), app.chat_messages_guard(), app.my_chat_threads(), app.chat_can_post(uuid)
  from public, anon, authenticated;
grant execute on function app.my_chat_threads() to authenticated;   -- used by the policies

do $$ declare t text; begin
  foreach t in array array['chat_threads', 'chat_messages', 'chat_reads'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy aal_required on public.%I as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()))', t);
  end loop;
end $$;
create policy chat_threads_select on public.chat_threads for select to authenticated
  using (id in (select app.my_chat_threads()));
create policy chat_messages_select on public.chat_messages for select to authenticated
  using (thread_id in (select app.my_chat_threads()));
create policy chat_reads_select on public.chat_reads for select to authenticated
  using (membership_id = (select app.acting_membership()));

-- Live: Realtime applies the policy above to each listener (as in 0021).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.chat_messages;
  end if;
end $$;

-- ------------------------------------------------------------- functions
-- My conversations, newest first. Groups always; a student's conversation
-- when something was written in it (always for the family itself), or when
-- p_search matches the name.
create function public.chat_list(p_search text default null)
returns table (thread_id uuid, kind text, title text, announcements_only boolean, last_message_at timestamptz, preview text, unread int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me public.memberships; v_like text := nullif(btrim(p_search), '');
begin
  select * into me from public.memberships where id = app.acting_membership();
  if me.id is null then perform app.forbid(); end if;
  v_like := '%' || replace(replace(replace(v_like, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return query
  select t.id, t.kind, coalesce(g.name, s.full_name), t.announcements_only, t.last_message_at, left(l.body, 90),
         case when t.last_seq > coalesce(r.last_seq, 0) then (
           select count(*)::int from (select 1 from public.chat_messages m where m.thread_id = t.id and m.seq > coalesce(r.last_seq, 0)
             and m.sender_id <> me.id and m.deleted_at is null and m.created_at >= me.created_at limit 99) x) else 0 end
  from public.chat_threads t
  left join public.groups g on g.id = t.group_id
  left join public.students s on s.id = t.student_id
  left join public.chat_reads r on r.thread_id = t.id and r.membership_id = me.id
  left join lateral (select m.body from public.chat_messages m where m.thread_id = t.id and m.deleted_at is null order by m.seq desc limit 1) l on true
  where t.id in (select app.my_chat_threads())
    and case when v_like is not null then coalesce(g.name, s.full_name) ilike v_like
             when t.kind = 'group' then g.status = 'active' or t.last_message_at is not null
             else t.last_message_at is not null or me.role in ('student', 'parent') end
  order by t.last_message_at desc nulls last, t.kind, coalesce(g.name, s.full_name)
  limit 200;
end $$;

-- How many messages wait for me (for the badge in the menu; 99 is "many").
create function public.chat_unread() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from (
    select 1 from public.memberships me
    join public.chat_threads t on t.center_id = me.center_id and t.last_seq > 0
    left join public.chat_reads r on r.thread_id = t.id and r.membership_id = me.id
    join public.chat_messages m on m.thread_id = t.id and m.seq > coalesce(r.last_seq, 0)
     and m.sender_id <> me.id and m.deleted_at is null and m.created_at >= me.created_at
    where me.id = app.acting_membership() and t.last_seq > coalesce(r.last_seq, 0) and t.id in (select app.my_chat_threads())
    limit 99) x;
$$;

-- One conversation: what I may do in it, and a page of messages, oldest
-- first (p_before: the seq of the oldest message already shown).
create function public.chat_open(p_thread uuid, p_before bigint default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me public.memberships; t public.chat_threads; v_mod boolean; v_n int := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  select * into me from public.memberships where id = app.acting_membership();
  select * into t from public.chat_threads c where c.id = p_thread and c.id in (select app.my_chat_threads());
  if me.id is null or t.id is null then perform app.forbid(); end if;
  v_mod := me.role in ('admin', 'academic_manager');
  return (
    with page as (select m.* from public.chat_messages m
                   where m.thread_id = t.id and (p_before is null or m.seq < p_before) order by m.seq desc limit v_n + 1)
    select jsonb_build_object(
      'thread_id', t.id, 'kind', t.kind, 'group_id', t.group_id, 'student_id', t.student_id,
      'title', coalesce((select g.name from public.groups g where g.id = t.group_id), (select s.full_name from public.students s where s.id = t.student_id)),
      'announcements_only', t.announcements_only,
      'can_post', app.chat_can_post(t.id),
      'can_close', t.kind = 'group' and me.role in ('academic_manager', 'mentor'),
      'more', (select count(*) > v_n from page),
      'messages', coalesce((select jsonb_agg(jsonb_build_object(
          'id', p.id, 'seq', p.seq, 'body', p.body, 'at', p.created_at, 'name', p.sender_name, 'role', p.sender_role,
          'mine', p.sender_id = me.id, 'deleted', p.deleted_at is not null,
          'can_delete', p.deleted_at is null and (v_mod or p.sender_id = me.id)) order by p.seq)
        from (select * from page order by seq desc limit v_n) p), '[]'::jsonb)));
end $$;

create function public.chat_send(p_thread uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me public.memberships; t public.chat_threads; v_body text := btrim(replace(coalesce(p_body, ''), E'\r\n', E'\n'), E' \t\n');
        v_id uuid; v_seq bigint; v_family boolean; v_student text;
begin
  select * into me from public.memberships where id = app.acting_membership();
  select * into t from public.chat_threads c where c.id = p_thread and c.id in (select app.my_chat_threads());
  if me.id is null or t.id is null then perform app.forbid(); end if;
  if not app.chat_can_post(t.id) then
    raise exception '%', case when t.announcements_only then 'Only staff can write in this conversation.' else 'This conversation is closed.' end
      using errcode = '42501', hint = 'chat';
  end if;
  if v_body = '' then raise exception 'Write a message.' using hint = 'chat'; end if;
  if char_length(v_body) > 2000 then raise exception 'A message can have up to 2,000 characters.' using hint = 'chat'; end if;

  -- one at a time per sender, so the limit is exact
  perform pg_advisory_xact_lock(hashtextextended('chat:' || me.id::text, 0));
  if (select count(*) from public.chat_messages where sender_id = me.id and created_at > now() - interval '1 minute') >= 15
     or (select count(*) from public.chat_messages where sender_id = me.id and created_at > now() - interval '1 hour') >= 200 then
    raise exception 'You are sending messages too quickly. Wait a minute.' using hint = 'chat';
  end if;
  -- and per conversation, so that seq is in the order people see
  perform 1 from public.chat_threads where id = t.id for update;

  insert into public.chat_messages (center_id, thread_id, sender_id, sender_name, sender_role, body)
  values (t.center_id, t.id, me.id, me.full_name, me.role, v_body) returning id, seq into v_id, v_seq;

  -- A direct conversation tells the other side, once: not again while
  -- something is already waiting for that person to read.
  if t.kind = 'student' then
    v_family := me.role in ('student', 'parent');
    select full_name into v_student from public.students where id = t.student_id;
    perform app.notify(t.center_id, array(
        select x.id from (
          select unnest(app.family_of(t.student_id)) as id where not v_family
          union
          select m.id from public.memberships m where v_family and m.center_id = t.center_id and m.role in ('admin', 'academic_manager')
          union
          select g.mentor_id from public.enrollments e join public.groups g on g.id = e.group_id
           where v_family and e.student_id = t.student_id and e.status = 'active' and g.mentor_id is not null) x
        where x.id is not null and x.id <> me.id and not exists (
          select 1 from public.chat_messages m
           where m.thread_id = t.id and m.seq < v_seq and m.sender_id <> x.id and m.deleted_at is null
             -- only messages this person was told about: from the other side
             and (m.sender_role in ('student', 'parent')) = v_family
             and m.seq > coalesce((select r.last_seq from public.chat_reads r where r.thread_id = t.id and r.membership_id = x.id), 0))),
      'chat', 'New message', format('%s wrote about %s.', me.full_name, v_student),
      jsonb_build_object('thread_id', t.id, 'student_id', t.student_id, 'student', v_student, 'sender', me.full_name));
  end if;

  update public.chat_threads set last_seq = v_seq, last_message_at = now() where id = t.id;
  -- whoever answers has read what is above
  insert into public.chat_reads as r (thread_id, membership_id, center_id, last_seq) values (t.id, me.id, t.center_id, v_seq)
  on conflict (thread_id, membership_id) do update set last_seq = greatest(r.last_seq, excluded.last_seq), read_at = now();
  return v_id;
end $$;

-- Read up to this message (null: everything). Never moves back.
create function public.chat_mark_read(p_thread uuid, p_seq bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.chat_threads; v_me uuid := app.acting_membership(); v_seq bigint;
begin
  select * into t from public.chat_threads c where c.id = p_thread and c.id in (select app.my_chat_threads());
  if v_me is null or t.id is null then perform app.forbid(); end if;
  v_seq := least(coalesce(p_seq, t.last_seq), t.last_seq);
  insert into public.chat_reads as r (thread_id, membership_id, center_id, last_seq) values (t.id, v_me, t.center_id, v_seq)
  on conflict (thread_id, membership_id) do update set last_seq = excluded.last_seq, read_at = now() where r.last_seq < excluded.last_seq;
  update public.notifications set read_at = now()
   where recipient_id = v_me and read_at is null and data->>'kind' = 'chat' and data->>'thread_id' = t.id::text;
end $$;

-- The author, or a moderator (admin, academic manager) who can open the
-- conversation. The text goes to audit_log, the row stays.
create function public.chat_delete(p_message uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages; me public.memberships;
begin
  select * into me from public.memberships where id = app.acting_membership();
  select * into m from public.chat_messages c where c.id = p_message and c.thread_id in (select app.my_chat_threads()) for update;
  if me.id is null or m.id is null or not (m.sender_id = me.id or me.role in ('admin', 'academic_manager')) then perform app.forbid(); end if;
  if m.deleted_at is not null then return; end if;
  update public.chat_messages set body = null, deleted_at = now(), deleted_by = me.id where id = m.id;
end $$;

-- The group's mentor or the academic manager: students read only.
create function public.chat_set_announcements(p_thread uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_on is null or not exists (select 1 from public.chat_threads t
       where t.id = p_thread and t.kind = 'group' and t.id in (select app.my_chat_threads())
         and app.has_role(t.center_id, '{academic_manager,mentor}')) then
    perform app.forbid();
  end if;
  update public.chat_threads set announcements_only = p_on where id = p_thread and announcements_only is distinct from p_on;
end $$;

revoke all on function public.chat_list(text), public.chat_unread(), public.chat_open(uuid, bigint, int), public.chat_send(uuid, text),
  public.chat_mark_read(uuid, bigint), public.chat_delete(uuid), public.chat_set_announcements(uuid, boolean) from public, anon;
grant execute on function public.chat_list(text), public.chat_unread(), public.chat_open(uuid, bigint, int), public.chat_send(uuid, text),
  public.chat_mark_read(uuid, bigint), public.chat_delete(uuid), public.chat_set_announcements(uuid, boolean) to authenticated;
