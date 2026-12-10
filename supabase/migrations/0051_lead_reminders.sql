-- 0051: a daily reminder of lead call-backs that are due or overdue.
--
-- At 09:00 Tashkent (04:00 UTC, with the payment reminders) each staff
-- member gets one in-app notice: the open leads assigned to them whose
-- "call back on" date is today or earlier. Leads assigned to nobody, or to
-- someone no longer active, go to every active owner and admin. Nobody gets
-- the notice twice on the same day, and nobody gets one when nothing is due.
--
-- Rollback: supabase/rollback/0051_lead_reminders.down.sql

create function app.send_lead_reminders()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; v_sent int := 0;
begin
  for r in
    with due as (
      select l.center_id, (now() at time zone c.timezone)::date as today, l.next_follow_up_on,
             case when m.id is not null then l.assigned_to end as owner_id
      from public.leads l
      join public.centers c on c.id = l.center_id
      left join public.memberships m on m.id = l.assigned_to and m.status = 'active'
      where l.stage not in ('enrolled', 'lost') and l.next_follow_up_on is not null
        and l.next_follow_up_on <= (now() at time zone c.timezone)::date
    ),
    -- unassigned leads go to every active owner and admin
    routed as (
      select d.center_id, d.today, d.next_follow_up_on, d.owner_id as recipient, false as unassigned
        from due d where d.owner_id is not null
      union all
      select d.center_id, d.today, d.next_follow_up_on, m.id, true
        from due d join public.memberships m on m.center_id = d.center_id and m.status = 'active' and m.role in ('owner', 'admin')
       where d.owner_id is null
    )
    select center_id, recipient, max(today) as today,
           count(*) filter (where next_follow_up_on = today)::int as due_today,
           count(*) filter (where next_follow_up_on < today)::int as overdue,
           count(*) filter (where unassigned)::int as unassigned
      from routed group by center_id, recipient
      order by center_id, recipient
  loop
    if exists (select 1 from public.notifications n
                where n.recipient_id = r.recipient and n.data->>'kind' = 'lead_followups'
                  and n.data->>'day' = r.today::text) then
      continue;
    end if;
    perform app.notify(r.center_id, array[r.recipient], 'lead_followups', 'Leads to call back',
      format('%s call-back(s) due today, %s overdue.', r.due_today, r.overdue),
      jsonb_build_object('day', r.today, 'due_today', r.due_today, 'overdue', r.overdue, 'unassigned', r.unassigned));
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end $$;
revoke execute on function app.send_lead_reminders() from public, anon, authenticated;

-- Daily at 04:00 UTC = 09:00 in Tashkent. Skipped where pg_cron is not
-- available (the local test database); there the function is called directly.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('lead-reminders', '0 4 * * *', 'select app.send_lead_reminders()');
  end if;
end $$;
