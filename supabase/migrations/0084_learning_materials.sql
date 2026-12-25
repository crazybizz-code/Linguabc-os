-- 0084: learning materials.
--
-- A group's materials are ordered units (topics), each with ordered
-- materials: a file (private bucket), an https link, a text note, or an item
-- of the Jamy library.
--   write    the group's mentor, the academic manager (app.can_teach_group);
--            only through the RPCs below, no direct table writes
--   read     owner, admin and academic manager of the centre, the group's
--            mentor; students with an active enrolment see published units
--   parents  only how many materials their child has done (material_counts)
-- A student marks each material as done; staff see who did what
-- (group_material_progress).
--
-- Files live at learning-materials/{center}/{group}/{uuid}.{ext}. The browser
-- uploads straight to storage (files are larger than a server action may
-- carry), then save_learning_material records the path. A copied unit points
-- at the same file, so a file is removed only when no material uses it.
--
-- The group's students are told once, when a unit is first published.
-- Edits, new materials and publishing again after hiding say nothing.
--
-- Rollback: supabase/rollback/0084_learning_materials.down.sql

-- An https address with a real host name: no other scheme (javascript:,
-- http:, data:), no user:password@ part, no spaces, quotes or angle brackets.
create function app.is_https_url(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(length(p) <= 2000
    and p ~* '^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9](:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]<>"\\]*)?$', false);
$$;

create table public.learning_units (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null,
  group_id     uuid not null,
  title        text not null check (length(btrim(title)) between 2 and 200),
  note         text check (length(note) <= 2000),
  position     int not null,
  published_at timestamptz,          -- null: a draft, students do not see it
  announced_at timestamptz,          -- when the students were told (once)
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  unique (id, center_id),
  foreign key (group_id, center_id)   references public.groups(id, center_id) on delete cascade,
  foreign key (created_by, center_id) references public.memberships(id, center_id)
);
create index learning_units_group_idx on public.learning_units (group_id, position);

create table public.learning_materials (
  id              uuid primary key default gen_random_uuid(),
  center_id       uuid not null,
  unit_id         uuid not null,
  kind            text not null check (kind in ('file', 'link', 'note', 'library')),
  title           text not null check (length(btrim(title)) between 1 and 200),
  position        int not null,
  file_path       text,
  file_name       text check (length(file_name) <= 200),
  url             text check (url is null or app.is_https_url(url)),
  body            text check (length(body) between 1 and 20000),
  library_item_id text references public.library_items(id) on delete cascade,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  unique (id, center_id),
  foreign key (unit_id, center_id)    references public.learning_units(id, center_id) on delete cascade,
  foreign key (created_by, center_id) references public.memberships(id, center_id),
  check ((file_path is not null) = (kind = 'file')),
  check ((url is not null) = (kind = 'link')),
  check ((body is not null) = (kind = 'note')),
  check ((library_item_id is not null) = (kind = 'library'))
);
create index learning_materials_unit_idx on public.learning_materials (unit_id, position);
create index learning_materials_file_idx on public.learning_materials (file_path) where file_path is not null;

create table public.learning_progress (
  center_id   uuid not null,
  material_id uuid not null,
  student_id  uuid not null,
  done_at     timestamptz not null default now(),
  primary key (material_id, student_id),
  foreign key (material_id, center_id) references public.learning_materials(id, center_id) on delete cascade,
  foreign key (student_id, center_id)  references public.students(id, center_id) on delete cascade
);
create index learning_progress_student_idx on public.learning_progress (student_id);

-- ----------------------------------------------------------------- access
-- The signed-in student has an active enrolment in this group.
create function app.is_student_of_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments e join public.students s on s.id = e.student_id
    where e.group_id = p_group and e.status = 'active' and s.membership_id = app.acting_membership());
$$;

-- Staff who may look at everything about this group, drafts included.
create function app.can_view_group_work(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.groups g where g.id = p_group and app.is_staff(g.center_id))
      or app.is_mentor_of_group(p_group);
$$;

create function app.can_read_unit(p_unit uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.learning_units u
    where u.id = p_unit
      and (app.can_view_group_work(u.group_id)
           or (u.published_at is not null and app.is_student_of_group(u.group_id))));
$$;

-- The centre and group in a file's path, or nulls when it is not a materials path.
create function app.material_path(p_name text, out center_id uuid, out group_id uuid)
language sql immutable set search_path = '' as $$
  select m[1]::uuid, m[2]::uuid
  from (select regexp_match(coalesce(p_name, ''),
    '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|docx|pptx|png|jpg|webp|mp3|m4a|ogg|wav)$') m) x;
$$;

-- Upload or remove a file of this group.
create function app.can_store_material(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.material_path(p_name) p
    join public.groups g on g.id = p.group_id and g.center_id = p.center_id
    where app.can_teach_group(g.id));
$$;

-- Open a file: whoever may add files to its group (a fresh upload), or may
-- read a unit that uses it (the group's own, or one it was copied to).
create function app.can_open_material_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_store_material(p_name) or exists (
    select 1 from public.learning_materials m
    where m.file_path = p_name and app.can_read_unit(m.unit_id));
$$;

create function app.material_file_used(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.learning_materials m where m.file_path = p_name);
$$;

revoke all on function app.is_https_url(text), app.is_student_of_group(uuid), app.can_view_group_work(uuid), app.can_read_unit(uuid),
  app.material_path(text), app.can_store_material(text), app.can_open_material_file(text), app.material_file_used(text) from public, anon;
grant execute on function app.is_https_url(text), app.is_student_of_group(uuid), app.can_view_group_work(uuid), app.can_read_unit(uuid),
  app.material_path(text), app.can_store_material(text), app.can_open_material_file(text), app.material_file_used(text) to authenticated;
-- the check constraints run it for every writer
grant execute on function app.is_https_url(text) to service_role;

alter table public.learning_units     enable row level security;
alter table public.learning_materials enable row level security;
alter table public.learning_progress  enable row level security;
revoke all on public.learning_units, public.learning_materials, public.learning_progress from public, anon, authenticated;
grant select on public.learning_units, public.learning_materials, public.learning_progress to authenticated;
create policy aal_required on public.learning_units as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy aal_required on public.learning_materials as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy aal_required on public.learning_progress as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy learning_units_select on public.learning_units for select to authenticated
  using (app.can_read_unit(id));
create policy learning_materials_select on public.learning_materials for select to authenticated
  using (app.can_read_unit(unit_id));
-- mentors read their groups' progress through group_material_progress
create policy learning_progress_select on public.learning_progress for select to authenticated
  using (app.is_staff(center_id) or student_id in (select app.my_student_ids()));

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('learning-materials', 'learning-materials', false, 26214400, array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png', 'image/jpeg', 'image/webp',
  'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav'])
on conflict (id) do nothing;

create policy learning_materials_file_select on storage.objects for select to authenticated
  using (bucket_id = 'learning-materials' and app.can_open_material_file(name));
create policy learning_materials_file_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'learning-materials' and app.can_store_material(name));
create policy learning_materials_file_delete on storage.objects for delete to authenticated
  using (bucket_id = 'learning-materials' and app.can_store_material(name) and not app.material_file_used(name));

-- ------------------------------------------------------------------ units
-- The unit, after checking the caller may change it. Locks its group, so
-- positions and publishing never race.
create function app.teach_unit(p_unit uuid) returns public.learning_units
language plpgsql security definer set search_path = '' as $$
declare u public.learning_units;
begin
  select * into u from public.learning_units where id = p_unit;
  if u.id is null or not app.can_teach_group(u.group_id) then perform app.forbid(); end if;
  perform 1 from public.groups where id = u.group_id for update;
  select * into u from public.learning_units where id = p_unit;
  if u.id is null then perform app.forbid(); end if;
  return u;
end $$;
revoke all on function app.teach_unit(uuid) from public, anon, authenticated;

create function public.save_learning_unit(p_group uuid, p_unit uuid, p_title text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_g public.groups; u public.learning_units; v_n int; v_id uuid;
begin
  if length(btrim(coalesce(p_title, ''))) not between 2 and 200 then raise exception 'Give the topic a title.'; end if;
  if length(coalesce(p_note, '')) > 2000 then raise exception 'Keep the description under 2,000 characters.'; end if;
  if p_unit is not null then
    u := app.teach_unit(p_unit);
    update public.learning_units set title = btrim(p_title), note = nullif(btrim(coalesce(p_note, '')), '') where id = u.id;
    return u.id;
  end if;
  if not app.can_teach_group(p_group) then perform app.forbid(); end if;
  select * into v_g from public.groups where id = p_group for update;
  select count(*) into v_n from public.learning_units where group_id = p_group;
  if v_n >= 100 then raise exception 'A group can have at most 100 topics.'; end if;
  insert into public.learning_units (center_id, group_id, title, note, position, created_by)
  values (v_g.center_id, p_group, btrim(p_title), nullif(btrim(coalesce(p_note, '')), ''),
          (select coalesce(max(position), 0) + 1 from public.learning_units where group_id = p_group),
          app.my_staff_membership(v_g.center_id))
  returning id into v_id;
  return v_id;
end $$;

create function public.publish_learning_unit(p_unit uuid, p_publish boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare u public.learning_units; v_group text;
begin
  u := app.teach_unit(p_unit);
  if not coalesce(p_publish, false) then
    update public.learning_units set published_at = null where id = u.id;
    return;
  end if;
  if u.published_at is not null then return; end if;
  if not exists (select 1 from public.learning_materials where unit_id = u.id) then
    raise exception 'Add at least one material before publishing.';
  end if;
  update public.learning_units set published_at = now(), announced_at = coalesce(announced_at, now()) where id = u.id;
  if u.announced_at is null then
    select name into v_group from public.groups where id = u.group_id;
    perform app.notify(u.center_id, app.group_audience(u.group_id, false), 'materials_new', 'New learning materials',
      format('%s: %s', v_group, u.title),
      jsonb_build_object('group', v_group, 'group_id', u.group_id, 'unit_id', u.id, 'title', u.title));
  end if;
end $$;

-- Swap a unit with its neighbour. At the end of the list nothing happens.
create function public.move_learning_unit(p_unit uuid, p_up boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare u public.learning_units; o public.learning_units;
begin
  u := app.teach_unit(p_unit);
  if p_up then
    select * into o from public.learning_units where group_id = u.group_id and position < u.position order by position desc limit 1;
  else
    select * into o from public.learning_units where group_id = u.group_id and position > u.position order by position limit 1;
  end if;
  if o.id is null then return; end if;
  update public.learning_units set position = case id when u.id then o.position else u.position end where id in (u.id, o.id);
end $$;

-- Returns the files no material uses any more, for the app to remove.
create function public.delete_learning_unit(p_unit uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare u public.learning_units; v_files text[];
begin
  u := app.teach_unit(p_unit);
  select coalesce(array_agg(distinct file_path), '{}') into v_files
  from public.learning_materials where unit_id = u.id and file_path is not null;
  delete from public.learning_units where id = u.id;
  return array(select f from unnest(v_files) f where not app.material_file_used(f));
end $$;

-- A copy of a unit for another group of the same centre, as a draft. Files
-- are shared, not copied.
create function public.copy_learning_unit(p_unit uuid, p_group uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare u public.learning_units; v_id uuid; v_me uuid;
begin
  select * into u from public.learning_units where id = p_unit;
  if u.id is null or not app.can_teach_group(u.group_id) or not app.can_teach_group(p_group)
     or not exists (select 1 from public.groups where id = p_group and center_id = u.center_id) then
    perform app.forbid();
  end if;
  v_id := public.save_learning_unit(p_group, null, u.title, u.note);
  v_me := app.my_staff_membership(u.center_id);
  insert into public.learning_materials (center_id, unit_id, kind, title, position, file_path, file_name, url, body, library_item_id, created_by)
  select center_id, v_id, kind, title, position, file_path, file_name, url, body, library_item_id, v_me
  from public.learning_materials where unit_id = u.id;
  return v_id;
end $$;

-- -------------------------------------------------------------- materials
-- Adds a material (p_material null) or changes one: the title, and the
-- link's address or the note's text. The kind, file and library item of an
-- existing material stay.
create function public.save_learning_material(
  p_unit uuid, p_material uuid, p_kind text, p_title text,
  p_url text default null, p_body text default null, p_library_item text default null,
  p_file_path text default null, p_file_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare u public.learning_units; m public.learning_materials; v_kind text := p_kind; v_title text := btrim(coalesce(p_title, '')); v_id uuid;
begin
  if p_material is not null then
    select * into m from public.learning_materials where id = p_material;
    if m.id is null then perform app.forbid(); end if;
    v_kind := m.kind;
  end if;
  u := app.teach_unit(coalesce(m.unit_id, p_unit));
  if v_kind is null or v_kind not in ('file', 'link', 'note', 'library') then raise exception 'Choose what to add.'; end if;
  if v_kind = 'library' and v_title = '' then
    select title into v_title from public.library_items where id = coalesce(m.library_item_id, p_library_item);
    v_title := left(coalesce(v_title, ''), 200);
  end if;
  if length(v_title) not between 1 and 200 then raise exception 'Give the material a title.'; end if;
  if v_kind = 'link' and not app.is_https_url(btrim(p_url)) then raise exception 'Enter a full link that starts with https://'; end if;
  if v_kind = 'note' and length(btrim(coalesce(p_body, ''))) not between 1 and 20000 then raise exception 'Write the text (20,000 characters at most).'; end if;

  if m.id is not null then
    update public.learning_materials
       set title = v_title,
           url = case when v_kind = 'link' then btrim(p_url) end,
           body = case when v_kind = 'note' then btrim(p_body) end
     where id = m.id;
    return m.id;
  end if;

  if (select count(*) from public.learning_materials where unit_id = u.id) >= 50 then raise exception 'A topic can have at most 50 materials.'; end if;
  if v_kind = 'file' and (
       not exists (select 1 from app.material_path(p_file_path) p where p.center_id = u.center_id and p.group_id = u.group_id)
       or not exists (select 1 from storage.objects where bucket_id = 'learning-materials' and name = p_file_path)) then
    raise exception 'The file was not found. Upload it again.';
  end if;
  if v_kind = 'library' and not exists (select 1 from public.library_items where id = p_library_item and status = 'published') then
    raise exception 'Library item not found.';
  end if;
  insert into public.learning_materials (center_id, unit_id, kind, title, position, file_path, file_name, url, body, library_item_id, created_by)
  values (u.center_id, u.id, v_kind, v_title,
          (select coalesce(max(position), 0) + 1 from public.learning_materials where unit_id = u.id),
          case when v_kind = 'file' then p_file_path end,
          case when v_kind = 'file' then left(nullif(btrim(coalesce(p_file_name, '')), ''), 200) end,
          case when v_kind = 'link' then btrim(p_url) end,
          case when v_kind = 'note' then btrim(p_body) end,
          case when v_kind = 'library' then p_library_item end,
          app.my_staff_membership(u.center_id))
  returning id into v_id;
  return v_id;
end $$;

create function public.move_learning_material(p_material uuid, p_up boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.learning_materials; o public.learning_materials;
begin
  perform app.teach_unit((select unit_id from public.learning_materials where id = p_material));
  select * into m from public.learning_materials where id = p_material;
  if p_up then
    select * into o from public.learning_materials where unit_id = m.unit_id and position < m.position order by position desc limit 1;
  else
    select * into o from public.learning_materials where unit_id = m.unit_id and position > m.position order by position limit 1;
  end if;
  if o.id is null then return; end if;
  update public.learning_materials set position = case id when m.id then o.position else m.position end where id in (m.id, o.id);
end $$;

create function public.delete_learning_material(p_material uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare v_file text;
begin
  perform app.teach_unit((select unit_id from public.learning_materials where id = p_material));
  delete from public.learning_materials where id = p_material returning file_path into v_file;
  return case when v_file is null or app.material_file_used(v_file) then '{}'::text[] else array[v_file] end;
end $$;

-- --------------------------------------------------------------- progress
-- The signed-in student marks a material of a published unit as done, or not.
create function public.set_material_done(p_material uuid, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_s public.students; v_center uuid;
begin
  v_s := app.my_student_row();
  select m.center_id into v_center
  from public.learning_materials m join public.learning_units u on u.id = m.unit_id
  where m.id = p_material and u.published_at is not null and app.is_student_of_group(u.group_id);
  if v_s.id is null or v_center is distinct from v_s.center_id then perform app.forbid(); end if;
  if p_done then
    insert into public.learning_progress (center_id, material_id, student_id) values (v_center, p_material, v_s.id)
    on conflict do nothing;
  else
    delete from public.learning_progress where material_id = p_material and student_id = v_s.id;
  end if;
end $$;

-- For staff: every active student of the group with the published materials
-- they have done, by unit. One JSON value, so no row limit cuts it short.
create function public.group_material_progress(p_group uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_view_group_work(p_group) then perform app.forbid(); end if;
  return (
    with items as (
      select m.id, m.unit_id from public.learning_materials m join public.learning_units u on u.id = m.unit_id
      where u.group_id = p_group and u.published_at is not null),
    done as (
      select p.student_id, i.unit_id, count(*) as n
      from items i join public.learning_progress p on p.material_id = i.id group by 1, 2)
    select jsonb_build_object(
      'total', (select count(*) from items),
      'students', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name,
                 'done', (select coalesce(sum(d.n), 0) from done d where d.student_id = s.id),
                 'units', (select coalesce(jsonb_object_agg(d.unit_id, d.n), '{}') from done d where d.student_id = s.id))
               order by s.full_name)
        from public.enrollments e join public.students s on s.id = e.student_id
        where e.group_id = p_group and e.status = 'active'), '[]')));
end $$;

-- How many published materials a student has done in their current groups.
-- For the student, their parents and the staff who see the student.
create function public.material_counts(p_student uuid)
returns table (done int, total int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_see_student(p_student) then perform app.forbid(); end if;
  return query
    select count(p.material_id)::int, count(*)::int
    from public.enrollments e
    join public.learning_units u on u.group_id = e.group_id and u.published_at is not null
    join public.learning_materials m on m.unit_id = u.id
    left join public.learning_progress p on p.material_id = m.id and p.student_id = p_student
    where e.student_id = p_student and e.status = 'active';
end $$;

revoke all on function public.save_learning_unit(uuid, uuid, text, text), public.publish_learning_unit(uuid, boolean),
  public.move_learning_unit(uuid, boolean), public.delete_learning_unit(uuid), public.copy_learning_unit(uuid, uuid),
  public.save_learning_material(uuid, uuid, text, text, text, text, text, text, text),
  public.move_learning_material(uuid, boolean), public.delete_learning_material(uuid), public.set_material_done(uuid, boolean),
  public.group_material_progress(uuid), public.material_counts(uuid) from public, anon;
grant execute on function public.save_learning_unit(uuid, uuid, text, text), public.publish_learning_unit(uuid, boolean),
  public.move_learning_unit(uuid, boolean), public.delete_learning_unit(uuid), public.copy_learning_unit(uuid, uuid),
  public.save_learning_material(uuid, uuid, text, text, text, text, text, text, text),
  public.move_learning_material(uuid, boolean), public.delete_learning_material(uuid), public.set_material_done(uuid, boolean),
  public.group_material_progress(uuid), public.material_counts(uuid) to authenticated;
