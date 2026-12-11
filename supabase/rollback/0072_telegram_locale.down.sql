drop function if exists public.tg_set_locale(bigint, text);
drop function if exists public.tg_locale(bigint);
alter table public.telegram_links drop column if exists locale;
