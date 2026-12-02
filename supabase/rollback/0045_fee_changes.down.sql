-- Undo 0045. Run in one transaction, as the database owner.
-- Keeps every fee already changed on enrolments and invoices; loses the
-- history of who changed what and why. Export it first if needed:
--   select * from public.enrollment_fee_changes;
begin;
drop function public.change_enrollment_fee(uuid, bigint, numeric, public.fee_change_reason, text, boolean);
drop table public.enrollment_fee_changes;
drop function app.fee_changes_never_edited();
drop type public.fee_change_reason;
grant update on public.enrollments to authenticated;
commit;
