-- Rollback of 0088_hardening. Restores the schema exactly as it was after
-- 0082 (checked by supabase/tests/46_hardening.sh). Revert the app at the
-- same time: the newer app asks invite_codes().
--
-- AFTER THIS any member of staff can read invitation codes again, and pages
-- over a few hundred rows are slow. No data is lost.

-- the policies, back to one question per row
alter policy activities_select on public.activities
  using (app.can_see_student(student_id) AND ((type <> 'payment'::activity_type) OR app.can_see_finance(student_id)));
alter policy ai_limit_defaults_select on public.ai_limit_defaults
  using (app.is_any_staff() OR app.is_platform_admin());
alter policy ai_model_prices_select on public.ai_model_prices
  using (app.is_any_staff() OR app.is_platform_admin());
alter policy ai_plans_select on public.ai_plans
  using (app.is_platform_admin());
alter policy ai_requests_select on public.ai_requests
  using (app.is_admin(center_id));
alter policy announcements_select on public.announcements
  using (app.is_staff(center_id) OR (created_by = app.my_staff_membership(center_id)) OR ((group_id IS NOT NULL) AND app.is_mentor_of_group(group_id)));
alter policy assignment_weights_select on public.assignment_weights
  using (app.is_staff(center_id) OR app.has_role(center_id, '{mentor}'::member_role[]));
alter policy attendance_select on public.attendance_records
  using (app.can_see_student(student_id));
alter policy audit_select on public.audit_log
  using ((center_id IS NOT NULL) AND app.has_role(center_id, '{owner}'::member_role[]));
alter policy branches_select on public.branches
  using (app.is_member(center_id));
alter policy branches_write on public.branches
  using (app.is_admin(center_id))
  with check (app.is_admin(center_id));
alter policy center_ai_limits_select on public.center_ai_limits
  using (app.is_admin(center_id) OR app.is_platform_admin());
alter policy centers_select on public.centers
  using (app.is_member(id));
alter policy coin_adjusters_select on public.coin_adjusters
  using (app.is_staff(center_id) OR (membership_id = app.acting_membership()));
alter policy coin_ledger_select on public.coin_ledger
  using (app.can_see_student(student_id));
alter policy coin_redemptions_select on public.coin_redemptions
  using (app.can_see_student(student_id));
alter policy coin_shop_items_select on public.coin_shop_items
  using (app.is_member(center_id));
alter policy courses_select on public.courses
  using (app.is_member(center_id));
alter policy courses_write on public.courses
  using (app.is_staff(center_id))
  with check (app.is_staff(center_id));
alter policy discount_rules_select on public.discount_rules
  using (app.is_admin(center_id));
alter policy enrollment_fee_changes_select on public.enrollment_fee_changes
  using (app.is_admin(center_id));
alter policy enrollments_select on public.enrollments
  using (app.is_staff(center_id) OR app.can_see_finance(student_id) OR app.is_mentor_of_group(group_id));
alter policy enrollments_update on public.enrollments
  using (app.is_admin(center_id))
  with check (app.is_admin(center_id));
alter policy expenses_select on public.expenses
  using (app.has_role(center_id, '{owner}'::member_role[]));
alter policy slots_select on public.group_schedule_slots
  using (app.can_see_group(group_id));
alter policy slots_write on public.group_schedule_slots
  using (app.is_staff(center_id))
  with check (app.is_staff(center_id));
alter policy groups_select on public.groups
  using (app.can_see_group(id));
alter policy groups_write on public.groups
  using (app.is_staff(center_id))
  with check (app.is_staff(center_id));
alter policy guardians_select on public.guardians
  using (app.is_staff(center_id) OR (student_id IN (select app.my_student_ids() AS my_student_ids)));
alter policy guardians_write on public.guardians
  using (app.is_admin(center_id))
  with check (app.is_admin(center_id));
alter policy homework_select on public.homework
  using (app.can_see_group(group_id));
alter policy invoice_credits_select on public.invoice_credits
  using (app.can_see_finance(student_id));
alter policy invoices_select on public.invoices
  using (app.can_see_finance(student_id));
alter policy lead_events_select on public.lead_events
  using (app.is_admin(center_id));
alter policy leads_select on public.leads
  using (app.is_admin(center_id));
alter policy lessons_select on public.lessons
  using (app.can_see_group(group_id));
alter policy lessons_write on public.lessons
  using (app.is_staff(center_id))
  with check (app.is_staff(center_id));
alter policy library_answer_keys_select on public.library_answer_keys
  using (app.is_platform_admin() OR (app.is_any_staff() AND (EXISTS (select 1 FROM public.library_items i WHERE ((i.id = library_answer_keys.item_id) AND (i.status = 'published'::text))))));
alter policy library_items_select on public.library_items
  using ((status = 'published'::text) OR app.is_platform_admin());
alter policy library_test_keys_select on public.library_test_keys
  using (app.is_platform_admin());
alter policy library_tests_select on public.library_tests
  using (((status = 'published'::text) AND app.is_any_staff()) OR app.is_platform_admin());
alter policy memberships_select on public.memberships
  using ((user_id = auth.uid()) OR app.is_staff(center_id));
alter policy mock_attempts_select on public.mock_attempts
  using (app.is_staff(center_id) OR app.is_mentor_of_student(student_id) OR (EXISTS (select 1 FROM public.mock_sessions ms WHERE ((ms.id = mock_attempts.mock_session_id) AND (ms.examiner_id = app.my_membership(ms.center_id, 'mentor'::member_role))))));
alter policy mock_incidents_select on public.mock_incidents
  using (app.is_staff(center_id) OR app.can_invigilate(mock_session_id));
alter policy mock_results_select on public.mock_results
  using (app.is_staff(center_id) OR app.is_mentor_of_student(student_id) OR (EXISTS (select 1 FROM public.mock_sessions ms WHERE ((ms.id = mock_results.mock_session_id) AND (ms.examiner_id = app.my_membership(ms.center_id, 'mentor'::member_role))))) OR ((released_at IS NOT NULL) AND (student_id IN (select app.my_student_ids() AS my_student_ids))));
alter policy mock_sessions_select on public.mock_sessions
  using (app.is_staff(center_id) OR ((group_id IS NOT NULL) AND app.can_see_group(group_id)));
alter policy notifications_select on public.notifications
  using (recipient_id IN (select m.id FROM public.memberships m WHERE (m.user_id = auth.uid())));
alter policy notifications_update on public.notifications
  using (recipient_id IN (select m.id FROM public.memberships m WHERE (m.user_id = auth.uid())))
  with check (recipient_id IN (select m.id FROM public.memberships m WHERE (m.user_id = auth.uid())));
alter policy pay_adjustments_select on public.pay_adjustments
  using (app.is_admin(center_id) OR app.is_my_membership(member_id));
alter policy pay_rules_select on public.pay_rules
  using (app.is_admin(center_id) OR app.is_my_membership(member_id));
alter policy payme_transactions_select on public.payme_transactions
  using (app.is_admin(center_id));
alter policy payments_select on public.payments
  using (app.can_see_finance(student_id));
alter policy payroll_months_select on public.payroll_months
  using (app.has_role(center_id, '{owner,admin,academic_manager,mentor}'::member_role[]));
alter policy payslips_select on public.payslips
  using (app.is_admin(center_id) OR app.is_my_membership(member_id));
alter policy practice_attempts_select on public.practice_attempts
  using (app.can_see_student(student_id));
alter policy profiles_self on public.profiles
  using (id = auth.uid())
  with check (id = auth.uid());
alter policy rooms_select on public.rooms
  using (app.is_member(center_id));
alter policy rooms_write on public.rooms
  using (app.is_admin(center_id))
  with check (app.is_admin(center_id));
alter policy listening_audio_delete on storage.objects
  using ((bucket_id = 'listening-audio'::text) AND (owner = auth.uid()) AND app.can_make_audio(name) AND app.audio_unused(name));
alter policy speaking_answers_delete on storage.objects
  using ((bucket_id = 'speaking-answers'::text) AND (owner = auth.uid()) AND app.can_record_speaking(name));
alter policy student_comments_select on public.student_comments
  using (app.is_staff(center_id) OR app.is_mentor_of_student(student_id));
alter policy students_select on public.students
  using (app.is_staff(center_id) OR (id IN (select app.my_student_ids() AS my_student_ids)) OR app.is_mentor_of_student(id));
alter policy students_update on public.students
  using (app.is_admin(center_id))
  with check (app.is_admin(center_id));
alter policy study_weeks_select on public.study_weeks
  using (app.can_see_student(student_id));
alter policy submissions_select on public.submissions
  using (app.can_see_student(student_id));
alter policy telegram_links_select on public.telegram_links
  using (app.is_admin(center_id));
-- end of the policies

drop function app.my_center(public.member_role[]), app.my_taught_student_ids(), app.my_taught_group_ids(), app.my_class_group_ids(), app.my_examined_session_ids();

-- the helpers, as they were
CREATE OR REPLACE FUNCTION app.aal_ok()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', '') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status::text = 'verified');
$function$
;

CREATE OR REPLACE FUNCTION app.acting_membership()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION app.can_see_finance(p_student uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.students s
                 where s.id = p_student and app.is_admin(s.center_id))
      or p_student in (select app.my_student_ids());
$function$
;

CREATE OR REPLACE FUNCTION app.can_see_group(p_group uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.groups g where g.id = p_group and app.is_staff(g.center_id))
      or app.is_mentor_of_group(p_group)
      or exists (select 1 from public.enrollments e
                 where e.group_id = p_group and e.status = 'active'
                   and e.student_id in (select app.my_student_ids()));
$function$
;

CREATE OR REPLACE FUNCTION app.can_see_student(p_student uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.students s
                 where s.id = p_student and app.is_staff(s.center_id))
      or p_student in (select app.my_student_ids())
      or app.is_mentor_of_student(p_student);
$function$
;

CREATE OR REPLACE FUNCTION app.current_uid()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when app.aal_ok() then auth.uid() end;
$function$
;

CREATE OR REPLACE FUNCTION app.has_role(p_center uuid, p_roles member_role[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.memberships m
    where m.center_id = p_center
      and m.id = app.acting_membership()
      and m.status = 'active'
      and m.role = any (p_roles));
$function$
;

CREATE OR REPLACE FUNCTION app.is_admin(p_center uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.has_role(p_center, '{owner,admin}');
$function$
;

CREATE OR REPLACE FUNCTION app.is_member(p_center uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.memberships m
    where m.center_id = p_center and m.id = app.acting_membership() and m.status = 'active');
$function$
;

CREATE OR REPLACE FUNCTION app.is_mentor_of_group(p_group uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.groups g
    join public.memberships m on m.id = g.mentor_id
    where g.id = p_group and m.id = app.acting_membership() and m.status = 'active');
$function$
;

CREATE OR REPLACE FUNCTION app.is_mentor_of_student(p_student uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.enrollments e
    join public.groups g      on g.id = e.group_id
    join public.memberships m on m.id = g.mentor_id
    where e.student_id = p_student and e.status = 'active'
      and m.id = app.acting_membership() and m.status = 'active');
$function$
;

CREATE OR REPLACE FUNCTION app.is_staff(p_center uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.has_role(p_center, '{owner,admin,academic_manager}');
$function$
;

CREATE OR REPLACE FUNCTION app.my_student_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.id from public.students s
  join public.memberships m on m.id = s.membership_id
  where m.id = app.acting_membership() and m.status = 'active'
  union
  select g.student_id from public.guardians g
  join public.memberships m on m.id = g.membership_id
  where m.id = app.acting_membership() and m.status = 'active' and m.role = 'parent';
$function$
;

CREATE OR REPLACE FUNCTION app.session_key()
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when x.s ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then x.s::uuid
              else '00000000-0000-0000-0000-000000000000'::uuid end
  from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id' as s) x;
$function$
;

drop function public.invite_codes(uuid);
CREATE OR REPLACE FUNCTION public.record_payment(p_invoice uuid, p_amount bigint, p_method payment_method, p_note text DEFAULT NULL::text, p_provider_txn_id text DEFAULT NULL::text, p_paid_at timestamp with time zone DEFAULT now())
 RETURNS TABLE(payment_id uuid, receipt_no text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_inv public.invoices; v_paid bigint; v_seq bigint; v_receipt text; v_id uuid;
begin
  select * into v_inv from public.invoices where id = p_invoice for update;
  if v_inv.id is null then perform app.forbid(); end if;
  if not (app.is_admin(v_inv.center_id) or app.is_service()) then perform app.forbid(); end if;
  if v_inv.status <> 'open' then raise exception 'invoice is void'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be positive'; end if;

  -- Webhook retry: same provider transaction already recorded → return it.
  if p_provider_txn_id is not null then
    return query select p.id, p.receipt_no from public.payments p
                 where p.method = p_method and p.provider_txn_id = p_provider_txn_id;
    if found then return; end if;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.reissue_invite(p_membership uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_m public.memberships; v_code text;
begin
  select * into v_m from public.memberships where id = p_membership for update;
  if v_m.id is null or not app.is_admin(v_m.center_id) then perform app.forbid(); end if;
  if v_m.role in ('owner','admin') and not app.has_role(v_m.center_id, '{owner}') then
    perform app.forbid('only the owner can invite owners or admins');
  end if;
  if v_m.status <> 'invited' or v_m.user_id is not null then raise exception 'this invitation was already accepted'; end if;
  v_code := upper(encode(extensions.gen_random_bytes(6), 'hex'));
  update public.memberships set invite_code = v_code, invite_expires_at = now() + app.invite_ttl()
   where id = p_membership;
  return v_code;
end $function$
;

-- grants
revoke select (id, center_id, user_id, role, status, branch_id, full_name, email, phone, invited_by, created_at, invite_expires_at)
  on public.memberships from authenticated;
grant select on public.memberships to authenticated;
alter default privileges in schema public grant truncate on tables to anon, authenticated;
grant truncate on public.activities, public.ai_requests, public.assignment_keys, public.assignments, public.attendance_records, public.audit_log, public.branches, public.centers, public.courses, public.enrollments, public.expenses, public.group_schedule_slots, public.groups, public.guardians, public.homework, public.invoices, public.lessons, public.library_answer_keys, public.library_items, public.library_test_keys, public.library_tests, public.memberships, public.mock_attempts, public.mock_results, public.mock_sessions, public.notifications, public.payments, public.practice_attempts, public.profiles, public.rooms, public.students, public.study_weeks, public.submissions, public.telegram_links,
  public.coin_balances, public.group_overview, public.invoice_balances, public.mock_result_scores, public.student_overview to authenticated;
grant execute on function app.notify_attendance(), app.notify_invoice(), app.notify_payment(), app.notify_homework(),
  app.notify_lesson_change(), app.notify_mock_scheduled(), app.notify_review(), app.notify_mock_released(),
  app.coin_adjusters_audit(), app.is_any_staff() to public;
revoke execute on function app.is_any_staff() from authenticated;   -- through public again

revoke update (read_at) on public.notifications from authenticated;
grant update on public.notifications to authenticated;

-- links between rows of one centre
alter table public.payme_transactions drop constraint payme_transactions_payment_id_fkey, drop constraint payme_transactions_refund_id_fkey,
  add constraint payme_transactions_payment_id_fkey foreign key (payment_id) references public.payments (id),
  add constraint payme_transactions_refund_id_fkey foreign key (refund_id) references public.payments (id);
alter table public.invoice_credits drop constraint invoice_credits_reverses_fkey,
  add constraint invoice_credits_reverses_fkey foreign key (reverses) references public.invoice_credits (id);
alter table public.memberships drop constraint memberships_invited_by_fkey,
  add constraint memberships_invited_by_fkey foreign key (invited_by) references public.memberships (id);
alter table public.payments drop constraint payments_refund_of_fkey,
  add constraint payments_refund_of_fkey foreign key (refund_of) references public.payments (id);
alter table public.payments drop constraint payments_id_center_id_key;

do $$ begin
  execute format('alter database %I reset jit', current_database());
exception when insufficient_privilege then null;
end $$;
CREATE OR REPLACE FUNCTION app.risk_rows(p_center uuid, p_today date, p_finance boolean)
 RETURNS TABLE(student_id uuid, full_name text, group_id uuid, group_name text, mentor_id uuid, signals text[], absent_run integer, attended integer, marked integer, hw_missed integer, hw_due integer, overdue_balance bigint, overdue_days integer, mock_from numeric, mock_to numeric, mock_exam text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with c as (
    select coalesce(timezone, 'Asia/Tashkent') as tz from public.centers where id = p_center
  ), w as (
    select (p_today - 28)::timestamp at time zone c.tz as since, (p_today + 1)::timestamp at time zone c.tz as till from c
  ), st as (
    select distinct on (s.id) s.id, s.full_name, e.group_id, g.name as group_name, g.mentor_id
    from public.students s
    join public.enrollments e on e.student_id = s.id and e.status = 'active'
    join public.groups g on g.id = e.group_id
    where s.center_id = p_center and s.status = 'active'
    order by s.id, e.start_date desc
  ), att as (
    select st.id,
      -- consecutive absences from the latest marked lesson back (excused skipped)
      (select count(*) from (
         select a.status, sum(case when a.status in ('present', 'late') then 1 else 0 end)
                over (order by l.starts_at desc rows unbounded preceding) as seen_present
         from public.attendance_records a join public.lessons l on l.id = a.lesson_id
         where a.student_id = st.id and l.status = 'held' and a.status <> 'excused'
         order by l.starts_at desc limit 10) x
       where x.seen_present = 0 and x.status = 'absent')::int as absent_run,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id, w
        where a.student_id = st.id and l.status = 'held' and a.status <> 'excused'
          and l.starts_at >= w.since and l.starts_at < w.till)::int as marked,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id, w
        where a.student_id = st.id and l.status = 'held' and a.status in ('present', 'late')
          and l.starts_at >= w.since and l.starts_at < w.till)::int as attended
    from st
  ), hw as (
    select st.id,
      count(*)::int as due,
      count(*) filter (where not exists (select 1 from public.submissions sb
                        where sb.homework_id = h.id and sb.student_id = st.id and sb.status in ('submitted', 'reviewed')))::int as missed
    from st
    join public.homework h on h.group_id = st.group_id, w
    where h.due_at >= w.since and h.due_at < least(w.till, now())
    group by st.id
  ), pay as (
    select b.student_id, sum(b.balance)::bigint as balance, max(p_today - b.due_date)::int as days
    from public.invoice_balances b
    where p_finance and b.center_id = p_center and b.payment_status not in ('void', 'paid')
      and b.balance > 0 and b.due_date < p_today - 10
    group by b.student_id
  ), mk as (
    select st.id, x.exam,
      (array_agg(x.v order by x.released_at desc))[2] as prev,
      (array_agg(x.v order by x.released_at desc))[1] as last
    from st
    join lateral (
      select ms.exam::text as exam, r.released_at,
             case when ms.exam::text = 'multilevel' then r.overall_score::numeric else r.overall_band end as v
      from public.mock_result_scores r join public.mock_sessions ms on ms.id = r.mock_session_id
      where r.student_id = st.id and r.status = 'completed' and r.released_at is not null
      order by r.released_at desc limit 2) x on true
    group by st.id, x.exam
  ), mock_drop as (
    -- only when both of the last two results are of the same exam
    select mk.id, mk.exam, mk.prev, mk.last from mk
    where mk.prev is not null and mk.last is not null
      and mk.id not in (select id from mk group by id having count(*) > 1)
      and mk.last <= mk.prev - case when mk.exam = 'multilevel' then 5 else 0.5 end
      and exists (select 1 from public.mock_result_scores r where r.student_id = mk.id and r.released_at >= (select since from w))
  ), sig as (
    select st.*, att.absent_run, att.attended, att.marked, coalesce(hw.missed, 0) as hw_missed, coalesce(hw.due, 0) as hw_due,
           pay.balance, pay.days, md.prev, md.last, md.exam,
           array_remove(array[
             case when att.absent_run >= 2 then 'absences' end,
             case when att.marked >= 4 and att.attended * 10 < att.marked * 6 then 'attendance' end,
             case when coalesce(hw.missed, 0) >= 2 and hw.missed * 2 >= hw.due then 'homework' end,
             case when pay.balance is not null then 'payment' end,
             case when md.id is not null then 'mock' end], null) as signals
    from st
    join att on att.id = st.id
    left join hw on hw.id = st.id
    left join pay on pay.student_id = st.id
    left join mock_drop md on md.id = st.id
  )
  select id, full_name, group_id, group_name, mentor_id, signals, absent_run, attended, marked, hw_missed, hw_due,
         balance, days, prev, last, exam
  from sig
  where cardinality(signals) >= 2 or absent_run >= 3
  order by cardinality(signals) desc, absent_run desc, full_name;
$function$;

-- indexes
drop index public.submissions_student_idx, public.activities_student_idx;
create index submissions_student_idx on public.submissions (student_id);
create index activities_student_idx on public.activities (student_id, occurred_at desc);
drop index
  public.attendance_records_center_idx,
  public.activities_center_idx,
  public.invoices_center_idx,
  public.payments_center_idx,
  public.lessons_center_idx,
  public.homework_center_idx,
  public.submissions_center_idx,
  public.practice_attempts_center_idx,
  public.mock_results_center_idx,
  public.guardians_center_idx,
  public.enrollments_center_idx,
  public.activities_actor_id_fkx,
  public.ai_limit_defaults_default_plan_code_fkx,
  public.announcements_created_by_fkx,
  public.announcements_group_id_fkx,
  public.assessment_jobs_engine_version_fkx,
  public.assessment_jobs_requested_by_fkx,
  public.assessment_jobs_submission_id_fkx,
  public.assessment_releases_assessment_id_fkx,
  public.assessment_releases_released_by_fkx,
  public.assignment_weights_updated_by_fkx,
  public.assignments_approved_by_fkx,
  public.assignments_center_id_fkx,
  public.assignments_created_by_fkx,
  public.attendance_records_marked_by_fkx,
  public.center_ai_limits_plan_code_fkx,
  public.coin_adjusters_center_id_fkx,
  public.coin_adjusters_granted_by_fkx,
  public.coin_ledger_created_by_fkx,
  public.coin_redemptions_center_id_fkx,
  public.coin_redemptions_credit_id_fkx,
  public.coin_redemptions_decided_by_fkx,
  public.coin_redemptions_item_id_fkx,
  public.coin_redemptions_student_id_fkx,
  public.coin_shop_items_center_id_fkx,
  public.enrollment_fee_changes_actor_id_fkx,
  public.enrollment_fee_changes_center_id_fkx,
  public.enrollments_ended_by_fkx,
  public.enrollments_group_id_fkx,
  public.enrollments_student_id_fkx,
  public.enrollments_transferred_from_fkx,
  public.expenses_center_id_fkx,
  public.expenses_corrects_fkx,
  public.expenses_created_by_fkx,
  public.expenses_replaced_by_fkx,
  public.expenses_voided_by_fkx,
  public.group_schedule_slots_group_id_fkx,
  public.group_schedule_slots_room_id_fkx,
  public.groups_branch_id_fkx,
  public.groups_course_id_fkx,
  public.groups_mentor_id_fkx,
  public.groups_room_id_fkx,
  public.homework_assigned_by_fkx,
  public.homework_assignment_id_fkx,
  public.invoice_credits_actor_id_fkx,
  public.invoice_credits_center_id_fkx,
  public.invoice_credits_reverses_fkx,
  public.invoice_credits_student_id_fkx,
  public.invoices_enrollment_id_fkx,
  public.invoices_voided_by_fkx,
  public.lead_events_actor_id_fkx,
  public.leads_assigned_to_fkx,
  public.leads_branch_id_fkx,
  public.leads_course_id_fkx,
  public.leads_student_id_fkx,
  public.leads_trial_lesson_id_fkx,
  public.lessons_mentor_id_fkx,
  public.lessons_room_id_fkx,
  public.library_items_created_by_fkx,
  public.library_tests_created_by_fkx,
  public.memberships_branch_id_fkx,
  public.memberships_center_id_fkx,
  public.memberships_invited_by_fkx,
  public.memberships_user_id_fkx,
  public.mock_attempts_student_id_fkx,
  public.mock_attempts_test_id_fkx,
  public.mock_incidents_center_id_fkx,
  public.mock_incidents_recorded_by_fkx,
  public.mock_incidents_student_id_fkx,
  public.mock_results_student_id_fkx,
  public.mock_sessions_center_id_fkx,
  public.mock_sessions_examiner_id_fkx,
  public.mock_sessions_group_id_fkx,
  public.mock_sessions_listening_test_id_fkx,
  public.mock_sessions_reading_test_id_fkx,
  public.mock_sessions_room_id_fkx,
  public.pay_adjustments_center_id_fkx,
  public.pay_adjustments_created_by_fkx,
  public.pay_adjustments_member_id_fkx,
  public.pay_adjustments_voided_by_fkx,
  public.pay_rules_created_by_fkx,
  public.pay_rules_group_id_fkx,
  public.pay_rules_member_id_fkx,
  public.payme_accounts_updated_by_fkx,
  public.payme_transactions_payment_id_fkx,
  public.payme_transactions_refund_id_fkx,
  public.payme_transactions_student_id_fkx,
  public.payments_received_by_fkx,
  public.payments_refund_of_fkx,
  public.payroll_months_approved_by_fkx,
  public.payslips_expense_id_fkx,
  public.payslips_member_id_fkx,
  public.practice_attempts_item_id_fkx,
  public.rooms_center_id_fkx,
  public.student_comments_author_id_fkx,
  public.students_branch_id_fkx,
  public.study_weeks_bonus_entry_fkx,
  public.submission_assessments_based_on_fkx,
  public.submission_assessments_created_by_fkx,
  public.submissions_reviewed_by_fkx,
  public.telegram_link_tokens_created_by_fkx,
  public.telegram_links_membership_id_fkx,
  public.telegram_links_revoked_by_fkx,
  public.telegram_outbox_link_id_fkx;
