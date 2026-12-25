-- 0088 Hardening before launch: invitation codes, provider payment ids, and
-- row level security that stays fast at the size of a real centre.
-- Rollback: supabase/rollback/0088_hardening.down.sql
--
-- DEPLOY TOGETHER WITH THE APP: people can no longer read
-- memberships.invite_code; the staff pages now ask invite_codes().

-- =====================================================================
-- 1. The access helpers, as plpgsql
-- =====================================================================
-- Same rules as before, word for word. A "language sql" function that cannot
-- be inlined is planned again on every call; these are called for every row
-- and call each other, so a page of 300 activities took seconds. plpgsql
-- keeps its plans for the session.

create or replace function app.session_key() returns uuid
language plpgsql stable set search_path = '' as $$
declare v text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
begin
  return case when v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v::uuid
              else '00000000-0000-0000-0000-000000000000'::uuid end;
end $$;

create or replace function app.aal_ok() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
end $$;

create or replace function app.current_uid() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return case when app.aal_ok() then auth.uid() end;
end $$;

create or replace function app.acting_membership() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid;
begin
  select r.membership_id into v_id from public.active_roles r
    join public.memberships m on m.id = r.membership_id
   where r.user_id = app.current_uid() and r.session_id = app.session_key()
     and m.user_id = app.current_uid() and m.status = 'active';
  if v_id is null then
    select m.id into v_id from public.memberships m
     where m.user_id = app.current_uid() and m.status = 'active'
     order by array_position(array['owner','admin','academic_manager','mentor','student','parent']::public.member_role[], m.role),
              m.created_at, m.id
     limit 1;
  end if;
  return v_id;
end $$;

create or replace function app.has_role(p_center uuid, p_roles public.member_role[]) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from public.memberships m
    where m.center_id = p_center and m.id = app.acting_membership()
      and m.status = 'active' and m.role = any (p_roles));
end $$;

create or replace function app.is_member(p_center uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from public.memberships m
    where m.center_id = p_center and m.id = app.acting_membership() and m.status = 'active');
end $$;

create or replace function app.is_staff(p_center uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return app.has_role(p_center, '{owner,admin,academic_manager}');
end $$;

create or replace function app.is_admin(p_center uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return app.has_role(p_center, '{owner,admin}');
end $$;

create or replace function app.is_mentor_of_group(p_group uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from public.groups g
    join public.memberships m on m.id = g.mentor_id
    where g.id = p_group and m.id = app.acting_membership() and m.status = 'active');
end $$;

create or replace function app.is_mentor_of_student(p_student uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from public.enrollments e
    join public.groups g      on g.id = e.group_id
    join public.memberships m on m.id = g.mentor_id
    where e.student_id = p_student and e.status = 'active'
      and m.id = app.acting_membership() and m.status = 'active');
end $$;

create or replace function app.my_student_ids() returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := app.acting_membership();
begin
  return query
  select s.id from public.students s
  join public.memberships m on m.id = s.membership_id
  where m.id = v_me and m.status = 'active'
  union
  select g.student_id from public.guardians g
  join public.memberships m on m.id = g.membership_id
  where m.id = v_me and m.status = 'active' and m.role = 'parent';
end $$;

create or replace function app.can_see_student(p_student uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.students s
                 where s.id = p_student and app.is_staff(s.center_id))
      or p_student in (select app.my_student_ids())
      or app.is_mentor_of_student(p_student);
end $$;

create or replace function app.can_see_finance(p_student uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.students s
                 where s.id = p_student and app.is_admin(s.center_id))
      or p_student in (select app.my_student_ids());
end $$;

create or replace function app.can_see_group(p_group uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.groups g where g.id = p_group and app.is_staff(g.center_id))
      or app.is_mentor_of_group(p_group)
      or exists (select 1 from public.enrollments e
                 where e.group_id = p_group and e.status = 'active'
                   and e.student_id in (select app.my_student_ids()));
end $$;

-- =====================================================================
-- 2. Policies that ask once per query, not once per row
-- =====================================================================
-- A person acts in one membership at a time, so "app.is_staff(center_id)" on
-- each row is the same as "center_id = the centre where I act as staff",
-- asked once. That also lets Postgres use an index, so one centre's page no
-- longer reads every other centre's rows first.

-- The centre I act in, when my acting role is one of p_roles (any, if null).
create function app.my_center(p_roles public.member_role[] default null) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select m.center_id from public.memberships m
          where m.id = app.acting_membership() and m.status = 'active' and (p_roles is null or m.role = any (p_roles)));
end $$;

-- The groups I teach; the students in them; the groups my own children (or I)
-- study in; the mocks I examine.
create function app.my_taught_group_ids() returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return query select g.id from public.groups g where g.mentor_id = app.acting_membership();
end $$;
create function app.my_taught_student_ids() returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return query select distinct e.student_id from public.enrollments e
    where e.status = 'active' and e.group_id in (select app.my_taught_group_ids());
end $$;
create function app.my_class_group_ids() returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return query select distinct e.group_id from public.enrollments e
    where e.status = 'active' and e.student_id in (select app.my_student_ids());
end $$;
create function app.my_examined_session_ids() returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  return query select s.id from public.mock_sessions s
    join public.memberships m on m.id = s.examiner_id
    where m.id = app.acting_membership() and m.status = 'active' and m.role = 'mentor';
end $$;
revoke execute on function app.my_center(public.member_role[]), app.my_taught_group_ids(), app.my_taught_student_ids(),
  app.my_class_group_ids(), app.my_examined_session_ids() from public, anon;
grant execute on function app.my_center(public.member_role[]), app.my_taught_group_ids(), app.my_taught_student_ids(),
  app.my_class_group_ids(), app.my_examined_session_ids() to authenticated;

alter policy activities_select on public.activities
  using ((center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())) or student_id = any (array(select app.my_taught_student_ids()))) and (type <> 'payment' or center_id = (select app.my_center('{owner,admin}')) or student_id = any (array(select app.my_student_ids()))));
alter policy ai_limit_defaults_select on public.ai_limit_defaults
  using ((select app.is_platform_admin()));
alter policy ai_model_prices_select on public.ai_model_prices
  using ((select app.is_platform_admin()));
alter policy ai_plans_select on public.ai_plans
  using ((select app.is_platform_admin()));
alter policy ai_requests_select on public.ai_requests
  using (center_id = (select app.my_center('{owner,admin}')));
alter policy announcements_select on public.announcements
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or created_by = (select app.acting_membership()) or group_id = any (array(select app.my_taught_group_ids())));
alter policy assignment_weights_select on public.assignment_weights
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) OR center_id = (select app.my_center('{mentor}')));
alter policy attendance_select on public.attendance_records
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())) or student_id = any (array(select app.my_taught_student_ids())));
alter policy audit_select on public.audit_log
  using ((center_id IS NOT NULL) AND center_id = (select app.my_center('{owner}')));
alter policy branches_select on public.branches
  using (center_id = (select app.my_center()));
alter policy branches_write on public.branches
  using (center_id = (select app.my_center('{owner,admin}')))
  with check (center_id = (select app.my_center('{owner,admin}')));
alter policy center_ai_limits_select on public.center_ai_limits
  using (center_id = (select app.my_center('{owner,admin}')) OR (select app.is_platform_admin()));
alter policy centers_select on public.centers
  using (id = (select app.my_center()));
alter policy coin_adjusters_select on public.coin_adjusters
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or membership_id = (select app.acting_membership()));
alter policy coin_ledger_select on public.coin_ledger
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())) or student_id = any (array(select app.my_taught_student_ids())));
alter policy coin_redemptions_select on public.coin_redemptions
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())) or student_id = any (array(select app.my_taught_student_ids())));
alter policy coin_shop_items_select on public.coin_shop_items
  using (center_id = (select app.my_center()));
alter policy courses_select on public.courses
  using (center_id = (select app.my_center()));
alter policy courses_write on public.courses
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')))
  with check (center_id = (select app.my_center('{owner,admin,academic_manager}')));
alter policy discount_rules_select on public.discount_rules
  using (center_id = (select app.my_center('{owner,admin}')));
alter policy enrollment_fee_changes_select on public.enrollment_fee_changes
  using (center_id = (select app.my_center('{owner,admin}')));
alter policy enrollments_select on public.enrollments
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())) or group_id = any (array(select app.my_taught_group_ids())));
alter policy enrollments_update on public.enrollments
  using (center_id = (select app.my_center('{owner,admin}')))
  with check (center_id = (select app.my_center('{owner,admin}')));
alter policy expenses_select on public.expenses
  using (center_id = (select app.my_center('{owner}')));
alter policy slots_select on public.group_schedule_slots
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or group_id = any (array(select app.my_taught_group_ids())) or group_id = any (array(select app.my_class_group_ids())));
alter policy slots_write on public.group_schedule_slots
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')))
  with check (center_id = (select app.my_center('{owner,admin,academic_manager}')));
alter policy groups_select on public.groups
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or id = any (array(select app.my_taught_group_ids())) or id = any (array(select app.my_class_group_ids())));
alter policy groups_write on public.groups
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')))
  with check (center_id = (select app.my_center('{owner,admin,academic_manager}')));
alter policy guardians_select on public.guardians
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())));
alter policy guardians_write on public.guardians
  using (center_id = (select app.my_center('{owner,admin}')))
  with check (center_id = (select app.my_center('{owner,admin}')));
alter policy homework_select on public.homework
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or group_id = any (array(select app.my_taught_group_ids())) or group_id = any (array(select app.my_class_group_ids())));
alter policy invoice_credits_select on public.invoice_credits
  using (center_id = (select app.my_center('{owner,admin}')) or student_id = any (array(select app.my_student_ids())));
alter policy invoices_select on public.invoices
  using (center_id = (select app.my_center('{owner,admin}')) or student_id = any (array(select app.my_student_ids())));
alter policy lead_events_select on public.lead_events
  using (center_id = (select app.my_center('{owner,admin}')));
alter policy leads_select on public.leads
  using (center_id = (select app.my_center('{owner,admin}')));
alter policy lessons_select on public.lessons
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or group_id = any (array(select app.my_taught_group_ids())) or group_id = any (array(select app.my_class_group_ids())));
alter policy lessons_write on public.lessons
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')))
  with check (center_id = (select app.my_center('{owner,admin,academic_manager}')));
alter policy library_answer_keys_select on public.library_answer_keys
  using ((select app.is_platform_admin()) OR ((select app.is_any_staff()) AND (EXISTS (select 1 FROM public.library_items i WHERE ((i.id = library_answer_keys.item_id) AND (i.status = 'published'::text))))));
alter policy library_items_select on public.library_items
  using ((status = 'published'::text) OR (select app.is_platform_admin()));
alter policy library_test_keys_select on public.library_test_keys
  using ((select app.is_platform_admin()));
alter policy library_tests_select on public.library_tests
  using (((status = 'published'::text) AND (select app.is_any_staff())) OR (select app.is_platform_admin()));
alter policy memberships_select on public.memberships
  using (user_id = (select auth.uid()) or center_id = (select app.my_center('{owner,admin,academic_manager}')));
alter policy mock_attempts_select on public.mock_attempts
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_taught_student_ids())) or mock_session_id = any (array(select app.my_examined_session_ids())));
alter policy mock_incidents_select on public.mock_incidents
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) OR app.can_invigilate(mock_session_id));
alter policy mock_results_select on public.mock_results
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_taught_student_ids())) or mock_session_id = any (array(select app.my_examined_session_ids())) or (released_at is not null and student_id = any (array(select app.my_student_ids()))));
alter policy mock_sessions_select on public.mock_sessions
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or group_id = any (array(select app.my_taught_group_ids())) or group_id = any (array(select app.my_class_group_ids())));
alter policy notifications_select on public.notifications
  using (recipient_id = any (array(select m.id from public.memberships m where m.user_id = (select auth.uid()))));
alter policy notifications_update on public.notifications
  using (recipient_id = any (array(select m.id from public.memberships m where m.user_id = (select auth.uid()))))
  with check (recipient_id = any (array(select m.id from public.memberships m where m.user_id = (select auth.uid()))));
alter policy pay_adjustments_select on public.pay_adjustments
  using (center_id = (select app.my_center('{owner,admin}')) OR member_id = (select app.acting_membership()));
alter policy pay_rules_select on public.pay_rules
  using (center_id = (select app.my_center('{owner,admin}')) OR member_id = (select app.acting_membership()));
alter policy payme_transactions_select on public.payme_transactions
  using (center_id = (select app.my_center('{owner,admin}')));
alter policy payments_select on public.payments
  using (center_id = (select app.my_center('{owner,admin}')) or student_id = any (array(select app.my_student_ids())));
alter policy payroll_months_select on public.payroll_months
  using (center_id = (select app.my_center('{owner,admin,academic_manager,mentor}')));
alter policy payslips_select on public.payslips
  using (center_id = (select app.my_center('{owner,admin}')) OR member_id = (select app.acting_membership()));
alter policy practice_attempts_select on public.practice_attempts
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())) or student_id = any (array(select app.my_taught_student_ids())));
alter policy profiles_self on public.profiles
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
alter policy rooms_select on public.rooms
  using (center_id = (select app.my_center()));
alter policy rooms_write on public.rooms
  using (center_id = (select app.my_center('{owner,admin}')))
  with check (center_id = (select app.my_center('{owner,admin}')));
alter policy listening_audio_delete on storage.objects
  using ((bucket_id = 'listening-audio'::text) AND (owner = (select auth.uid())) AND app.can_make_audio(name) AND app.audio_unused(name));
alter policy speaking_answers_delete on storage.objects
  using ((bucket_id = 'speaking-answers'::text) AND (owner = (select auth.uid())) AND app.can_record_speaking(name));
alter policy student_comments_select on public.student_comments
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_taught_student_ids())));
alter policy students_select on public.students
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or id = any (array(select app.my_student_ids())) or id = any (array(select app.my_taught_student_ids())));
alter policy students_update on public.students
  using (center_id = (select app.my_center('{owner,admin}')))
  with check (center_id = (select app.my_center('{owner,admin}')));
alter policy study_weeks_select on public.study_weeks
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())) or student_id = any (array(select app.my_taught_student_ids())));
alter policy submissions_select on public.submissions
  using (center_id = (select app.my_center('{owner,admin,academic_manager}')) or student_id = any (array(select app.my_student_ids())) or student_id = any (array(select app.my_taught_student_ids())));
alter policy telegram_links_select on public.telegram_links
  using (center_id = (select app.my_center('{owner,admin}')));

-- =====================================================================
-- 3. Invitation codes
-- =====================================================================
-- A code is the invitation: whoever holds it gets the role. Every member of
-- staff could read every code of the centre through the API, so an academic
-- manager could take an unused owner or administrator invitation. Only the
-- people who may issue an invitation may now see its code.
revoke select on public.memberships from authenticated;
grant select (id, center_id, user_id, role, status, branch_id, full_name, email, phone, invited_by, created_at, invite_expires_at)
  on public.memberships to authenticated;

-- An owner sees every open code. An administrator sees those of mentors,
-- academic managers, students and parents, but not a mentor or academic
-- manager invitation an owner made (accept_invite trusts those, 0079).
create function public.invite_codes(p_center uuid)
returns table (membership_id uuid, invite_code text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  return query
  select m.id, m.invite_code from public.memberships m
   where m.center_id = p_center and m.status = 'invited' and m.invite_code is not null
     and (app.has_role(p_center, '{owner}')
          or m.role in ('student', 'parent')
          or (m.role in ('mentor', 'academic_manager')
              and not exists (select 1 from public.memberships o where o.id = m.invited_by and o.role = 'owner')));
end $$;
revoke execute on function public.invite_codes(uuid) from public, anon;
grant execute on function public.invite_codes(uuid) to authenticated;

-- A new code is a new invitation, by the person who asked for it. Before, an
-- administrator could renew an owner's mentor invitation and accept it
-- themselves, which 0079 forbids.
create or replace function public.reissue_invite(p_membership uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_m public.memberships; v_code text;
begin
  select * into v_m from public.memberships where id = p_membership for update;
  if v_m.id is null or not app.is_admin(v_m.center_id) then perform app.forbid(); end if;
  if v_m.role in ('owner','admin') and not app.has_role(v_m.center_id, '{owner}') then
    perform app.forbid('only the owner can invite owners or admins');
  end if;
  if v_m.status <> 'invited' or v_m.user_id is not null then raise exception 'this invitation was already accepted'; end if;
  v_code := upper(encode(extensions.gen_random_bytes(6), 'hex'));
  update public.memberships set invite_code = v_code, invite_expires_at = now() + app.invite_ttl(),
         invited_by = app.my_staff_membership(v_m.center_id)
   where id = p_membership;
  return v_code;
end $$;

-- =====================================================================
-- 4. A provider's transaction id belongs to the provider's webhook
-- =====================================================================
-- An administrator could pass any id: with another centre's id they got that
-- centre's payment id and receipt number back, and a made-up id could take
-- the place of a real payment still to come.
create or replace function public.record_payment(
  p_invoice uuid, p_amount bigint, p_method public.payment_method, p_note text default null,
  p_provider_txn_id text default null, p_paid_at timestamptz default now())
returns table (payment_id uuid, receipt_no text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_inv public.invoices; v_paid bigint; v_seq bigint; v_receipt text; v_id uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.id is null then perform app.forbid(); end if;
  if not (app.is_admin(v_inv.center_id) or app.is_service()) then perform app.forbid(); end if;
  if p_provider_txn_id is not null and not app.is_service() then perform app.forbid('only the payment provider can set a transaction id'); end if;
  if v_inv.status <> 'open' then raise exception 'invoice is void'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be positive'; end if;

  -- Webhook retry: same provider transaction already recorded → return it.
  if p_provider_txn_id is not null then
    return query select p.id, p.receipt_no from public.payments p
                 where p.method = p_method and p.provider_txn_id = p_provider_txn_id and p.invoice_id = p_invoice;
    if found then return; end if;
    if exists (select 1 from public.payments p where p.method = p_method and p.provider_txn_id = p_provider_txn_id) then
      raise exception 'this transaction is recorded for another invoice';
    end if;
  end if;

  v_paid := app.invoice_settled(p_invoice);  -- cash net of refunds, plus credits (0048)
  if p_amount > v_inv.amount - v_paid then
    raise exception 'amount % exceeds the remaining balance %', p_amount, v_inv.amount - v_paid;
  end if;

  update public.centers set receipt_seq = receipt_seq + 1 where id = v_inv.center_id
  returning receipt_seq into v_seq;
  v_receipt := 'R-' || lpad(v_seq::text, 6, '0');

  insert into public.payments (center_id, student_id, invoice_id, kind, amount, method,
                               provider_txn_id, receipt_no, received_by, note, paid_at)
  values (v_inv.center_id, v_inv.student_id, p_invoice, 'payment', p_amount, p_method,
          p_provider_txn_id, v_receipt, app.my_staff_membership(v_inv.center_id), p_note, p_paid_at)
  returning id into v_id;

  perform app.add_activity(v_inv.center_id, v_inv.student_id, 'payment', 'Payment received',
                           p_amount || ' UZS · ' || p_method || ' · ' || v_receipt,
                           app.my_staff_membership(v_inv.center_id), v_id);
  return query select v_id, v_receipt;
end $$;

-- =====================================================================
-- 5. Grants nobody needs
-- =====================================================================
-- Row level security does not cover TRUNCATE, and nothing in the app uses it.
revoke truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate on tables from anon, authenticated;
-- Trigger functions run without anyone being allowed to call them.
revoke execute on function app.notify_attendance(), app.notify_invoice(), app.notify_payment(), app.notify_homework(),
  app.notify_lesson_change(), app.notify_mock_scheduled(), app.notify_review(), app.notify_mock_released(),
  app.coin_adjusters_audit() from public, anon;
revoke execute on function app.is_any_staff() from public, anon;
grant execute on function app.is_any_staff() to authenticated;

-- Of a notification its owner may only change whether it is read.
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Links between rows of one centre that did not say so. Only our own
-- functions write them, always within a centre; now the database insists.
alter table public.payments add constraint payments_id_center_id_key unique (id, center_id);
alter table public.payments drop constraint payments_refund_of_fkey,
  add constraint payments_refund_of_fkey foreign key (refund_of, center_id) references public.payments (id, center_id);
alter table public.memberships drop constraint memberships_invited_by_fkey,
  add constraint memberships_invited_by_fkey foreign key (invited_by, center_id) references public.memberships (id, center_id);
alter table public.invoice_credits drop constraint invoice_credits_reverses_fkey,
  add constraint invoice_credits_reverses_fkey foreign key (reverses, center_id) references public.invoice_credits (id, center_id);
alter table public.payme_transactions drop constraint payme_transactions_payment_id_fkey, drop constraint payme_transactions_refund_id_fkey,
  add constraint payme_transactions_payment_id_fkey foreign key (payment_id, center_id) references public.payments (id, center_id),
  add constraint payme_transactions_refund_id_fkey foreign key (refund_id, center_id) references public.payments (id, center_id);

-- =====================================================================
-- 6. Indexes
-- =====================================================================
-- One centre's rows, in the order its pages ask for them.
create index attendance_records_center_idx on public.attendance_records (center_id, marked_at);
create index activities_center_idx on public.activities (center_id, occurred_at desc);
create index invoices_center_idx on public.invoices (center_id, due_date);
create index payments_center_idx on public.payments (center_id, paid_at desc);
create index lessons_center_idx on public.lessons (center_id, starts_at);
create index homework_center_idx on public.homework (center_id, due_at desc);
create index submissions_center_idx on public.submissions (center_id, status);
create index practice_attempts_center_idx on public.practice_attempts (center_id, created_at desc);
create index mock_results_center_idx on public.mock_results (center_id);
create index guardians_center_idx on public.guardians (center_id);
create index enrollments_center_idx on public.enrollments (center_id, status);
-- The student list reads every student's homework and last activity: with these
-- columns in the index it does not have to open the rows.
drop index public.submissions_student_idx, public.activities_student_idx;
create index submissions_student_idx on public.submissions (student_id) include (center_id, status);
create index activities_student_idx on public.activities (student_id, occurred_at desc) include (center_id, type);

-- Foreign keys without an index: deleting or changing the row they point at
-- had to read the whole table.
create index activities_actor_id_fkx on public.activities (actor_id, center_id);
create index ai_limit_defaults_default_plan_code_fkx on public.ai_limit_defaults (default_plan_code);
create index announcements_created_by_fkx on public.announcements (created_by, center_id);
create index announcements_group_id_fkx on public.announcements (group_id, center_id);
create index assessment_jobs_engine_version_fkx on public.assessment_jobs (engine_version);
create index assessment_jobs_requested_by_fkx on public.assessment_jobs (requested_by, center_id);
create index assessment_jobs_submission_id_fkx on public.assessment_jobs (submission_id, center_id);
create index assessment_releases_assessment_id_fkx on public.assessment_releases (assessment_id, center_id);
create index assessment_releases_released_by_fkx on public.assessment_releases (released_by, center_id);
create index assignment_weights_updated_by_fkx on public.assignment_weights (updated_by, center_id);
create index assignments_approved_by_fkx on public.assignments (approved_by, center_id);
create index assignments_center_id_fkx on public.assignments (center_id);
create index assignments_created_by_fkx on public.assignments (created_by, center_id);
create index attendance_records_marked_by_fkx on public.attendance_records (marked_by, center_id);
create index center_ai_limits_plan_code_fkx on public.center_ai_limits (plan_code);
create index coin_adjusters_center_id_fkx on public.coin_adjusters (center_id);
create index coin_adjusters_granted_by_fkx on public.coin_adjusters (granted_by, center_id);
create index coin_ledger_created_by_fkx on public.coin_ledger (created_by, center_id);
create index coin_redemptions_center_id_fkx on public.coin_redemptions (center_id);
create index coin_redemptions_credit_id_fkx on public.coin_redemptions (credit_id, center_id);
create index coin_redemptions_decided_by_fkx on public.coin_redemptions (decided_by, center_id);
create index coin_redemptions_item_id_fkx on public.coin_redemptions (item_id, center_id);
create index coin_redemptions_student_id_fkx on public.coin_redemptions (student_id, center_id);
create index coin_shop_items_center_id_fkx on public.coin_shop_items (center_id);
create index enrollment_fee_changes_actor_id_fkx on public.enrollment_fee_changes (actor_id, center_id);
create index enrollment_fee_changes_center_id_fkx on public.enrollment_fee_changes (center_id);
create index enrollments_ended_by_fkx on public.enrollments (ended_by, center_id);
create index enrollments_group_id_fkx on public.enrollments (group_id, center_id);
create index enrollments_student_id_fkx on public.enrollments (student_id, center_id);
create index enrollments_transferred_from_fkx on public.enrollments (transferred_from, center_id);
create index expenses_center_id_fkx on public.expenses (center_id);
create index expenses_corrects_fkx on public.expenses (corrects, center_id);
create index expenses_created_by_fkx on public.expenses (created_by, center_id);
create index expenses_replaced_by_fkx on public.expenses (replaced_by, center_id);
create index expenses_voided_by_fkx on public.expenses (voided_by, center_id);
create index group_schedule_slots_group_id_fkx on public.group_schedule_slots (group_id, center_id);
create index group_schedule_slots_room_id_fkx on public.group_schedule_slots (room_id, center_id);
create index groups_branch_id_fkx on public.groups (branch_id, center_id);
create index groups_course_id_fkx on public.groups (course_id, center_id);
create index groups_mentor_id_fkx on public.groups (mentor_id, center_id);
create index groups_room_id_fkx on public.groups (room_id, center_id);
create index homework_assigned_by_fkx on public.homework (assigned_by, center_id);
create index homework_assignment_id_fkx on public.homework (assignment_id, center_id);
create index invoice_credits_actor_id_fkx on public.invoice_credits (actor_id, center_id);
create index invoice_credits_center_id_fkx on public.invoice_credits (center_id);
create index invoice_credits_reverses_fkx on public.invoice_credits (reverses, center_id);
create index invoice_credits_student_id_fkx on public.invoice_credits (student_id, center_id);
create index invoices_enrollment_id_fkx on public.invoices (enrollment_id, center_id);
create index invoices_voided_by_fkx on public.invoices (voided_by, center_id);
create index lead_events_actor_id_fkx on public.lead_events (actor_id, center_id);
create index leads_assigned_to_fkx on public.leads (assigned_to, center_id);
create index leads_branch_id_fkx on public.leads (branch_id, center_id);
create index leads_course_id_fkx on public.leads (course_id, center_id);
create index leads_student_id_fkx on public.leads (student_id, center_id);
create index leads_trial_lesson_id_fkx on public.leads (trial_lesson_id, center_id);
create index lessons_mentor_id_fkx on public.lessons (mentor_id, center_id);
create index lessons_room_id_fkx on public.lessons (room_id, center_id);
create index library_items_created_by_fkx on public.library_items (created_by);
create index library_tests_created_by_fkx on public.library_tests (created_by);
create index memberships_branch_id_fkx on public.memberships (branch_id, center_id);
create index memberships_center_id_fkx on public.memberships (center_id);
create index memberships_invited_by_fkx on public.memberships (invited_by, center_id);
create index memberships_user_id_fkx on public.memberships (user_id);
create index mock_attempts_student_id_fkx on public.mock_attempts (student_id, center_id);
create index mock_attempts_test_id_fkx on public.mock_attempts (test_id);
create index mock_incidents_center_id_fkx on public.mock_incidents (center_id);
create index mock_incidents_recorded_by_fkx on public.mock_incidents (recorded_by, center_id);
create index mock_incidents_student_id_fkx on public.mock_incidents (student_id, center_id);
create index mock_results_student_id_fkx on public.mock_results (student_id, center_id);
create index mock_sessions_center_id_fkx on public.mock_sessions (center_id);
create index mock_sessions_examiner_id_fkx on public.mock_sessions (examiner_id, center_id);
create index mock_sessions_group_id_fkx on public.mock_sessions (group_id, center_id);
create index mock_sessions_listening_test_id_fkx on public.mock_sessions (listening_test_id);
create index mock_sessions_reading_test_id_fkx on public.mock_sessions (reading_test_id);
create index mock_sessions_room_id_fkx on public.mock_sessions (room_id, center_id);
create index pay_adjustments_center_id_fkx on public.pay_adjustments (center_id);
create index pay_adjustments_created_by_fkx on public.pay_adjustments (created_by, center_id);
create index pay_adjustments_member_id_fkx on public.pay_adjustments (member_id, center_id);
create index pay_adjustments_voided_by_fkx on public.pay_adjustments (voided_by, center_id);
create index pay_rules_created_by_fkx on public.pay_rules (created_by, center_id);
create index pay_rules_group_id_fkx on public.pay_rules (group_id, center_id);
create index pay_rules_member_id_fkx on public.pay_rules (member_id, center_id);
create index payme_accounts_updated_by_fkx on public.payme_accounts (updated_by, center_id);
create index payme_transactions_payment_id_fkx on public.payme_transactions (payment_id, center_id);
create index payme_transactions_refund_id_fkx on public.payme_transactions (refund_id, center_id);
create index payme_transactions_student_id_fkx on public.payme_transactions (student_id, center_id);
create index payments_received_by_fkx on public.payments (received_by, center_id);
create index payments_refund_of_fkx on public.payments (refund_of, center_id);
create index payroll_months_approved_by_fkx on public.payroll_months (approved_by, center_id);
create index payslips_expense_id_fkx on public.payslips (expense_id, center_id);
create index payslips_member_id_fkx on public.payslips (member_id, center_id);
create index practice_attempts_item_id_fkx on public.practice_attempts (item_id);
create index rooms_center_id_fkx on public.rooms (center_id);
create index student_comments_author_id_fkx on public.student_comments (author_id, center_id);
create index students_branch_id_fkx on public.students (branch_id, center_id);
create index study_weeks_bonus_entry_fkx on public.study_weeks (bonus_entry, center_id);
create index submission_assessments_based_on_fkx on public.submission_assessments (based_on, center_id);
create index submission_assessments_created_by_fkx on public.submission_assessments (created_by, center_id);
create index submissions_reviewed_by_fkx on public.submissions (reviewed_by, center_id);
create index telegram_link_tokens_created_by_fkx on public.telegram_link_tokens (created_by, center_id);
create index telegram_links_membership_id_fkx on public.telegram_links (membership_id, center_id);
create index telegram_links_revoked_by_fkx on public.telegram_links (revoked_by, center_id);
create index telegram_outbox_link_id_fkx on public.telegram_outbox (link_id, center_id);

-- =====================================================================
-- 7. Slow at the size of a real centre (docs/LOAD-TEST.md)
-- =====================================================================
-- Postgres compiles a query to machine code when it expects a lot of work,
-- and with row level security it always expects far more than there is: the
-- centre report spent 1.1 of its 1.2 seconds compiling. No query here is long
-- enough to earn that back. Holds for new connections.
do $$ begin
  execute format('alter database %I set jit = off', current_database());
exception when insufficient_privilege then
  raise warning '0088: jit is still on; the owner of the database has to run: alter database % set jit = off', current_database();
end $$;

-- "At risk": attendance was read three times for every student, and all of it
-- again for each of the five places that ask for it. Now it is read twice,
-- once. The rest of the function stays as it is.
do $$
declare v_def text := pg_get_functiondef('app.risk_rows(uuid, date, boolean)'::regprocedure);
        v_from int := strpos(v_def, '      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id, w');
        v_to int := strpos(v_def, E'\n  ), hw as (');
        v_new text := $new$      p.marked, p.attended
    from st
    cross join lateral (
      select count(*)::int as marked, (count(*) filter (where a.status in ('present', 'late')))::int as attended
      from public.attendance_records a join public.lessons l on l.id = a.lesson_id, w
      where a.student_id = st.id and l.status = 'held' and a.status <> 'excused'
        and l.starts_at >= w.since and l.starts_at < w.till) p$new$;
begin
  if v_from = 0 or v_to < v_from or strpos(v_def, '), att as (') = 0 then raise exception '0088: app.risk_rows is not the version this expects'; end if;
  v_def := substr(v_def, 1, v_from - 1) || v_new || substr(v_def, v_to);
  execute replace(v_def, '), att as (', '), att as materialized (');
end $$;
