-- Is a centre ready to open? One line for each thing to look at.
-- Reads only. Run it in Supabase's SQL editor, or with
--   psql "$DB" -v slug=myfamily-edu -f supabase/queries/pilot-readiness.sql
-- In the editor write the centre's slug in place of :'slug' (once, below).
-- STOP: put it right before the first lesson. look: may be on purpose.
-- Counts and group names only: no student, parent or phone number.
with c as (select *, (now() at time zone timezone)::date as today from public.centers where slug = :'slug'),
bill as (select date_trunc('month', c.today + 6)::date as m from c),  -- in the last days of a month: the next one
g as (select g.* from public.groups g join c on c.id = g.center_id where g.status = 'active'),
s as (select s.* from public.students s join c on c.id = s.center_id where s.status = 'active'),
e as (select e.* from public.enrollments e join g on g.id = e.group_id join s on s.id = e.student_id where e.status = 'active'),
m as (select m.* from public.memberships m join c on c.id = m.center_id),
l as (select l.*, (l.starts_at at time zone c.timezone)::date as day from public.lessons l join g on g.id = l.group_id cross join c where l.status <> 'cancelled'),
gr as (select gr.* from public.guardians gr join s on s.id = gr.student_id),
i as (select i.* from public.invoices i join c on c.id = i.center_id where i.status <> 'void'),
checks (o, level, what, n, detail) as (
  select 1, 'STOP', 'no centre with this slug', (select count(*) = 0 from c)::int, null
  union all select 2, 'STOP', 'the centre has no phone or address (parents see them)', (select count(*) from c where coalesce(phone, '') = '' or coalesce(address, '') = ''), null
  union all select 3, 'STOP', 'no active administrator', (select count(*) = 0 from m where role = 'admin' and status = 'active')::int, null
  union all select 4, 'STOP', 'staff who have not opened their invitation', (select count(*) from m where status = 'invited' and role in ('admin', 'academic_manager', 'mentor')), (select string_agg(role::text, ', ' order by role) from m where status = 'invited' and role in ('admin', 'academic_manager', 'mentor'))
  union all select 5, 'STOP', 'no active group', (select count(*) = 0 from g)::int, null
  union all select 6, 'STOP', 'groups without a teacher', (select count(*) from g where mentor_id is null), (select string_agg(name, ', ' order by name) from g where mentor_id is null)
  union all select 7, 'STOP', 'groups without a lesson in the next 7 days', (select count(*) from g cross join c where not exists (select 1 from l where l.group_id = g.id and l.day between c.today and c.today + 7)), (select string_agg(g.name, ', ' order by g.name) from g cross join c where not exists (select 1 from l where l.group_id = g.id and l.day between c.today and c.today + 7))
  union all select 8, 'look', 'groups without a room', (select count(*) from g where room_id is null), (select string_agg(name, ', ' order by name) from g where room_id is null)
  union all select 9, 'look', 'groups without students', (select count(*) from g where not exists (select 1 from e where e.group_id = g.id)), (select string_agg(name, ', ' order by name) from g where not exists (select 1 from e where e.group_id = g.id))
  union all select 10, 'look', 'lessons from before the first student joined (they count as held in Reports)', (select count(*) from l cross join c where l.day < c.today and l.day < coalesce((select min(start_date) from e where e.group_id = l.group_id), c.today)), null
  union all select 11, 'STOP', 'no active students', (select count(*) = 0 from s)::int, null
  union all select 12, 'STOP', 'students in no group', (select count(*) from s where not exists (select 1 from e where e.student_id = s.id)), null
  union all select 13, 'STOP', 'students without a parent''s phone', (select count(*) from s where not exists (select 1 from gr where gr.student_id = s.id and coalesce(gr.phone, '') <> '')), null
  union all select 14, 'look', 'places with a monthly fee of 0', (select count(*) from e where monthly_fee = 0), null
  union all select 15, 'look', 'places with a discount above 50%', (select count(*) from e where discount_percent > 50), null
  union all select 16, 'STOP', 'automatic billing is off: invoices come only when somebody presses the button', (select count(*) from c where not auto_billing), null
  union all select 17, 'STOP', 'paying places without an invoice for ' || coalesce((select to_char(m, 'YYYY-MM') from bill), '?'),
    (select count(*) from e cross join bill where e.monthly_fee > 0 and e.discount_percent < 100 and e.billing_mode::text = 'monthly' and not exists (select 1 from i where i.enrollment_id = e.id and i.period = bill.m)), 'normal until the 1st, 05:00 Tashkent time'
  union all select 18, 'look', 'open invoices from an earlier month (Import: "already paid"?)', (select count(*) from public.invoice_balances b join c on c.id = b.center_id cross join bill where b.balance > 0 and b.period < bill.m), null
  union all select 19, 'look', 'payroll is on and a teacher of a group has no pay rule', (select count(distinct g.mentor_id) from g join c on c.payroll_enabled where g.mentor_id is not null and not exists (select 1 from public.pay_rules r where r.member_id = g.mentor_id)), null
  union all select 20, 'look', 'students who have no login yet', (select count(*) from s where not exists (select 1 from m where m.id = s.membership_id and m.status = 'active')), null
  union all select 22, 'look', 'Jamy subscription ends within 31 days (7 days later new students and invitations pause)', (select count(*) from public.center_subscriptions x join c on c.id = x.center_id where x.period_end < c.today + 31), (select string_agg(x.period_end::text, ', ') from public.center_subscriptions x join c on c.id = x.center_id)
  union all select 21, 'look', 'parents without Telegram', (select count(*) from gr where not exists (select 1 from public.telegram_links t where t.membership_id = gr.membership_id and t.revoked_at is null and t.blocked_at is null)), null
)
select case when n = 0 then 'ok' else level end as state, what, n, case when n > 0 then detail end as detail from checks where o = 1 or exists (select 1 from c) order by (n = 0), (level <> 'STOP'), o;
