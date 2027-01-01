-- Rollback of 0113_student_logins. Put the older app back FIRST. Restores the
-- schema exactly. Checked by supabase/tests/49v_student_logins.sh.
--
-- It refuses while a student still has a temporary password: without 0113
-- nothing would make them change it. They change it first, or their access is
-- switched off.
-- It also refuses while other logins made by Jamy exist, unless it is told that
-- the centres know:   set jamy.student_logins = 'keep';
-- Those accounts STAY and lose nothing. The older app doesn't know logins: until
-- 0113 is back they sign in with  jamy-7k3q9x@login.linguabc.xyz  and their own
-- password, and nobody can give them a new one. Applied again, 0113 finds them.
do $$
begin
  if exists (select 1 from public.student_logins l join public.memberships m on m.id = l.membership_id where l.must_change and m.status = 'active') then
    raise exception '0113 rollback: some students still have a temporary password';
  end if;
  if exists (select 1 from public.student_logins where user_id is not null) and coalesce(current_setting('jamy.student_logins', true), '') <> 'keep' then
    raise exception '0113 rollback: students have logins made by Jamy. Read the note in this file first';
  end if;
end $$;
update auth.users u set raw_app_meta_data = u.raw_app_meta_data || jsonb_build_object('own_password', not l.must_change)
  from public.student_logins l where l.user_id = u.id;

do $p$
declare
  v_claim text := pg_get_functiondef('public.claim_password_reset(text, text)'::regprocedure);
  v_import text := pg_get_functiondef('public.import_students(uuid, jsonb, text)'::regprocedure);
  v_new text := 'not app.reset_name_ok(r.user_id, p_phone)';
  v_same text := $n$= v_digits
              and lower(regexp_replace(btrim(s.full_name), '\s+', ' ', 'g')) = lower(regexp_replace(v_name, '\s+', ' ', 'g'))
              and (s.date_of_birth is null or nullif(v_row->>'date_of_birth', '') is null or s.date_of_birth = (v_row->>'date_of_birth')::date)) then
        raise exception 'already a student with this name and phone number';$n$;
  v_name text := $n$lower(regexp_replace(btrim(s.full_name), '\s+', ' ', 'g')) = lower(regexp_replace(v_name, '\s+', ' ', 'g'))
              and (s.date_of_birth is null or nullif(v_row->>'date_of_birth', '') is null or s.date_of_birth = (v_row->>'date_of_birth')::date)) then$n$;
  v_start text := $n$v_today := app.local_today();
  perform pg_advisory_xact_lock(hashtextextended('import_students:' || p_center::text, 0));$n$;
begin
  if (length(v_claim) - length(replace(v_claim, v_new, ''))) <> length(v_new) or (length(v_import) - length(replace(v_import, v_same, ''))) <> length(v_same)
     or (length(v_import) - length(replace(v_import, v_name, ''))) <> 2 * length(v_name) or (length(v_import) - length(replace(v_import, v_start, ''))) <> length(v_start) then
    raise exception '0113 rollback: the functions are not the version 0113 left'; end if;
  execute replace(v_claim, v_new, 'app.normalize_phone(p_phone) is distinct from (select phone from public.profiles where id = r.user_id)');
  -- v_same first: it holds the text of v_name too
  v_import := replace(v_import, v_same, $o$= v_digits) then
        raise exception 'already a student with this phone number';$o$);
  v_import := replace(v_import, v_name, 'lower(s.full_name) = lower(v_name)) then');
  execute replace(v_import, v_start, 'v_today := app.local_today();');
end $p$;

create or replace function app.password_reset_block(p_user uuid, p_center uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_user is null
      or not exists (select 1 from public.memberships where user_id = p_user and center_id = p_center and role = 'student' and status = 'active')
      then 'This student has no working login yet. Send an invitation instead.'
    when exists (select 1 from public.memberships where user_id = p_user and (role <> 'student' or center_id <> p_center))
      or exists (select 1 from public.platform_admins where user_id = p_user)
      then 'This login is used for more than being a student here, so the centre can''t reset it. Contact Jamy support.'
    when exists (select 1 from auth.users where id = p_user and coalesce(email, '') not like '%@phone.linguabc.xyz')
      then 'This student signed up with an email. They can use "Forgot?" on the login page.'
    when not exists (select 1 from public.profiles where id = p_user and phone is not null)
      then 'This login has no phone number. Contact Jamy support.'
  end;
$$;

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

drop function public.finish_login_replacement(uuid, uuid);
drop function public.start_login_replacement(uuid, text, boolean);
drop function public.confirm_student_logins(uuid, uuid, uuid[]);
drop function public.finish_student_login(uuid, uuid, uuid);
drop function public.student_login_account(uuid);
drop function public.prepare_student_logins(uuid, uuid[], uuid);
drop function public.finish_first_password(uuid, uuid, boolean, uuid);
drop function public.start_first_password(uuid);
drop function public.my_login_state();
drop function app.reset_name_ok(uuid, text);
drop function app.log_student_login(public.student_logins, text, jsonb);
drop function app.new_login();
drop function app.clean_login(text);
drop function app.login_email(text);
drop table public.student_logins;
drop function app.session_ok();
