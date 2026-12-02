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
-- generate_invoices as in 0003 (without the lock)
create or replace function public.generate_invoices(p_center uuid, p_period date)
returns int language plpgsql security definer set search_path = '' as $$
declare v_count int := 0; v_e record; v_period date := date_trunc('month', p_period)::date;
begin
  if not (app.is_admin(p_center) or app.is_service()) then perform app.forbid(); end if;
  for v_e in
    select id from public.enrollments
    where center_id = p_center and status = 'active'
      and start_date < (v_period + interval '1 month')
      and (end_date is null or end_date >= v_period)
  loop
    if app.issue_invoice(v_e.id, v_period) is not null then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;
commit;
