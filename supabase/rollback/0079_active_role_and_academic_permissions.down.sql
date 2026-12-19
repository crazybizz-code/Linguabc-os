-- Rollback of 0079_active_role_and_academic_permissions. Restores the schema
-- exactly as it was after 0078 (checked by supabase/tests/23_active_role.sh).
--
-- After this runs, the database again grants every person the union of all
-- of their memberships, and owners and admins can again do academic writes
-- through the API. Revert the app to the previous deploy with it.
--
-- DATA LOSS: role choices (active_roles), mock incidents and the list of
-- academic managers allowed to adjust coins (coin_adjusters; its history
-- stays in audit_log) are deleted.
-- Export mock_incidents first if they are needed. Coins, marks, mock results
-- and attendance written under 0079 stay as they are.

-- ------------------------------------------------------- policies
drop policy if exists payroll_months_select on public.payroll_months;
create policy payroll_months_select on public.payroll_months for select to authenticated
  using (exists (select 1 from public.memberships m where m.center_id = payroll_months.center_id and m.user_id = auth.uid()
                  and m.status = 'active' and m.role in ('owner','admin','academic_manager','mentor')));

create policy assignments_insert on public.assignments for insert to authenticated
  with check (status in ('draft','pending_approval')
          and (app.is_staff(center_id) or app.has_role(center_id, '{mentor}'))
          and created_by in (select m.id from public.memberships m where m.user_id = auth.uid()));
create policy assignments_update on public.assignments for update to authenticated
  using (app.is_staff(center_id)
      or (status in ('draft','pending_approval')
          and created_by in (select m.id from public.memberships m where m.user_id = auth.uid())))
  with check (status <> 'approved' or app.is_staff(center_id));
create policy mock_sessions_write on public.mock_sessions for all to authenticated
  using (app.is_staff(center_id)) with check (app.is_staff(center_id));
create policy mock_results_write on public.mock_results for all to authenticated
  using (app.is_staff(center_id) or exists (
          select 1 from public.mock_sessions ms
          where ms.id = mock_session_id
            and ms.examiner_id = app.my_membership(ms.center_id, 'mentor')))
  with check (app.is_staff(center_id) or exists (
          select 1 from public.mock_sessions ms
          where ms.id = mock_session_id
            and ms.examiner_id = app.my_membership(ms.center_id, 'mentor')));
create policy assignment_keys_write on public.assignment_keys for all to authenticated
  using (app.is_staff(center_id)) with check (app.is_staff(center_id));
grant insert, update, delete on public.assignment_keys, public.assignments, public.mock_sessions, public.mock_results to authenticated;

-- ------------------------------------------------------- function bodies as they were after 0078
CREATE OR REPLACE FUNCTION app.can_hear_library_audio(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.is_platform_admin()
      or (app.is_any_staff() and app.library_audio_used(p_name)
          and exists (select 1 from public.library_tests where id = app.library_audio_test(p_name) and status = 'published'))
      or (app.library_audio_used(p_name) and exists (
            select 1 from public.mock_attempts a
            join public.students s on s.id = a.student_id
            join public.memberships m on m.id = s.membership_id
            where a.test_id = app.library_audio_test(p_name) and a.submitted_at is null
              and now() <= a.deadline_at and m.user_id = app.current_uid() and m.status = 'active'));
$function$
;
CREATE OR REPLACE FUNCTION app.can_read_assignment_key(p_assignment uuid, p_center uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.is_staff(p_center)
      or exists (select 1 from public.assignments a
                 where a.id = p_assignment and a.center_id = p_center
                   and a.created_by in (select m.id from public.memberships m
                                        where m.user_id = app.current_uid() and m.center_id = p_center and m.status = 'active'))
      or exists (select 1 from public.homework h
                 where h.assignment_id = p_assignment and h.center_id = p_center
                   and app.is_mentor_of_group(h.group_id));
$function$
;
CREATE OR REPLACE FUNCTION app.can_record_speaking(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from app.speak_path(p_name) p
    join public.homework h on h.id = p.homework_id and h.center_id = p.center_id
    join public.assignments a on a.id = h.assignment_id and a.center_id = h.center_id
    join public.students s on s.id = p.student_id and s.center_id = p.center_id
    join public.memberships m on m.id = s.membership_id
    where m.user_id = app.current_uid() and m.status = 'active'
      and exists (select 1 from public.enrollments e
                  where e.student_id = s.id and e.group_id = h.group_id and e.status = 'active')
      and exists (select 1 from jsonb_array_elements(coalesce(a.content->'questions', '[]')) q
                  where q->>'id' = p.question_id and q->>'type' = 'speak')
      and not exists (select 1 from public.submissions sb
                      where sb.homework_id = h.id and sb.student_id = s.id and sb.status in ('submitted', 'reviewed')));
$function$
;
CREATE OR REPLACE FUNCTION app.can_run_mock(p_session uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.mock_sessions s where s.id = p_session
                 and (app.is_staff(s.center_id) or s.examiner_id = app.my_membership(s.center_id, 'mentor')));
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
      and m.user_id = app.current_uid()
      and m.status = 'active'
      and m.role = any (p_roles));
$function$
;
CREATE OR REPLACE FUNCTION app.is_any_staff()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.memberships m
                 where m.user_id = app.current_uid() and m.status = 'active'
                   and m.role in ('owner','admin','academic_manager','mentor'));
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
    where m.center_id = p_center and m.user_id = app.current_uid() and m.status = 'active');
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
    where g.id = p_group and m.user_id = app.current_uid() and m.status = 'active');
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
      and m.user_id = app.current_uid() and m.status = 'active');
$function$
;
CREATE OR REPLACE FUNCTION app.is_my_membership(p_member uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.memberships m
                 where m.id = p_member and m.user_id = app.current_uid() and m.status = 'active');
$function$
;
CREATE OR REPLACE FUNCTION app.my_membership(p_center uuid, p_role member_role)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.id from public.memberships m
  where m.center_id = p_center and m.user_id = app.current_uid()
    and m.status = 'active' and m.role = p_role
  limit 1;
$function$
;
CREATE OR REPLACE FUNCTION app.my_mock_student(p_session uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.id from public.mock_results r
  join public.students s on s.id = r.student_id
  join public.memberships m on m.id = s.membership_id
  where r.mock_session_id = p_session and m.user_id = app.current_uid() and m.status = 'active'
  limit 1;
$function$
;
CREATE OR REPLACE FUNCTION app.my_staff_membership(p_center uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.id from public.memberships m
  where m.center_id = p_center and m.user_id = app.current_uid() and m.status = 'active'
    and m.role in ('owner','admin','academic_manager','mentor')
  order by array_position(array['owner','admin','academic_manager','mentor']::public.member_role[], m.role)
  limit 1;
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
  where m.user_id = app.current_uid() and m.status = 'active'
  union
  select g.student_id from public.guardians g
  join public.memberships m on m.id = g.membership_id
  where m.user_id = app.current_uid() and m.status = 'active' and m.role = 'parent';
$function$
;
CREATE OR REPLACE FUNCTION app.my_student_row()
 RETURNS students
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.* from public.students s
  join public.memberships m on m.id = s.membership_id
  where m.user_id = app.current_uid() and m.status = 'active' and m.role = 'student'
  limit 1;
$function$
;
CREATE OR REPLACE FUNCTION public.approve_assignment(p_assignment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_a public.assignments;
begin
  select * into v_a from public.assignments where id = p_assignment for update;
  if v_a.id is null or not app.is_staff(v_a.center_id) then perform app.forbid(); end if;
  update public.assignments
     set status = 'approved', approved_by = app.my_staff_membership(v_a.center_id), approved_at = now()
   where id = p_assignment;
end $function$
;
CREATE OR REPLACE FUNCTION public.assign_homework(p_assignment uuid, p_group uuid, p_due_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_a public.assignments; v_g public.groups; v_id uuid; v_by uuid;
begin
  select * into v_a from public.assignments where id = p_assignment;
  select * into v_g from public.groups where id = p_group;
  if v_a.id is null or v_g.id is null or v_a.center_id <> v_g.center_id then perform app.forbid(); end if;
  if not (app.is_staff(v_g.center_id) or app.is_mentor_of_group(p_group)) then perform app.forbid(); end if;
  if v_a.status <> 'approved' then raise exception 'assignment must be approved first'; end if;
  if p_due_at <= now() then raise exception 'due date must be in the future'; end if;

  v_by := app.my_staff_membership(v_g.center_id);
  insert into public.homework (center_id, assignment_id, group_id, assigned_by, due_at)
  values (v_g.center_id, p_assignment, p_group, v_by, p_due_at)
  returning id into v_id;

  insert into public.submissions (center_id, homework_id, student_id)
  select v_g.center_id, v_id, e.student_id from public.enrollments e
  where e.group_id = p_group and e.status = 'active';

  insert into public.activities (center_id, student_id, type, title, detail, actor_id, ref_id)
  select v_g.center_id, e.student_id, 'homework', 'Homework assigned', v_a.title, v_by, v_id
  from public.enrollments e where e.group_id = p_group and e.status = 'active';
  return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.assign_library_item(p_center uuid, p_item text, p_group uuid, p_due_at timestamp with time zone, p_instructions text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_item public.library_items; v_assignment uuid; v_me uuid; v_hw uuid;
begin
  if not (app.is_staff(p_center)
          or (app.is_mentor_of_group(p_group)
              and exists (select 1 from public.groups where id = p_group and center_id = p_center))) then
    perform app.forbid();
  end if;
  select * into v_item from public.library_items where id = p_item and status = 'published';
  if v_item.id is null then raise exception 'Library item not found.'; end if;
  if jsonb_array_length(v_item.questions) = 0 then raise exception 'This item has no questions yet.'; end if;
  v_me := app.my_staff_membership(p_center);

  select id into v_assignment from public.assignments
  where center_id = p_center and library_item_id = p_item;

  if v_assignment is null then
    insert into public.assignments (center_id, title, skill, level, source, library_item_id, content,
                                    status, created_by, approved_by, approved_at)
    values (p_center, v_item.title, v_item.skill, v_item.level_min, 'library', v_item.id,
            jsonb_build_object('questions', v_item.questions),
            'approved', v_me, v_me, now())
    returning id into v_assignment;
    insert into public.assignment_keys (assignment_id, center_id, answers)
    select v_assignment, p_center, k.answers from public.library_answer_keys k where k.item_id = v_item.id;
  end if;

  v_hw := public.assign_homework(v_assignment, p_group, p_due_at);
  update public.homework set note = nullif(trim(p_instructions), '') where id = v_hw;
  return v_hw;
end $function$
;
CREATE OR REPLACE FUNCTION public.close_expired_attempts(p_session uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.can_run_mock(p_session) then perform app.forbid(); end if;
  return app.close_expired(p_session);
end $function$
;
CREATE OR REPLACE FUNCTION public.create_custom_assignment(p_center uuid, p_title text, p_skill skill, p_level cefr_level, p_source assignment_source, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_me uuid; v_staff boolean := app.is_staff(p_center);
        v_passage text := nullif(btrim(coalesce(p_passage, '')), '');
begin
  if not (v_staff or app.has_role(p_center, '{mentor}')) then perform app.forbid(); end if;
  if p_source not in ('upload','ai') then raise exception 'unsupported source'; end if;
  if coalesce(length(btrim(p_title)), 0) < 3 then raise exception 'Give the assignment a title.'; end if;
  if length(p_title) > 200 then raise exception 'Keep the title under 200 characters.'; end if;
  if length(coalesce(p_passage, '')) > 30000 then raise exception 'The passage is too long (30,000 characters at most).'; end if;
  if p_audio_url is not null and p_audio_url !~ '^https://' then raise exception 'The audio link must be https.'; end if;
  if p_audio_path is not null then
    if p_audio_url is not null then raise exception 'Use either an audio link or generated audio, not both.'; end if;
    if app.audio_center(p_audio_path) is distinct from p_center
       or not exists (select 1 from storage.objects where bucket_id = 'listening-audio' and name = p_audio_path) then
      raise exception 'The audio file was not found. Generate the audio again.';
    end if;
    if exists (select 1 from public.assignments where center_id = p_center and content->>'audio_path' = p_audio_path) then
      raise exception 'That audio is already used by another assignment. Generate the audio again.';
    end if;
  end if;
  perform app.check_questions(p_questions, p_answers, coalesce(p_groups, '[]'));
  v_me := app.my_staff_membership(p_center);

  insert into public.assignments (center_id, title, skill, level, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_source,
          jsonb_strip_nulls(jsonb_build_object(
            'passage', case when p_audio_path is null then v_passage end,
            'audio_url', p_audio_url,
            'audio_path', p_audio_path,
            'groups', coalesce(p_groups, '[]'),
            'questions', (
              select jsonb_agg(jsonb_strip_nulls(
                       jsonb_build_object('id', x->>'id', 'type', coalesce(x->>'type', 'mc'),
                                          'prompt', btrim(x->>'prompt'), 'group', x->>'group',
                                          'options', x->'options', 'max_words', x->'max_words',
                                          'select', case when coalesce(x->>'type','mc') = 'multi'
                                                    then to_jsonb(jsonb_array_length(p_answers->(x->>'id')->'answer')) end))
                     order by o)
              from jsonb_array_elements(p_questions) with ordinality t(x, o)))),
          case when v_staff then 'approved' else 'pending_approval' end::public.assignment_status,
          v_me, case when v_staff then v_me end, case when v_staff then now() end)
  returning id into v_id;

  insert into public.assignment_keys (assignment_id, center_id, answers, transcript)
  values (v_id, p_center, coalesce(p_answers, '{}'), case when p_audio_path is not null then v_passage end);
  return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.create_mock_session(p_center uuid, p_name text, p_group uuid, p_scheduled_at timestamp with time zone, p_examiner uuid DEFAULT NULL::uuid, p_room uuid DEFAULT NULL::uuid, p_modules skill[] DEFAULT '{reading,listening,writing,speaking}'::skill[], p_version text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_group public.groups; v_id uuid; v_staff boolean := app.is_staff(p_center); v_me uuid := app.my_membership(p_center, 'mentor');
begin
  -- 0037: a mentor may schedule a mock for a group they lead now; they are
  -- then its examiner (so they enter and release its results).
  if not v_staff and (v_me is null or p_group is null or not exists (
       select 1 from public.groups g where g.id = p_group and g.center_id = p_center and g.mentor_id = v_me and g.status = 'active')) then
    perform app.forbid();
  end if;
  if not v_staff then p_examiner := v_me; end if;
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'Enter a session name.'; end if;
  if p_scheduled_at is null then raise exception 'Choose a date and time.'; end if;
  if coalesce(cardinality(p_modules), 0) = 0
     or not (p_modules <@ '{reading,listening,writing,speaking}'::public.skill[]) then
    raise exception 'Choose at least one of Reading, Listening, Writing, Speaking.';
  end if;

  select * into v_group from public.groups where id = p_group and center_id = p_center;
  if v_group.id is null then raise exception 'Group not found.'; end if;

  if p_examiner is not null and not exists (
       select 1 from public.memberships m
       where m.id = p_examiner and m.center_id = p_center and m.status = 'active'
         and (m.role in ('owner','admin','academic_manager')
              or (m.role = 'mentor' and m.id = v_group.mentor_id))) then
    raise exception 'The examiner must be a manager or this group''s mentor.';
  end if;

  if p_room is not null and not exists (select 1 from public.rooms where id = p_room and center_id = p_center) then
    raise exception 'Room not found.';
  end if;

  insert into public.mock_sessions (center_id, group_id, name, version, modules, scheduled_at, room_id, examiner_id)
  values (p_center, p_group, trim(p_name), nullif(trim(p_version), ''),
          (select array_agg(distinct m order by m) from unnest(p_modules) m),
          p_scheduled_at, p_room, p_examiner)
  returning id into v_id;

  insert into public.mock_results (center_id, mock_session_id, student_id)
  select p_center, v_id, e.student_id
  from public.enrollments e
  where e.group_id = p_group and e.status = 'active';

  return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.give_coins(p_student uuid, p_amount integer, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_s public.students; v_me uuid; v_cap int; v_given int; v_id uuid; v_staff boolean;
begin
  select * into v_s from public.students where id = p_student;
  if v_s.id is null or not app.can_see_student(p_student) or p_student in (select app.my_student_ids()) then perform app.forbid(); end if;
  v_staff := app.is_staff(v_s.center_id);
  v_me := app.my_staff_membership(v_s.center_id);
  if v_me is null then perform app.forbid(); end if;
  if not (select coins_enabled from public.centers where id = v_s.center_id) then raise exception 'coins are switched off for this centre'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 1000 then raise exception 'give 1 to 1000 coins (minus to take away)'; end if;
  if p_note is null or length(trim(p_note)) < 3 then raise exception 'give a reason'; end if;
  if p_amount < 0 and not v_staff then raise exception 'only staff can take coins away'; end if;
  if p_amount > 0 and not v_staff then
    v_cap := coalesce((select (coin_rules->>'manual_weekly_cap')::int from public.centers where id = v_s.center_id), 100);
    perform pg_advisory_xact_lock(hashtextextended('coins:' || v_me::text, 0));
    select coalesce(sum(amount), 0) into v_given from public.coin_ledger
     where created_by = v_me and kind = 'manual' and amount > 0
       and created_at >= date_trunc('week', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent';
    if v_given + p_amount > v_cap then
      raise exception 'weekly limit reached: % of % coins given this week', v_given, v_cap;
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('coins:' || p_student::text, 0));
  if p_amount < 0 then
    select coalesce(sum(amount), 0) into v_given from public.coin_ledger where student_id = p_student;
    if v_given + p_amount < 0 then raise exception 'the student has only % coins', greatest(v_given, 0); end if;
  end if;
  insert into public.coin_ledger (center_id, student_id, amount, kind, note, created_by)
  values (v_s.center_id, p_student, p_amount, 'manual', left(trim(p_note), 300), v_me)
  returning id into v_id;
  return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.my_homework_result(p_homework uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_h public.homework; v_s public.submissions; v_q jsonb; v_k jsonb; v_t text; v_r public.assessment_releases;
        v_a public.submission_assessments; v_extra jsonb := '{}'::jsonb;
begin
  select * into v_h from public.homework where id = p_homework;
  if v_h.id is null then perform app.forbid(); end if;
  select sub.* into v_s from public.submissions sub
  join public.students st on st.id = sub.student_id
  join public.memberships m on m.id = st.membership_id
  where sub.homework_id = p_homework and m.user_id = app.current_uid() and m.status = 'active';
  if v_s.id is null or v_s.status not in ('submitted','reviewed') then return null; end if;

  select a.content->'questions', coalesce(k.answers, '{}'::jsonb), k.transcript into v_q, v_k, v_t
  from public.assignments a
  left join public.assignment_keys k on k.assignment_id = a.id
  where a.id = v_h.assignment_id;

  if v_s.status = 'submitted' and app.needs_review(v_h.assignment_id) then
    v_extra := jsonb_build_object('assessment_state',
      case when exists (select 1 from public.assessment_jobs j where j.submission_id = v_s.id and j.status in ('pending', 'processing'))
           then 'checking' else 'teacher' end);
  elsif v_s.status = 'reviewed' then
    v_r := app.current_release(v_s.id);
    if v_r.id is not null then
      select * into v_a from public.submission_assessments where id = v_r.assessment_id;
      v_extra := jsonb_build_object('assessment', jsonb_strip_nulls(jsonb_build_object(
        'band', v_r.band,
        'by_teacher', v_r.kind <> 'auto',
        'items', (select coalesce(jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
                    'type', e.value->'type', 'band', e.value->'band', 'criteria', e.value->'criteria',
                    'corrections', e.value->'corrections', 'feedback', e.value->'feedback', 'transcript', e.value->'transcript'))), '{}'::jsonb)
                  from jsonb_each(coalesce(v_a.items, '{}'::jsonb)) e))));
    end if;
  end if;

  return jsonb_build_object(
    'status', v_s.status, 'score', v_s.score, 'feedback', v_s.feedback, 'answers', v_s.answers,
    'key', v_k, 'marks', app.mark_map(v_q, v_k, v_s.answers))
    || case when v_t is not null then jsonb_build_object('transcript', v_t) else '{}'::jsonb end
    || v_extra;
end $function$
;
CREATE OR REPLACE FUNCTION public.my_online_mocks()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'session_id', ms.id, 'name', ms.name, 'scheduled_at', ms.scheduled_at, 'status', ms.status,
           'released', r.released_at is not null,
           'modules', (select jsonb_agg(jsonb_build_object(
                          'skill', k.skill,
                          'ready', k.test is not null,
                          'state', case when a.disqualified_at is not null then 'removed'
                                        when a.submitted_at is not null or (a.id is not null and now() > a.deadline_at) then 'done'
                                        when a.id is not null then 'started' else 'new' end) order by k.skill desc)
                       from (values ('listening'::public.skill, ms.listening_test_id), ('reading'::public.skill, ms.reading_test_id)) k(skill, test)
                       left join public.mock_attempts a on a.mock_session_id = ms.id and a.student_id = r.student_id and a.skill = k.skill
                       where k.skill = any(ms.modules)))
         order by ms.scheduled_at desc), '[]')
  from public.mock_results r
  join public.mock_sessions ms on ms.id = r.mock_session_id
  join public.students s on s.id = r.student_id
  join public.memberships m on m.id = s.membership_id
  where m.user_id = app.current_uid() and m.status = 'active' and r.status <> 'absent'
    and ms.status <> 'cancelled' and (ms.reading_test_id is not null or ms.listening_test_id is not null)
    and ms.scheduled_at > now() - interval '30 days';
$function$
;
CREATE OR REPLACE FUNCTION public.payroll_month(p_center uuid, p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_all boolean; v_me uuid[]; v_pm public.payroll_months; v_lines jsonb;
begin
  v_all := app.is_admin(p_center);
  select coalesce(array_agg(m.id), '{}') into v_me from public.memberships m
   where m.center_id = p_center and m.user_id = app.current_uid() and m.status = 'active'
     and m.role in ('mentor','admin','academic_manager');
  if not v_all and cardinality(v_me) = 0 then perform app.forbid(); end if;
  if not coalesce((select payroll_enabled from public.centers where id = p_center), false) then
    -- the owner sees the switch; nobody else sees payroll at all
    if app.has_role(p_center, '{owner}') then
      return jsonb_build_object('enabled', false, 'month', p_month, 'can_approve', true, 'can_manage', true);
    end if;
    perform app.payroll_on(p_center);
  end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'choose the month'; end if;
  if p_month > app.center_month(p_center) then raise exception 'the month has not started yet'; end if;

  select * into v_pm from public.payroll_months where center_id = p_center and month = p_month;

  if v_pm.month is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'member_id', s.member_id, 'full_name', s.full_name, 'rule', s.rule,
             'lessons_held', s.lessons_held, 'student_units', s.student_units, 'fee_base', s.fee_base,
             'rule_amount', s.rule_amount, 'adjustments', s.adjustments, 'amount', s.amount,
             'expense_id', s.expense_id, 'groups', s.groups) order by s.full_name, s.member_id), '[]')
      into v_lines
      from public.payslips s
     where s.center_id = p_center and s.month = p_month and (v_all or s.member_id = any(v_me));
  else
    select coalesce(jsonb_agg(jsonb_build_object(
             'member_id', c.member_id, 'full_name', c.full_name, 'role', c.role, 'rule', c.rule,
             'lessons_held', c.lessons_held, 'student_units', c.student_units, 'fee_base', c.fee_base,
             'rule_amount', c.rule_amount, 'adjustments', c.adjustments, 'amount', c.amount, 'groups', c.groups)
             order by c.full_name, c.member_id), '[]')
      into v_lines
      from app.payroll_compute(p_center, p_month) c
     where v_all or c.member_id = any(v_me);
  end if;

  -- each line's live adjustments, with reasons
  select coalesce(jsonb_agg(l || jsonb_build_object('adjustment_list', coalesce((
           select jsonb_agg(jsonb_build_object('id', a.id, 'amount', a.amount, 'reason', a.reason, 'created_at', a.created_at)
                            order by a.created_at)
             from public.pay_adjustments a
            where a.center_id = p_center and a.month = p_month and a.voided_at is null
              and a.member_id = (l->>'member_id')::uuid), '[]'::jsonb))), '[]')
    into v_lines from jsonb_array_elements(v_lines) l;

  return jsonb_build_object(
    'enabled', true,
    'month', p_month,
    'current_month', app.center_month(p_center),
    'approved', v_pm.month is not null,
    'approved_at', v_pm.approved_at,
    'approved_by', (select full_name from public.memberships where id = v_pm.approved_by),
    'can_manage', v_all,
    'can_approve', app.has_role(p_center, '{owner}'),
    'lines', v_lines,
    'total', (select coalesce(sum((l->>'amount')::bigint), 0) from jsonb_array_elements(v_lines) l));
end $function$
;
CREATE OR REPLACE FUNCTION public.release_assessment(p_submission uuid, p_assessment uuid, p_score numeric DEFAULT NULL::numeric, p_feedback text DEFAULT NULL::text, p_expected_release uuid DEFAULT NULL::uuid, p_band numeric DEFAULT NULL::numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions; a public.submission_assessments; v_cur public.assessment_releases; v_me uuid;
        v_score numeric; v_feedback text; v_new uuid; v_version int; v_band numeric;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_review_submission(p_submission) then perform app.forbid(); end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'nothing to review yet'; end if;
  select * into a from public.submission_assessments where id = p_assessment and submission_id = p_submission;
  if a.id is null then perform app.forbid(); end if;
  if p_score is not null and (p_score < 0 or p_score > 100) then raise exception 'Enter a score from 0 to 100.'; end if;
  if length(p_feedback) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  if p_band is not null and (p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2)) then
    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  v_band := coalesce(p_band, a.band);
  v_score := coalesce(round(p_score, 2), a.final_score);
  if v_score is null then raise exception 'Enter a score from 0 to 100.'; end if;
  v_feedback := nullif(btrim(coalesce(p_feedback, a.feedback, '')), '');
  v_cur := app.current_release(p_submission);
  -- the same thing again (a double click): nothing to do
  if v_cur.id is not null and v_cur.score = v_score and v_cur.feedback is not distinct from v_feedback
     and v_cur.band is not distinct from v_band
     and (v_cur.assessment_id = a.id or exists (select 1 from public.submission_assessments x where x.id = v_cur.assessment_id and x.based_on = a.id)) then
    return v_cur.id;
  end if;
  if v_cur.id is distinct from p_expected_release then
    raise exception 'This result was changed by someone else. Reload and try again.';
  end if;
  v_me := app.my_staff_membership(s.center_id);
  if v_score = a.final_score and v_band is not distinct from a.band
     and v_feedback is not distinct from nullif(btrim(coalesce(a.feedback, '')), '') then
    return app.release_internal(s.id, a.id, 'approved', v_score, a.band, v_feedback, v_me);
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = s.id;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, items, feedback, band,
         objective_earned, objective_total, subjective_earned, subjective_total, objective_weight, final_score, created_by)
  values (s.center_id, s.id, v_version, 'mentor', a.id, a.answers_hash, a.items, v_feedback, v_band,
          a.objective_earned, a.objective_total, a.subjective_earned, a.subjective_total, a.objective_weight, v_score, v_me)
  returning id into v_new;
  return app.release_internal(s.id, v_new, 'override', v_score, v_band, v_feedback, v_me);
end $function$
;
CREATE OR REPLACE FUNCTION public.request_prize(p_item uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_i public.coin_shop_items; v_student uuid; v_balance int; v_id uuid; v_cap int; v_tz text; v_taken int;
begin
  select * into v_i from public.coin_shop_items where id = p_item for update;
  if v_i.id is null then perform app.forbid(); end if;
  select s.id into v_student from public.students s join public.memberships m on m.id = s.membership_id
   where s.center_id = v_i.center_id and m.user_id = app.current_uid() and m.status = 'active';
  if v_student is null then perform app.forbid(); end if;
  if not (select coins_enabled from public.centers where id = v_i.center_id) then raise exception 'coins are switched off for this centre'; end if;
  if not v_i.active then raise exception 'this prize is not available'; end if;
  if v_i.stock is not null and v_i.stock < 1 then raise exception 'out of stock'; end if;
  perform pg_advisory_xact_lock(hashtextextended('coins:' || v_student::text, 0));
  -- fee discounts: at most the centre's cap per student per calendar month
  if v_i.fee_percent is not null then
    select coalesce((coin_rules->>'fee_prize_cap')::int, 10), timezone into v_cap, v_tz from public.centers where id = v_i.center_id;
    select coalesce(sum(r.fee_percent), 0) into v_taken
      from public.coin_redemptions r
     where r.student_id = v_student and r.status in ('requested', 'approved') and r.fee_percent is not null
       and date_trunc('month', r.created_at at time zone v_tz) = date_trunc('month', now() at time zone v_tz);
    if v_taken + v_i.fee_percent > v_cap then
      raise exception 'fee discounts are capped at % percent a month', v_cap;
    end if;
  end if;
  select coalesce(sum(amount), 0) into v_balance from public.coin_ledger where student_id = v_student;
  if v_balance < v_i.price then raise exception 'not enough coins: % of %', v_balance, v_i.price; end if;
  insert into public.coin_redemptions (center_id, student_id, item_id, item_name, price, fee_percent)
  values (v_i.center_id, v_student, v_i.id, v_i.name, v_i.price, v_i.fee_percent) returning id into v_id;
  insert into public.coin_ledger (center_id, student_id, amount, kind, ref_id)
  values (v_i.center_id, v_student, -v_i.price, 'redemption', v_id);
  if v_i.stock is not null then update public.coin_shop_items set stock = stock - 1 where id = v_i.id; end if;
  perform app.notify(v_i.center_id,
    array(select m.id from public.memberships m where m.center_id = v_i.center_id and m.status = 'active' and m.role in ('owner', 'admin')),
    'prize_requested', 'Prize requested', v_i.name, jsonb_build_object('redemption_id', v_id, 'item', v_i.name, 'price', v_i.price));
  return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.retry_assessment(p_submission uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.submissions; v_assignment uuid; v_id uuid; v_max smallint;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_review_submission(p_submission) then perform app.forbid(); end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'nothing to assess yet'; end if;
  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;
  if not app.needs_review(v_assignment) then raise exception 'This homework has no written or spoken answers.'; end if;
  if not (select assessment_enabled from public.centers where id = s.center_id) then
    raise exception 'Automatic assessment is off for this centre.';
  end if;
  select id into v_id from public.assessment_jobs where submission_id = s.id and status in ('pending', 'processing');
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.assessment_jobs where submission_id = s.id and requested_by is not null) >= 5 then
    raise exception 'AI assessment was asked for 5 times for this work. Mark it yourself.';
  end if;
  select l.max_attempts into v_max from app.ai_limits(s.center_id) l;
  insert into public.assessment_jobs (center_id, submission_id, input_hash, max_attempts, requested_by)
  values (s.center_id, s.id, md5(s.answers::text), coalesce(v_max, 3), app.my_staff_membership(s.center_id))
  returning id into v_id;
  return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.reverse_coins(p_entry uuid, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.coin_ledger; v_id uuid;
begin
  select * into v from public.coin_ledger where id = p_entry for update;
  if v.id is null or not app.is_staff(v.center_id) then perform app.forbid(); end if;
  if v.kind in ('reversal', 'redemption', 'refund', 'expiry') then raise exception 'this entry cannot be reversed'; end if;
  if exists (select 1 from public.coin_ledger where reverses = p_entry) then raise exception 'already reversed'; end if;
  if p_note is null or length(trim(p_note)) < 3 then raise exception 'give a reason'; end if;
  perform pg_advisory_xact_lock(hashtextextended('coins:' || v.student_id::text, 0));
  if v.amount > 0 and (select coalesce(sum(amount), 0) from public.coin_ledger where student_id = v.student_id) < v.amount then
    raise exception 'already spent: the student has fewer coins than this award';
  end if;
  insert into public.coin_ledger (center_id, student_id, amount, kind, reverses, note, created_by)
  values (v.center_id, v.student_id, -v.amount, 'reversal', v.id, left(trim(p_note), 300), app.my_staff_membership(v.center_id))
  returning id into v_id;
  return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.review_submission(p_submission uuid, p_score numeric, p_feedback text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_s public.submissions; v_h public.homework; a public.submission_assessments; v_me uuid; v_new uuid; v_version int;
begin
  select * into v_s from public.submissions where id = p_submission for update;
  select * into v_h from public.homework where id = v_s.homework_id;
  if v_s.id is null or not (app.is_staff(v_h.center_id) or app.is_mentor_of_group(v_h.group_id)) then
    perform app.forbid();
  end if;
  if v_s.status not in ('submitted','reviewed') then raise exception 'nothing to review yet'; end if;
  if p_score is null or p_score < 0 or p_score > 100 then raise exception 'Enter a score from 0 to 100.'; end if;
  v_me := app.my_staff_membership(v_h.center_id);
  select * into a from public.submission_assessments where submission_id = p_submission and source = 'ai' order by version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = p_submission;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, feedback, final_score, created_by)
  values (v_s.center_id, p_submission, v_version, 'mentor', a.id, md5(v_s.answers::text), left(nullif(btrim(p_feedback), ''), 2000), round(p_score, 2), v_me)
  returning id into v_new;
  perform app.release_internal(p_submission, v_new, case when a.id is null then 'manual' else 'override' end::public.assessment_release_kind,
                               p_score, null, p_feedback, v_me);
end $function$
;
CREATE OR REPLACE FUNCTION public.save_submission(p_homework uuid, p_answers jsonb, p_submit boolean DEFAULT false)
 RETURNS submission_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_h public.homework; v_student uuid; v_s public.submissions; v_title text; v_score numeric;
begin
  select * into v_h from public.homework where id = p_homework;
  if v_h.id is null then perform app.forbid(); end if;
  select s.id into v_student from public.students s
  join public.memberships m on m.id = s.membership_id
  where s.center_id = v_h.center_id and m.user_id = app.current_uid() and m.status = 'active';
  if v_student is null or not exists (select 1 from public.enrollments
      where student_id = v_student and group_id = v_h.group_id and status = 'active') then
    perform app.forbid();
  end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'answers must be an object'; end if;
  if length(coalesce(p_answers, '{}'::jsonb)::text) > 100000 then raise exception 'Your answers are too long.'; end if;
  perform app.check_spoken_answers(v_h, v_student, coalesce(p_answers, '{}'::jsonb));

  insert into public.submissions (center_id, homework_id, student_id)
  values (v_h.center_id, p_homework, v_student)
  on conflict (homework_id, student_id) do nothing;

  select * into v_s from public.submissions
  where homework_id = p_homework and student_id = v_student for update;
  if v_s.status in ('submitted','reviewed') then raise exception 'already submitted'; end if;

  -- written or spoken parts: no score until the teacher reviews (it would
  -- count only the automatically marked questions)
  if p_submit and not app.needs_review(v_h.assignment_id) then
    v_score := app.grade_answers(v_h.assignment_id, coalesce(p_answers, '{}'::jsonb));
  end if;

  update public.submissions
     set answers = coalesce(p_answers, '{}'::jsonb),
         status = case when p_submit then 'submitted' else 'in_progress' end::public.submission_status,
         started_at = coalesce(started_at, now()),
         submitted_at = case when p_submit then now() end,
         score = case when p_submit then v_score end
   where id = v_s.id
  returning * into v_s;

  if p_submit then
    select a.title into v_title from public.assignments a where a.id = v_h.assignment_id;
    perform app.add_activity(v_h.center_id, v_student, 'homework', 'Homework submitted',
      v_title || coalesce(' · ' || round(v_score)::text || '%', ''), null, p_homework);
  end if;
  return v_s.status;
end $function$
;
CREATE OR REPLACE FUNCTION public.set_assignment_weight(p_assignment uuid, p_objective_weight smallint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.assignments; v_me uuid;
begin
  select * into a from public.assignments where id = p_assignment;
  if a.id is null then perform app.forbid(); end if;
  v_me := app.my_staff_membership(a.center_id);
  if not (app.is_staff(a.center_id) or (v_me is not null and a.created_by = v_me)) then perform app.forbid(); end if;
  if p_objective_weight is not null and (p_objective_weight < 0 or p_objective_weight > 100) then
    raise exception 'The weight is a percentage from 0 to 100.';
  end if;
  if p_objective_weight is null then
    delete from public.assignment_weights where assignment_id = a.id;
  else
    insert into public.assignment_weights (assignment_id, center_id, objective_weight, updated_by)
    values (a.id, a.center_id, p_objective_weight, v_me)
    on conflict (assignment_id) do update set objective_weight = excluded.objective_weight, updated_by = excluded.updated_by, updated_at = now();
  end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.set_mock_exam(p_session uuid, p_exam text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.mock_sessions;
begin
  select * into s from public.mock_sessions where id = p_session for update;
  if s.id is null or not app.is_staff(s.center_id) then perform app.forbid(); end if;
  if p_exam not in ('ielts', 'multilevel') then raise exception 'the exam is IELTS or Multilevel'; end if;
  if exists (select 1 from public.mock_results where mock_session_id = p_session and status not in ('pending'))
     or exists (select 1 from public.mock_attempts where mock_session_id = p_session) then
    raise exception 'results are already entered: the format cannot change';
  end if;
  if p_exam = 'multilevel' and (s.reading_test_id is not null or s.listening_test_id is not null) then
    raise exception 'online tests are IELTS only: remove them first';
  end if;
  update public.mock_sessions set exam = p_exam where id = p_session;
end $function$
;
CREATE OR REPLACE FUNCTION public.students_at_risk(p_center uuid)
 RETURNS TABLE(student_id uuid, full_name text, group_id uuid, group_name text, signals text[], absent_run integer, attended integer, marked integer, hw_missed integer, hw_due integer, overdue_balance bigint, overdue_days integer, mock_from numeric, mock_to numeric, mock_exam text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_all boolean := app.is_staff(p_center); v_fin boolean := app.is_admin(p_center); v_me uuid;
begin
  if not v_all then
    select id into v_me from public.memberships
     where center_id = p_center and user_id = app.current_uid() and status = 'active' and role = 'mentor';
    if v_me is null then perform app.forbid(); end if;
  end if;
  return query
    select r.student_id, r.full_name, r.group_id, r.group_name, r.signals, r.absent_run, r.attended, r.marked,
           r.hw_missed, r.hw_due, r.overdue_balance, r.overdue_days, r.mock_from, r.mock_to, r.mock_exam
    from app.risk_rows(p_center, app.center_today_of(p_center), v_fin) r
    where v_all or r.mentor_id = v_me;
end $function$
;
CREATE OR REPLACE FUNCTION public.submission_marks(p_submission uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_s public.submissions; v_q jsonb; v_k jsonb;
begin
  select * into v_s from public.submissions where id = p_submission;
  if v_s.id is null or not (app.is_staff(v_s.center_id) or app.has_role(v_s.center_id, '{mentor}')) then
    perform app.forbid();
  end if;
  select a.content->'questions', coalesce(k.answers, '{}'::jsonb) into v_q, v_k
  from public.homework h
  join public.assignments a on a.id = h.assignment_id
  left join public.assignment_keys k on k.assignment_id = a.id
  where h.id = v_s.homework_id;
  return app.mark_map(v_q, v_k, v_s.answers);
end $function$
;

-- accept_invite (0023) and set_assessment_settings (0078), changed by 0079 section C
CREATE OR REPLACE FUNCTION public.accept_invite(p_code text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  if app.current_uid() is null then perform app.forbid('sign in first'); end if;
  update public.memberships
     set user_id = app.current_uid(), status = 'active', invite_code = null, invite_expires_at = null
   where invite_code = upper(trim(p_code)) and status = 'invited'
     and invite_expires_at > now()
  returning id into v_id;
  if v_id is null then raise exception 'invalid or used invite code, or it has expired'; end if;
  return v_id;
end $function$

;
CREATE OR REPLACE FUNCTION public.set_assessment_settings(p_center uuid, p_enabled boolean, p_policy assessment_policy)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if p_policy = 'auto_release' and not coalesce((select l.auto_release_allowed from app.ai_limits(p_center) l), false) then
    raise exception 'Automatic release is not available for this centre yet: Jamy enables it after checking AI marks against your teachers'' marks.';
  end if;
  update public.centers set assessment_enabled = coalesce(p_enabled, assessment_enabled),
                            assessment_policy = coalesce(p_policy, assessment_policy)
   where id = p_center;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (p_center, app.current_uid(), 'centers', p_center, 'assessment_settings',
          jsonb_build_object('assessment_enabled', p_enabled, 'assessment_policy', p_policy));
end $function$

;


-- ------------------------------------------------------- what 0079 added
drop table if exists public.coin_adjusters;
drop function if exists app.coin_adjusters_audit();
drop function if exists public.set_coin_adjuster(uuid, boolean, text);
drop table if exists public.mock_incidents;
drop function if exists app.mock_incidents_never_edited();
drop function if exists public.record_mock_incident(uuid, uuid, text, text);
drop function if exists public.set_mock_attendance(uuid, uuid, boolean);
drop function if exists public.set_active_membership(uuid);
drop function if exists app.can_adjust_coins(uuid);
drop function if exists app.can_invigilate(uuid);
drop function if exists app.can_schedule_mocks(uuid);
drop function if exists app.can_mark_submission(uuid);
drop function if exists app.can_teach_group(uuid);
drop function if exists app.can_author(uuid);
drop function if exists app.is_academic_manager(uuid);
drop table if exists public.active_roles;
drop function if exists app.acting_membership();
drop function if exists app.session_key();
