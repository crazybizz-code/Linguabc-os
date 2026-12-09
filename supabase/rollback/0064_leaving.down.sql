-- Undo 0064. Enrolments already ended stay 'dropped' with their end date;
-- the reason, note and who ended them are lost. Voided invoices stay void.
begin;
drop function public.retention_report(uuid, date, date);
drop function public.end_enrollment(uuid, date, text, text);
alter table public.enrollments
  drop constraint enrollments_left_ended_check,
  drop constraint enrollments_ended_by_fkey,
  drop column ended_at, drop column ended_by, drop column left_note, drop column left_reason;
commit;
