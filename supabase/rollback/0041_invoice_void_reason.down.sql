-- Undo 0041. Run in one transaction, as the database owner.
-- Loses: the reason, time and person recorded for voided invoices (the
-- invoices stay void). Export them first if needed:
--   select id, void_reason, voided_at, voided_by from public.invoices where void_reason is not null;
begin;
drop function public.void_invoice(uuid, text);
-- one-argument void as in 0003
create or replace function public.void_invoice(p_invoice uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_inv public.invoices; v_net bigint;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.id is null or not app.is_admin(v_inv.center_id) then perform app.forbid(); end if;
  select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
    into v_net from public.payments where invoice_id = p_invoice;
  if v_net <> 0 then raise exception 'refund the payments before voiding'; end if;
  update public.invoices set status = 'void' where id = p_invoice;
end $$;
alter table public.invoices drop column void_reason, drop column voided_at, drop column voided_by;
commit;
