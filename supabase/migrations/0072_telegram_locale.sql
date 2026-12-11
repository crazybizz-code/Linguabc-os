-- Parents choose the bot's language: Uzbek (default) or Russian. Stored on
-- the Telegram link; the bot reads it for menus and replies, and the
-- dispatcher for queued notices. Set from the Telegram app's language when
-- a parent links, and changed with the 🌐 button. Service role only, like
-- every other tg_* function: the webhook has already checked Telegram's
-- secret, so p_tg_user is the real sender.

alter table public.telegram_links
  add column locale text not null default 'uz' check (locale in ('uz', 'ru'));

-- The language of a Telegram user's live links (null when none is live).
-- Private chats only, so the chat id equals the user id; either is accepted.
create function public.tg_locale(p_tg_user bigint)
returns text language sql stable security definer set search_path = '' as $$
  select l.locale from public.telegram_links l
  where (l.telegram_user_id = p_tg_user or l.chat_id = p_tg_user) and l.revoked_at is null
  order by l.linked_at desc limit 1;
$$;

-- Sets the language on all of this user's live links (one per family account).
create function public.tg_set_locale(p_tg_user bigint, p_locale text)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if p_locale is null or p_locale not in ('uz', 'ru') then raise exception 'locale must be uz or ru'; end if;
  update public.telegram_links set locale = p_locale
  where telegram_user_id = p_tg_user and revoked_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.tg_locale(bigint), public.tg_set_locale(bigint, text) from public, anon, authenticated;
grant execute on function public.tg_locale(bigint), public.tg_set_locale(bigint, text) to service_role;
