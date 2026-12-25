-- 0083: Speaking tests (Parts 1-3) and full Writing tests (Task 1 + Task 2)
-- (docs/ASSESSMENT-ENGINE.md, "Speaking and writing tests")
--
--  1. A test is an ordinary assignment with content.exam = 'speaking' or
--     'writing'. It is created, approved, set, handed in and marked through
--     the paths that exist; there is no second pipeline.
--  2. A student opens it with start_exam. The deadline is stored then and
--     enforced here: a save after it is refused, and the test is handed in
--     with what was saved. A spoken answer is final once it is saved. The
--     questions are not readable before the student has started.
--  3. The whole-test estimate is computed here (app.exam_estimate) from the
--     marks of the single answers. Something missing means no band.
--  4. A Task 1 question may carry figures (question.data), shown to the
--     student and given to the assessor.
--  5. The reservation for a spoken answer covers its audio: the longest
--     recording, at the highest audio price Jamy assumes.
--
-- DEPLOY ORDER: this migration first, then the app. The older app keeps
-- working (its spoken answers are reserved as before).

-- Same technique as 0075 and 0079-0082; dropped at the end.
create function app.p5_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0083: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================
-- 1. Columns
-- =====================================================================
-- What a student may know before starting: that it is a test, and its name.
alter table public.homework
  add column exam text check (exam in ('speaking', 'writing')),
  add column exam_title text;
alter table public.submissions add column deadline_at timestamptz;          -- tests only
alter table public.submission_assessments add column exam jsonb check (jsonb_typeof(exam) = 'object');   -- app.exam_estimate
create index submissions_open_exams_idx on public.submissions (deadline_at) where status = 'in_progress' and deadline_at is not null;

create function app.homework_exam() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select a.content->>'exam', case when a.content->>'exam' is not null then a.title end into new.exam, new.exam_title
    from public.assignments a where a.id = new.assignment_id;
  return new;
end $$;
create trigger homework_exam before insert on public.homework for each row execute function app.homework_exam();

-- =====================================================================
-- 2. What a test, and a question's figures, must look like
-- =====================================================================
create function app.check_task_data(d jsonb, n int) returns void
language plpgsql immutable set search_path = '' as $$
declare v_cols int; r jsonb;
begin
  if d is null or jsonb_typeof(d) = 'null' then return; end if;
  if jsonb_typeof(d) <> 'object' or jsonb_typeof(d->'columns') is distinct from 'array' or jsonb_typeof(d->'rows') is distinct from 'array'
     or exists (select 1 from jsonb_object_keys(d) k where k not in ('chart', 'title', 'unit', 'columns', 'rows'))
     or coalesce(d->>'chart', '') not in ('table', 'bar', 'line')
     or length(coalesce(d->>'title', '')) > 200 or length(coalesce(d->>'unit', '')) > 60 then
    raise exception 'The figures of question % are not valid.', n;
  end if;
  v_cols := jsonb_array_length(d->'columns');
  if v_cols not between 2 and 8 or jsonb_array_length(d->'rows') not between 1 and 20 then
    raise exception 'The figures of question % need 2 to 8 columns and 1 to 20 rows.', n;
  end if;
  for r in select d->'columns' union all select x from jsonb_array_elements(d->'rows') x loop
    if jsonb_typeof(r) <> 'array' or jsonb_array_length(r) <> v_cols
       or exists (select 1 from jsonb_array_elements(r) c where jsonb_typeof(c) <> 'string' or length(btrim(c #>> '{}')) not between 1 and 60) then
      raise exception 'Fill in every cell of the figures of question %.', n;
    end if;
  end loop;
end $$;

-- The figures as text, for the assessor.
create function app.task_data_text(d jsonb) returns text
language sql immutable set search_path = '' as $$
  select concat_ws(E'\n', nullif(d->>'title', ''), 'Unit: ' || nullif(d->>'unit', ''),
           (select string_agg(c, ' | ' order by i) from jsonb_array_elements_text(d->'columns') with ordinality t(c, i)),
           (select string_agg((select string_agg(c, ' | ' order by i) from jsonb_array_elements_text(r.x) with ordinality t(c, i)), E'\n' order by r.n)
              from jsonb_array_elements(d->'rows') with ordinality r(x, n)))
   where jsonb_typeof(d) = 'object';
$$;

create function app.check_exam(p_exam text, p_questions jsonb, p_skill public.skill) returns void
language plpgsql immutable set search_path = '' as $$
declare v_tasks text[];
begin
  if p_exam is null then return; end if;
  if p_exam not in ('speaking', 'writing') or p_skill::text <> p_exam then raise exception 'unknown kind of test'; end if;
  select array_agg(coalesce(q->>'task', '') order by o) into v_tasks from jsonb_array_elements(p_questions) with ordinality t(q, o);
  if p_exam = 'writing' then
    if cardinality(v_tasks) <> 2 or v_tasks[1] not in ('writing_academic_t1', 'writing_general_t1') or v_tasks[2] <> 'writing_t2' then
      raise exception 'A writing test is Task 1 and then Task 2.';
    end if;
    return;
  end if;
  if not v_tasks <@ array['speaking_p1', 'speaking_p2', 'speaking_p3']
     or v_tasks <> (select array_agg(x order by x) from unnest(v_tasks) x)
     or not 'speaking_p1' = any (v_tasks) or not 'speaking_p3' = any (v_tasks)
     or cardinality(array_positions(v_tasks, 'speaking_p2')) <> 1 then
    raise exception 'A speaking test is Part 1 questions, one Part 2 card, then Part 3 questions.';
  end if;
  if cardinality(v_tasks) > 14 then raise exception 'Keep a speaking test to 14 questions or fewer.'; end if;
  if exists (select 1 from jsonb_array_elements(p_questions) q where coalesce((q->>'max_seconds')::int, 120) > 120) then
    raise exception 'An answer in a speaking test is 2 minutes at most.';
  end if;
  if (select sum(coalesce((q->>'max_seconds')::int, 120)) from jsonb_array_elements(p_questions) q) > 1200 then
    raise exception 'Keep the answers of a speaking test to 20 minutes in all.';
  end if;
end $$;

do $p$
declare c regprocedure := 'public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text)';
        v_def text := pg_get_functiondef(c); v_new text;
begin
  perform app.p5_patch('app.check_questions(jsonb, jsonb, jsonb)',
    $o$        raise exception 'Question % has an unknown task type.', n;
      end if;$o$,
    $n$        raise exception 'Question % has an unknown task type.', n;
      end if;
      if v_type = 'open' then perform app.check_task_data(q->'data', n); end if;$n$);
  v_new := replace(v_def, 'p_audio_path text DEFAULT NULL::text)', 'p_audio_path text DEFAULT NULL::text, p_exam text DEFAULT NULL::text)');
  if v_new = v_def then raise exception '0083: create_custom_assignment has an unexpected signature'; end if;
  drop function public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text);
  execute v_new;
  c := 'public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text, text)';
  perform app.p5_patch(c, $o$  perform app.check_questions(p_questions, p_answers, coalesce(p_groups, '[]'));$o$,
    $n$  perform app.check_questions(p_questions, p_answers, coalesce(p_groups, '[]'));
  perform app.check_exam(p_exam, p_questions, p_skill);$n$);
  perform app.p5_patch(c, $o$            'audio_url', p_audio_url,$o$, $n$            'exam', p_exam,
            'audio_url', p_audio_url,$n$);
  perform app.p5_patch(c, $o$then x->'task' end,$o$, $n$then x->'task' end,
                                          'data', case when x->>'type' = 'open' then x->'data' end,$n$);
end $p$;
revoke execute on function public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text, text) from public, anon;
grant execute on function public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text, text) to authenticated;

-- =====================================================================
-- 3. Taking a test
-- =====================================================================
create function app.exam_minutes(p_exam text) returns int
language sql immutable set search_path = '' as $$ select case p_exam when 'writing' then 60 when 'speaking' then 45 end $$;

-- Has this student (or this parent's child) started the test?
create function app.exam_opened(p_homework uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.submissions s where s.homework_id = p_homework and s.started_at is not null
                   and s.student_id in (select app.my_student_ids()));
$$;
-- (as in 0002, except that a family reads a test only once it is started)
alter policy assignments_select on public.assignments using (
  app.is_staff(center_id) or app.has_role(center_id, '{mentor}')
  or exists (select 1 from public.homework h where h.assignment_id = assignments.id and app.can_see_group(h.group_id)
                and (h.exam is null or app.exam_opened(h.id))));

-- The signed-in student's own submission for a test, locked.
create function app.my_exam(p_homework uuid) returns public.submissions
language plpgsql security definer set search_path = '' as $$
declare h public.homework; v_student uuid; s public.submissions;
begin
  select * into h from public.homework where id = p_homework;
  if h.id is null then perform app.forbid(); end if;
  select st.id into v_student from public.students st join public.memberships m on m.id = st.membership_id
   where st.center_id = h.center_id and m.id = app.acting_membership() and m.status = 'active';
  if v_student is null or not exists (select 1 from public.enrollments
      where student_id = v_student and group_id = h.group_id and status = 'active') then
    perform app.forbid();
  end if;
  if h.exam is null then raise exception 'This homework is not a test.'; end if;
  insert into public.submissions (center_id, homework_id, student_id) values (h.center_id, h.id, v_student)
  on conflict (homework_id, student_id) do nothing;
  select * into s from public.submissions where homework_id = h.id and student_id = v_student for update;
  return s;
end $$;

-- Hands a test in with what is saved. Marking and the activity follow as for any homework.
create function app.finish_exam(p_submission uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.submissions;
begin
  update public.submissions set status = 'submitted', submitted_at = now()
   where id = p_submission and status = 'in_progress' returning * into s;
  if s.id is null then return; end if;
  perform app.add_activity(s.center_id, s.student_id, 'homework', 'Homework submitted',
    (select h.exam_title from public.homework h where h.id = s.homework_id), null, s.homework_id);
end $$;

create function app.exam_state(p_submission uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', s.status, 'exam', h.exam, 'title', h.exam_title, 'started_at', s.started_at,
           'deadline_at', s.deadline_at, 'server_now', clock_timestamp(), 'answers', s.answers)
         || case when s.status = 'in_progress' then jsonb_build_object('questions', a.content->'questions') else '{}'::jsonb end
  from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
  where s.id = p_submission;
$$;

-- Starts the test, or carries on with it: the deadline is set once.
create function public.start_exam(p_homework uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.submissions := app.my_exam(p_homework);
begin
  if s.status = 'not_started' then
    update public.submissions set status = 'in_progress', started_at = now(),
           deadline_at = now() + make_interval(mins => app.exam_minutes((select exam from public.homework where id = p_homework)))
     where id = s.id;
  elsif s.status = 'in_progress' and s.deadline_at <= now() then
    perform app.finish_exam(s.id);
  end if;
  return app.exam_state(s.id);
end $$;

-- Saves answers; p_submit hands the test in. After the deadline nothing is
-- saved any more: the test is handed in as it was ('late').
-- Speaking: one answer at a time, in order, and each is final.
create function public.save_exam(p_homework uuid, p_answers jsonb default '{}', p_submit boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.submissions := app.my_exam(p_homework); h public.homework; q jsonb; v jsonb; v_new jsonb; v_gap boolean := false;
begin
  if s.status in ('submitted', 'reviewed') then return app.exam_state(s.id); end if;
  if s.status <> 'in_progress' then raise exception 'Start the test first.'; end if;
  if s.deadline_at <= now() then
    perform app.finish_exam(s.id);
    return app.exam_state(s.id) || jsonb_build_object('late', true);
  end if;
  if jsonb_typeof(coalesce(p_answers, '{}')) <> 'object' then raise exception 'answers must be an object'; end if;
  if length(p_answers::text) > 100000 then raise exception 'Your answers are too long.'; end if;
  select * into h from public.homework where id = p_homework;
  v_new := s.answers;
  for q in select x from public.assignments a, jsonb_array_elements(a.content->'questions') with ordinality t(x, o) where a.id = h.assignment_id order by o loop
    v := p_answers->(q->>'id');
    if h.exam = 'writing' then
      if jsonb_typeof(v) = 'string' and length(v #>> '{}') <= 20000 then v_new := v_new || jsonb_build_object(q->>'id', v); end if;
    elsif s.answers ? (q->>'id') then
      if v is not null and v <> s.answers->(q->>'id') then raise exception 'This answer is already saved and cannot be changed.'; end if;
    elsif v is null then
      v_gap := true;
    else
      if v_gap then raise exception 'Answer the questions in order.'; end if;
      if coalesce(btrim(v #>> '{}'), '') = '' then raise exception 'A recording is missing. Record your answer again.'; end if;
      v_new := v_new || jsonb_build_object(q->>'id', v);
    end if;
  end loop;
  if h.exam = 'speaking' then perform app.check_spoken_answers(h, s.student_id, v_new); end if;
  update public.submissions set answers = v_new where id = s.id and answers <> v_new;
  if p_submit then perform app.finish_exam(s.id); end if;
  return app.exam_state(s.id);
end $$;

-- The browser hands in at the deadline; this does it for a closed one.
create function app.close_expired_exams() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id from public.submissions where status = 'in_progress' and deadline_at < now() - interval '15 seconds'
            order by deadline_at limit 500 for update skip locked loop
    perform app.finish_exam(r.id); n := n + 1;
  end loop;
  return n;
end $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('close-exams', '* * * * *', 'select app.close_expired_exams()');
  end if;
end $$;

do $p$ begin
  -- a test is saved only through save_exam
  perform app.p5_patch('public.save_submission(uuid, jsonb, boolean)',
    $o$  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then$o$,
    $n$  if v_h.exam is not null then raise exception 'This is a test. Open it in the test screen.'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then$n$);
  -- recordings of a test: while it runs, and until the answer is saved
  perform app.p5_patch('app.can_record_speaking(text)',
    $o$sb.status in ('submitted', 'reviewed')));$o$,
    $n$sb.status in ('submitted', 'reviewed'))
      and (h.exam is null or exists (select 1 from public.submissions sb
                      where sb.homework_id = h.id and sb.student_id = s.id and sb.status = 'in_progress'
                        and sb.deadline_at > now() and not sb.answers ? p.question_id)));$n$);
end $p$;

-- =====================================================================
-- 4. The whole-test estimate
-- =====================================================================
-- Jamy conventions, not published IELTS rules, and not calibrated:
--   jamy-speaking-test-1.0.0  each criterion averaged over all answers, then
--                             the mean of the four, rounded down to a half
--   jamy-writing-test-1.0.0   (Task 1 + 2 x Task 2) / 3, rounded down to a half
-- Every question must have its mark: otherwise complete is false and there is
-- no band. A part's band appears when all its answers are marked. (Sums are
-- divided last, so no rounding error can move a band.)
create function app.exam_estimate(p_exam text, p_questions jsonb, p_items jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  with q as (
    select o, x->>'id' as id, x->>'task' as task, p_items->(x->>'id') as it
      from jsonb_array_elements(p_questions) with ordinality t(x, o)
  ), c as (
    select q.task, e->>'name' as name, (e->>'band')::numeric as band, q.id
      from q cross join lateral jsonb_array_elements(q.it->'criteria') e where jsonb_typeof(q.it->'criteria') = 'array'
  ), ok as (   -- a marked answer: a band and four criteria
    select q.* , jsonb_typeof(q.it->'band') = 'number' and (select count(*) from c where c.id = q.id) = 4 as marked from q
  ), part as (
    select task, min(o) as o, count(*) as answers, count(*) filter (where marked) as marked,
           case when bool_and(coalesce(marked, false)) then
             (select floor(sum(c.band) * 2 / count(*)) / 2 from c where c.task = ok.task) end as band
      from ok group by task
  ), t as (select coalesce(bool_and(coalesce(marked, false)), false) as complete from ok)
  select jsonb_build_object(
    'exam', p_exam, 'policy', 'jamy-' || p_exam || '-test-1.0.0', 'complete', t.complete,
    'band', case when not t.complete then null
                 when p_exam = 'writing' then (select floor((sum(case when task = 'writing_t2' then 2 else 1 end * band)) * 2 / 3) / 2 from part)
                 else (select floor(sum(band) * 2 / count(*)) / 2 from c) end,
    'missing', (select coalesce(jsonb_agg(id order by o), '[]') from ok where not coalesce(marked, false)),
    'criteria', case when t.complete and p_exam = 'speaking' then
       (select jsonb_agg(jsonb_build_object('name', y.name, 'band', y.b) order by y.n) from (
          select c.name, round(avg(c.band), 2) as b,
                 array_position(array['Fluency and Coherence', 'Lexical Resource', 'Grammatical Range and Accuracy', 'Pronunciation'], c.name) as n
            from c group by c.name) y) end,
    'parts', (select jsonb_agg(jsonb_build_object('task', task, 'answers', answers, 'marked', marked, 'band', band) order by o) from part))
  from t where p_exam in ('speaking', 'writing');
$$;

do $p$
declare c constant regprocedure := 'public.assessment_complete(uuid, uuid, jsonb, jsonb)';
        r constant regprocedure := 'public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)';
begin
  perform app.p5_patch(c, $o$ v_short text; v_model text;$o$, $n$ v_short text; v_model text; v_exam jsonb;$n$);
  perform app.p5_patch(c, $o$  v_model := coalesce(left(p_result->>'model', 100),$o$,
    $n$  -- a test: its own estimate, or, with an answer missing or unmarked, no result at all
  select app.exam_estimate(a.content->>'exam', a.content->'questions', v_items) into v_exam from public.assignments a where a.id = v_assignment;
  if v_exam is not null then
    v_band := (v_exam->>'band')::numeric;
    if not (v_exam->>'complete')::boolean then v_final := null; v_flags := v_flags || 'incomplete'::text; end if;
    if v_exam->>'exam' = 'speaking' then v_feedback := null; end if;   -- too many for one note; each answer has its own
  end if;
  v_model := coalesce(left(p_result->>'model', 100),$n$);
  perform app.p5_patch(c, $o$         model, prompt_version, ai_request_ids)$o$, $n$         model, prompt_version, ai_request_ids, exam)$n$);
  perform app.p5_patch(c, $o$'prompt_version', 40), j.engine_version), v_req)$o$, $n$'prompt_version', 40), j.engine_version), v_req, v_exam)$n$);
  -- a mentor's version keeps the estimate it was based on
  perform app.p5_patch(r, $o$objective_weight, final_score, created_by)$o$, $n$objective_weight, final_score, created_by, exam)$n$);
  perform app.p5_patch(r, $o$a.objective_weight, v_score, v_me)$o$, $n$a.objective_weight, v_score, v_me, a.exam)$n$);
  perform app.p5_patch('public.my_homework_result(uuid)', $o$        'by_teacher', v_r.kind <> 'auto',$o$,
    $n$        'by_teacher', v_r.kind <> 'auto', 'exam', v_a.exam,$n$);
  -- the assessor gets a question's figures
  perform app.p5_patch('public.assessment_input(uuid, uuid)', $o$'prompt', q.prompt, 'answer', left(q.answer, 20000));$o$,
    $n$'prompt', q.prompt, 'answer', left(q.answer, 20000),
        'material', (select app.task_data_text(x->'data') from jsonb_array_elements(a.content->'questions') x where x->>'id' = q.id limit 1));$n$);
end $p$;

-- A mark by hand may carry a band (a test marked without AI).
do $p$
declare v_def text := pg_get_functiondef('public.review_submission(uuid, numeric, text)'::regprocedure); v_new text;
        f regprocedure;
begin
  v_new := replace(v_def, 'p_feedback text)', 'p_feedback text, p_band numeric DEFAULT NULL::numeric)');
  if v_new = v_def then raise exception '0083: review_submission has an unexpected signature'; end if;
  drop function public.review_submission(uuid, numeric, text);
  execute v_new;
  f := 'public.review_submission(uuid, numeric, text, numeric)';
  perform app.p5_patch(f, $o$  v_me := app.my_staff_membership(v_h.center_id);$o$,
    $n$  if p_band is not null and (p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2)) then
    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  v_me := app.my_staff_membership(v_h.center_id);$n$);
  perform app.p5_patch(f, $o$answers_hash, feedback, final_score, created_by)$o$, $n$answers_hash, feedback, band, final_score, created_by)$n$);
  perform app.p5_patch(f, $o$2000), round(p_score, 2), v_me)$o$, $n$2000), p_band, round(p_score, 2), v_me)$n$);
  perform app.p5_patch(f, $o$p_score, null, p_feedback, v_me)$o$, $n$p_score, p_band, p_feedback, v_me)$n$);
end $p$;
revoke execute on function public.review_submission(uuid, numeric, text, numeric) from public, anon;
grant execute on function public.review_submission(uuid, numeric, text, numeric) to authenticated;

-- Released test results of one's own child (or oneself): never one that
-- waits for a teacher.
create function public.child_exam_results(p_student uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_student is null or not p_student in (select app.my_student_ids()) then perform app.forbid(); end if;
  return (select coalesce(jsonb_object_agg(s.homework_id, jsonb_build_object('exam', h.exam, 'band', r.band, 'estimate', a.exam)), '{}')
    from public.submissions s
    join public.homework h on h.id = s.homework_id and h.exam is not null
    cross join lateral app.current_release(s.id) r
    join public.submission_assessments a on a.id = r.assessment_id
    where s.student_id = p_student and s.status = 'reviewed');
end $$;

-- =====================================================================
-- 5. The reservation covers the audio
-- =====================================================================
-- OpenRouter's max_price does not say how it treats audio, so the $2 per
-- million of a block cannot be relied on for it. Audio tokens are counted
-- apart, at $7 per million (AUDIO_PRICE in src/lib/ai/gemini.ts, an
-- assumption) or our price list's figure when that is higher. The longest
-- recording is 300 seconds, 9,600 tokens at 32 a second: $0.0672.
drop function app.ai_reservation(text, text, int, int, numeric, boolean);
create function app.ai_reservation(p_kind text, p_model text, p_max_input int, p_max_output int, p_item_usd numeric, p_cost_reported boolean,
                                   p_max_audio int default 0)   -- part of p_max_input
returns numeric language sql stable security definer set search_path = '' as $$
  select case when y.priced is null then y.block
              when coalesce(p_cost_reported, false) then greatest(y.priced, y.block)
              else y.priced end
  from (select coalesce(case when p_max_input > 0 then p_max_input end, case p_kind when 'extract' then 24000 when 'audio' then 24000 else 6000 end) as i,
               coalesce(case when p_max_output >= 0 then p_max_output end, case p_kind when 'extract' then 14000 when 'audio' then 0 else 9000 end) as o,
               greatest(coalesce(p_max_audio, 0), 0) as a) x,
       lateral (select app.ai_cost(p_model, x.i, x.o, 0, x.a, now()) as priced,
                       greatest(p_item_usd, 0.05) * greatest(1, ceil((x.i - x.a) / 7500.0), ceil(x.o / 5000.0))
                         + x.a * greatest(7, (app.ai_price(p_model, now())).audio_usd_per_mtok) / 1000000.0 as block) y;
$$;

do $p$
declare v_def text := pg_get_functiondef('public.assessment_call_start(uuid, uuid, text, text, int, int, boolean)'::regprocedure); v_new text;
        g constant regprocedure := 'public.assessment_claim(text, boolean, int, int, text[])';
begin
  v_new := replace(v_def, 'p_cost_reported boolean DEFAULT false)', 'p_cost_reported boolean DEFAULT false, p_max_audio integer DEFAULT 0)');
  if v_new = v_def then raise exception '0083: assessment_call_start has an unexpected signature'; end if;
  drop function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean);
  execute v_new;
  perform app.p5_patch('public.assessment_call_start(uuid, uuid, text, text, int, int, boolean, int)',
    'lim.reserve_usd_per_item, p_cost_reported)', 'lim.reserve_usd_per_item, p_cost_reported, p_max_audio)');
  perform app.p5_patch(g, $o$app.ai_reservation('assessment', p_model, 7500, 4524, (select d.reserve_usd_per_item from public.ai_limit_defaults d where d.id), true)$o$,
    $n$app.ai_reservation('assessment', p_model, 17100, 4524, (select d.reserve_usd_per_item from public.ai_limit_defaults d where d.id), true, 9600)$n$);
  perform app.p5_patch(g, $o$app.ai_cost(p_model, 7500, 4500, 1024, 6000, now())$o$, $n$app.ai_cost(p_model, 14600, 4524, 1024, 9600, now())$n$);
end $p$;

-- =====================================================================
-- 6. Access
-- =====================================================================
revoke execute on function app.homework_exam(), app.check_task_data(jsonb, int), app.task_data_text(jsonb), app.check_exam(text, jsonb, public.skill),
  app.exam_minutes(text), app.my_exam(uuid), app.finish_exam(uuid), app.exam_state(uuid), app.close_expired_exams(),
  app.exam_estimate(text, jsonb, jsonb), app.ai_reservation(text, text, int, int, numeric, boolean, int) from public, anon, authenticated;
revoke execute on function app.exam_opened(uuid) from public, anon;
grant execute on function app.exam_opened(uuid) to authenticated;   -- the policy above runs as the reader
revoke execute on function public.start_exam(uuid), public.save_exam(uuid, jsonb, boolean), public.child_exam_results(uuid) from public, anon;
grant execute on function public.start_exam(uuid), public.save_exam(uuid, jsonb, boolean), public.child_exam_results(uuid) to authenticated;
revoke execute on function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean, int) from public, anon, authenticated;
grant execute on function public.assessment_call_start(uuid, uuid, text, text, int, int, boolean, int) to service_role;

drop function app.p5_patch(regprocedure, text, text);
