-- Rollback of 0096_late_pay. Restores the schema exactly as it was before
-- (checked by supabase/tests/49e_late_pay.sh). The app may stay.
--
-- No adjustment is lost or changed in amount: those made for late lessons
-- become ordinary ones, and their reason still names the lesson, the group
-- and the month. Lessons marked late from now on pay nobody again.
--
-- DATA LOSS: which teacher led each group in the approved months. Applying
-- 0096 again works it out from the payslips.
do $p$
declare
  v_def text := pg_get_functiondef('public.payroll_month(uuid, date)'::regprocedure);
  v_new text := $n$'created_at', a.created_at,
             'late_month', a.late_month, 'late_days', a.late_days, 'late_cause', a.late_cause,
             'late_group', (select g.name from public.groups g where g.id = a.late_group_id))$n$;
begin
  if (length(v_def) - length(replace(v_def, v_new, ''))) <> length(v_new) then raise exception '0096 rollback: payroll_month is not the version 0096 left'; end if;
  execute replace(v_def, v_new, $o$'created_at', a.created_at)$o$);
end $p$;

drop trigger attendance_late_pay_after on public.attendance_records;
drop trigger attendance_late_pay on public.attendance_records;
drop trigger lessons_late_pay_after on public.lessons;
drop trigger lessons_late_pay on public.lessons;
drop function app.late_pay_after();
drop function app.late_pay_mark();
drop function app.late_pay_lesson();
drop function app.late_pay_note(text, uuid, date, uuid, timestamptz, text);
drop function app.late_pay_of(uuid, date, uuid);
drop function app.late_pay_month(uuid, timestamptz);

drop trigger pay_adjustments_late_kept on public.pay_adjustments;
drop function app.pay_adjustments_late_kept();
-- those the server made have nobody's name on them; the column needs one:
-- the owner who approved the month the work belongs to
alter table public.pay_adjustments disable trigger pay_adjustments_guard;
update public.pay_adjustments a set created_by = pm.approved_by from public.payroll_months pm
 where a.created_by is null and pm.center_id = a.center_id and pm.month = a.late_month;
-- the foreign key's check is due now, not at the end: the table changes next
set constraints all immediate;
alter table public.pay_adjustments enable trigger pay_adjustments_guard;
alter table public.pay_adjustments
  drop constraint pay_adjustments_late_whole,
  drop column late_month, drop column late_group_id, drop column late_days, drop column late_cause,
  alter column created_by set not null;

do $p$
declare
  v_def text := pg_get_functiondef('app.payroll_compute(uuid, date)'::regprocedure);
  v_new text := $n$
grp as (     -- the centre's groups; in an approved month with the teacher of then (0096)
  select g.id, g.name, coalesce(f.mentor_id, g.mentor_id) as mentor_id
  from public.groups g left join public.payroll_groups f on f.group_id = g.id and f.month = p_month
  where g.center_id = p_center
),
staff as (
$n$;
begin
  if (length(v_def) - length(replace(v_def, v_new, ''))) <> length(v_new) then raise exception '0096 rollback: payroll_compute is not the version 0096 left'; end if;
  execute replace(replace(v_def, v_new, E'\nstaff as (\n'), 'grp g ', 'public.groups g ');
end $p$;
drop trigger payroll_months_freeze_groups on public.payroll_months;
drop function app.payroll_freeze_groups();
drop table public.payroll_groups;
