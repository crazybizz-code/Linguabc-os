-- 0105: files nobody uses any more (abandoned uploads) are found, waited for and only then removed.
-- A picture, recording or document is uploaded before the homework, answer or material that uses it is saved. When the
-- page is closed in between, the file stays for ever. This finds such files, never one that anything still points to:
-- homework (also withdrawn or archived), drafts, answers, earlier attempts, AI results, materials, the Library.
--   1. storage_cleanup_find(): a file older than 30 days that nothing uses is written down as "waiting".
--   2. storage_cleanup_due(): 7 days later it is looked for everywhere again; still unused = "deleting".
--      This gives nothing while deleting is off. It is OFF until a platform admin has seen the list and turns it on.
--   3. the server removes it through the Storage API, and storage_cleanup_done() writes down that it is gone.
-- A file that is used in the meantime leaves the list; one being deleted can't be used any more (the person is told).
-- Only what people upload is looked at: homework-files, listening-audio, speaking-answers, learning-materials. The
-- Library's recordings, the examiner's voice and the saved sentences are Jamy's own and stay.
-- Way back: supabase/rollback/0105_storage_cleanup.down.sql.

create table public.storage_cleanup_settings (
  id boolean primary key default true check (id),
  delete_on boolean not null default false,
  min_age_days int not null default 30 check (min_age_days between 14 and 365),
  wait_days int not null default 7 check (wait_days between 3 and 90),
  changed_at timestamptz, changed_by uuid references auth.users(id) on delete set null
);
insert into public.storage_cleanup_settings (id) values (true);
create table public.storage_cleanup (
  id uuid primary key default gen_random_uuid(),
  bucket text not null check (bucket in ('homework-files', 'listening-audio', 'speaking-answers', 'learning-materials')),
  name text not null,
  center_id uuid,                         -- from the path; no foreign key: the centre may be gone
  bytes bigint,
  uploaded_at timestamptz not null,
  status text not null default 'waiting' check (status in ('waiting', 'deleting', 'deleted')),
  found_at timestamptz not null default now(),
  tried_at timestamptz, deleted_at timestamptz,
  unique (bucket, name)
);
create index storage_cleanup_open on public.storage_cleanup (status, found_at) where status <> 'deleted';
create index storage_cleanup_center on public.storage_cleanup (center_id) where status <> 'deleted';
alter table public.storage_cleanup_settings enable row level security;
alter table public.storage_cleanup enable row level security;
revoke all on public.storage_cleanup_settings, public.storage_cleanup from public, anon, authenticated;
grant select, insert, update, delete on public.storage_cleanup_settings, public.storage_cleanup to service_role;
create policy aal_required on public.storage_cleanup_settings as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy aal_required on public.storage_cleanup as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()));

-- Does anything point to this file? Every place where a path can be is read, as text: a wrong "yes" keeps a file, a wrong
-- "no" would lose one. supabase/tests/49n checks that a new column that can hold a path is added here.
-- 0030's two tables are not in every database: neither staging nor production has them.
-- plpgsql reads the query only when it gets there.
create function app.audio_run_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if to_regclass('public.audio_jobs') is null then return false; end if;
  return exists (select 1 from public.audio_jobs where target_path = p_name) or exists (select 1 from public.audio_segments where path = p_name);
end $$;
revoke all on function app.audio_run_file(text) from public, anon, authenticated;

create function app.file_in_use(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assignment_files where path = p_name)
      or exists (select 1 from public.learning_materials where file_path = p_name or strpos(coalesce(url, ''), p_name) > 0)
      or exists (select 1 from public.assignment_materials where audio_path = p_name or strpos(concat_ws(' ', audio_url, source_url, transcript::text), p_name) > 0)
      or exists (select 1 from public.library_items where audio_path = p_name or strpos(concat_ws(' ', audio_url, source_url, questions::text, transcript::text), p_name) > 0)
      or exists (select 1 from public.library_tests where strpos(sections::text, p_name) > 0)
      or app.audio_run_file(p_name)
      or exists (select 1 from public.examiner_clips where path = p_name)
      or exists (select 1 from public.assignments where strpos(content::text, p_name) > 0)
      or exists (select 1 from public.assignment_keys where strpos(answers::text, p_name) > 0)
      or exists (select 1 from public.assignment_drafts where strpos(body::text, p_name) > 0)
      or exists (select 1 from public.submissions where strpos(answers::text, p_name) > 0)
      or exists (select 1 from public.submission_attempts where strpos(answers::text, p_name) > 0)
      or exists (select 1 from public.submission_assessments where strpos(items::text, p_name) > 0 or strpos(exam::text, p_name) > 0)
      or exists (select 1 from public.assessment_job_items where strpos(item::text, p_name) > 0)
      or exists (select 1 from public.mock_attempts where strpos(answers::text, p_name) > 0);
$$;

create function public.storage_cleanup_find(p_limit int default 200) returns int
language plpgsql security definer set search_path = '' as $$
declare s public.storage_cleanup_settings; v_n int;
begin
  select * into s from public.storage_cleanup_settings;
  if s.id is null then return 0; end if;
  -- what is used again, or gone, leaves the list
  delete from public.storage_cleanup c where c.status = 'waiting'
     and (app.file_in_use(c.bucket, c.name) or not exists (select 1 from storage.objects o where o.bucket_id = c.bucket and o.name = c.name));
  insert into public.storage_cleanup (bucket, name, center_id, bytes, uploaded_at)
  select o.bucket_id, o.name, app.tg_uuid(split_part(o.name, '/', 1)), nullif(to_jsonb(o)->'metadata'->>'size', '')::bigint, o.created_at
    from storage.objects o
   where o.bucket_id in ('homework-files', 'listening-audio', 'speaking-answers', 'learning-materials')
     and o.created_at < now() - make_interval(days => s.min_age_days)
     and not exists (select 1 from public.storage_cleanup c where c.bucket = o.bucket_id and c.name = o.name)
     and not app.file_in_use(o.bucket_id, o.name)
   order by o.created_at limit least(greatest(coalesce(p_limit, 200), 1), 1000)
  on conflict (bucket, name) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create function public.storage_cleanup_due(p_limit int default 100) returns table (id uuid, bucket text, name text)
language plpgsql security definer set search_path = '' as $$
declare s public.storage_cleanup_settings; c public.storage_cleanup;
begin
  select * into s from public.storage_cleanup_settings;
  if not coalesce(s.delete_on, false) then return; end if;
  for c in select x.* from public.storage_cleanup x
            where (x.status = 'waiting' and x.found_at < now() - make_interval(days => s.wait_days)) or (x.status = 'deleting' and x.tried_at < now() - interval '1 hour')
            order by x.found_at limit least(greatest(coalesce(p_limit, 100), 1), 200) for update skip locked loop
    -- a new look, after the row is held: whoever starts to use the file waits for us or was before us (app.keep_used_files)
    if app.file_in_use(c.bucket, c.name) then
      delete from public.storage_cleanup x where x.id = c.id; continue;
    end if;
    update public.storage_cleanup x set status = 'deleting', tried_at = now() where x.id = c.id;
    id := c.id; bucket := c.bucket; name := c.name; return next;
  end loop;
end $$;

-- only what is really gone counts as deleted; the rest is tried again
create function public.storage_cleanup_done(p_ids uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  update public.storage_cleanup c set status = 'deleted', deleted_at = now()
   where c.id = any (coalesce(p_ids, '{}')) and c.status = 'deleting'
     and not exists (select 1 from storage.objects o where o.bucket_id = c.bucket and o.name = c.name);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Work that is saved with a file of the list: a waiting file leaves the list, one that is being removed can't be used.
create function app.keep_used_files() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_new text := to_jsonb(new)->>tg_argv[0]; v_old text := case when tg_op = 'UPDATE' then to_jsonb(old)->>tg_argv[0] end; c record;
begin
  if v_new is null or v_new = '' or v_new is not distinct from v_old then return new; end if;
  for c in select x.id, x.status, x.name from public.storage_cleanup x where x.center_id = new.center_id and strpos(v_new, x.name) > 0 for update loop
    if c.status = 'waiting' then delete from public.storage_cleanup where id = c.id;
    elsif strpos(coalesce(v_old, ''), c.name) = 0 then raise exception 'A file was not found. Add it again.'; end if;
  end loop;
  return new;
end $$;
create trigger assignments_keep_files before insert or update of content on public.assignments for each row execute function app.keep_used_files('content');
create trigger assignment_drafts_keep_files before insert or update of body on public.assignment_drafts for each row execute function app.keep_used_files('body');
create trigger submissions_keep_files before insert or update of answers on public.submissions for each row execute function app.keep_used_files('answers');
create trigger learning_materials_keep_files before insert or update of file_path on public.learning_materials for each row execute function app.keep_used_files('file_path');

create function public.platform_storage_cleanup() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  return (select jsonb_build_object('delete_on', s.delete_on, 'min_age_days', s.min_age_days, 'wait_days', s.wait_days, 'changed_at', s.changed_at,
    'buckets', coalesce((select jsonb_agg(x order by x.bucket) from (
       select c.bucket, count(*) filter (where status = 'waiting') as waiting, coalesce(sum(bytes) filter (where status = 'waiting'), 0) as waiting_bytes,
              count(*) filter (where status = 'waiting' and found_at < now() - make_interval(days => s.wait_days)) as ready, count(*) filter (where status = 'deleting') as deleting,
              count(*) filter (where status = 'deleted') as deleted, coalesce(sum(bytes) filter (where status = 'deleted'), 0) as deleted_bytes, max(deleted_at) as last_deleted
         from public.storage_cleanup c group by c.bucket) x), '[]'::jsonb),
    -- names of centres and ages only: a path holds a student's id
    'oldest', coalesce((select jsonb_agg(y) from (select c.bucket, coalesce(ce.name, '—') as center, c.bytes, c.uploaded_at, c.found_at
         from public.storage_cleanup c left join public.centers ce on ce.id = c.center_id where c.status = 'waiting' order by c.found_at, c.uploaded_at limit 20) y), '[]'::jsonb))
    from public.storage_cleanup_settings s);
end $$;
create function public.set_storage_cleanup(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  update public.storage_cleanup_settings set delete_on = coalesce(p_on, false), changed_at = now(), changed_by = app.current_uid() where id;
end $$;

revoke all on function app.file_in_use(text, text), app.keep_used_files(), public.storage_cleanup_find(int), public.storage_cleanup_due(int), public.storage_cleanup_done(uuid[]),
  public.platform_storage_cleanup(), public.set_storage_cleanup(boolean) from public, anon, authenticated;
grant execute on function public.storage_cleanup_find(int), public.storage_cleanup_due(int), public.storage_cleanup_done(uuid[]) to service_role;
grant execute on function public.platform_storage_cleanup(), public.set_storage_cleanup(boolean) to authenticated;
