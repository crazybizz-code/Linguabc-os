-- 0100: pictures, charts and files in homework, and the teacher's own recording.
--
-- 1. A private bucket for pictures, PDF and Word files; listening audio also as M4A and WAV.
-- 2. assignment_files says which assignment uses which file: that decides which student may open it.
-- 3. Pictures and figures on any question and on a shared list; pie charts and step-by-step processes.
-- 4. create_custom_assignment / update_custom_assignment take the files (p_files).
--
-- Way back: supabase/rollback/0100_homework_materials.down.sql.

create function app.p12_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> p_times then raise exception '0100: expected "%" % times in %, found %', p_old, p_times, p_fn, v_n; end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ------------------------------------------------------------------ 1. storage
-- 25 MB for a file; 50 MB for a recording (half an hour of MP3 is about 30 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('homework-files', 'homework-files', false, 26214400,
        '{image/png,image/jpeg,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document}');
update storage.buckets set file_size_limit = 52428800, allowed_mime_types = '{audio/mpeg,audio/mp4,audio/wav}' where id = 'listening-audio';

-- formats every phone plays; Ogg is not one of them
select app.p12_patch('app.audio_center(text)', $o$\.mp3$'$o$, $n$\.(mp3|m4a|wav)$'$n$);

/** The centre of a homework file's path ({center}/{uuid}.{ext}), or null for anything else. */
create function app.homework_file_center(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|pdf|docx)$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

-- ------------------------------------------------------------------ 2. which assignment uses which file
create table public.assignment_files (
  center_id uuid not null references public.centers (id) on delete cascade,
  assignment_id uuid not null,
  path text not null check (app.homework_file_center(path) = center_id),
  primary key (assignment_id, path),
  foreign key (assignment_id, center_id) references public.assignments (id, center_id) on delete cascade
);
create index assignment_files_path_idx on public.assignment_files (path);
create index assignment_files_center_idx on public.assignment_files (center_id);
alter table public.assignment_files enable row level security;
create policy aal_required on public.assignment_files as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy assignment_files_select on public.assignment_files for select to authenticated
  using (app.is_staff(center_id) or app.has_role(center_id, '{mentor}'));
revoke all on public.assignment_files from anon, authenticated;
grant select on public.assignment_files to authenticated;
grant all on public.assignment_files to service_role;

/** Every file an assignment's content names. */
create function app.content_files(p_content jsonb) returns setof text
language sql immutable set search_path = '' as $$
  select distinct p from (
    select x->>'path' as p from jsonb_path_query(p_content, 'lax $.files[*]') x
    union all select x->>'path' from jsonb_path_query(p_content, 'lax $.questions[*].image') x
    union all select x->>'path' from jsonb_path_query(p_content, 'lax $.groups[*].image') x) t
  where p is not null;
$$;

-- However the content is written, a file of another centre or one that is not there is refused.
create function app.collect_assignment_files() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_path text;
begin
  if tg_op = 'UPDATE' and new.content is not distinct from old.content then return null; end if;
  delete from public.assignment_files f where f.assignment_id = new.id and f.path not in (select app.content_files(new.content));
  for v_path in select app.content_files(new.content) loop
    continue when exists (select 1 from public.assignment_files f where f.assignment_id = new.id and f.path = v_path);
    if app.homework_file_center(v_path) is distinct from new.center_id
       or not exists (select 1 from storage.objects o where o.bucket_id = 'homework-files' and o.name = v_path) then
      raise exception 'A file was not found. Add it again.';
    end if;
    insert into public.assignment_files (center_id, assignment_id, path) values (new.center_id, new.id, v_path);
  end loop;
  return null;
end $$;
revoke all on function app.collect_assignment_files() from public, anon, authenticated;
create trigger assignments_files after insert or update of content on public.assignments for each row execute function app.collect_assignment_files();

create function app.can_store_homework_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.homework_file_center(p_name) is not null and app.can_author(app.homework_file_center(p_name));
$$;

/**
 * Staff and mentors of the centre; and a student (or parent) only through
 * homework that is asked of them, a test only once it was opened.
 */
create function app.can_open_homework_file(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.homework_file_center(p_name) is not null and (
    app.is_staff(app.homework_file_center(p_name)) or app.has_role(app.homework_file_center(p_name), '{mentor}')
    or exists (select 1 from public.assignment_files f
               join public.homework h on h.assignment_id = f.assignment_id and h.center_id = f.center_id
               where f.path = p_name and app.can_see_group(h.group_id) and app.homework_for_me(h.id) and (h.exam is null or app.exam_opened(h.id))));
$$;

create function app.homework_file_unused(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.assignment_files f where f.path = p_name)
     and not exists (select 1 from public.assignment_drafts d where d.center_id = app.homework_file_center(p_name) and strpos(d.body::text, p_name) > 0);
$$;
revoke all on function app.can_store_homework_file(text), app.can_open_homework_file(text), app.homework_file_unused(text) from public, anon;
grant execute on function app.can_store_homework_file(text), app.can_open_homework_file(text), app.homework_file_unused(text) to authenticated;

create policy homework_files_select on storage.objects for select to authenticated
  using (bucket_id = 'homework-files' and app.can_open_homework_file(name));
create policy homework_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'homework-files' and app.can_store_homework_file(name));
create policy homework_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'homework-files' and owner = (select auth.uid()) and app.can_store_homework_file(name) and app.homework_file_unused(name));

-- ------------------------------------------------------------------ 3. what a picture, a file and a figure look like
create function app.check_picture(p jsonb, p_what text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or jsonb_typeof(p) = 'null' then return; end if;
  if jsonb_typeof(p) <> 'object' or exists (select 1 from jsonb_object_keys(p) k where k not in ('path', 'alt', 'w', 'h'))
     or app.homework_file_center(p->>'path') is null or p->>'path' !~ '\.(png|jpg|webp)$'
     or length(coalesce(p->>'alt', '')) > 1500
     or coalesce(p->>'w', '1') !~ '^[1-9]\d{0,4}$' or coalesce(p->>'h', '1') !~ '^[1-9]\d{0,4}$' then
    raise exception 'The picture of % is not valid. Add it again.', p_what;
  end if;
end $$;

create function app.check_files(p jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p is null then return; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'The files are not valid.'; end if;
  if jsonb_array_length(p) > 10 then raise exception 'Add 10 files at most.'; end if;
  if exists (select 1 from jsonb_array_elements(p) f where jsonb_typeof(f) <> 'object'
               or exists (select 1 from jsonb_object_keys(f) k where k not in ('path', 'name', 'alt', 'w', 'h'))
               or app.homework_file_center(f->>'path') is null or length(btrim(coalesce(f->>'name', ''))) not between 1 and 200
               or length(coalesce(f->>'alt', '')) > 1500
               or coalesce(f->>'w', '1') !~ '^[1-9]\d{0,4}$' or coalesce(f->>'h', '1') !~ '^[1-9]\d{0,4}$') then
    raise exception 'The files are not valid.';
  end if;
end $$;
revoke all on function app.check_picture(jsonb, text), app.check_files(jsonb), app.content_files(jsonb), app.homework_file_center(text) from public, anon;
grant execute on function app.homework_file_center(text) to authenticated;

select app.p12_patch('app.check_task_data(jsonb,int)', $o$not in ('table', 'bar', 'line')$o$, $n$not in ('table', 'bar', 'line', 'pie', 'process')$n$);
select app.p12_patch('app.check_task_data(jsonb,int)', $o$  for r in select d->'columns'$o$, $n$  if d->>'chart' = 'process' and v_cols <> 2 then raise exception 'The steps of question % need two columns: the step and what happens.', n; end if;
  for r in select d->'columns'$n$);
select app.p12_patch('app.check_task_data(jsonb,int)', $o$not between 1 and 60)$o$, $n$not between 1 and case when d->>'chart' = 'process' then 200 else 60 end)$n$);

-- figures and pictures on every type of question, and on a shared list (a map to label, a plan, a table to complete)
select app.p12_patch('app.check_questions(jsonb,jsonb,jsonb)', $o$      if v_type = 'open' then perform app.check_task_data(q->'data', n); end if;
$o$, '');
select app.p12_patch('app.check_questions(jsonb,jsonb,jsonb)', $o$    v_ans := p_answers->v_id->'answer';
$o$, $n$    v_ans := p_answers->v_id->'answer';
    perform app.check_task_data(q->'data', n);
    perform app.check_picture(q->'image', 'question ' || n);
$n$);
select app.p12_patch('app.check_questions(jsonb,jsonb,jsonb)', $o$  if (select count(distinct x->>'id') from jsonb_array_elements(p_questions) x) <> n$o$,
$n$  for q in select * from jsonb_array_elements(coalesce(p_groups, '[]')) loop
    perform app.check_picture(q->'image', 'a shared list');
    perform app.check_task_data(q->'data', (select min(o)::int from jsonb_array_elements(p_questions) with ordinality t(x, o) where x->>'group' = q->>'id'));
  end loop;
  if (select count(distinct x->>'id') from jsonb_array_elements(p_questions) x) <> n$n$);

-- the assessor cannot see a picture: it gets the teacher's description of it, if there is one
select app.p12_patch('public.assessment_input(uuid,uuid)', $o$(select app.task_data_text(x->'data') from$o$,
  $n$(select nullif(concat_ws(E'\n', app.task_data_text(x->'data'), 'Picture, described by the teacher: ' || nullif(btrim(x->'image'->>'alt'), '')), '') from$n$);

-- ------------------------------------------------------------------ 4. saving
do $$
declare f regprocedure := 'public.create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text)';
        d text := pg_get_functiondef(f); n text;
begin
  n := regexp_replace(d, '(p_course text DEFAULT [^,)]*)\)', E'\\1, p_files jsonb DEFAULT ''[]''::jsonb)');
  if n = d then raise exception '0100: create_custom_assignment has an unexpected signature'; end if;
  execute 'drop function ' || f;
  execute n;
  f := 'public.update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,int)';
  d := pg_get_functiondef(f);
  n := regexp_replace(d, '(p_revision integer DEFAULT [^,)]*)\)', E'\\1, p_files jsonb DEFAULT ''[]''::jsonb)');
  if n = d then raise exception '0100: update_custom_assignment has an unexpected signature'; end if;
  execute 'drop function ' || f;
  execute n;
end $$;
select app.p12_patch(p.oid::regprocedure, $o$  perform app.check_course($o$, $n$  perform app.check_files(p_files);
  perform app.check_course($n$) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_custom_assignment';
select app.p12_patch(p.oid::regprocedure, $o$            'audio_path', p_audio_path,$o$, $n$            'audio_path', p_audio_path,
            'files', case when jsonb_array_length(coalesce(p_files, '[]')) > 0 then p_files end,$n$) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_custom_assignment';
select app.p12_patch(p.oid::regprocedure, $o$'data', case when x->>'type' = 'open' then x->'data' end,$o$, $n$'data', x->'data', 'image', x->'image',$n$)
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_custom_assignment';
select app.p12_patch(p.oid::regprocedure, $o$a.content->>'exam', p_course)$o$, $n$a.content->>'exam', p_course, p_files)$n$)
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'update_custom_assignment';
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('create_custom_assignment', 'update_custom_assignment') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

drop function app.p12_patch(regprocedure, text, text, int);
