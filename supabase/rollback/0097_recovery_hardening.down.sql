-- Rollback of 0097_recovery_hardening. Restores the schema as 0095 and 0096
-- left it, with ONE difference on purpose: nobody may call
-- start_password_reset any more. In 0095's version the administrator sees the
-- link and could sign in as the student, so password links stay switched off
-- until 0097 is applied again (or 0095 is rolled back too).
-- Checked by supabase/tests/49f_recovery_hardening.sh.
--
-- DATA LOSS: which Telegram each student connected; they connect it again.
-- Who did what stays in the audit log. Open password links end.
drop trigger students_login_kept on public.students;
drop function app.student_login_kept();

create or replace function app.aal_ok() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
end $$;

do $p$
declare
  v_claim text := pg_get_functiondef('public.claim_password_reset(text, text)'::regprocedure);
  v_done  text := pg_get_functiondef('public.finish_password_reset(uuid, boolean)'::regprocedure);
  v_end text := E'\n  perform app.end_sessions(r.user_id);';
  v_say text := 'with a link sent to the student''''s own Telegram. If';
begin
  if (length(v_claim) - length(replace(v_claim, v_end, ''))) <> length(v_end) or (length(v_done) - length(replace(v_done, v_end, ''))) <> length(v_end)
     or (length(v_done) - length(replace(v_done, v_say, ''))) <> length(v_say) then raise exception '0097 rollback: the password functions are not the version 0097 left'; end if;
  execute replace(v_claim, v_end, '');
  execute replace(replace(v_done, v_end, ''), v_say, 'with a link from the centre. If');
end $p$;
drop function app.end_sessions(uuid);
drop function public.cancel_password_reset(uuid);
drop function public.send_password_reset(uuid);
drop function public.finish_recovery_connect(text, bigint, bigint, text);
drop function public.start_recovery_connect(uuid);
drop function app.log_recovery_channel(uuid, text);
drop function public.my_recovery();
drop table public.recovery_channels;

update public.password_resets set cancelled_at = now() where used_at is null and cancelled_at is null;
update public.password_resets set code_hash = 'never sent ' || id where code_hash is null;   -- no code has this hash
alter table public.password_resets alter column code_hash set not null;

drop function public.start_password_reset(uuid, text);
create function public.start_password_reset(p_student uuid, p_checked_by text)
returns table (code text, expires_at timestamptz, phone_end text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_s public.students; v_user uuid; v_block text; v_code text; r public.password_resets;
begin
  select * into v_s from public.students where id = p_student;
  if v_s.id is null or not app.is_admin(v_s.center_id) then perform app.forbid(); end if;
  if p_checked_by is null or p_checked_by not in ('in_person', 'called_number', 'parent') then
    raise exception 'Say how you made sure it is the student.';
  end if;
  select user_id into v_user from public.memberships where id = v_s.membership_id for update;
  v_block := app.password_reset_block(v_user, v_s.center_id);
  if v_block is not null then raise exception '%', v_block; end if;
  -- so that a stolen administrator session can't go through the whole centre
  perform pg_advisory_xact_lock(hashtextextended('password_resets:' || v_s.center_id::text, 0));
  if (select count(*) from public.password_resets where user_id = v_user and issued_at > now() - interval '1 day') >= 5
     or (select count(*) from public.password_resets where center_id = v_s.center_id and issued_at > now() - interval '1 day') >= 50 then
    raise exception 'Too many password links today. Try again tomorrow or contact Jamy support.';
  end if;

  update public.password_resets set cancelled_at = now() where user_id = v_user and used_at is null and cancelled_at is null;
  v_code := upper(encode(extensions.gen_random_bytes(8), 'hex'));
  insert into public.password_resets (center_id, membership_id, user_id, code_hash, checked_by, issued_by, expires_at)
  values (v_s.center_id, v_s.membership_id, v_user, encode(extensions.digest(v_code, 'sha256'), 'hex'), p_checked_by,
          app.my_staff_membership(v_s.center_id), now() + interval '1 hour')
  returning * into r;
  perform app.log_password_reset(r, 'issue');
  return query select v_code, r.expires_at, (select right(phone, 4) from public.profiles where id = v_user);
end $$;
revoke execute on function public.start_password_reset(uuid, text) from public, anon, authenticated, service_role;
