-- Undo 0042. Run in one transaction, as the database owner.
-- Keeps every invoice already created; billing goes back to the manual button.
-- Loses: each centre's on/off choice for automatic billing.
begin;
do $$
begin
  -- nested: cron.job only exists where pg_cron is installed
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'auto-billing';
  end if;
end $$;
drop function public.set_auto_billing(uuid, boolean), app.run_auto_billing(), app.auto_bill_center(uuid);
alter table public.centers drop column auto_billing;
commit;
