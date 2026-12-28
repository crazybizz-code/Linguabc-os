-- Rollback of 0095_crm_integrity. Restores the schema exactly as it was
-- before (checked by supabase/tests/49d_crm_integrity.sh). The app may stay:
-- "Reset password" then says it is not available, and links already given
-- out stop working. Payments and attendance are only checked by the pages
-- again, as before 0095.
--
-- DATA LOSS: the list of password links. Who gave and used them stays in the
-- audit log. No payment, payslip or attendance record is touched.
drop function public.finish_password_reset(uuid, boolean);
drop function public.claim_password_reset(text, text);
drop function public.start_password_reset(uuid, text);
drop function app.log_password_reset(public.password_resets, text);
drop function app.password_reset_block(uuid, uuid);
drop table public.password_resets;

drop trigger attendance_check_day on public.attendance_records;
drop function app.check_attendance_day();
drop function app.in_group_on(uuid, uuid, date);
do $p$
declare
  v_def text := pg_get_functiondef('public.mark_attendance(uuid, jsonb)'::regprocedure);
  v_at text := $o$    v_student := (v_r ->> 'student_id')::uuid;
$o$;
begin
  if (length(v_def) - length(replace(v_def, v_at, ''))) <> length(v_at) then raise exception '0095 rollback: mark_attendance is not the version 0095 left'; end if;
  execute replace(v_def, v_at, v_at || $o$    if not exists (select 1 from public.enrollments
                   where student_id = v_student and group_id = v_l.group_id
                     and start_date <= v_l.starts_at::date) then
      raise exception 'student % is not in this group', v_student;
    end if;
$o$);
end $p$;

drop trigger payments_check_date on public.payments;
drop function app.check_payment_date();
