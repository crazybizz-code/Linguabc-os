-- Undo 0041. Run in one transaction, as the database owner.
-- Loses: the reason, time and person recorded for voided invoices (the
-- invoices stay void). Export them first if needed:
--   select id, void_reason, voided_at, voided_by from public.invoices where void_reason is not null;
begin;
drop function public.void_invoice(uuid, text);
alter table public.invoices drop column void_reason, drop column voided_at, drop column voided_by;
commit;
