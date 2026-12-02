-- 0041: voiding an invoice records why, who and when.
--
-- The new two-argument void_invoice is what the Payments page calls: it
-- needs a reason, keeps who voided the invoice and when, and adds a line to
-- the student's activity timeline. The one-argument version from 0003 now
-- refuses, so the database enforces the reason, not only the page. As before, only an owner or admin can
-- void, and only once every payment on the invoice has been refunded.

alter table public.invoices
  add column void_reason text,
  add column voided_at   timestamptz,
  add column voided_by   uuid,
  add foreign key (voided_by, center_id) references public.memberships(id, center_id);

create function public.void_invoice(p_invoice uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_inv public.invoices; v_net bigint; v_by uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.id is null or not app.is_admin(v_inv.center_id) then perform app.forbid(); end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'voiding an invoice needs a reason'; end if;
  if v_inv.status = 'void' then raise exception 'invoice is already void'; end if;
  select coalesce(sum(case when kind = 'payment' then amount else -amount end), 0)
    into v_net from public.payments where invoice_id = p_invoice;
  if v_net <> 0 then raise exception 'refund the payments before voiding'; end if;

  v_by := app.my_staff_membership(v_inv.center_id);
  update public.invoices
     set status = 'void', void_reason = trim(p_reason), voided_at = now(), voided_by = v_by
   where id = p_invoice;
  perform app.add_activity(v_inv.center_id, v_inv.student_id, 'payment', 'Invoice voided',
                           to_char(v_inv.period, 'YYYY-MM') || ' · ' || v_inv.amount || ' UZS · ' || trim(p_reason),
                           v_by, p_invoice);
end $$;

revoke execute on function public.void_invoice(uuid, text) from public, anon;
grant execute on function public.void_invoice(uuid, text) to authenticated;

-- The one-argument void from 0003 would skip the reason, who and when.
create or replace function public.void_invoice(p_invoice uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'voiding an invoice needs a reason';
end $$;
