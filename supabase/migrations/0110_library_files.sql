-- 0110: pictures, documents and recordings of Library sets.
--
-- A set names its files by their place in Jamy's own storage: library-files (library/{id}.png, .jpg, .webp, .pdf, .docx) and
-- library-audio (sets/{id}.mp3, .m4a, .wav). The id is made from the content of the file, so the same file is stored once and a corrected
-- file is another one: homework set earlier keeps the picture it was set with. Both buckets are private. Only Jamy stores files; staff
-- open what is published; a centre's staff and its students open what their own homework uses, by the rules of ordinary homework files.
-- A centre cannot put a Library file into homework unless it has set work with it.
--
-- Way back: supabase/rollback/0110_library_files.down.sql.

create function app.p22_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> p_times then raise exception '0110: expected "%" % times in %', p_old, p_times, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ==================================================== 1. storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('library-files', 'library-files', false, 26214400, '{image/png,image/jpeg,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document}')
on conflict (id) do nothing;
update storage.buckets set file_size_limit = 52428800, allowed_mime_types = '{audio/mpeg,audio/mp4,audio/wav}' where id = 'library-audio';

create function app.library_file(p_name text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_name ~ '^library/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|pdf|docx)$', false);
$$;
create function app.library_set_audio(p_name text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_name ~ '^sets/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp3|m4a|wav)$', false);
$$;
/* Every file a set's content names, its recording too. */
create function app.library_set_files(p_content jsonb) returns setof text language sql immutable set search_path = '' as $$
  select app.content_files(p_content) union select p_content->>'library_audio' where p_content->>'library_audio' is not null;
$$;
create index assignments_library_audio_idx on public.assignments ((content->>'library_audio')) where library_set_id is not null;

-- ==================================================== 2. homework that uses them
select app.p22_patch('app.check_picture(jsonb,text)', $o$app.homework_file_center(p->>'path') is null$o$, $n$(app.homework_file_center(p->>'path') is null and not app.library_file(p->>'path'))$n$);
select app.p22_patch('app.check_files(jsonb)', $o$app.homework_file_center(f->>'path') is null$o$, $n$(app.homework_file_center(f->>'path') is null and not app.library_file(f->>'path'))$n$);
alter table public.assignment_files drop constraint assignment_files_check, add constraint assignment_files_check check (app.homework_file_center(path) = center_id or app.library_file(path));
select app.p22_patch('app.collect_assignment_files()', $o$    if app.homework_file_center(v_path) is distinct$o$, $n$    if app.library_file(v_path) then
      if not exists (select 1 from public.library_sets s where s.id = new.library_set_id and v_path in (select app.content_files(s.content)))
         and not exists (select 1 from public.assignment_files f where f.center_id = new.center_id and f.path = v_path) then raise exception 'A file was not found. Add it again.'; end if;
    elsif app.homework_file_center(v_path) is distinct$n$);

create function app.library_file_used(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.library_sets s where p_name in (select app.library_set_files(s.content))) or exists (select 1 from public.assignment_files f where f.path = p_name);
$$;
create function app.can_open_library_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.library_file(p_name) and (app.is_platform_admin()
    or (app.is_any_staff() and exists (select 1 from public.library_sets s where s.status = 'published' and p_name in (select app.content_files(s.content))))
    or exists (select 1 from public.assignment_files f where f.path = p_name and (app.is_staff(f.center_id) or app.has_role(f.center_id, '{mentor}')
         or exists (select 1 from public.homework h where h.assignment_id = f.assignment_id and h.center_id = f.center_id and app.can_see_group(h.group_id) and app.homework_for_me(h.id)
                      and (h.exam is null or app.exam_opened(h.id))))));
$$;
create policy library_files_select on storage.objects for select to authenticated using (bucket_id = 'library-files' and app.can_open_library_file(name));
create policy library_files_insert on storage.objects for insert to authenticated with check (bucket_id = 'library-files' and app.is_platform_admin() and app.library_file(name));
create policy library_files_delete on storage.objects for delete to authenticated using (bucket_id = 'library-files' and app.is_platform_admin() and not app.library_file_used(name));

-- recordings: the bucket of the tests, a folder of their own
alter policy library_audio_insert on storage.objects with check (bucket_id = 'library-audio' and app.is_platform_admin() and (app.library_audio_test(name) is not null or app.library_set_audio(name)));
select app.p22_patch('app.library_audio_used(text)', $o$app.plays_library_audio(a.content, p_name));$o$, $n$app.plays_library_audio(a.content, p_name))
      or (app.library_set_audio(p_name) and (exists (select 1 from public.library_sets s where s.content->>'library_audio' = p_name)
        or exists (select 1 from public.assignments a where a.library_set_id is not null and a.content->>'library_audio' = p_name)));$n$);
select app.p22_patch('app.can_hear_homework_library(text)', $o$where a.library_test_id = app.library_audio_test(p_name) and app.plays_library_audio(a.content, p_name)$o$,
  $n$where ((a.library_test_id = app.library_audio_test(p_name) and app.plays_library_audio(a.content, p_name)) or (app.library_set_audio(p_name) and a.library_set_id is not null and a.content->>'library_audio' = p_name))$n$);
select app.p22_patch('app.can_hear_library_audio(text)', $o$      or (app.is_any_staff() and$o$, $n$      or (app.is_any_staff() and app.library_set_audio(p_name) and exists (select 1 from public.library_sets where status = 'published' and content->>'library_audio' = p_name))
      or (app.is_any_staff() and$n$);

-- ==================================================== 3. the importer
create or replace function app.library_set_content(e jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select app.homework_content(e->>'passage', e->'questions', e->'answers', e->'groups', null, null, e->>'exam', e->>'course', e->'files', e->>'material' = 'mixed_set')
         || case when e->>'recording' is null then '{}'::jsonb else jsonb_build_object('library_audio', e->>'recording') end;
$$;
/* The files of an entry: Jamy's own, each picture with what it shows in words. */
create function app.check_library_files(e jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if e ? 'files' and (jsonb_typeof(e->'files') <> 'array' or jsonb_array_length(e->'files') not between 1 and 10) then raise exception 'The files are not valid.'; end if;
  if exists (select 1 from app.content_files(e) p where not app.library_file(p)) then raise exception 'The files are not valid.'; end if;
  if exists (select 1 from (select jsonb_path_query(e, 'lax $.questions[*].image') union all select jsonb_path_query(e, 'lax $.groups[*].image')) x(p)
             where jsonb_typeof(p) <> 'object' or not p ? 'path' or length(btrim(coalesce(p->>'alt', ''))) < 20) then
    raise exception 'Say in words what each picture shows (20 characters or more).'; end if;
  if exists (select 1 from jsonb_array_elements(e->'questions') t where t->>'task' = 'writing_academic_t1' and not t ? 'image' and not t ? 'data') then raise exception 'Academic Task 1 needs a picture or figures.'; end if;
  if e ? 'recording' then
    if jsonb_typeof(e->'recording') <> 'string' or not app.library_set_audio(e->>'recording') then raise exception 'The files are not valid.'; end if;
    if btrim(coalesce(e->>'script', '')) = '' then raise exception 'A recording needs its script.'; end if;
  end if;
end $$;
select app.p22_patch('app.check_library_set(jsonb)', x.o, x.n) from (values
  ('groups,questions,answers,staff_notes}', 'groups,questions,answers,staff_notes,files,recording}'),
  ('{id,instructions,options,data}', '{id,instructions,options,data,image}'),
  ('max_seconds,task,followup,data}', 'max_seconds,task,followup,data,image}'),
  ('v_exam, v_course, null, m = ', $n$v_exam, v_course, e->'files', m = $n$),
  ('  -- notes for teachers', E'  perform app.check_library_files(e);\n\n  -- notes for teachers')) x(o, n);
select app.p22_patch('app.check_library_set_ready(uuid)', $o$s.course, null, s.mixed$o$, $n$s.course, s.content->'files', s.mixed$n$);
select app.p22_patch('app.check_library_set_ready(uuid)', $o$  perform app.check_homework($o$, $n$  if exists (select 1 from app.library_set_files(s.content) p where not exists (select 1 from storage.objects o where o.bucket_id = case when app.library_file(p) then 'library-files' else 'library-audio' end and o.name = p)) then
    raise exception 'A file was not found. Import the item again with its files.'; end if;
  perform app.check_homework($n$);
-- a check stores nothing, so the files are looked for only when the set is saved; what a correction no longer uses is reported
select app.p22_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', x.o, x.n) from (values
  ($o$    if v_set is not null then
      insert into public.library_sets as s$o$, $n$    if v_set is not null then
      if exists (select 1 from app.library_set_files(app.library_set_content(e)) p where not exists (select 1 from storage.objects o where o.bucket_id = case when app.library_file(p) then 'library-files' else 'library-audio' end and o.name = p)) then
        raise exception 'A file was not found. Import the item again with its files.'; end if;
      select v_dropped || coalesce(jsonb_agg(jsonb_build_object('bucket', case when app.library_file(p) then 'library-files' else 'library-audio' end, 'path', p)), '[]') into v_dropped
        from public.library_sets s, app.library_set_files(s.content) p where s.id = v_set and p not in (select app.library_set_files(app.library_set_content(e)));
      insert into public.library_sets as s$n$)) x(o, n);
drop function app.p22_patch(regprocedure, text, text, int);

-- forward again after a way back: homework that names Library files has its list again
insert into public.assignment_files (center_id, assignment_id, path)
select a.center_id, a.id, p from public.assignments a, app.content_files(a.content) p where a.library_set_id is not null and app.library_file(p) on conflict do nothing;

revoke all on function app.library_set_files(jsonb), app.check_library_files(jsonb), app.library_file(text), app.library_set_audio(text), app.library_file_used(text), app.can_open_library_file(text) from public, anon, authenticated;
-- the storage rules run as the person
grant execute on function app.library_file(text), app.library_set_audio(text), app.library_file_used(text), app.can_open_library_file(text) to authenticated;
