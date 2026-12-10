-- Undo 0066. Payments and refunds already written through Payme stay on the
-- ledger (method 'payme'); the Payme transaction log and the centres' Payme
-- settings (with their encrypted keys) are dropped.
begin;
drop function public.payme_enabled(uuid);
drop function public.payme_invoice_link(uuid);
drop function public.set_payme_enabled(uuid, boolean);
drop function public.set_payme_settings(uuid, text, text, boolean, text, text, smallint);
drop function public.payme_settings(uuid);
drop function public.payme_change_key(uuid, text);
drop function public.payme_route_config(uuid);
drop function public.payme_rpc(uuid, text, jsonb);
drop function app.payme_check_account(uuid, jsonb, numeric);
drop function app.payme_expire(uuid);
drop function app.payme_err(int, text, text, text, text);
drop function app.payme_ms(timestamptz);
drop table public.payme_transactions;
drop table public.payme_accounts;
commit;
