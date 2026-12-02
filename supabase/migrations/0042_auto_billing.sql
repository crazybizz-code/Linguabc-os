-- 0042: monthly invoices are created automatically.
--
-- Until now someone had to press "Bill <month>" on the Payments page every
-- month; if nobody did, no debts existed and no reminders went out. A daily
-- job now bills every active enrolment for the current month in each centre
-- that has automatic billing on.
--
-- On for centres created from now on. Off for centres that exist when this
-- is applied: switching it on bills and notifies every family at once, so
-- each owner (or the founder, with them) turns it on deliberately. It runs every day, not only
-- on the 1st, so a missed run catches up the next morning. Billing goes
-- through app.issue_invoice, so the amount, discount and due date rules are
-- the same as the button's, and an invoice that staff voided is never
-- issued again (one invoice per enrolment and month).

alter table public.centers add column auto_billing boolean not null default false;  -- existing centres: off
alter table public.centers alter column auto_billing set default true;               -- new centres: on

-- Bills one centre for the month containing today (centre's time zone).
-- Internal: no role check, called by the daily job only.
create function app.auto_bill_center(p_center uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v_tz text; v_period date; v_e record; v_count int := 0;
begin
  select timezone into v_tz from public.centers where id = p_center and auto_billing;
  if v_tz is null then return 0; end if;
  v_period := date_trunc('month', now() at time zone v_tz)::date;
  for v_e in
    select id from public.enrollments
     where center_id = p_center and status = 'active'
       and start_date < (v_period + interval '1 month')
       and (end_date is null or end_date >= v_period)
     order by id
  loop
    -- Lock the enrolment and look again: a transfer or end that committed
    -- since the list was read must not be billed (that would bill the month
    -- twice, once here and once on the new enrolment).
    perform 1 from public.enrollments where id = v_e.id and status = 'active' for share;
    if not found then continue; end if;
    if app.issue_invoice(v_e.id, v_period) is not null then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;

-- Daily job: every centre with automatic billing on. Returns invoices created.
create function app.run_auto_billing()
returns int language plpgsql security definer set search_path = '' as $$
declare v_c record; v_total int := 0;
begin
  for v_c in select id from public.centers where auto_billing loop
    -- One centre's error is logged and the others are still billed.
    begin
      v_total := v_total + app.auto_bill_center(v_c.id);
    exception when others then
      raise warning 'run_auto_billing: centre % failed: %', v_c.id, sqlerrm;
    end;
  end loop;
  return v_total;
end $$;

revoke execute on function app.auto_bill_center(uuid), app.run_auto_billing() from public, anon, authenticated;

-- The "Bill <month>" button had the same race. Same function as 0003, plus
-- the lock (enrolments in id order, like the job, so the two cannot deadlock).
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
    order by id
  loop
    -- Same lock and second look as the daily job: a transfer or end that
    -- committed since the list was read is not billed again.
    perform 1 from public.enrollments where id = v_e.id and status = 'active' for share;
    if not found then continue; end if;
    if app.issue_invoice(v_e.id, v_period) is not null then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;

-- Owner switches it on or off for their centre.
create function public.set_auto_billing(p_center uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  if p_on is null then raise exception 'choose on or off'; end if;
  update public.centers set auto_billing = p_on where id = p_center;
end $$;
revoke execute on function public.set_auto_billing(uuid, boolean) from public, anon;
grant execute on function public.set_auto_billing(uuid, boolean) to authenticated;

-- Daily at 00:00 UTC = 05:00 in Tashkent, before the 09:00 payment reminders.
-- Skipped where pg_cron is not available (local tests call the function directly).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('auto-billing', '0 0 * * *', 'select app.run_auto_billing()');
  end if;
end $$;
