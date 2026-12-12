do $$
begin
  -- nested: cron.job is only looked at when pg_cron exists
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'support-prune';
  end if;
end $$;
drop function if exists app.support_prune();
drop function if exists public.support_config();
drop function if exists public.support_take_ack(bigint, text, text);
drop function if exists public.support_owner(bigint);
drop function if exists public.support_link(bigint, bigint);
drop function if exists public.support_release(bigint);
drop function if exists public.support_claim(bigint);
drop table if exists public.support_updates;
drop table if exists public.support_contacts;
drop table if exists public.support_messages;
