-- 0049: teacher payroll (docs/PAYROLL-PLAN.md).
--
-- Payroll is off until the owner switches it on (centers.payroll_enabled).
--
-- Each paid staff member (mentor, admin, academic manager) has one general
-- pay rule at a time, and may have a rule of its own for any group (for
-- example 40% in an IELTS group and a price per lesson in a kids' group).
-- A group's own rule wins over the general one for that group. A rule starts on the 1st of a month and is never edited: a new
-- row replaces it from its own start month, so earlier months keep the old
-- rule. Kinds:
--   fixed        base each month (a group rule: base per month for that group)
--   per_lesson   base + rate x lessons held (the lesson's own teacher)
--   per_student  base + rate x students in the teacher's groups, counted
--                the way the rule says: on the 1st, by days in the group,
--                or by share of the month's held lessons attended
--   fee_share    base + percent of cash paid that month (net of refunds)
--                on invoices of the teacher's groups; credits do not count
--   none         stop paying from that month
--
-- A month is a draft, worked out live, until the owner approves it. Approval
-- copies every line into payslips (never edited) and posts one `salaries`
-- expense per positive payslip (0034). After approval nothing about that
-- month can change; a mistake is fixed with an adjustment the next month.
--
-- Who: owner and admins see all pay and prepare it (rules, adjustments),
-- except that an admin cannot change their own pay. Only the owner approves. Each teacher sees their own line, draft included.
-- Months are calendar months in the centre's time zone.
--
-- The general rule's base is paid once a month; a group rule's base is paid
-- once for that group.
--
-- Rollback: supabase/rollback/0049_payroll.down.sql

alter table public.centers add column payroll_enabled boolean not null default false;

create type public.pay_rule_kind as enum ('none','fixed','per_lesson','per_student','fee_share');
create type public.student_count_mode as enum ('on_first','by_days','by_lessons');

create table public.pay_rules (
  id            uuid primary key default gen_random_uuid(),
  center_id     uuid not null references public.centers(id) on delete cascade,
  member_id     uuid not null,
  group_id      uuid,                  -- null = the general rule; set = this group only
  kind          public.pay_rule_kind not null,
  base          bigint not null default 0 check (base between 0 and 10000000000),
  rate          bigint check (rate between 1 and 1000000000),
  percent       numeric(5,2) check (percent > 0 and percent <= 100),
  student_count public.student_count_mode,
  starts_on     date not null check (extract(day from starts_on) = 1 and starts_on >= date '2020-01-01'),
  note          text check (note is null or length(note) <= 300),
  created_by    uuid not null,
  created_at    timestamptz not null default now(),
  unique (id, center_id),
  foreign key (member_id, center_id)  references public.memberships(id, center_id),
  foreign key (created_by, center_id) references public.memberships(id, center_id),
  foreign key (group_id, center_id)   references public.groups(id, center_id),
  check (case kind
    when 'none'        then base = 0 and rate is null and percent is null and student_count is null
    when 'fixed'       then base > 0 and rate is null and percent is null and student_count is null
    when 'per_lesson'  then rate is not null and percent is null and student_count is null
    when 'per_student' then rate is not null and percent is null and student_count is not null
    when 'fee_share'   then rate is null and percent is not null and student_count is null
  end)
);
create index pay_rules_member_idx on public.pay_rules (center_id, member_id, group_id, starts_on desc, created_at desc);

create table public.pay_adjustments (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null references public.centers(id) on delete cascade,
  member_id   uuid not null,
  month       date not null check (extract(day from month) = 1),
  amount      bigint not null check (amount <> 0 and abs(amount) <= 10000000000),
  reason      text not null check (length(trim(reason)) between 3 and 300),
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  voided_at   timestamptz,
  voided_by   uuid,
  void_reason text check (void_reason is null or length(trim(void_reason)) between 3 and 300),
  unique (id, center_id),
  foreign key (member_id, center_id)  references public.memberships(id, center_id),
  foreign key (created_by, center_id) references public.memberships(id, center_id),
  foreign key (voided_by, center_id)  references public.memberships(id, center_id),
  check ((voided_at is null) = (voided_by is null) and (voided_at is null) = (void_reason is null))
);
create index pay_adjustments_month_idx on public.pay_adjustments (center_id, month) where voided_at is null;

create table public.payroll_months (
  center_id   uuid not null references public.centers(id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  approved_by uuid not null,
  approved_at timestamptz not null default now(),
  primary key (center_id, month),
  foreign key (approved_by, center_id) references public.memberships(id, center_id)
);

create table public.payslips (
  id            uuid primary key default gen_random_uuid(),
  center_id     uuid not null,
  month         date not null,
  member_id     uuid not null,
  full_name     text not null,
  rule          jsonb,                 -- the general rule used, as it was; null = none
  groups        jsonb not null default '[]',  -- per group: rule used, counts, amount
  lessons_held  int not null,
  student_units numeric(10,2) not null,
  fee_base      bigint not null,
  rule_amount   bigint not null,
  adjustments   bigint not null,
  amount        bigint not null,
  expense_id    uuid,                  -- the salaries expense, when amount > 0
  created_at    timestamptz not null default now(),
  unique (id, center_id),
  unique (center_id, month, member_id),
  foreign key (center_id, month)      references public.payroll_months(center_id, month) on delete cascade,
  foreign key (member_id, center_id)  references public.memberships(id, center_id),
  foreign key (expense_id, center_id) references public.expenses(id, center_id)
);

-- Rules, approvals and payslips are never edited. Only deleting a whole
-- centre removes them (same rule as 0045 and 0048).
create function app.payroll_never_edited()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and (not exists (select 1 from public.centers where id = old.center_id)
                           or current_setting('app.cleanup', true) = 'on') then
    return old;
  end if;
  raise exception '% rows are never edited or deleted', tg_table_name using errcode = '42501';
end $$;
create trigger pay_rules_never_edited before update or delete on public.pay_rules
  for each row execute function app.payroll_never_edited();
create trigger payroll_months_never_edited before update or delete on public.payroll_months
  for each row execute function app.payroll_never_edited();
create trigger payslips_never_edited before update or delete on public.payslips
  for each row execute function app.payroll_never_edited();

-- Adjustments: the only change is voiding a live one (inside the RPC).
create function app.pay_adjustments_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.centers where id = old.center_id)
       or current_setting('app.cleanup', true) = 'on' then
      return old;
    end if;
    raise exception 'adjustments are never deleted; void them' using errcode = '42501';
  end if;
  if old.voided_at is not null
     or new.voided_at is null
     or (to_jsonb(new) - '{voided_at,voided_by,void_reason}'::text[])
        <> (to_jsonb(old) - '{voided_at,voided_by,void_reason}'::text[]) then
    raise exception 'adjustments cannot be edited; void and add again' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger pay_adjustments_guard before update or delete on public.pay_adjustments
  for each row execute function app.pay_adjustments_guard();

create trigger pay_rules_audit after insert on public.pay_rules
  for each row execute function app.audit();
create trigger pay_adjustments_audit after insert or update on public.pay_adjustments
  for each row execute function app.audit();
create trigger payslips_audit after insert on public.payslips
  for each row execute function app.audit();

-- ------------------------------------------------------------------ access
alter table public.pay_rules       enable row level security;
alter table public.pay_adjustments enable row level security;
alter table public.payroll_months  enable row level security;
alter table public.payslips        enable row level security;
revoke all on public.pay_rules, public.pay_adjustments, public.payroll_months, public.payslips from anon, authenticated;
grant select on public.pay_rules, public.pay_adjustments, public.payroll_months, public.payslips to authenticated;

-- Is this membership mine (any status but suspended rows are not mine)?
create function app.is_my_membership(p_member uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m
                 where m.id = p_member and m.user_id = auth.uid() and m.status = 'active');
$$;
revoke execute on function app.is_my_membership(uuid) from public, anon;
grant execute on function app.is_my_membership(uuid) to authenticated;

create policy pay_rules_select on public.pay_rules for select to authenticated
  using (app.is_admin(center_id) or app.is_my_membership(member_id));
create policy pay_adjustments_select on public.pay_adjustments for select to authenticated
  using (app.is_admin(center_id) or app.is_my_membership(member_id));
create policy payroll_months_select on public.payroll_months for select to authenticated
  using (exists (select 1 from public.memberships m where m.center_id = payroll_months.center_id and m.user_id = auth.uid()
                  and m.status = 'active' and m.role in ('owner','admin','academic_manager','mentor')));
create policy payslips_select on public.payslips for select to authenticated
  using (app.is_admin(center_id) or app.is_my_membership(member_id));

-- --------------------------------------------------------------- helpers
-- One lock per centre for everything that touches payroll, so an approval
-- and a late adjustment or rule change can never interleave.
create function app.payroll_lock(p_center uuid)
returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('payroll:' || p_center::text, 0));
$$;

-- The current month in the centre's time zone.
create function app.center_month(p_center uuid)
returns date language sql stable security definer set search_path = '' as $$
  select date_trunc('month', now() at time zone coalesce((select timezone from public.centers where id = p_center), 'Asia/Tashkent'))::date;
$$;

create function app.payroll_on(p_center uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce((select payroll_enabled from public.centers where id = p_center), false) then
    raise exception 'payroll is switched off for this centre';
  end if;
end $$;

create function app.payroll_approved_through(p_center uuid)
returns date language sql stable security definer set search_path = '' as $$
  select max(month) from public.payroll_months where center_id = p_center;
$$;

-- The pay of every paid staff member for one month, worked out live.
-- Not callable by users: the public functions below check the role first.
create function app.payroll_compute(p_center uuid, p_month date)
returns table (member_id uuid, full_name text, role public.member_role, member_status public.member_status,
               rule jsonb, lessons_held int, student_units numeric, fee_base bigint,
               rule_amount bigint, adjustments bigint, amount bigint, groups jsonb)
language sql stable security definer set search_path = '' as $$
with cfg as (
  select c.timezone as tz, p_month as m, (p_month + interval '1 month')::date - 1 as m_end,
         ((p_month + interval '1 month')::date - p_month)::numeric as days
  from public.centers c where c.id = p_center
),
staff as (
  select m.id, m.full_name, m.role, m.status from public.memberships m
  where m.center_id = p_center and m.role in ('mentor','admin','academic_manager')
),
rules as (   -- rules in force this month: the latest general one, and the latest per group
  select distinct on (r.member_id, r.group_id) r.*
  from public.pay_rules r cross join cfg
  where r.center_id = p_center and r.starts_on <= cfg.m
  order by r.member_id, r.group_id, r.starts_on desc, r.created_at desc, r.id desc
),
held as (    -- lessons held this month, paid to the lesson's own teacher
  select coalesce(l.mentor_id, g.mentor_id) as member_id, l.group_id, count(*)::int as n
  from public.lessons l join public.groups g on g.id = l.group_id cross join cfg
  where l.center_id = p_center and l.status = 'held'
    and (l.starts_at at time zone cfg.tz)::date between cfg.m and cfg.m_end
  group by 1, 2
),
enr as (     -- enrolments in each teacher's groups, with the last day in the group
  select g.mentor_id as member_id, e.id, e.student_id, e.group_id, e.start_date,
         case when e.end_date is not null then e.end_date
              when e.status = 'active' then cfg.m_end
              else e.start_date - 1 end as last_day
  from public.enrollments e join public.groups g on g.id = e.group_id cross join cfg
  where e.center_id = p_center and g.mentor_id is not null and e.start_date <= cfg.m_end
),
units as (
  select x.member_id, x.group_id,
         count(*) filter (where x.start_date <= cfg.m and x.last_day >= cfg.m)::numeric as on_first,
         sum(greatest(0, least(x.last_day, cfg.m_end) - greatest(x.start_date, cfg.m) + 1)) / max(cfg.days) as by_days
  from enr x cross join cfg
  group by 1, 2
),
enr_lessons as (
  select x.member_id, x.group_id, x.id,
         count(l.id) as held,
         count(a.id) filter (where a.status in ('present','late')) as attended
  from enr x cross join cfg
  join public.lessons l on l.group_id = x.group_id and l.status = 'held'
   and (l.starts_at at time zone cfg.tz)::date between greatest(x.start_date, cfg.m) and least(x.last_day, cfg.m_end)
  left join public.attendance_records a on a.lesson_id = l.id and a.student_id = x.student_id
  group by 1, 2, 3
),
units_l as (
  select member_id, group_id, sum(attended::numeric / held) as by_lessons from enr_lessons where held > 0 group by 1, 2
),
fees as (    -- cash in this month on the group's invoices, refunds taken off
  select g.mentor_id as member_id, g.id as group_id,
         sum(case when p.kind = 'payment' then p.amount else -p.amount end)::bigint as base
  from public.payments p
  join public.invoices i on i.id = p.invoice_id
  join public.enrollments e on e.id = i.enrollment_id
  join public.groups g on g.id = e.group_id
  cross join cfg
  where p.center_id = p_center and g.mentor_id is not null
    and (p.paid_at at time zone cfg.tz)::date between cfg.m and cfg.m_end
  group by 1, 2
),
pairs as (   -- every (teacher, group) with work or money this month, or a group rule
  select h.member_id, h.group_id from held h
  union select u.member_id, u.group_id from units u
  union select f.member_id, f.group_id from fees f
  -- a group rule pays only the group's current teacher (or one who held lessons in it, above)
  union select r.member_id, r.group_id from rules r join public.groups g on g.id = r.group_id
        where r.group_id is not null and r.kind <> 'none' and g.mentor_id = r.member_id
),
per_group as (
  select p.member_id, p.group_id, g.name as group_name, r.id as rule_id, r.group_id is not null as own_rule,
         r.kind, r.base, r.rate, r.percent, r.student_count,
         coalesce(h.n, 0) as lessons_held,
         round(case r.student_count
                 when 'by_days'    then coalesce(u.by_days, 0)
                 when 'by_lessons' then coalesce(ul.by_lessons, 0)
                 else coalesce(u.on_first, 0) end, 2) as student_units,
         -- a group's cash is shown only where the pay is a share of it: teachers never see money otherwise
         case when r.kind = 'fee_share' then coalesce(f.base, 0) else 0 end as fee_base
  from pairs p
  join public.groups g on g.id = p.group_id
  left join lateral (   -- the group's own rule wins over the general one
    select r.* from rules r where r.member_id = p.member_id and (r.group_id = p.group_id or r.group_id is null)
    order by (r.group_id is null) limit 1) r on true
  left join held h on h.member_id = p.member_id and h.group_id = p.group_id
  left join units u on u.member_id = p.member_id and u.group_id = p.group_id
  left join units_l ul on ul.member_id = p.member_id and ul.group_id = p.group_id
  left join fees f on f.member_id = p.member_id and f.group_id = p.group_id
),
priced as (  -- a group rule adds its own base per group; the general base is added once below
  select pg.*, coalesce(case pg.kind
      when 'per_lesson'  then pg.rate * pg.lessons_held
      when 'per_student' then round(pg.rate * pg.student_units)::bigint
      when 'fee_share'   then round(pg.fee_base * pg.percent / 100)::bigint
      else 0 end, 0)::bigint
    + case when pg.own_rule and pg.kind <> 'none' then pg.base else 0 end as amount
  from per_group pg
),
teacher as (
  select pr.member_id,
         sum(pr.lessons_held)::int as lessons_held, sum(pr.student_units) as student_units,
         sum(pr.fee_base)::bigint as fee_base, sum(pr.amount)::bigint as amount,
         bool_or(pr.own_rule) as has_group_rule,
         jsonb_agg(jsonb_build_object(
           'group_id', pr.group_id, 'group_name', pr.group_name, 'own_rule', pr.own_rule,
           'rule', case when pr.rule_id is not null then jsonb_build_object('id', pr.rule_id, 'kind', pr.kind, 'base', pr.base,
                   'rate', pr.rate, 'percent', pr.percent, 'student_count', pr.student_count) end,
           'lessons_held', pr.lessons_held, 'student_units', pr.student_units, 'fee_base', pr.fee_base, 'amount', pr.amount)
           order by pr.group_name, pr.group_id) as groups
  from priced pr group by pr.member_id
),
adj as (
  select a.member_id, sum(a.amount)::bigint as total from public.pay_adjustments a
  where a.center_id = p_center and a.month = p_month and a.voided_at is null
  group by 1
)
select s.id, s.full_name, s.role, s.status,
       case when r.id is not null then jsonb_build_object(
         'id', r.id, 'kind', r.kind, 'base', r.base, 'rate', r.rate, 'percent', r.percent,
         'student_count', r.student_count, 'starts_on', r.starts_on) end,
       coalesce(tg.lessons_held, 0), coalesce(tg.student_units, 0), coalesce(tg.fee_base, 0),
       x.rule_amount, coalesce(a.total, 0), x.rule_amount + coalesce(a.total, 0),
       coalesce(tg.groups, '[]'::jsonb)
from staff s
left join rules r on r.member_id = s.id and r.group_id is null
left join teacher tg on tg.member_id = s.id
left join adj a on a.member_id = s.id
cross join lateral (select (case when r.kind is not null and r.kind <> 'none' then r.base else 0 end
                            + coalesce(tg.amount, 0))::bigint as rule_amount) x
where (r.kind is not null and r.kind <> 'none')
   or coalesce(tg.has_group_rule, false)
   or a.member_id is not null
   or coalesce(tg.lessons_held, 0) > 0
   or (s.role = 'mentor' and s.status = 'active')
order by s.full_name, s.id;
$$;

revoke execute on function app.payroll_compute(uuid, date), app.payroll_lock(uuid),
  app.center_month(uuid), app.payroll_approved_through(uuid), app.payroll_on(uuid), app.payroll_never_edited(),
  app.pay_adjustments_guard() from public, anon, authenticated;

-- ------------------------------------------------------------------- RPCs
create function public.set_pay_rule(
  p_center uuid, p_member uuid, p_kind public.pay_rule_kind, p_starts_on date,
  p_base bigint default 0, p_rate bigint default null, p_percent numeric default null,
  p_student_count public.student_count_mode default null, p_note text default null, p_group uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_by uuid; v_id uuid; v_through date;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  perform app.payroll_on(p_center);
  if p_group is not null and not exists (select 1 from public.groups where id = p_group and center_id = p_center) then
    raise exception 'choose a group of this centre';
  end if;
  v_by := app.my_staff_membership(p_center);
  if exists (select 1 from public.memberships m where m.id = p_member and m.user_id = auth.uid())
     and not app.has_role(p_center, '{owner}') then
    raise exception 'only the owner can change your own pay';
  end if;
  if not exists (select 1 from public.memberships where id = p_member and center_id = p_center
                   and role in ('mentor','admin','academic_manager')) then
    raise exception 'choose a teacher or staff member of this centre';
  end if;
  if p_starts_on is null or extract(day from p_starts_on) <> 1 then raise exception 'a rule starts on the 1st of a month'; end if;
  if p_starts_on > (app.center_month(p_center) + interval '12 months')::date then
    raise exception 'a rule can start at most a year ahead';
  end if;
  perform app.payroll_lock(p_center);
  v_through := app.payroll_approved_through(p_center);
  if v_through is not null and p_starts_on <= v_through then
    raise exception 'payroll for % is already approved: start the rule from a later month', to_char(v_through, 'YYYY-MM');
  end if;
  if p_kind = 'fee_share' and (p_percent is null or p_percent <= 0 or p_percent > 100 or p_percent <> round(p_percent, 2)) then
    raise exception 'the share must be between 0 and 100 percent, with at most two decimals';
  end if;
  if p_kind in ('per_lesson','per_student') and (p_rate is null or p_rate <= 0) then raise exception 'enter the rate'; end if;
  if p_kind = 'per_student' and p_student_count is null then raise exception 'choose how students are counted'; end if;
  if p_kind = 'fixed' and coalesce(p_base, 0) <= 0 then raise exception 'enter the monthly amount'; end if;

  insert into public.pay_rules (center_id, member_id, group_id, kind, base, rate, percent, student_count, starts_on, note, created_by)
  values (p_center, p_member, p_group, p_kind,
          case when p_kind = 'none' then 0 else coalesce(p_base, 0) end,
          case when p_kind in ('per_lesson','per_student') then p_rate end,
          case when p_kind = 'fee_share' then p_percent end,
          case when p_kind = 'per_student' then p_student_count end,
          p_starts_on, nullif(trim(p_note), ''), v_by)
  returning id into v_id;
  return v_id;
end $$;

create function public.add_pay_adjustment(p_center uuid, p_member uuid, p_month date, p_amount bigint, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_by uuid; v_id uuid;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  perform app.payroll_on(p_center);
  v_by := app.my_staff_membership(p_center);
  if exists (select 1 from public.memberships m where m.id = p_member and m.user_id = auth.uid())
     and not app.has_role(p_center, '{owner}') then
    raise exception 'only the owner can change your own pay';
  end if;
  if not exists (select 1 from public.memberships where id = p_member and center_id = p_center
                   and role in ('mentor','admin','academic_manager')) then
    raise exception 'choose a teacher or staff member of this centre';
  end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'choose the month'; end if;
  if p_month > app.center_month(p_center) then raise exception 'the month has not started yet'; end if;
  if p_amount is null or p_amount = 0 then raise exception 'enter the amount (minus for a deduction)'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'give a reason'; end if;
  perform app.payroll_lock(p_center);
  if exists (select 1 from public.payroll_months where center_id = p_center and month = p_month) then
    raise exception 'payroll for this month is already approved: add it to the next month';
  end if;
  insert into public.pay_adjustments (center_id, member_id, month, amount, reason, created_by)
  values (p_center, p_member, p_month, p_amount, left(trim(p_reason), 300), v_by)
  returning id into v_id;
  return v_id;
end $$;

create function public.void_pay_adjustment(p_adjustment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.pay_adjustments;
begin
  select * into a from public.pay_adjustments where id = p_adjustment;
  if a.id is null or not app.is_admin(a.center_id) then perform app.forbid(); end if;
  if exists (select 1 from public.memberships m where m.id = a.member_id and m.user_id = auth.uid())
     and not app.has_role(a.center_id, '{owner}') then
    raise exception 'only the owner can change your own pay';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'give a reason for removing it'; end if;
  perform app.payroll_lock(a.center_id);
  select * into a from public.pay_adjustments where id = p_adjustment for update;
  if a.voided_at is not null then raise exception 'this adjustment is already removed'; end if;
  if exists (select 1 from public.payroll_months where center_id = a.center_id and month = a.month) then
    raise exception 'payroll for this month is already approved: add it to the next month';
  end if;
  update public.pay_adjustments
     set voided_at = now(), voided_by = app.my_staff_membership(a.center_id), void_reason = left(trim(p_reason), 300)
   where id = p_adjustment;
end $$;

-- One month of payroll. Owner and admins get every line; anyone else on the
-- staff gets their own line only (draft or approved).
create function public.payroll_month(p_center uuid, p_month date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean; v_me uuid[]; v_pm public.payroll_months; v_lines jsonb;
begin
  v_all := app.is_admin(p_center);
  select coalesce(array_agg(m.id), '{}') into v_me from public.memberships m
   where m.center_id = p_center and m.user_id = auth.uid() and m.status = 'active'
     and m.role in ('mentor','admin','academic_manager');
  if not v_all and cardinality(v_me) = 0 then perform app.forbid(); end if;
  if not coalesce((select payroll_enabled from public.centers where id = p_center), false) then
    -- the owner sees the switch; nobody else sees payroll at all
    if app.has_role(p_center, '{owner}') then
      return jsonb_build_object('enabled', false, 'month', p_month, 'can_approve', true, 'can_manage', true);
    end if;
    perform app.payroll_on(p_center);
  end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'choose the month'; end if;
  if p_month > app.center_month(p_center) then raise exception 'the month has not started yet'; end if;

  select * into v_pm from public.payroll_months where center_id = p_center and month = p_month;

  if v_pm.month is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'member_id', s.member_id, 'full_name', s.full_name, 'rule', s.rule,
             'lessons_held', s.lessons_held, 'student_units', s.student_units, 'fee_base', s.fee_base,
             'rule_amount', s.rule_amount, 'adjustments', s.adjustments, 'amount', s.amount,
             'expense_id', s.expense_id, 'groups', s.groups) order by s.full_name, s.member_id), '[]')
      into v_lines
      from public.payslips s
     where s.center_id = p_center and s.month = p_month and (v_all or s.member_id = any(v_me));
  else
    select coalesce(jsonb_agg(jsonb_build_object(
             'member_id', c.member_id, 'full_name', c.full_name, 'role', c.role, 'rule', c.rule,
             'lessons_held', c.lessons_held, 'student_units', c.student_units, 'fee_base', c.fee_base,
             'rule_amount', c.rule_amount, 'adjustments', c.adjustments, 'amount', c.amount, 'groups', c.groups)
             order by c.full_name, c.member_id), '[]')
      into v_lines
      from app.payroll_compute(p_center, p_month) c
     where v_all or c.member_id = any(v_me);
  end if;

  -- each line's live adjustments, with reasons
  select coalesce(jsonb_agg(l || jsonb_build_object('adjustment_list', coalesce((
           select jsonb_agg(jsonb_build_object('id', a.id, 'amount', a.amount, 'reason', a.reason, 'created_at', a.created_at)
                            order by a.created_at)
             from public.pay_adjustments a
            where a.center_id = p_center and a.month = p_month and a.voided_at is null
              and a.member_id = (l->>'member_id')::uuid), '[]'::jsonb))), '[]')
    into v_lines from jsonb_array_elements(v_lines) l;

  return jsonb_build_object(
    'enabled', true,
    'month', p_month,
    'current_month', app.center_month(p_center),
    'approved', v_pm.month is not null,
    'approved_at', v_pm.approved_at,
    'approved_by', (select full_name from public.memberships where id = v_pm.approved_by),
    'can_manage', v_all,
    'can_approve', app.has_role(p_center, '{owner}'),
    'lines', v_lines,
    'total', (select coalesce(sum((l->>'amount')::bigint), 0) from jsonb_array_elements(v_lines) l));
end $$;

-- Owner only: approve a month. Writes the payslips, posts the salaries
-- expenses and tells each teacher. Returns the number of payslips.
create function public.approve_payroll(p_center uuid, p_month date)
returns int language plpgsql security definer set search_path = '' as $$
declare v_me uuid; c record; v_exp uuid; v_n int := 0; v_spent date; v_label text;
begin
  v_me := app.my_membership(p_center, 'owner');
  if v_me is null then perform app.forbid(); end if;
  perform app.payroll_on(p_center);
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'choose the month'; end if;
  -- only finished months: work marked later in an approved month would never be paid
  if p_month >= app.center_month(p_center) then raise exception 'a month can be approved once it has ended'; end if;
  perform app.payroll_lock(p_center);
  if exists (select 1 from public.payroll_months where center_id = p_center and month = p_month) then
    raise exception 'payroll for this month is already approved';
  end if;
  if exists (select 1 from public.payroll_months where center_id = p_center and month > p_month) then
    raise exception 'a later month is already approved';
  end if;
  -- months go in order: once one is approved, the next one must follow it
  if exists (select 1 from public.payroll_months where center_id = p_center)
     and not exists (select 1 from public.payroll_months where center_id = p_center
                      and month = (p_month - interval '1 month')::date) then
    raise exception 'approve % first', to_char((p_month - interval '1 month')::date, 'YYYY-MM');
  end if;

  insert into public.payroll_months (center_id, month, approved_by) values (p_center, p_month, v_me);
  v_spent := least(app.center_today(p_center), ((p_month + interval '1 month')::date - 1));
  v_label := to_char(p_month, 'YYYY-MM');

  for c in select * from app.payroll_compute(p_center, p_month) loop
    v_exp := null;
    if c.amount > 0 then
      insert into public.expenses (center_id, spent_on, category, amount, description, created_by)
      values (p_center, v_spent, 'salaries', c.amount, left('Salary ' || v_label || ': ' || c.full_name, 500), v_me)
      returning id into v_exp;
    end if;
    if c.amount < 0 then   -- a deduction bigger than the pay is carried to next month, never lost
      insert into public.pay_adjustments (center_id, member_id, month, amount, reason, created_by)
      values (p_center, c.member_id, (p_month + interval '1 month')::date, c.amount, 'Carried over from ' || v_label, v_me);
    end if;
    insert into public.payslips (center_id, month, member_id, full_name, rule, groups, lessons_held, student_units,
                                 fee_base, rule_amount, adjustments, amount, expense_id)
    values (p_center, p_month, c.member_id, c.full_name, c.rule, c.groups, c.lessons_held, c.student_units,
            c.fee_base, c.rule_amount, c.adjustments, c.amount, v_exp);
    perform app.notify(p_center, array[c.member_id], 'payslip', 'Payslip ready',
      format('Your pay for %s: %s UZS.', v_label, c.amount),
      jsonb_build_object('month', p_month, 'amount', c.amount));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Owner switches payroll on or off. Switching off hides it; nothing is deleted.
create function public.set_payroll_enabled(p_center uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  if p_on is null then raise exception 'choose on or off'; end if;
  update public.centers set payroll_enabled = p_on where id = p_center;
end $$;

revoke execute on function
  public.set_pay_rule(uuid, uuid, public.pay_rule_kind, date, bigint, bigint, numeric, public.student_count_mode, text, uuid),
  public.add_pay_adjustment(uuid, uuid, date, bigint, text),
  public.void_pay_adjustment(uuid, text),
  public.payroll_month(uuid, date),
  public.approve_payroll(uuid, date),
  public.set_payroll_enabled(uuid, boolean)
  from public, anon;
grant execute on function
  public.set_pay_rule(uuid, uuid, public.pay_rule_kind, date, bigint, bigint, numeric, public.student_count_mode, text, uuid),
  public.add_pay_adjustment(uuid, uuid, date, bigint, text),
  public.void_pay_adjustment(uuid, text),
  public.payroll_month(uuid, date),
  public.approve_payroll(uuid, date),
  public.set_payroll_enabled(uuid, boolean)
  to authenticated;

-- A salary posted by an approved month cannot be voided in Finance: the
-- payslip would still say paid. Corrections go in as next month's adjustment.
create function app.salary_expense_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.voided_at is null and new.voided_at is not null
     and exists (select 1 from public.payslips p where p.expense_id = old.id) then
    raise exception 'this salary was posted by an approved payroll month: add a deduction next month instead';
  end if;
  return new;
end $$;
create trigger expenses_salary_guard before update of voided_at on public.expenses
  for each row execute function app.salary_expense_guard();
revoke execute on function app.salary_expense_guard() from public, anon, authenticated;
