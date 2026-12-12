do $$
begin
  -- nested: cron.job is only looked at when pg_cron exists
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'uptime-check';
  end if;
end $$;
drop function if exists app.ops_uptime_tick();
drop table if exists public.ops_uptime_state;
