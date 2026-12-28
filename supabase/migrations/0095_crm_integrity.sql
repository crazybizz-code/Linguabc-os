-- =====================================================================
-- 0095: four gaps the CRM audit found
--
--  1. A payment could be dated in the future.
--  2. A payment could be dated into a month whose payroll is approved. The
--     payslips there are final, so its teacher's share was never paid.
--  3. Attendance could be marked for a lesson outside the student's time in
--     the group (it only looked at the first day, and in UTC).
--  4. A student who signs in with a phone and no email had no way back in
--     after forgetting the password, except somebody in Supabase.
--
-- 1-3 are triggers on the tables, so every way in is covered: the pages, a
-- direct API call, Payme, refunds and the server's own key. Rows that are
-- already there are not touched (supabase/queries/crm-integrity.sql lists
-- the ones these rules would refuse today).
-- Rollback: supabase/rollback/0095_crm_integrity.down.sql
-- =====================================================================

-- =====================================================================
-- 1 + 2. When a payment or a refund may be dated
-- =====================================================================
-- Money that arrives late is recorded with today's date: it settles the same
-- invoice, and the teacher's share goes into the next payroll. The approved
-- month and its payslips stay as they were paid.
--
-- The shared lock waits for an approval in progress (approve_payroll holds
-- the same lock alone), so a payment is either in the approved sum or refused.
create function app.check_payment_date() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_month date;
begin
  if new.paid_at > clock_timestamp() then
    raise exception 'A payment can''t be dated in the future.';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('payroll:' || new.center_id::text, 0));
  select date_trunc('month', new.paid_at at time zone c.timezone)::date into v_month from public.centers c where c.id = new.center_id;
  if exists (select 1 from public.payroll_months where center_id = new.center_id and month = v_month) then
    raise exception 'Payroll for that month is already approved. Record the money with today''s date: it then counts in the next payroll.';
  end if;
  return new;
end $$;
revoke execute on function app.check_payment_date() from public, anon, authenticated;
create trigger payments_check_date before insert on public.payments
  for each row execute function app.check_payment_date();

-- =====================================================================
-- 3. Attendance only for lessons in the student's time in the group
-- =====================================================================
-- Both the first and the last day count, in the centre's own time zone. An
-- enrolment that ended without a last day (none is made that way today)
-- proves nothing, the same as for payroll (0049). A student who came back
-- has a second enrolment; either one is enough.
create function app.in_group_on(p_student uuid, p_group uuid, p_day date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.enrollments e
                  where e.student_id = p_student and e.group_id = p_group and e.start_date <= p_day
                    and (e.end_date >= p_day or (e.end_date is null and e.status = 'active')));
$$;
revoke execute on function app.in_group_on(uuid, uuid, date) from public, anon, authenticated;

create function app.check_attendance_day() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_group uuid; v_day date;
begin
  select l.group_id, (l.starts_at at time zone c.timezone)::date into v_group, v_day
    from public.lessons l join public.centers c on c.id = l.center_id where l.id = new.lesson_id;
  -- a lesson that is not there is the foreign key's to refuse
  if v_group is not null and not app.in_group_on(new.student_id, v_group, v_day) then
    raise exception 'A student on this list was not in this group on the day of the lesson. Reload the page.';
  end if;
  return new;
end $$;
revoke execute on function app.check_attendance_day() from public, anon, authenticated;
create trigger attendance_check_day before insert or update of lesson_id, student_id, status on public.attendance_records
  for each row execute function app.check_attendance_day();

-- The old check in mark_attendance goes: the trigger is stricter, and right
-- for a lesson early in the morning, which is still yesterday in UTC.
do $p$
declare
  v_def text := pg_get_functiondef('public.mark_attendance(uuid, jsonb)'::regprocedure);
  v_old text := $o$    if not exists (select 1 from public.enrollments
                   where student_id = v_student and group_id = v_l.group_id
                     and start_date <= v_l.starts_at::date) then
      raise exception 'student % is not in this group', v_student;
    end if;
$o$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception '0095: mark_attendance is not the version this was written for'; end if;
  execute replace(v_def, v_old, '');
end $p$;

-- =====================================================================
-- 4. A new password for a student without an email
-- =====================================================================
-- An owner or administrator, after making sure who is asking, gets a link to
-- give to the student. The student opens it, types the phone number they
-- sign in with, and chooses the password. Staff never see or set it.
--
-- The link works once, for an hour, and dies after five wrong phone numbers;
-- a new one cancels the last. Only its hash is kept here. The password itself
-- is set by the app's server through Supabase Auth, between claim and finish.
create table public.password_resets (
  id            uuid primary key default gen_random_uuid(),
  center_id     uuid not null references public.centers(id) on delete cascade,
  membership_id uuid not null,
  user_id       uuid not null references auth.users(id) on delete cascade,
  code_hash     text not null unique,
  checked_by    text not null check (checked_by in ('in_person', 'called_number', 'parent')),
  issued_by     uuid not null,
  issued_at     timestamptz not null default now(),
  expires_at    timestamptz not null,
  wrong_tries   smallint not null default 0,
  claimed_at    timestamptz,
  used_at       timestamptz,
  cancelled_at  timestamptz,
  foreign key (membership_id, center_id) references public.memberships (id, center_id) on delete cascade,
  foreign key (issued_by, center_id) references public.memberships (id, center_id)
);
create index password_resets_center_idx on public.password_resets (center_id, issued_at desc);
create index password_resets_membership_fkx on public.password_resets (membership_id, center_id);
create index password_resets_issued_by_fkx on public.password_resets (issued_by, center_id);
create unique index password_resets_one_open on public.password_resets (user_id) where used_at is null and cancelled_at is null;
-- nobody reads or writes it but the functions below; the owner sees who did
-- what in the audit log, which never holds the code or its hash
alter table public.password_resets enable row level security;
create policy aal_required on public.password_resets as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
revoke all on public.password_resets from anon, authenticated, service_role;

-- Whether a centre may help with this login. Only a login that is a student
-- of this centre and nothing else: with a job, a parent portal, another
-- centre or a Jamy admin right behind it, one centre's administrator would
-- open more than their own student's account.
create function app.password_reset_block(p_user uuid, p_center uuid) returns text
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
revoke execute on function app.password_reset_block(uuid, uuid) from public, anon, authenticated;

create function app.log_password_reset(r public.password_resets, p_action text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (r.center_id, app.current_uid(), 'password_resets', r.id, p_action,
          jsonb_build_object('membership_id', r.membership_id, 'issued_by', r.issued_by, 'checked_by', r.checked_by, 'expires_at', r.expires_at));
$$;
revoke execute on function app.log_password_reset(public.password_resets, text) from public, anon, authenticated;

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
revoke execute on function public.start_password_reset(uuid, text) from public, anon;
grant execute on function public.start_password_reset(uuid, text) to authenticated;

-- The app's server only. Gives the login whose password may be set now, or
-- nothing: a visitor never learns which part was wrong. Everything is looked
-- at again, because an hour is long enough to lose a job or change a role.
create function public.claim_password_reset(p_code text, p_phone text)
returns table (reset_id uuid, user_id uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare r public.password_resets;
begin
  if not app.is_service() then perform app.forbid(); end if;
  select * into r from public.password_resets
   where code_hash = encode(extensions.digest(upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')), 'sha256'), 'hex') for update;
  if r.id is null or r.used_at is not null or r.cancelled_at is not null or r.claimed_at is not null
     or r.expires_at <= now() or r.wrong_tries >= 5
     or app.password_reset_block(r.user_id, r.center_id) is not null
     or not exists (select 1 from public.memberships where id = r.issued_by and status = 'active' and role in ('owner', 'admin')) then
    return;
  end if;
  if app.normalize_phone(p_phone) is distinct from (select phone from public.profiles where id = r.user_id) then
    update public.password_resets set wrong_tries = wrong_tries + 1 where id = r.id;
    perform app.log_password_reset(r, 'wrong_phone');
    return;
  end if;
  update public.password_resets set claimed_at = now() where id = r.id;
  perform app.log_password_reset(r, 'claim');
  return query select r.id, r.user_id;
end $$;
revoke execute on function public.claim_password_reset(text, text) from public, anon, authenticated;
grant execute on function public.claim_password_reset(text, text) to service_role;

-- Set: the link is spent, and the student and the parents with a portal are
-- told. Not set (Supabase refused the password): the link works again.
create function public.finish_password_reset(p_reset uuid, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.password_resets;
begin
  if not app.is_service() then perform app.forbid(); end if;
  select * into r from public.password_resets where id = p_reset for update;
  if r.id is null or r.claimed_at is null or r.used_at is not null then raise exception 'this password link is not being used'; end if;
  if not coalesce(p_done, false) then
    update public.password_resets set claimed_at = null where id = r.id;
    perform app.log_password_reset(r, 'release');
    return;
  end if;
  update public.password_resets set used_at = now() where id = r.id;
  perform app.log_password_reset(r, 'use');
  perform app.notify(r.center_id,
    array(select r.membership_id union select g.membership_id from public.guardians g join public.students s on s.id = g.student_id
           where s.membership_id = r.membership_id and g.membership_id is not null),
    'password_reset', 'Password changed',
    'The student''s Jamy password was changed with a link from the centre. If nobody in the family asked for it, tell the centre.', '{}'::jsonb);
end $$;
revoke execute on function public.finish_password_reset(uuid, boolean) from public, anon, authenticated;
grant execute on function public.finish_password_reset(uuid, boolean) to service_role;
