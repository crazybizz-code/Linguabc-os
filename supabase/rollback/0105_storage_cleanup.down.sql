-- Way back from 0105_storage_cleanup. No file comes back or goes: only the list of unused files, its settings and
-- the guard are removed. Files already deleted stay deleted (they were used by nothing).
drop trigger assignments_keep_files on public.assignments;
drop trigger assignment_drafts_keep_files on public.assignment_drafts;
drop trigger submissions_keep_files on public.submissions;
drop trigger learning_materials_keep_files on public.learning_materials;
drop function public.platform_storage_cleanup(), public.set_storage_cleanup(boolean), public.storage_cleanup_find(int), public.storage_cleanup_due(int), public.storage_cleanup_done(uuid[]);
drop function app.keep_used_files(), app.file_in_use(text, text), app.audio_job_file(text);
drop table public.storage_cleanup, public.storage_cleanup_settings;
set local check_function_bodies = off;

