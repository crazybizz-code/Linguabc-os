-- Undo 0062. Notices already sent stay.
begin;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('risk-digest');
  end if;
end $$;
drop function app.run_risk_digest();
drop function app.send_risk_digest(uuid, date);
drop function public.students_at_risk(uuid);
drop function app.risk_rows(uuid, date, boolean);
commit;
