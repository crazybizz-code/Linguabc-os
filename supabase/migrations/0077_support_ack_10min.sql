-- Support bot: confirm every message ("we got your message") unless the
-- person already got a confirmation in the last 10 minutes (was 6 hours,
-- which left people writing again later without any confirmation).

create or replace function public.support_take_ack(p_user_chat_id bigint, p_name text, p_username text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_due boolean;
begin
  insert into public.support_contacts (user_chat_id, name, username) values (p_user_chat_id, left(p_name, 100), left(p_username, 64))
  on conflict (user_chat_id) do update set name = excluded.name, username = excluded.username, last_at = now();
  update public.support_contacts set last_ack_at = now()
  where user_chat_id = p_user_chat_id and (last_ack_at is null or last_ack_at < now() - interval '10 minutes')
  returning true into v_due;
  return coalesce(v_due, false);
end $$;
