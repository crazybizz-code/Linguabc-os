-- Homework with a written ("open") or spoken ("speak") question is saved
-- without a score when submitted. The score the student would otherwise see
-- covers only the automatically marked questions (often 100%), so the
-- student, parents, Telegram and coins wait for the teacher's review.
-- Per-question marks for the automatic part are still computed and shown.

create function app.needs_review(p_assignment uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assignments a, jsonb_array_elements(coalesce(a.content->'questions', '[]')) q
                 where a.id = p_assignment and q->>'type' in ('open', 'speak'));
$$;
revoke execute on function app.needs_review(uuid) from public, anon, authenticated;

create or replace function public.save_submission(p_homework uuid, p_answers jsonb, p_submit boolean default false)
returns public.submission_status language plpgsql security definer set search_path = '' as $$
declare v_h public.homework; v_student uuid; v_s public.submissions; v_title text; v_score numeric;
begin
  select * into v_h from public.homework where id = p_homework;
  if v_h.id is null then perform app.forbid(); end if;
  select s.id into v_student from public.students s
  join public.memberships m on m.id = s.membership_id
  where s.center_id = v_h.center_id and m.user_id = auth.uid() and m.status = 'active';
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
end $$;
