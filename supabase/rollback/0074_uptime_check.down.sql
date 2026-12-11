do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from cron.job where jobname = 'uptime-check') then
    perform cron.unschedule('uptime-check');
  end if;
end $$;
drop function if exists app.ops_uptime_tick();
drop table if exists public.ops_uptime_state;
