-- =====================================================================
-- 0097: a password link that the centre can start but never use
--
-- 0095 showed the link to the administrator who asked for it. With the
-- student's phone number, which every centre has on file, that was enough
-- to choose the password and sign in as the student.
--
--  1. The student connects their own Telegram while signed in, with their
--     password. Nobody else can: contacts and Telegram links of parents are
--     made by the centre, so they prove nothing about who asks.
--  2. The administrator only starts a reset. The code is made afterwards, for
--     the app's server alone, which sends it to that Telegram. No function an
--     administrator may call returns it. No Telegram connected: no reset.
--  3. A session that has ended is over at once. Access tokens stay valid for
--     up to an hour by themselves; the database now looks whether the session
--     behind the token still exists, in the one place every table and
--     function already asks (app.aal_ok, 0075). A reset ends all of them.
--  4. An administrator can't take a student's login off the student's record
--     and invite somebody else (themselves) in its place.
--
-- DEPLOY TOGETHER WITH THE APP: the older app can't show or send a link any
-- more. Until the new one is out, resets do not work.
-- Rollback: supabase/rollback/0097_recovery_hardening.down.sql
-- =====================================================================

-- ------------------------------------------------ 1. the student's own channel
create table public.recovery_channels (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  telegram_user_id bigint check (telegram_user_id > 0),   -- a private chat has the person's own id
  username         text,
  connected_at     timestamptz,
  link_hash        text unique,                            -- a link waiting to be opened in Telegram
  link_expires_at  timestamptz,
  check ((telegram_user_id is null) = (connected_at is null)),
  check ((link_hash is null) = (link_expires_at is null))
);
-- nobody reads or writes it but the functions below; the centre never sees it
alter table public.recovery_channels enable row level security;
create policy aal_required on public.recovery_channels as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
revoke all on public.recovery_channels from anon, authenticated, service_role;

-- What the student's profile page shows them about themselves.
create function public.my_recovery() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('connected', c.connected_at is not null, 'username', c.username, 'connected_at', c.connected_at)
    from public.memberships m left join public.recovery_channels c on c.user_id = m.user_id
   where m.user_id = app.current_uid() and m.role = 'student' and m.status = 'active'
     and app.password_reset_block(m.user_id, m.center_id) is null
   limit 1;
$$;
revoke execute on function public.my_recovery() from public, anon;
grant execute on function public.my_recovery() to authenticated;

create function app.log_recovery_channel(p_user uuid, p_action text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  select m.center_id, p_user, 'recovery_channels', m.id, p_action, jsonb_build_object('membership_id', m.id)
    from public.memberships m where m.user_id = p_user and m.role = 'student' and m.status = 'active';
$$;
revoke execute on function app.log_recovery_channel(uuid, text) from public, anon, authenticated;

-- The app's server, after it checked the student's password: a session alone
-- (a phone left unlocked) is not enough to choose where codes go.
create function public.start_recovery_connect(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text := 'recovery-' || encode(extensions.gen_random_bytes(16), 'hex');
begin
  if not app.is_service() then perform app.forbid(); end if;
  if not exists (select 1 from public.memberships m where m.user_id = p_user and m.role = 'student' and m.status = 'active'
                   and app.password_reset_block(m.user_id, m.center_id) is null) then perform app.forbid(); end if;
  insert into public.recovery_channels as c (user_id, link_hash, link_expires_at)
  values (p_user, encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '10 minutes')
  on conflict (user_id) do update set link_hash = excluded.link_hash, link_expires_at = excluded.link_expires_at;
  perform app.log_recovery_channel(p_user, 'connect_start');
  return v_token;
end $$;

-- The bot, for whoever opened the link in a private chat. Once, for ten
-- minutes. An open password link made for the Telegram before is cancelled.
create function public.finish_recovery_connect(p_token text, p_tg_user bigint, p_chat bigint, p_username text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c public.recovery_channels;
begin
  if not app.is_service() then perform app.forbid(); end if;
  if p_tg_user is null or p_tg_user <= 0 or p_chat is distinct from p_tg_user then return false; end if;
  select * into c from public.recovery_channels where link_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') for update;
  if c.user_id is null or c.link_expires_at <= now()
     or not exists (select 1 from public.memberships m where m.user_id = c.user_id and m.role = 'student' and m.status = 'active'
                      and app.password_reset_block(m.user_id, m.center_id) is null) then
    return false;
  end if;
  update public.recovery_channels set telegram_user_id = p_tg_user, username = left(p_username, 64), connected_at = now(),
         link_hash = null, link_expires_at = null where user_id = c.user_id;
  update public.password_resets set cancelled_at = now() where user_id = c.user_id and used_at is null and cancelled_at is null;
  perform app.log_recovery_channel(c.user_id, 'connect');
  perform app.notify(m.center_id,
      array(select m.id union select g.membership_id from public.guardians g join public.students s on s.id = g.student_id
             where s.membership_id = m.id and g.membership_id is not null),
      'recovery_connected', 'Telegram connected for password recovery',
      'Codes for a new Jamy password now go to the Telegram the student connected. If the student did not do this, tell the centre.', '{}'::jsonb)
    from public.memberships m where m.user_id = c.user_id and m.role = 'student' and m.status = 'active';
  return true;
end $$;

-- ------------------------------------------------ 2. the reset itself
-- Links made under 0095 are in administrators' hands: they end here.
update public.password_resets set cancelled_at = now() where used_at is null and cancelled_at is null;
alter table public.password_resets alter column code_hash drop not null;   -- empty until the server has made the code to send

-- Same people, same limits as in 0095; it only no longer returns the code.
drop function public.start_password_reset(uuid, text);
create function public.start_password_reset(p_student uuid, p_checked_by text)
returns table (reset_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_s public.students; v_user uuid; v_block text; r public.password_resets;
begin
  select * into v_s from public.students where id = p_student;
  if v_s.id is null or not app.is_admin(v_s.center_id) then perform app.forbid(); end if;
  if p_checked_by is null or p_checked_by not in ('in_person', 'called_number', 'parent') then
    raise exception 'Say how you made sure it is the student.';
  end if;
  select user_id into v_user from public.memberships where id = v_s.membership_id for update;
  v_block := app.password_reset_block(v_user, v_s.center_id);
  if v_block is not null then raise exception '%', v_block; end if;
  -- no way round this one: without it only the centre's word would say who asks
  if not exists (select 1 from public.recovery_channels where user_id = v_user and connected_at is not null) then
    raise exception 'This student has not connected Telegram for password recovery, so nobody can reset the password from here.';
  end if;
  -- so that a stolen administrator session can't go through the whole centre
  perform pg_advisory_xact_lock(hashtextextended('password_resets:' || v_s.center_id::text, 0));
  if (select count(*) from public.password_resets where user_id = v_user and issued_at > now() - interval '1 day') >= 5
     or (select count(*) from public.password_resets where center_id = v_s.center_id and issued_at > now() - interval '1 day') >= 50 then
    raise exception 'Too many password links today. Try again tomorrow or contact Jamy support.';
  end if;

  update public.password_resets set cancelled_at = now() where user_id = v_user and used_at is null and cancelled_at is null;
  insert into public.password_resets (center_id, membership_id, user_id, checked_by, issued_by, expires_at)
  values (v_s.center_id, v_s.membership_id, v_user, p_checked_by, app.my_staff_membership(v_s.center_id), now() + interval '15 minutes')
  returning * into r;
  perform app.log_password_reset(r, 'issue');
  return query select r.id, r.expires_at;
end $$;
revoke execute on function public.start_password_reset(uuid, text) from public, anon;
grant execute on function public.start_password_reset(uuid, text) to authenticated;

-- The app's server only: makes the code, once, and says which Telegram gets it.
create function public.send_password_reset(p_reset uuid) returns table (code text, chat_id bigint)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare r public.password_resets; v_chat bigint; v_code text;
begin
  if not app.is_service() then perform app.forbid(); end if;
  select * into r from public.password_resets where id = p_reset for update;
  select telegram_user_id into v_chat from public.recovery_channels where user_id = r.user_id;
  if r.id is null or r.code_hash is not null or r.cancelled_at is not null or r.expires_at <= now() or v_chat is null
     or app.password_reset_block(r.user_id, r.center_id) is not null then return; end if;
  v_code := upper(encode(extensions.gen_random_bytes(16), 'hex'));
  update public.password_resets set code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex') where id = r.id;
  perform app.log_password_reset(r, 'send');
  return query select v_code, v_chat;
end $$;

-- Telegram did not take the message: the link is dead, not shown to anybody.
create function public.cancel_password_reset(p_reset uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.password_resets;
begin
  if not app.is_service() then perform app.forbid(); end if;
  update public.password_resets set cancelled_at = now() where id = p_reset and used_at is null and claimed_at is null and cancelled_at is null returning * into r;
  if r.id is not null then perform app.log_password_reset(r, 'not_delivered'); end if;
end $$;

-- Ends every session of a login. Refresh tokens go with them, and access
-- tokens already given out stop at the next question to the database (3).
create function app.end_sessions(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_user;
$$;
revoke execute on function app.end_sessions(uuid) from public, anon, authenticated;

-- 0095's two functions, with the sessions ended: at the claim, so that nothing
-- goes on if the app stops half way, and again once the password is set, for
-- anybody who signed in with the old one in between.
do $p$
declare
  v_claim text := pg_get_functiondef('public.claim_password_reset(text, text)'::regprocedure);
  v_done  text := pg_get_functiondef('public.finish_password_reset(uuid, boolean)'::regprocedure);
  v_at1 text := $o$  perform app.log_password_reset(r, 'claim');$o$;
  v_at2 text := $o$  perform app.log_password_reset(r, 'use');$o$;
  v_say text := $o$with a link from the centre. If$o$;
begin
  if (length(v_claim) - length(replace(v_claim, v_at1, ''))) <> length(v_at1) or (length(v_done) - length(replace(v_done, v_at2, ''))) <> length(v_at2)
     or (length(v_done) - length(replace(v_done, v_say, ''))) <> length(v_say) then raise exception '0097: the password functions are not the version this was written for'; end if;
  execute replace(v_claim, v_at1, v_at1 || E'\n  perform app.end_sessions(r.user_id);');
  execute replace(replace(v_done, v_at2, v_at2 || E'\n  perform app.end_sessions(r.user_id);'), v_say, 'with a link sent to the student''''s own Telegram. If');
end $p$;

revoke execute on function public.start_recovery_connect(uuid), public.finish_recovery_connect(text, bigint, bigint, text),
  public.send_password_reset(uuid), public.cancel_password_reset(uuid) from public, anon, authenticated;
grant execute on function public.start_recovery_connect(uuid), public.finish_recovery_connect(text, bigint, bigint, text),
  public.send_password_reset(uuid), public.cancel_password_reset(uuid) to service_role;

-- ------------------------------------------------ 3. an ended session is over
-- app.aal_ok stands before every table with row level security (aal_required)
-- and every function (app.current_uid). Supabase Auth names the session in
-- every access token; signing out and changing a password delete it.
create or replace function app.aal_ok() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if c ->> 'session_id' is not null
     and not exists (select 1 from auth.sessions s where s.id = app.session_key() and s.user_id = auth.uid()) then
    return false;
  end if;
  return coalesce(c ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
end $$;

-- ------------------------------------------------ 4. a login stays with its student
create function app.student_login_kept() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app.current_uid() is not null and exists (select 1 from public.memberships where id = old.membership_id and user_id is not null) then
    raise exception 'This student already has a login. It can''t be replaced by another one.';
  end if;
  return new;
end $$;
revoke execute on function app.student_login_kept() from public, anon, authenticated;
create trigger students_login_kept before update of membership_id on public.students
  for each row when (old.membership_id is not null and new.membership_id is distinct from old.membership_id)
  execute function app.student_login_kept();
