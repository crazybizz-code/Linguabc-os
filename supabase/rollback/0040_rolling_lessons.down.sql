-- Undo 0040. Run in one transaction, as the database owner.
-- Keeps every lesson already generated; only stops new ones being added.
begin;
do $$
begin
  -- nested: cron.job only exists where pg_cron is installed
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'extend-lessons';
  end if;
end $$;
drop trigger lessons_bump_watermark on public.lessons;
drop function app.extend_all_lessons(), app.extend_group_lessons(uuid, date), app.lessons_bump_watermark();
alter table public.groups drop column lessons_generated_until;
commit;
