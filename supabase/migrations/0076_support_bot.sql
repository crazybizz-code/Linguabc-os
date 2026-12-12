-- Support bot (@JamySupportBot): which person each message in the private
-- support group belongs to, when a person last got the "we got your message"
-- note, and which Telegram updates were handled (Telegram resends until it
-- gets a 2xx). Not centre data: no center_id. Only the server's service role
-- reaches these, through the functions below.

create table public.support_messages (
  group_message_id bigint primary key,
  user_chat_id     bigint not null check (user_chat_id > 0),
  created_at       timestamptz not null default now()
);
create table public.support_contacts (
  user_chat_id bigint primary key check (user_chat_id > 0),
  name         text,
  username     text,
  last_ack_at  timestamptz,
  first_at     timestamptz not null default now(),
  last_at      timestamptz not null default now()
);
create table public.support_updates (
  update_id  bigint primary key,
  created_at timestamptz not null default now()
);
alter table public.support_messages enable row level security;
alter table public.support_contacts enable row level security;
alter table public.support_updates enable row level security;
revoke all on public.support_messages, public.support_contacts, public.support_updates from anon, authenticated;
-- every RLS table carries the two-step rule (0075), even ones no user can read
create policy aal_required on public.support_messages as restrictive for all to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy aal_required on public.support_contacts as restrictive for all to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy aal_required on public.support_updates as restrictive for all to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()));

-- true the first time an update is seen; false for a repeat
create function public.support_claim(p_update_id bigint) returns boolean
language sql security definer set search_path = '' as $$
  with ins as (insert into public.support_updates (update_id) values (p_update_id) on conflict do nothing returning 1)
  select exists (select 1 from ins);
$$;

-- forget an update that failed, so Telegram's retry is handled
create function public.support_release(p_update_id bigint) returns void
language sql security definer set search_path = '' as $$
  delete from public.support_updates where update_id = p_update_id;
$$;

create function public.support_link(p_group_message_id bigint, p_user_chat_id bigint) returns void
language sql security definer set search_path = '' as $$
  insert into public.support_messages (group_message_id, user_chat_id) values (p_group_message_id, p_user_chat_id)
  on conflict (group_message_id) do update set user_chat_id = excluded.user_chat_id;
$$;

create function public.support_owner(p_group_message_id bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select user_chat_id from public.support_messages where group_message_id = p_group_message_id;
$$;

-- records the contact; true when the acknowledgement is due (first message, or 6 hours since the last one)
create function public.support_take_ack(p_user_chat_id bigint, p_name text, p_username text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_due boolean;
begin
  insert into public.support_contacts (user_chat_id, name, username) values (p_user_chat_id, left(p_name, 100), left(p_username, 64))
  on conflict (user_chat_id) do update set name = excluded.name, username = excluded.username, last_at = now();
  update public.support_contacts set last_ack_at = now()
  where user_chat_id = p_user_chat_id and (last_ack_at is null or last_ack_at < now() - interval '6 hours')
  returning true into v_due;
  return coalesce(v_due, false);
end $$;

-- The bot's settings from Vault (support_bot_token, support_chat_id,
-- support_webhook_secret), for the server when they are not set in Vercel.
create function public.support_config() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  execute $q$select jsonb_build_object(
      'token',  max(decrypted_secret) filter (where name = 'support_bot_token'),
      'chat',   max(decrypted_secret) filter (where name = 'support_chat_id'),
      'secret', max(decrypted_secret) filter (where name = 'support_webhook_secret'))
    from vault.decrypted_secrets where name in ('support_bot_token', 'support_chat_id', 'support_webhook_secret')$q$ into v;
  return v;
exception when undefined_table or invalid_schema_name then
  return '{}'::jsonb;
end $$;

create function app.support_prune() returns void
language sql security definer set search_path = '' as $$
  delete from public.support_updates where created_at < now() - interval '7 days';
  delete from public.support_messages where created_at < now() - interval '180 days';
$$;

revoke execute on function public.support_claim(bigint), public.support_release(bigint), public.support_link(bigint, bigint),
  public.support_owner(bigint), public.support_take_ack(bigint, text, text), app.support_prune(), public.support_config() from public, anon, authenticated;
grant execute on function public.support_claim(bigint), public.support_release(bigint), public.support_link(bigint, bigint),
  public.support_owner(bigint), public.support_take_ack(bigint, text, text), public.support_config() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('support-prune', '41 3 * * *', 'select app.support_prune()');
  end if;
end $$;
