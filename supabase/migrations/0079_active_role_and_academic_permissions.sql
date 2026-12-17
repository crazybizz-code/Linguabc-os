-- =====================================================================
-- 0079: active role in the database, and academic permissions (P2)
--
-- Founder decisions (December 2026):
--   1. Coins are awarded automatically. Manual adjustments (give or take
--      back) are for the academic manager only, always with a reason; the
--      coin ledger stays append-only and audited (0052).
--   2. Admins invigilate mocks, manage attendance and record operational
--      incidents. They do not enter or change academic scores or
--      subjective assessments. Owners read academic results; they do not
--      author, approve or mark in the owner role.
--   3. The active role is enforced by the database before the V1 launch.
--
-- A. Active role. Until now every helper granted the union of all of a
--    person's memberships, so an owner switched to "mentor" in the app was
--    still an owner for the API. Now exactly one membership acts at a time:
--      * public.active_roles keeps the chosen membership per signed-in
--        session (the JWT's session_id, signed by Supabase Auth). It is
--        written only by set_active_membership(), which accepts only one of
--        the caller's own active memberships. Nothing a client sends
--        (cookie, header, parameter) is trusted on its own.
--      * app.acting_membership() returns that membership, or, when none was
--        chosen in this session, the caller's most senior active membership
--        (owner, admin, academic manager, mentor, student, parent). Never
--        the union. A person with one membership sees no change.
--      * Every helper that identified the caller by "a membership with my
--        user id" (has_role, is_staff, is_admin, is_mentor_of_group,
--        my_student_ids, my_staff_membership, ...) now uses the acting
--        membership. RLS policies use those helpers, so they follow.
--      * Left as the union on purpose (they ask "is this me?", not "may I"):
--        accept_invite, the own-pay checks in payroll, set_member_status
--        (cannot change your own status), notifications of all your own
--        memberships, AI request rate limits per user, platform admin.
--
-- B. Academic permissions (replacing app.is_staff for academic writes):
--      author homework            academic manager, mentor
--      approve assignments        academic manager
--      set homework for a group   academic manager, or that group's mentor
--      mark work (review, approve or override an AI mark, ask AI again)
--                                 academic manager, or that group's mentor
--      book mocks                 admin, academic manager (+ mentor for own
--                                 groups, 0037, unchanged)
--      mock scores, online tests, release
--                                 academic manager, or the session's mentor
--                                 examiner
--      invigilate (attendance at the mock, incidents, close expired
--      online attempts)           admin, academic manager, the session's
--                                 examiner or the group's mentor
--      manual coins               academic manager
--    Reading stays as it was: owner, admin and academic manager read their
--    centre's academic results; mentors their own groups.
--    Direct table writes that bypassed the RPCs (assignments,
--    assignment_keys, mock_sessions, mock_results) are closed: the app
--    never used them.
--
-- Rollback: supabase/rollback/0079_active_role_and_academic_permissions.down.sql
-- (tested by supabase/tests/23_active_role.sh).
-- =====================================================================

-- ------------------------------------------------- A. the active role
create table public.active_roles (
  user_id       uuid not null references auth.users(id) on delete cascade,
  session_id    uuid not null,       -- JWT session_id; all-zero when the token has none
  membership_id uuid not null references public.memberships(id) on delete cascade,
  set_at        timestamptz not null default now(),
  primary key (user_id, session_id)
);
create index active_roles_membership_idx on public.active_roles (membership_id);
alter table public.active_roles enable row level security;
revoke all on public.active_roles from public, anon, authenticated;
-- no policy and no grant: only the functions below read or write it
create policy aal_required on public.active_roles as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));

-- The signed-in session, from the token Supabase Auth signed.
create function app.session_key() returns uuid
language sql stable set search_path = '' as $$
  select case when x.s ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then x.s::uuid
              else '00000000-0000-0000-0000-000000000000'::uuid end
  from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id' as s) x;
$$;

-- The one membership the caller acts with: the one chosen in this session,
-- if it is still theirs and active; else their most senior active one.
create function app.acting_membership() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.membership_id from public.active_roles r
       join public.memberships m on m.id = r.membership_id
      where r.user_id = app.current_uid() and r.session_id = app.session_key()
        and m.user_id = app.current_uid() and m.status = 'active'),
    (select m.id from public.memberships m
      where m.user_id = app.current_uid() and m.status = 'active'
      order by array_position(array['owner','admin','academic_manager','mentor','student','parent']::public.member_role[], m.role),
               m.created_at, m.id
      limit 1));
$$;

-- Switch role. Only one of the caller's own active memberships is accepted.
-- Idempotent: the app calls it on each request of a person with several
-- memberships; a real change is written to the audit log.
create function public.set_active_membership(p_membership uuid)
returns table (membership_id uuid, center_id uuid, role public.member_role)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_uid uuid := app.current_uid(); v_m public.memberships; v_prev uuid; v_key uuid := app.session_key();
begin
  if v_uid is null then perform app.forbid('sign in first'); end if;
  select * into v_m from public.memberships m where m.id = p_membership and m.user_id = v_uid and m.status = 'active';
  if v_m.id is null then perform app.forbid(); end if;
  select r.membership_id into v_prev from public.active_roles r where r.user_id = v_uid and r.session_id = v_key;
  if v_prev is distinct from v_m.id then
    insert into public.active_roles as r (user_id, session_id, membership_id) values (v_uid, v_key, v_m.id)
    on conflict (user_id, session_id) do update set membership_id = excluded.membership_id, set_at = now();
    insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, old_data, new_data)
    values (v_m.center_id, v_uid, 'active_roles', v_m.id, 'switch',
            case when v_prev is not null then jsonb_build_object('membership_id', v_prev) end,
            jsonb_build_object('membership_id', v_m.id, 'role', v_m.role, 'session_id', v_key));
    -- sessions long gone
    delete from public.active_roles r where r.user_id = v_uid and r.set_at < now() - interval '90 days';
  end if;
  return query select v_m.id, v_m.center_id, v_m.role;
end $$;

revoke all on function app.session_key(), app.acting_membership() from public;
grant execute on function app.session_key(), app.acting_membership() to authenticated, service_role;
revoke all on function public.set_active_membership(uuid) from public, anon;
grant execute on function public.set_active_membership(uuid) to authenticated;

-- A temporary helper: replace one exact piece of a function's current
-- definition, and fail the migration if that piece is not there exactly
-- once (so a function that differs from what this migration expects is
-- never silently left as it was).
create function app.p2_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0079: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- Helpers and RPCs that identified the caller by any of their memberships
-- now use the acting one (same technique as 0075).
do $$
declare
  r record; v_def text; v_new text; n int := 0;
  v_names text[] := array[
    'app.has_role', 'app.is_member', 'app.my_membership', 'app.is_mentor_of_group', 'app.is_mentor_of_student',
    'app.my_student_ids', 'app.my_student_row', 'app.is_my_membership', 'app.is_any_staff', 'app.my_staff_membership',
    'app.my_mock_student', 'app.can_hear_library_audio', 'app.can_record_speaking', 'app.can_read_assignment_key',
    'public.my_homework_result', 'public.my_online_mocks', 'public.payroll_month', 'public.request_prize',
    'public.save_submission', 'public.students_at_risk'];
begin
  for r in select p.oid, n.nspname || '.' || p.proname as name
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname || '.' || p.proname = any (v_names) loop
    v_def := pg_get_functiondef(r.oid);
    v_new := replace(v_def, 'm.user_id = app.current_uid()', 'm.id = app.acting_membership()');
    if r.name = 'public.students_at_risk' then
      v_new := replace(v_new, 'and user_id = app.current_uid()', 'and id = app.acting_membership()');
    end if;
    if v_new = v_def then raise exception '0079: nothing to change in %', r.name; end if;
    execute v_new;
    n := n + 1;
  end loop;
  if n <> cardinality(v_names) then raise exception '0079: expected % functions, changed %', cardinality(v_names), n; end if;
end $$;

-- payroll_months listed the months to any of the caller's staff memberships
drop policy payroll_months_select on public.payroll_months;
create policy payroll_months_select on public.payroll_months for select to authenticated
  using (app.has_role(center_id, '{owner,admin,academic_manager,mentor}'));

-- ------------------------------------------ B. academic capabilities
create function app.is_academic_manager(p_center uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_role(p_center, '{academic_manager}');
$$;

-- write homework (a mentor's goes to the academic manager for approval)
create function app.can_author(p_center uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_role(p_center, '{academic_manager,mentor}');
$$;

-- set homework for this group, and mark its work
create function app.can_teach_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.groups g where g.id = p_group and app.is_academic_manager(g.center_id))
      or app.is_mentor_of_group(p_group);
$$;

-- mark a submission (review, approve or override an AI mark, ask AI again);
-- never one's own work
create function app.can_mark_submission(p_submission uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.submissions s
    join public.homework h on h.id = s.homework_id
    join public.students st on st.id = s.student_id
    where s.id = p_submission and app.can_teach_group(h.group_id)
      and not exists (select 1 from public.memberships m
                      where m.id = st.membership_id and m.user_id = app.current_uid()));
$$;

-- book mocks for any group of the centre (a mentor books for their own, in create_mock_session)
create function app.can_schedule_mocks(p_center uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_role(p_center, '{admin,academic_manager}');
$$;

-- invigilate: attendance at the mock, incidents, closing expired online attempts
create function app.can_invigilate(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mock_sessions s
                 where s.id = p_session
                   and (app.can_schedule_mocks(s.center_id)
                        or s.examiner_id = app.acting_membership()
                        or (s.group_id is not null and app.is_mentor_of_group(s.group_id))));
$$;

-- manual coin adjustments
create function app.can_adjust_coins(p_center uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_academic_manager(p_center);
$$;

-- Mock scores, online tests and release: the academic manager, or the
-- session's examiner acting as a mentor. (Was any owner, admin or academic
-- manager, or the examiner.) Used by save_mock_results,
-- release_mock_results and set_mock_tests.
create or replace function app.can_run_mock(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mock_sessions s where s.id = p_session
                 and (app.is_academic_manager(s.center_id)
                      or s.examiner_id = app.my_membership(s.center_id, 'mentor')));
$$;

revoke all on function app.is_academic_manager(uuid), app.can_author(uuid), app.can_teach_group(uuid),
  app.can_mark_submission(uuid), app.can_schedule_mocks(uuid), app.can_invigilate(uuid), app.can_adjust_coins(uuid) from public;
grant execute on function app.is_academic_manager(uuid), app.can_author(uuid), app.can_teach_group(uuid),
  app.can_mark_submission(uuid), app.can_schedule_mocks(uuid), app.can_invigilate(uuid), app.can_adjust_coins(uuid) to authenticated;

-- ------------------------------------------------ homework and marking
do $p$ begin perform app.p2_patch('public.approve_assignment(uuid)',
  'not app.is_staff(v_a.center_id)', 'not app.is_academic_manager(v_a.center_id)'); end $p$;

do $p$ begin perform app.p2_patch('public.assign_homework(uuid, uuid, timestamptz)',
  'if not (app.is_staff(v_g.center_id) or app.is_mentor_of_group(p_group)) then',
  'if not app.can_teach_group(p_group) then'); end $p$;

do $p$ begin perform app.p2_patch('public.assign_library_item(uuid, text, uuid, timestamptz, text)',
  'if not (app.is_staff(p_center)', 'if not (app.is_academic_manager(p_center)'); end $p$;

-- a mentor's work waits for approval; only the academic manager's is approved at once
do $p$ begin perform app.p2_patch('public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text)',
  'v_staff boolean := app.is_staff(p_center);', 'v_staff boolean := app.is_academic_manager(p_center);'); end $p$;
do $p$ begin perform app.p2_patch('public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text)',
  'if not (v_staff or app.has_role(p_center, ''{mentor}'')) then', 'if not app.can_author(p_center) then'); end $p$;

do $p$ begin perform app.p2_patch('public.set_assignment_weight(uuid, smallint)',
  'if not (app.is_staff(a.center_id) or', 'if not (app.is_academic_manager(a.center_id) or'); end $p$;

do $p$ begin perform app.p2_patch('public.review_submission(uuid, numeric, text)',
  'not (app.is_staff(v_h.center_id) or app.is_mentor_of_group(v_h.group_id))',
  'not app.can_mark_submission(p_submission)'); end $p$;

do $p$ begin perform app.p2_patch('public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)',
  'not app.can_review_submission(p_submission)', 'not app.can_mark_submission(p_submission)'); end $p$;

do $p$ begin perform app.p2_patch('public.retry_assessment(uuid)',
  'not app.can_review_submission(p_submission)', 'not app.can_mark_submission(p_submission)'); end $p$;

-- the marks map was open to every mentor of the centre; now readers of the
-- centre's results (owner, admin, academic manager) and those who mark it
do $p$ begin perform app.p2_patch('public.submission_marks(uuid)',
  'not (app.is_staff(v_s.center_id) or app.has_role(v_s.center_id, ''{mentor}''))',
  'not (app.is_staff(v_s.center_id) or app.can_mark_submission(p_submission))'); end $p$;

-- --------------------------------------------------------------- mocks
do $p$ begin perform app.p2_patch('public.create_mock_session(uuid, text, uuid, timestamptz, uuid, uuid, public.skill[], text)',
  'v_staff boolean := app.is_staff(p_center);', 'v_staff boolean := app.can_schedule_mocks(p_center);'); end $p$;

do $p$ begin perform app.p2_patch('public.set_mock_exam(uuid, text)',
  'not app.is_staff(s.center_id)', 'not (app.can_schedule_mocks(s.center_id) or app.can_run_mock(p_session))'); end $p$;

do $p$ begin perform app.p2_patch('public.close_expired_attempts(uuid)',
  'not app.can_run_mock(p_session)', 'not app.can_invigilate(p_session)'); end $p$;

-- Incidents during a mock (append-only, audited).
create table public.mock_incidents (
  id              uuid primary key default gen_random_uuid(),
  center_id       uuid not null references public.centers(id) on delete cascade,
  mock_session_id uuid not null,
  student_id      uuid,
  kind            text not null check (kind in ('late_arrival', 'left_early', 'technical', 'misconduct', 'other')),
  note            text not null check (length(btrim(note)) between 3 and 1000),
  recorded_by     uuid not null,
  created_at      timestamptz not null default now(),
  unique (id, center_id),
  foreign key (mock_session_id, center_id) references public.mock_sessions(id, center_id) on delete cascade,
  foreign key (student_id, center_id)      references public.students(id, center_id),
  foreign key (recorded_by, center_id)     references public.memberships(id, center_id)
);
create index mock_incidents_session_idx on public.mock_incidents (mock_session_id, created_at);

-- never edited; deleted only with the centre, or by the QA-centre cleanup in
-- docs/SECURITY.md (set local app.cleanup = 'on'), like the coin ledger
create function app.mock_incidents_never_edited() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and (not exists (select 1 from public.centers where id = old.center_id)
                           or current_setting('app.cleanup', true) = 'on') then
    return old;
  end if;
  raise exception 'incidents cannot be edited or deleted; record a new one' using errcode = '42501';
end $$;
create trigger mock_incidents_never_edited before update or delete on public.mock_incidents
  for each row execute function app.mock_incidents_never_edited();
create trigger mock_incidents_audit after insert on public.mock_incidents
  for each row execute function app.audit();

alter table public.mock_incidents enable row level security;
revoke all on public.mock_incidents from public, anon, authenticated;
grant select on public.mock_incidents to authenticated;
create policy aal_required on public.mock_incidents as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy mock_incidents_select on public.mock_incidents for select to authenticated
  using (app.is_staff(center_id) or app.can_invigilate(mock_session_id));

create function public.record_mock_incident(p_session uuid, p_student uuid, p_kind text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.mock_sessions; v_me uuid; v_id uuid;
begin
  select * into s from public.mock_sessions where id = p_session;
  if s.id is null or not app.can_invigilate(p_session) then perform app.forbid(); end if;
  v_me := app.my_staff_membership(s.center_id);
  if v_me is null then perform app.forbid(); end if;
  if s.status = 'cancelled' then raise exception 'This session was cancelled.'; end if;
  if p_kind is null or p_kind not in ('late_arrival', 'left_early', 'technical', 'misconduct', 'other') then
    raise exception 'Choose what happened.';
  end if;
  if length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Describe what happened.'; end if;
  if p_student is not null and not exists (
       select 1 from public.mock_results where mock_session_id = p_session and student_id = p_student) then
    raise exception 'This student is not in the session.';
  end if;
  insert into public.mock_incidents (center_id, mock_session_id, student_id, kind, note, recorded_by)
  values (s.center_id, p_session, p_student, p_kind, left(btrim(p_note), 1000), v_me)
  returning id into v_id;
  return v_id;
end $$;

-- Attendance at a mock: absent or present, no scores. Refused once scores,
-- an online test or a release exist for the student.
create function public.set_mock_attendance(p_session uuid, p_student uuid, p_absent boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.mock_sessions; r public.mock_results;
begin
  select * into s from public.mock_sessions where id = p_session;
  if s.id is null or not app.can_invigilate(p_session) then perform app.forbid(); end if;
  if s.status = 'cancelled' then raise exception 'This session was cancelled.'; end if;
  select * into r from public.mock_results where mock_session_id = p_session and student_id = p_student for update;
  if r.id is null then raise exception 'This student is not in the session.'; end if;
  if r.released_at is not null then raise exception 'Results already sent: they are final.'; end if;
  if p_absent then
    if coalesce(r.reading_band, r.listening_band, r.writing_band, r.speaking_band) is not null
       or coalesce(r.reading_score, r.listening_score, r.writing_score, r.speaking_score) is not null then
      raise exception 'Scores are already entered for this student. Ask the academic team.';
    end if;
    if exists (select 1 from public.mock_attempts where mock_session_id = p_session and student_id = p_student) then
      raise exception 'This student started an online test.';
    end if;
    update public.mock_results set status = 'absent' where id = r.id;
  elsif r.status = 'absent' then
    update public.mock_results set status = 'pending' where id = r.id;
  end if;
  perform app.refresh_mock_status(p_session);
end $$;

revoke all on function public.record_mock_incident(uuid, uuid, text, text), public.set_mock_attendance(uuid, uuid, boolean) from public, anon;
grant execute on function public.record_mock_incident(uuid, uuid, text, text), public.set_mock_attendance(uuid, uuid, boolean) to authenticated;

-- --------------------------------------------------------------- coins
-- Manual coins: the academic manager only (was any staff, and mentors up to
-- a weekly cap). Always with a reason; the ledger is append-only and every
-- row is audited (0052). Never to oneself.
create or replace function public.give_coins(p_student uuid, p_amount integer, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_s public.students; v_me uuid; v_given int; v_id uuid;
begin
  select * into v_s from public.students where id = p_student;
  if v_s.id is null or not app.can_adjust_coins(v_s.center_id) then perform app.forbid(); end if;
  if exists (select 1 from public.memberships m where m.id = v_s.membership_id and m.user_id = app.current_uid()) then
    perform app.forbid();
  end if;
  v_me := app.my_staff_membership(v_s.center_id);
  if v_me is null then perform app.forbid(); end if;
  if not (select coins_enabled from public.centers where id = v_s.center_id) then raise exception 'coins are switched off for this centre'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 1000 then raise exception 'give 1 to 1000 coins (minus to take away)'; end if;
  if p_note is null or length(trim(p_note)) < 3 then raise exception 'give a reason'; end if;
  perform pg_advisory_xact_lock(hashtextextended('coins:' || p_student::text, 0));
  if p_amount < 0 then
    select coalesce(sum(amount), 0) into v_given from public.coin_ledger where student_id = p_student;
    if v_given + p_amount < 0 then raise exception 'the student has only % coins', greatest(v_given, 0); end if;
  end if;
  insert into public.coin_ledger (center_id, student_id, amount, kind, note, created_by)
  values (v_s.center_id, p_student, p_amount, 'manual', left(trim(p_note), 300), v_me)
  returning id into v_id;
  return v_id;
end $$;

do $p$ begin perform app.p2_patch('public.reverse_coins(uuid, text)',
  'not app.is_staff(v.center_id)', 'not app.can_adjust_coins(v.center_id)'); end $p$;

-- ------------------------------------------- direct writes are closed
-- Every academic write goes through the checked RPCs above. These policies
-- let owners and admins (is_staff) change assignments, answer keys, mock
-- sessions and mock results directly through the API.
drop policy assignment_keys_write on public.assignment_keys;
drop policy assignments_insert on public.assignments;
drop policy assignments_update on public.assignments;
drop policy mock_sessions_write on public.mock_sessions;
drop policy mock_results_write on public.mock_results;
revoke insert, update, delete on public.assignment_keys, public.assignments, public.mock_sessions, public.mock_results
  from anon, authenticated;

-- =====================================================================
-- C. Hardening found in the P2 review (17 December 2026)
-- =====================================================================

-- C1. Manual coins: only academic managers the owner has authorized
-- (founder decision 1, 17 December). Authorization is one row per
-- academic manager membership; granting and withdrawing are owner-only,
-- need a reason, and both are written to audit_log. A manual adjustment
-- needs a documented reason of at least 10 characters.
create table public.coin_adjusters (
  membership_id uuid primary key,
  center_id     uuid not null references public.centers(id) on delete cascade,
  reason        text not null check (length(btrim(reason)) between 10 and 300),
  granted_by    uuid not null,
  granted_at    timestamptz not null default now(),
  unique (membership_id, center_id),
  foreign key (membership_id, center_id) references public.memberships(id, center_id) on delete cascade,
  foreign key (granted_by, center_id)    references public.memberships(id, center_id)
);
alter table public.coin_adjusters enable row level security;
revoke all on public.coin_adjusters from public, anon, authenticated;
grant select on public.coin_adjusters to authenticated;
create policy aal_required on public.coin_adjusters as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
-- managers of the centre see who may adjust; an academic manager sees their own row
create policy coin_adjusters_select on public.coin_adjusters for select to authenticated
  using (app.is_staff(center_id) or membership_id = app.acting_membership());

create function app.coin_adjusters_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_row public.coin_adjusters := coalesce(new, old);
begin
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, old_data, new_data)
  values (v_row.center_id, app.current_uid(), 'coin_adjusters', v_row.membership_id, lower(tg_op),
          case when tg_op = 'DELETE' then to_jsonb(old) || jsonb_build_object('withdrawn_reason', current_setting('app.coin_adjuster_reason', true)) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return v_row;
end $$;
create trigger coin_adjusters_audit after insert or delete on public.coin_adjusters
  for each row execute function app.coin_adjusters_audit();

create function public.set_coin_adjuster(p_membership uuid, p_allowed boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_m public.memberships; v_me uuid; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into v_m from public.memberships where id = p_membership for update;
  if v_m.id is null or not app.has_role(v_m.center_id, '{owner}') then perform app.forbid(); end if;
  if v_m.role <> 'academic_manager' then raise exception 'Only an academic manager can be allowed to adjust coins.'; end if;
  if length(v_reason) < 10 then raise exception 'give a reason of at least 10 characters'; end if;
  v_me := app.my_staff_membership(v_m.center_id);
  if p_allowed then
    if v_m.status <> 'active' then raise exception 'This academic manager is not active.'; end if;
    insert into public.coin_adjusters (membership_id, center_id, reason, granted_by)
    values (v_m.id, v_m.center_id, left(v_reason, 300), v_me)
    on conflict (membership_id) do nothing;
  else
    perform set_config('app.coin_adjuster_reason', left(v_reason, 300), true);
    delete from public.coin_adjusters where membership_id = v_m.id;
  end if;
end $$;
revoke all on function public.set_coin_adjuster(uuid, boolean, text) from public, anon;
grant execute on function public.set_coin_adjuster(uuid, boolean, text) to authenticated;

create or replace function app.can_adjust_coins(p_center uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_academic_manager(p_center)
     and exists (select 1 from public.coin_adjusters a
                 where a.membership_id = app.acting_membership() and a.center_id = p_center);
$$;

do $p$ begin perform app.p2_patch('public.give_coins(uuid, integer, text)',
  'if p_note is null or length(trim(p_note)) < 3 then raise exception ''give a reason''; end if;',
  'if p_note is null or length(trim(p_note)) < 10 then raise exception ''give a reason of at least 10 characters''; end if;'); end $p$;
do $p$ begin perform app.p2_patch('public.reverse_coins(uuid, text)',
  'if p_note is null or length(trim(p_note)) < 3 then raise exception ''give a reason''; end if;',
  'if p_note is null or length(trim(p_note)) < 10 then raise exception ''give a reason of at least 10 characters''; end if;'); end $p$;

-- C2. No self-promotion through invites. An admin can invite mentors and
-- academic managers (hiring stays administrative work), but could accept
-- such an invite with their own account, switch to it and mark work. An
-- academic role for a person who holds an admin membership in the centre
-- now needs an invite the owner created.
create or replace function public.accept_invite(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_m public.memberships;
begin
  if app.current_uid() is null then perform app.forbid('sign in first'); end if;
  select * into v_m from public.memberships
   where invite_code = upper(trim(p_code)) and status = 'invited' and invite_expires_at > now()
   for update;
  if v_m.id is null then raise exception 'invalid or used invite code, or it has expired'; end if;
  if v_m.role in ('academic_manager', 'mentor')
     and exists (select 1 from public.memberships a
                 where a.center_id = v_m.center_id and a.user_id = app.current_uid() and a.role = 'admin')
     and not exists (select 1 from public.memberships o where o.id = v_m.invited_by and o.role = 'owner') then
    perform app.forbid('only the owner can give an administrator an academic role');
  end if;
  update public.memberships
     set user_id = app.current_uid(), status = 'active', invite_code = null, invite_expires_at = null
   where id = v_m.id;
  return v_m.id;
end $$;

-- C3. Automatic release of AI marks is an academic decision: the owner or
-- the academic manager sets it, not the admin (was app.is_admin).
do $p$ begin perform app.p2_patch('public.set_assessment_settings(uuid, boolean, public.assessment_policy)',
  'if not app.is_admin(p_center) then perform app.forbid(); end if;',
  'if not app.has_role(p_center, ''{owner,academic_manager}'') then perform app.forbid(); end if;'); end $p$;

drop function app.p2_patch(regprocedure, text, text);
