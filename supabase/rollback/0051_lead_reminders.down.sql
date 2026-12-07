-- Undo 0051. Run as the database owner.
begin;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('lead-reminders');
  end if;
end $$;
drop function app.send_lead_reminders();
commit;
