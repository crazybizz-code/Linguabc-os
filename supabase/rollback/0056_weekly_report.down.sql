-- Undo 0056. Reports already sent stay as notifications.
begin;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.unschedule('weekly-reports'); end if;
end $$;
drop function public.set_weekly_report(uuid, boolean);
drop function app.run_weekly_reports();
drop function app.send_weekly_reports(uuid, date);
create or replace function app.tg_kind_wanted(p_kind text) returns boolean
language sql immutable set search_path = '' as $$
  select p_kind in ('attendance', 'payment_due', 'payment_overdue', 'payment',
                    'lesson_cancelled', 'lesson_moved', 'mock_released');
$$;
alter table public.centers drop column weekly_report;
commit;
