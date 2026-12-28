-- =====================================================================
-- 0096: pay for lessons marked after their month's payroll was approved
--
-- An approved month never changes (0049). So a lesson marked, corrected or
-- taken back after the approval changed what the teacher had earned, and
-- nobody was paid or charged for it unless somebody noticed.
--
-- Now every change to a held lesson or its attendance in an approved month
-- is priced on the spot: that month's pay for the group is worked out just
-- before and just after with payroll's own function (app.payroll_compute),
-- under the rules of that month, and the difference becomes a pay adjustment
-- in the first month still open. It says which lesson, which month and why.
--
--  * Saving the same thing twice changes nothing, so it pays nothing twice.
--  * A correction or a lesson taken back gives the opposite adjustment. No
--    adjustment is edited: together they always come to what was earned.
--  * Triggers on the tables, so every way in is covered.
--
-- Not included, on purpose: lessons marked late before this migration (they
-- may have been settled by hand: supabase/queries/late-lessons.sql lists
-- them), and months before a centre's first approved one (never run here).
-- Rollback: supabase/rollback/0096_late_pay.down.sql
-- =====================================================================

-- ------------------------------------------------ who led each group then
-- payroll_compute looks at the group's teacher of today. For an approved
-- month it has to be the teacher the month was approved with: otherwise a
-- correction to October is paid to, or taken from, whoever took over since.
create table public.payroll_groups (
  center_id uuid not null,
  month     date not null,
  group_id  uuid not null,
  mentor_id uuid,
  primary key (group_id, month),
  foreign key (center_id, month)     references public.payroll_months (center_id, month) on delete cascade,
  foreign key (group_id, center_id)  references public.groups (id, center_id) on delete cascade,
  foreign key (mentor_id, center_id) references public.memberships (id, center_id) on delete set null (mentor_id)
);
create index payroll_groups_month_fkx on public.payroll_groups (center_id, month);
create index payroll_groups_mentor_fkx on public.payroll_groups (mentor_id, center_id);
-- only the functions below use it
alter table public.payroll_groups enable row level security;
create policy aal_required on public.payroll_groups as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
revoke all on public.payroll_groups from anon, authenticated, service_role;

-- Months approved before today: the payslips say who was paid for the group.
insert into public.payroll_groups (center_id, month, group_id, mentor_id)
select pm.center_id, pm.month, g.id, coalesce((
    select s.member_id from public.payslips s cross join lateral jsonb_array_elements(s.groups) x
     where s.center_id = pm.center_id and s.month = pm.month and x->>'group_id' = g.id::text
     order by (x->>'student_units')::numeric desc, (x->>'fee_base')::bigint desc,
              s.member_id is not distinct from g.mentor_id desc, (x->>'lessons_held')::int desc, s.member_id
     limit 1), g.mentor_id)
  from public.payroll_months pm join public.groups g on g.center_id = pm.center_id;

create function app.payroll_freeze_groups() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payroll_groups (center_id, month, group_id, mentor_id)
  select new.center_id, new.month, g.id, g.mentor_id from public.groups g where g.center_id = new.center_id;
  return null;
end $$;
revoke execute on function app.payroll_freeze_groups() from public, anon, authenticated;
create trigger payroll_months_freeze_groups after insert on public.payroll_months
  for each row execute function app.payroll_freeze_groups();

do $p$
declare
  v_def text := pg_get_functiondef('app.payroll_compute(uuid, date)'::regprocedure);
  v_old text := 'public.groups g ';
  v_at  text := E'\nstaff as (\n';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> 5 * length(v_old)
     or (length(v_def) - length(replace(v_def, v_at, ''))) <> length(v_at) then
    raise exception '0096: payroll_compute is not the version this was written for';
  end if;
  execute replace(replace(v_def, v_old, 'grp g '), v_at, $n$
grp as (     -- the centre's groups; in an approved month with the teacher of then (0096)
  select g.id, g.name, coalesce(f.mentor_id, g.mentor_id) as mentor_id
  from public.groups g left join public.payroll_groups f on f.group_id = g.id and f.month = p_month
  where g.center_id = p_center
),
staff as (
$n$);
end $p$;

-- ------------------------------------------------------- the adjustment
alter table public.pay_adjustments
  add column late_month    date,     -- the approved month the work belongs to
  add column late_group_id uuid,
  add column late_days     date[],   -- the lessons' own dates, in the centre's time zone
  add column late_cause    text check (late_cause in ('marked', 'corrected', 'undone')),
  alter column created_by drop not null,   -- empty only when the server itself made the change
  add constraint pay_adjustments_late_group_fkey foreign key (late_group_id, center_id) references public.groups (id, center_id),
  add constraint pay_adjustments_late_whole check (
    case when late_month is null then late_group_id is null and late_days is null and late_cause is null and created_by is not null
         else late_group_id is not null and cardinality(late_days) > 0 and late_cause is not null and late_month < month end);
create index pay_adjustments_late_group_fkx on public.pay_adjustments (late_group_id, center_id);

-- Removing one would lose the pay without a trace in the attendance.
create function app.pay_adjustments_late_kept() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'This comes from the attendance of an approved month and can''t be removed. Correct the attendance, or add a bonus or deduction.';
end $$;
revoke execute on function app.pay_adjustments_late_kept() from public, anon, authenticated;
create trigger pay_adjustments_late_kept before update on public.pay_adjustments
  for each row when (old.late_month is not null) execute function app.pay_adjustments_late_kept();

-- ------------------------------------------------------- before and after
-- The month of a lesson if its payroll is approved, else null. Takes the
-- locks: shared with every other lesson, so that an approval in progress is
-- waited for and the next one waits for us (as payments do, 0095); and one
-- at a time for late changes of a centre, so each sees what the last one did.
create function app.late_pay_month(p_center uuid, p_at timestamptz) returns date
language plpgsql security definer set search_path = '' as $$
declare v_month date;
begin
  if current_setting('app.cleanup', true) = 'on' then return null; end if;   -- a demo being cleared (0087)
  perform pg_advisory_xact_lock_shared(hashtextextended('payroll:' || p_center::text, 0));
  select pm.month into v_month from public.payroll_months pm join public.centers c on c.id = pm.center_id
   where pm.center_id = p_center and pm.month = date_trunc('month', p_at at time zone c.timezone)::date;
  if v_month is not null then
    perform pg_advisory_xact_lock(hashtextextended('late_pay:' || p_center::text, 0));
  end if;
  return v_month;
end $$;

-- What each teacher earns with one group in one month, by the rules of then.
create function app.late_pay_of(p_center uuid, p_month date, p_group uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(c.member_id, (g->>'amount')::bigint), '{}')
    from app.payroll_compute(p_center, p_month) c cross join lateral jsonb_array_elements(c.groups) g
   where g->>'group_id' = p_group::text;
$$;

-- Keeps the pay before the statement (once per group and month) for
-- late_pay_after, in a setting that ends with the transaction.
create function app.late_pay_note(p_table text, p_center uuid, p_month date, p_group uuid, p_at timestamptz, p_cause text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := 'app.late_pay_' || p_table;
  v_all jsonb := coalesce(nullif(current_setting(v_name, true), ''), '{}')::jsonb;
  v_key text := p_month || ' ' || p_group;
  v_day text := (select (p_at at time zone timezone)::date from public.centers where id = p_center);
  v_one jsonb := v_all->v_key;
begin
  if v_one is null then
    -- a group that is new, or had no teacher at the approval, gets the one it has now
    insert into public.payroll_groups as f (center_id, month, group_id, mentor_id)
      select p_center, p_month, g.id, g.mentor_id from public.groups g where g.id = p_group and g.center_id = p_center
      on conflict (group_id, month) do update set mentor_id = excluded.mentor_id where f.mentor_id is null;
    v_one := jsonb_build_object('center', p_center, 'month', p_month, 'group', p_group, 'days', '[]'::jsonb,
                                'cause', p_cause, 'before', app.late_pay_of(p_center, p_month, p_group));
  elsif v_one->>'cause' <> p_cause then
    v_one := v_one || '{"cause":"corrected"}';
  end if;
  if not v_one->'days' ? v_day then v_one := jsonb_set(v_one, '{days}', v_one->'days' || to_jsonb(v_day)); end if;
  perform set_config(v_name, (v_all || jsonb_build_object(v_key, v_one))::text, true);
end $$;

create function app.late_pay_lesson() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_was boolean := false; v_is boolean := false; v_cause text; v_month date;
begin
  if tg_op <> 'INSERT' then v_was := old.status = 'held'; end if;
  if tg_op <> 'DELETE' then v_is := new.status = 'held'; end if;
  v_cause := case when v_was and v_is then 'corrected' when v_is then 'marked' else 'undone' end;
  if v_was then
    v_month := app.late_pay_month(old.center_id, old.starts_at);
    if v_month is not null then perform app.late_pay_note('lessons', old.center_id, v_month, old.group_id, old.starts_at, v_cause); end if;
  end if;
  if v_is then
    v_month := app.late_pay_month(new.center_id, new.starts_at);
    if v_month is not null then perform app.late_pay_note('lessons', new.center_id, v_month, new.group_id, new.starts_at, v_cause); end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create function app.late_pay_mark() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l public.lessons; v_month date;
begin
  -- the lesson is locked first: two people marking one lesson take turns
  -- here, and the second sees that the first has made it a held one
  for l in select * from public.lessons
            where id in (case when tg_op <> 'INSERT' then old.lesson_id end, case when tg_op <> 'DELETE' then new.lesson_id end)
            order by id for no key update loop
    v_month := app.late_pay_month(l.center_id, l.starts_at);
    -- a lesson that is not held yet is not paid yet: late_pay_lesson has it when it is
    if v_month is not null and l.status = 'held' then
      perform app.late_pay_note('attendance_records', l.center_id, v_month, l.group_id, l.starts_at, 'corrected');
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create function app.late_pay_after() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := 'app.late_pay_' || tg_table_name;
  v_all jsonb := nullif(current_setting(v_name, true), '')::jsonb;
  k record; d record; v_center uuid; v_month date; v_group uuid; v_days date[]; v_open date;
begin
  if v_all is null then return null; end if;
  perform set_config(v_name, '', true);
  for k in select value as v from jsonb_each(v_all) order by key loop
    v_center := (k.v->>'center')::uuid; v_month := (k.v->>'month')::date; v_group := (k.v->>'group')::uuid;
    -- a centre or a group being deleted takes its payroll with it
    continue when not exists (select 1 from public.groups g join public.centers c on c.id = g.center_id where g.id = v_group and c.id = v_center);
    select array_agg(x::date order by x) into v_days from jsonb_array_elements_text(k.v->'days') x;
    v_open := (app.payroll_approved_through(v_center) + interval '1 month')::date;
    for d in select key::uuid as member_id, coalesce(a.value::bigint, 0) - coalesce(b.value::bigint, 0) as amount
               from jsonb_each_text(k.v->'before') b
               full join jsonb_each_text(app.late_pay_of(v_center, v_month, v_group)) a using (key)
              where coalesce(a.value::bigint, 0) <> coalesce(b.value::bigint, 0) order by key loop
      insert into public.pay_adjustments (center_id, member_id, month, amount, reason, created_by, late_month, late_group_id, late_days, late_cause)
      values (v_center, d.member_id, v_open, d.amount,
        -- complete in itself: it stays readable without the columns (exports, the audit log, the rollback)
        left(format('Lesson of %s in %s %s after the payroll of %s was approved',
          case when cardinality(v_days) > 3 then v_days[1] || ' and ' || cardinality(v_days) - 1 || ' more' else array_to_string(v_days, ', ') end,
          (select name from public.groups where id = v_group),
          case k.v->>'cause' when 'marked' then 'marked' when 'undone' then 'taken back' else 'corrected' end,
          to_char(v_month, 'YYYY-MM')), 300),
        app.my_staff_membership(v_center), v_month, v_group, v_days, k.v->>'cause');
    end loop;
  end loop;
  return null;
end $$;
revoke execute on function app.late_pay_month(uuid, timestamptz), app.late_pay_of(uuid, date, uuid),
  app.late_pay_note(text, uuid, date, uuid, timestamptz, text), app.late_pay_lesson(), app.late_pay_mark(), app.late_pay_after()
  from public, anon, authenticated;

create trigger lessons_late_pay before insert or delete or update of status, starts_at, mentor_id, group_id on public.lessons
  for each row execute function app.late_pay_lesson();
create trigger lessons_late_pay_after after insert or update or delete on public.lessons
  for each statement execute function app.late_pay_after();
create trigger attendance_late_pay before insert or delete or update of status, lesson_id, student_id on public.attendance_records
  for each row execute function app.late_pay_mark();
create trigger attendance_late_pay_after after insert or update or delete on public.attendance_records
  for each statement execute function app.late_pay_after();

-- ------------------------------------------------- the page gets the parts
do $p$
declare
  v_def text := pg_get_functiondef('public.payroll_month(uuid, date)'::regprocedure);
  v_at text := $o$'created_at', a.created_at)$o$;
begin
  if (length(v_def) - length(replace(v_def, v_at, ''))) <> length(v_at) then raise exception '0096: payroll_month is not the version this was written for'; end if;
  execute replace(v_def, v_at, $n$'created_at', a.created_at,
             'late_month', a.late_month, 'late_days', a.late_days, 'late_cause', a.late_cause,
             'late_group', (select g.name from public.groups g where g.id = a.late_group_id))$n$);
end $p$;
