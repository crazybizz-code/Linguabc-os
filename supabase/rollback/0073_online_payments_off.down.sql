-- Restores the grants of 0066 (accounts stay disabled until an owner switches them on).
grant execute on function public.payme_rpc(uuid, text, jsonb), public.payme_route_config(uuid), public.payme_change_key(uuid, text)
  to service_role;
grant execute on function public.payme_settings(uuid), public.set_payme_settings(uuid, text, text, boolean, text, text, smallint),
  public.set_payme_enabled(uuid, boolean), public.payme_invoice_link(uuid), public.payme_enabled(uuid) to authenticated;
