-- =====================================================================
-- 0113: logins that Jamy makes for students
--
-- A centre gives a student a login (jamy-7k3q9x) and a temporary password,
-- without an email, a phone number or an invitation link.
--
--  1. Who has such a login, and whether its password is still the temporary
--     one. The password itself never comes to the database's functions: the
--     app's server makes it, gives it to Supabase Auth, which keeps a hash,
--     and shows it once.
--  2. While the password is temporary, the account sees and does NOTHING: the
--     rule stands in app.aal_ok (0075, 0097), before every table and function.
--     A page that forgets to ask changes nothing.
--  3. Making logins: owner and administrators, for their own centre only. An
--     interrupted run can be repeated: nobody gets two accounts.
--  4. Another temporary password later: only the owner, only without a working
--     Telegram; every session ends, the family is told, the audit log keeps it.
--  5. Telegram recovery (0095, 0097) takes these logins too.
--  6. The spreadsheet import takes brothers and sisters with one phone number.
--
-- Accounts that exist today have no row here and work as before.
-- Needs the app of the same branch; the older app works with it, without logins.
-- Rollback: supabase/rollback/0113_student_logins.down.sql
-- =====================================================================

-- ------------------------------------------------ 1. the logins
create table public.student_logins (
  id              uuid primary key default gen_random_uuid(),
  center_id       uuid not null references public.centers (id) on delete cascade,
  student_id      uuid not null unique,
  membership_id   uuid,                                   -- these two: empty until the account is ready
  user_id         uuid unique references auth.users (id) on delete cascade,
  login           text not null unique check (login ~ '^jamy-[2-9a-hjkmnp-z]{6}$'),
  must_change     boolean not null default true,          -- the password is still the temporary one
  temp_expires_at timestamptz,
  changed_at      timestamptz,                            -- when the student last chose their own
  issued_by       uuid,
  issued_at       timestamptz not null default now(),
  request_key     uuid,                                   -- who is setting a password right now: a run, a replacement, the student
  request_at      timestamptz,
  delivered_at    timestamptz,                            -- the centre's screen has shown the password
  created_at      timestamptz not null default now(),
  foreign key (student_id, center_id) references public.students (id, center_id) on delete cascade,
  foreign key (membership_id, center_id) references public.memberships (id, center_id) on delete cascade,
  foreign key (issued_by, center_id) references public.memberships (id, center_id) on delete set null (issued_by),
  check ((user_id is null) = (membership_id is null)),
  check (user_id is null or not must_change or temp_expires_at is not null)
);
create index student_logins_center_idx on public.student_logins (center_id, issued_at desc);
create index student_logins_student_fkx on public.student_logins (student_id, center_id);
create index student_logins_membership_fkx on public.student_logins (membership_id, center_id);
create index student_logins_issuer_fkx on public.student_logins (issued_by, center_id);
alter table public.student_logins enable row level security;
create policy aal_required on public.student_logins as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
-- owner and administrators see the logins of their centre; only the functions below write
create policy student_logins_admin_read on public.student_logins for select to authenticated using (app.is_admin(center_id));
revoke all on public.student_logins from public, anon, authenticated, service_role;
grant select on public.student_logins to authenticated;

-- Supabase Auth wants an address; this one is never mailed and nobody can receive it.
create function app.login_email(p_login text) returns text
language sql immutable set search_path = '' as $$ select p_login || '@login.linguabc.xyz' $$;
-- "Jamy 7K3Q9X" and "jamy-7k3q9x" are the same login
create function app.clean_login(p text) returns text
language sql immutable set search_path = '' as $$ select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') $$;

-- Random, from the database's cryptographic source; 31 signs without 0 o 1 l i.
create function app.new_login() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_signs constant text := '23456789abcdefghjkmnpqrstuvwxyz'; v_login text; v_byte int;
begin
  for attempt in 1..20 loop
    v_login := 'jamy-';
    while length(v_login) < 11 loop
      v_byte := get_byte(extensions.gen_random_bytes(1), 0);
      if v_byte < 248 then v_login := v_login || substr(v_signs, v_byte % 31 + 1, 1); end if;   -- 248 = 8 x 31: every sign as likely
    end loop;
    if not exists (select 1 from public.student_logins where login = v_login)
       and not exists (select 1 from auth.users where email = app.login_email(v_login)) then return v_login; end if;
  end loop;
  raise exception 'No free login was found. Try again.';
end $$;

create function app.log_student_login(l public.student_logins, p_action text, p_more jsonb default '{}') returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (l.center_id, coalesce(app.current_uid(), case when p_action = 'password_chosen' then l.user_id else (select user_id from public.memberships where id = l.issued_by) end),
          'student_logins', l.id, p_action,
          jsonb_build_object('student_id', l.student_id, 'login', l.login, 'issued_by', l.issued_by) || coalesce(p_more, '{}'));
$$;

-- ------------------------------------------------ 2. nothing before the password is changed
-- app.aal_ok as 0097 left it, under another name: the session is alive and the second step was done.
create function app.session_ok() returns boolean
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

create or replace function app.aal_ok() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return app.session_ok() and not exists (select 1 from public.student_logins l where l.user_id = auth.uid() and l.must_change);
end $$;

-- The one thing such an account may ask. Null: an ordinary account, or the session has ended.
create function public.my_login_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('login', l.login, 'must_change', l.must_change, 'expired', l.must_change and l.temp_expires_at <= now())
    from public.student_logins l where l.user_id = auth.uid() and app.session_ok();
$$;

-- The student chooses a password: the app's server claims the right to set it,
-- gives it to Supabase Auth, and says that it is done. One at a time: a
-- replacement by the owner takes the claim away, and the server then makes the
-- password it has just set useless.
create function public.start_first_password(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_key uuid := gen_random_uuid();
begin
  if not app.is_service() then perform app.forbid(); end if;
  update public.student_logins set request_key = v_key, request_at = now(), delivered_at = coalesce(delivered_at, now())
   where user_id = p_user and must_change and temp_expires_at > now()
     and (request_key is null or request_at < now() - interval '1 minute' or delivered_at is null and request_at < now() - interval '5 seconds');
  return case when found then v_key end;
end $$;

-- p_done false: Supabase Auth refused the password; the student may try at once again.
-- p_keep: the session in which it was changed stays, every other one ends.
create function public.finish_first_password(p_user uuid, p_key uuid, p_done boolean, p_keep uuid default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare l public.student_logins;
begin
  if not app.is_service() then perform app.forbid(); end if;
  update public.student_logins set must_change = not p_done, changed_at = case when p_done then now() else changed_at end,
         temp_expires_at = case when p_done then null else temp_expires_at end, request_key = null, request_at = null
   where user_id = p_user and must_change and request_key = p_key and p_done is not null returning * into l;
  if l.id is null then return false; end if;
  if p_done then
    delete from auth.sessions where user_id = p_user and id is distinct from p_keep;   -- the temporary password may have been used elsewhere too
    perform app.log_student_login(l, 'password_chosen');
  end if;
  return true;
end $$;

-- ------------------------------------------------ 3. making logins
-- Reserves a login for each student. The server then makes the account and
-- calls finish_student_login. `problem`: why this student gets none.
-- The same p_request may be sent again after a lost answer.
create function public.prepare_student_logins(p_center uuid, p_students uuid[], p_request uuid)
returns table (student_id uuid, login_id uuid, login text, problem text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_id uuid; s public.students; m public.memberships; l public.student_logins; v_me uuid;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if p_request is null or coalesce(cardinality(p_students), 0) not between 1 and 25 then raise exception 'Make logins for 1 to 25 students at a time.'; end if;
  v_me := app.my_staff_membership(p_center);
  -- one run of a centre at a time; and a stolen administrator session cannot go on without end
  perform pg_advisory_xact_lock(hashtextextended('student_logins:' || p_center::text, 0));
  if (select count(*) from public.student_logins x where x.center_id = p_center and x.issued_at > now() - interval '1 day') + cardinality(p_students) > 500 then
    raise exception 'Too many logins today. Try again tomorrow or contact Jamy support.';
  end if;
  for v_id in select distinct x from unnest(p_students) x order by x loop
    select * into s from public.students where id = v_id and center_id = p_center for update;
    if s.id is null then perform app.forbid(); end if;   -- another centre's student: the whole call ends, and says nothing about them
    m := null; l := null;
    select * into m from public.memberships where id = s.membership_id for update;
    select * into l from public.student_logins x where x.student_id = s.id for update;
    student_id := s.id; login_id := null; login := null; problem := null;
    if l.id is not null and l.request_key is distinct from p_request and l.request_at > now() - interval '1 minute' then
      problem := 'busy';                                 -- another window is making this one
    elsif m.user_id is not null and not (l.user_id is not null and l.must_change and l.delivered_at is null and l.issued_by = v_me
        and l.issued_at > now() - interval '30 minutes' and not exists (select 1 from auth.users u where u.id = l.user_id and u.last_sign_in_at is not null)) then
      problem := 'has_login';
    elsif m.id is not null and m.user_id is null and m.status <> 'invited' then
      problem := 'has_login';
    else
      if l.id is null then
        insert into public.student_logins (center_id, student_id, login, issued_by, request_key, request_at) values (p_center, s.id, app.new_login(), v_me, p_request, now()) returning * into l;
      else   -- started and not finished, or finished and the password was never shown
        update public.student_logins x set issued_by = v_me, issued_at = now(), request_key = p_request, request_at = now() where x.id = l.id returning * into l;
      end if;
      login_id := l.id; login := l.login;
    end if;
    return next;
  end loop;
end $$;

-- The account of an interrupted run, if Supabase Auth has it already. The mark
-- in app_metadata can only be written by our server.
create function public.student_login_account(p_login uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_service() then perform app.forbid(); end if;
  return (select u.id from auth.users u join public.student_logins l on u.email = app.login_email(l.login)
           where l.id = p_login and u.raw_app_meta_data ->> 'student_login' = l.id::text);
end $$;

-- The account exists and has its temporary password: now it becomes the student's.
create function public.finish_student_login(p_login uuid, p_user uuid, p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.student_logins; s public.students; m public.memberships; v_again boolean;
begin
  if not app.is_service() then perform app.forbid(); end if;
  select * into s from public.students where id = (select student_id from public.student_logins where id = p_login) for update;
  select * into l from public.student_logins where id = p_login for update;
  if l.id is null or p_request is null or l.request_key is distinct from p_request or l.delivered_at is not null or l.request_at < now() - interval '1 minute' then
    raise exception 'this login is not being made';
  end if;
  if not exists (select 1 from public.memberships where id = l.issued_by and status = 'active' and role in ('owner', 'admin')) then perform app.forbid(); end if;
  if not exists (select 1 from auth.users u where u.id = p_user and u.email = app.login_email(l.login) and u.raw_app_meta_data ->> 'student_login' = l.id::text)
     or exists (select 1 from public.memberships where user_id = p_user and id is distinct from s.membership_id) then
    raise exception 'this account does not belong to the login';
  end if;
  v_again := l.user_id is not null;
  select * into m from public.memberships where id = s.membership_id for update;
  if m.id is null then
    insert into public.memberships (center_id, user_id, role, status, full_name, email, phone, branch_id, invited_by)
    values (l.center_id, p_user, 'student', 'active', s.full_name, s.email, s.phone, s.branch_id, l.issued_by) returning * into m;
    update public.students set membership_id = m.id where id = s.id;
  elsif m.user_id is null and m.status = 'invited' and m.role = 'student' then   -- the open invitation ends here
    update public.memberships set user_id = p_user, status = 'active', invite_code = null, invite_expires_at = null where id = m.id;
  elsif m.user_id is distinct from p_user then
    raise exception 'this student has another login';
  end if;
  update public.student_logins set user_id = p_user, membership_id = m.id, must_change = true, temp_expires_at = now() + interval '14 days' where id = l.id returning * into l;
  perform app.end_sessions(p_user);
  perform app.log_student_login(l, case when v_again then 'password_repeated' else 'login_created' end);
end $$;

-- The centre's screen shows these passwords: from now on they can't be made again this way.
create function public.confirm_student_logins(p_center uuid, p_request uuid, p_students uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  update public.student_logins set delivered_at = now(), request_key = null, request_at = null
   where center_id = p_center and request_key = p_request and issued_by = app.my_staff_membership(p_center) and user_id is not null and delivered_at is null
     and student_id = any (p_students);
  get diagnostics n = row_count;
  return n;
end $$;

-- ------------------------------------------------ 4. another temporary password: the owner only
-- The account is closed first; then the server sets the password and calls finish_login_replacement.
create function public.start_login_replacement(p_student uuid, p_checked_by text, p_telegram_lost boolean)
returns table (user_id uuid, login text, request_key uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare s public.students; l public.student_logins; v_key uuid := gen_random_uuid(); v_telegram boolean;
begin
  select * into s from public.students where id = p_student;
  if s.id is null or not app.has_role(s.center_id, '{owner}') then perform app.forbid('only the owner can make another temporary password'); end if;
  if p_checked_by is null or p_checked_by not in ('in_person', 'called_number', 'parent') then raise exception 'Say how you made sure it is the student.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('student_logins:' || s.center_id::text, 0));
  select * into l from public.student_logins x where x.student_id = s.id for update;
  if l.user_id is null then raise exception 'This student has no login made by Jamy.'; end if;
  if not exists (select 1 from public.memberships m where m.id = l.membership_id and m.status = 'active') then raise exception 'This student''s access is switched off.'; end if;
  if exists (select 1 from public.memberships m where m.user_id = l.user_id and m.id <> l.membership_id) or exists (select 1 from public.platform_admins a where a.user_id = l.user_id) then
    raise exception 'This login is used for more than being a student here, so the centre can''t reset it. Contact Jamy support.';
  end if;
  v_telegram := exists (select 1 from public.recovery_channels c where c.user_id = l.user_id and c.connected_at is not null);
  if v_telegram and not coalesce(p_telegram_lost, false) then
    raise exception 'This student has connected Telegram. Send the link for a new password there.';
  end if;
  if (select count(*) from public.audit_log a where a.center_id = s.center_id and a.at > now() - interval '1 day' and a.table_name = 'student_logins' and a.action = 'replacement_started' and a.row_id = l.id) >= 5
     or (select count(*) from public.audit_log a where a.center_id = s.center_id and a.at > now() - interval '1 day' and a.table_name = 'student_logins' and a.action = 'replacement_started') >= 50 then
    raise exception 'Too many new passwords today. Try again tomorrow or contact Jamy support.';
  end if;
  update public.student_logins x set must_change = true, temp_expires_at = now() + interval '14 days', issued_by = app.my_staff_membership(s.center_id),
         issued_at = now(), delivered_at = now(), request_key = v_key, request_at = now() where x.id = l.id returning * into l;
  delete from public.recovery_channels c where c.user_id = l.user_id;   -- a lost Telegram must not get links any more
  update public.password_resets r set cancelled_at = now() where r.user_id = l.user_id and r.used_at is null and r.cancelled_at is null;
  perform app.end_sessions(l.user_id);
  perform app.log_student_login(l, 'replacement_started', jsonb_build_object('checked_by', p_checked_by, 'telegram_lost', v_telegram));
  return query select l.user_id, l.login, v_key;
end $$;

create function public.finish_login_replacement(p_user uuid, p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.student_logins;
begin
  if not app.is_service() then perform app.forbid(); end if;
  update public.student_logins set request_key = null, request_at = null where user_id = p_user and request_key = p_request and must_change returning * into l;
  if l.id is null then raise exception 'this password is not being replaced'; end if;
  perform app.end_sessions(p_user);   -- whoever signed in with the old one in between
  perform app.log_student_login(l, 'password_replaced');
  perform app.notify(l.center_id, app.family_of(l.student_id), 'password_reset', 'New temporary password',
    'The owner of the centre made a new temporary password for the student''s Jamy login, and every device was signed out. If nobody in the family asked for it, tell the centre.', '{}'::jsonb);
end $$;

-- ------------------------------------------------ 5. Telegram recovery
-- 0095's rules; a login made by Jamy counts like one with a phone number only.
create or replace function app.password_reset_block(p_user uuid, p_center uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_user is null
      or not exists (select 1 from public.memberships where user_id = p_user and center_id = p_center and role = 'student' and status = 'active')
      then 'This student has no working login yet. Send an invitation instead.'
    when exists (select 1 from public.memberships where user_id = p_user and (role <> 'student' or center_id <> p_center))
      or exists (select 1 from public.platform_admins where user_id = p_user)
      then 'This login is used for more than being a student here, so the centre can''t reset it. Contact Jamy support.'
    when exists (select 1 from public.student_logins where user_id = p_user and must_change)
      then 'This student still has a temporary password. The owner can make another one.'
    when exists (select 1 from public.student_logins where user_id = p_user) then null
    when exists (select 1 from auth.users where id = p_user and coalesce(email, '') not like '%@phone.linguabc.xyz')
      then 'This student signed up with an email. They can use "Forgot?" on the login page.'
    when not exists (select 1 from public.profiles where id = p_user and phone is not null)
      then 'This login has no phone number. Contact Jamy support.'
  end;
$$;

-- What the student types beside the code: the login, or the phone number of an account that has one.
create function app.reset_name_ok(p_user uuid, p_typed text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.student_logins where user_id = p_user and app.clean_login(login) = app.clean_login(p_typed))
      or app.normalize_phone(p_typed) is not distinct from (select phone from public.profiles where id = p_user)
         and (select phone from public.profiles where id = p_user) is not null;
$$;

do $p$
declare
  v_claim text := pg_get_functiondef('public.claim_password_reset(text, text)'::regprocedure);
  v_phone text := $o$app.normalize_phone(p_phone) is distinct from (select phone from public.profiles where id = r.user_id)$o$;
  -- ------------------------------------------ 6. one phone number, two children
  v_import text := pg_get_functiondef('public.import_students(uuid, jsonb, text)'::regprocedure);
  v_same text := $o$= v_digits) then
        raise exception 'already a student with this phone number';$o$;
  v_name text := 'lower(s.full_name) = lower(v_name)) then';
  v_start text := 'v_today := app.local_today();';
begin
  if (length(v_claim) - length(replace(v_claim, v_phone, ''))) <> length(v_phone) then raise exception '0113: claim_password_reset is not the version this was written for'; end if;
  execute replace(v_claim, v_phone, 'not app.reset_name_ok(r.user_id, p_phone)');
  if (length(v_import) - length(replace(v_import, v_same, ''))) <> length(v_same) or (length(v_import) - length(replace(v_import, v_name, ''))) <> length(v_name)
     or (length(v_import) - length(replace(v_import, v_start, ''))) <> length(v_start) then raise exception '0113: import_students is not the version this was written for'; end if;
  -- two people can have one name: then a phone number of their own or two dates of birth tell them apart
  v_import := replace(v_import, v_same, $n$= v_digits
              and lower(regexp_replace(btrim(s.full_name), '\s+', ' ', 'g')) = lower(regexp_replace(v_name, '\s+', ' ', 'g'))
              and (s.date_of_birth is null or nullif(v_row->>'date_of_birth', '') is null or s.date_of_birth = (v_row->>'date_of_birth')::date)) then
        raise exception 'already a student with this name and phone number';$n$);
  v_import := replace(v_import, v_name, $n$lower(regexp_replace(btrim(s.full_name), '\s+', ' ', 'g')) = lower(regexp_replace(v_name, '\s+', ' ', 'g'))
              and (s.date_of_birth is null or nullif(v_row->>'date_of_birth', '') is null or s.date_of_birth = (v_row->>'date_of_birth')::date)) then$n$);
  -- the same file sent twice at one moment: the second one sees the first one's students
  execute replace(v_import, v_start, $n$v_today := app.local_today();
  perform pg_advisory_xact_lock(hashtextextended('import_students:' || p_center::text, 0));$n$);
end $p$;

-- ------------------------------------------------ who may call what
revoke execute on function app.login_email(text), app.clean_login(text), app.new_login(), app.log_student_login(public.student_logins, text, jsonb), app.reset_name_ok(uuid, text)
  from public, anon, authenticated;
revoke execute on function app.session_ok() from public, anon, authenticated;   -- only app.aal_ok and my_login_state ask it
revoke execute on function public.my_login_state(), public.prepare_student_logins(uuid, uuid[], uuid), public.confirm_student_logins(uuid, uuid, uuid[]),
  public.start_login_replacement(uuid, text, boolean) from public, anon;
grant execute on function public.my_login_state(), public.prepare_student_logins(uuid, uuid[], uuid), public.confirm_student_logins(uuid, uuid, uuid[]),
  public.start_login_replacement(uuid, text, boolean) to authenticated;
revoke execute on function public.start_first_password(uuid), public.finish_first_password(uuid, uuid, boolean, uuid), public.student_login_account(uuid), public.finish_student_login(uuid, uuid, uuid),
  public.finish_login_replacement(uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_first_password(uuid), public.finish_first_password(uuid, uuid, boolean, uuid), public.student_login_account(uuid), public.finish_student_login(uuid, uuid, uuid),
  public.finish_login_replacement(uuid, uuid) to service_role;

-- After a rollback the accounts stay in Supabase Auth, marked; applied again, they are found again.
insert into public.student_logins (center_id, student_id, membership_id, user_id, login, must_change, temp_expires_at, issued_by, delivered_at)
select s.center_id, s.id, m.id, u.id, split_part(u.email, '@', 1), x.temporary, case when x.temporary then now() end, m.invited_by, now()
  from auth.users u join public.memberships m on m.user_id = u.id and m.role = 'student' join public.students s on s.membership_id = m.id
  cross join lateral (select coalesce(u.raw_app_meta_data ->> 'own_password', '') <> 'true' as temporary) x
 where u.email ~ '^jamy-[2-9a-hjkmnp-z]{6}@login\.linguabc\.xyz$' and u.raw_app_meta_data ? 'student_login'
on conflict do nothing;
update auth.users u set raw_app_meta_data = (u.raw_app_meta_data - 'own_password') || jsonb_build_object('student_login', l.id)
  from public.student_logins l where l.user_id = u.id;
