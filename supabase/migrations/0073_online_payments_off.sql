-- Online payments are not part of Jamy (owner's decision, 11 Dec 2026):
-- centres record cash and card payments by hand, and "Online payments"
-- shows "coming soon". The Payme functions from 0066 stay defined but
-- nobody may call them, so no centre can switch Payme on or start a
-- payment, even with a hand-made API call. The tables stay (empty) and
-- payments recorded by hand with method 'payme' are unaffected.

update public.payme_accounts set enabled = false where enabled;

revoke execute on function
  public.payme_rpc(uuid, text, jsonb), public.payme_route_config(uuid), public.payme_change_key(uuid, text),
  public.payme_settings(uuid), public.set_payme_settings(uuid, text, text, boolean, text, text, smallint),
  public.set_payme_enabled(uuid, boolean), public.payme_invoice_link(uuid), public.payme_enabled(uuid)
  from public, anon, authenticated, service_role;
