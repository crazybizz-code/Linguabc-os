-- Undo 0060. Recordings stay in the bucket (delete them in Storage if
-- needed); "speak" questions already saved stop validating, so remove those
-- assignments first.
begin;
delete from public.ai_requests where kind = 'speaking';
alter table public.ai_requests drop constraint ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check
  check (kind in ('generate', 'extract', 'audio', 'test', 'feedback'));
drop policy speaking_answers_select on storage.objects;
drop policy speaking_answers_insert on storage.objects;
drop policy speaking_answers_delete on storage.objects;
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

  insert into public.submissions (center_id, homework_id, student_id)
  values (v_h.center_id, p_homework, v_student)
  on conflict (homework_id, student_id) do nothing;

  select * into v_s from public.submissions
  where homework_id = p_homework and student_id = v_student for update;
  if v_s.status in ('submitted','reviewed') then raise exception 'already submitted'; end if;

  if p_submit then v_score := app.grade_answers(v_h.assignment_id, coalesce(p_answers, '{}'::jsonb)); end if;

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

create or replace function app.check_questions(p_questions jsonb, p_answers jsonb, p_groups jsonb default '[]')
returns void language plpgsql stable set search_path = '' as $$
declare
  q jsonb; n int := 0; v_id text; v_type text; v_opts int; v_ans jsonb; v_grp text; v_pool int;
begin
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then raise exception 'Add at least one question.'; end if;
  if jsonb_array_length(p_questions) > 60 then raise exception 'Keep it to 60 questions or fewer.'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}')) <> 'object' then raise exception 'answers must be an object'; end if;
  if jsonb_typeof(coalesce(p_groups, '[]')) <> 'array' then raise exception 'groups must be an array'; end if;

  for q in select * from jsonb_array_elements(p_questions) loop
    n := n + 1;
    v_id := q->>'id';
    v_type := coalesce(q->>'type', 'mc');
    if v_id is null or v_id !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'Question % has no valid id.', n; end if;
    if coalesce(length(btrim(q->>'prompt')), 0) < 1 then raise exception 'Question % needs a prompt.', n; end if;
    if length(q->>'prompt') > 2000 then raise exception 'Question % is too long.', n; end if;
    v_ans := p_answers->v_id->'answer';

    -- a question may only point at a group that exists
    v_grp := q->>'group';
    v_pool := null;
    if v_grp is not null then
      select coalesce(jsonb_array_length(g->'options'), 0) into v_pool
      from jsonb_array_elements(p_groups) g where g->>'id' = v_grp;
      if v_pool is null then raise exception 'Question % refers to a group that does not exist.', n; end if;
    end if;

    if v_type in ('mc', 'multi') then
      v_opts := coalesce(jsonb_array_length(q->'options'), 0);
      if v_opts < 2 or v_opts > 10 then raise exception 'Question % needs 2 to 10 options.', n; end if;
      if exists (select 1 from jsonb_array_elements_text(q->'options') o where btrim(o) = '') then
        raise exception 'Question % has an empty option.', n;
      end if;
      if v_type = 'mc' then
        if v_ans is null or jsonb_typeof(v_ans) <> 'number' or (v_ans #>> '{}')::int not between 0 and v_opts - 1 then
          raise exception 'Mark the correct option for question %.', n;
        end if;
      else
        if v_ans is null or jsonb_typeof(v_ans) <> 'array' or jsonb_array_length(v_ans) < 2 then
          raise exception 'Question % needs at least two correct options.', n;
        end if;
        if jsonb_array_length(v_ans) >= v_opts then raise exception 'Question % cannot have every option correct.', n; end if;
        if exists (select 1 from jsonb_array_elements(v_ans) y
                   where jsonb_typeof(y) <> 'number' or (y #>> '{}')::int not between 0 and v_opts - 1) then
          raise exception 'Question % has a correct option that does not exist.', n;
        end if;
        if (select count(distinct y) from jsonb_array_elements(v_ans) y) <> jsonb_array_length(v_ans) then
          raise exception 'Question % lists the same correct option twice.', n;
        end if;
      end if;

    elsif v_type in ('tfng', 'ynng') then
      if v_ans is null or (v_ans #>> '{}') <> all (case when v_type = 'tfng'
            then array['true','false','not_given'] else array['yes','no','not_given'] end) then
        raise exception 'Choose the correct answer for question %.', n;
      end if;

    elsif v_type in ('matching', 'headings') then
      if v_grp is null then raise exception 'Question % must belong to a group with the options.', n; end if;
      if v_pool < 2 or v_pool > 14 then raise exception 'The group for question % needs 2 to 14 options.', n; end if;
      if v_ans is null or jsonb_typeof(v_ans) <> 'number' or (v_ans #>> '{}')::int not between 0 and v_pool - 1 then
        raise exception 'Mark the correct option for question %.', n;
      end if;

    elsif v_type = 'gap' then
      if coalesce((q->>'max_words')::int, 3) not between 1 and 5 then raise exception 'Question % has an odd word limit.', n; end if;
      if coalesce(jsonb_array_length(p_answers->v_id->'accepted'), 0) = 0 then
        raise exception 'Question % needs at least one accepted answer.', n;
      end if;
      if exists (select 1 from jsonb_array_elements_text(p_answers->v_id->'accepted') acc where btrim(acc) = '') then
        raise exception 'Question % has an empty accepted answer.', n;
      end if;
      if exists (select 1 from jsonb_array_elements_text(p_answers->v_id->'accepted') acc
                 where app.word_count(app.norm_answer(acc)) > coalesce((q->>'max_words')::int, 3)) then
        raise exception 'An accepted answer for question % is longer than its own word limit.', n;
      end if;

    elsif v_type <> 'open' then
      raise exception 'Question % has an unknown type.', n;
    end if;
  end loop;

  if (select count(distinct x->>'id') from jsonb_array_elements(p_questions) x) <> n then raise exception 'Question ids must be unique.'; end if;
  if (select count(distinct g->>'id') from jsonb_array_elements(p_groups) g) <> jsonb_array_length(p_groups) then
    raise exception 'Group ids must be unique.';
  end if;
end $$;

create or replace function app.question_marks(q jsonb, k jsonb) returns int
language sql immutable set search_path = '' as $$
  select case
           when coalesce(q->>'type', 'mc') = 'open' then 0
           when k is null or k = '{}'::jsonb then 0
           when coalesce(q->>'type', 'mc') = 'multi' then greatest(coalesce(jsonb_array_length(k->'answer'), 1), 1)
           else 1
         end;
$$;

drop function app.check_spoken_answers(public.homework, uuid, jsonb);
drop function app.can_record_speaking(text);
drop function app.can_hear_speaking(text);
drop function app.speak_path(text);
commit;
