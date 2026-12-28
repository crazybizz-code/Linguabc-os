-- 0101: all of IELTS as homework.
--
-- 1. A published Library test (Reading Academic or General Training, Listening), or one passage or part of it, is set as
--    homework without a mock: assign_library_test. The centre keeps its own copy of the questions, the key and the
--    transcript, so a later change of the test does not touch homework that is already set.
--    A whole test runs on the test screen (60 or 40 minutes) and is marked in the database; a part is ordinary homework.
-- 2. General Training Reading has its own conversion. The four anchors are the averages ielts.org publishes (15 = 4,
--    23 = 5, 30 = 6, 35 = 7); between them the steps are Jamy's. Always an estimate.
-- 3. Timed tests of one writing task or of some speaking parts.
-- 4. Criterion marks by hand for each writing task and for speaking (review_submission, p_items). Task 2 counts twice.
--    Speaking without all three parts never has an overall band: criteria only.
--
-- Way back: supabase/rollback/0101_homework_ielts.down.sql.

create function app.p13_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> p_times then raise exception '0101: expected "%" % times in %, found %', p_old, p_times, p_fn, v_n; end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ============================================================ 1. which IELTS a Library test is
alter table public.library_tests add column course text not null default 'ielts_academic' check (course in ('ielts_academic', 'ielts_general'));

do $$
declare v_def text := pg_get_functiondef('public.save_library_test(uuid,skill,text,cefr_level,jsonb,jsonb,jsonb)'::regprocedure); v_new text;
begin
  v_new := regexp_replace(v_def, 'p_transcripts jsonb DEFAULT ([^)]*)\)', 'p_transcripts jsonb DEFAULT \1, p_course text DEFAULT NULL::text)');
  if v_new = v_def then raise exception '0101: save_library_test looks different'; end if;
  drop function public.save_library_test(uuid, public.skill, text, public.cefr_level, jsonb, jsonb, jsonb);
  execute v_new;
end $$;
select app.p13_patch('public.save_library_test(uuid,skill,text,cefr_level,jsonb,jsonb,jsonb,text)', $o$insert into public.library_tests (skill, title, level, sections, question_count, created_by)
    values (p_skill, btrim(p_title), p_level, p_sections, jsonb_array_length(v_questions), app.current_uid())$o$, $n$insert into public.library_tests (skill, title, level, course, sections, question_count, created_by)
    values (p_skill, btrim(p_title), p_level, coalesce(p_course, 'ielts_academic'), p_sections, jsonb_array_length(v_questions), app.current_uid())$n$);
select app.p13_patch('public.save_library_test(uuid,skill,text,cefr_level,jsonb,jsonb,jsonb,text)', $o$level = p_level, sections = p_sections,$o$, $n$level = p_level, course = coalesce(p_course, course), sections = p_sections,$n$);
revoke all on function public.save_library_test(uuid, public.skill, text, public.cefr_level, jsonb, jsonb, jsonb, text) from public, anon;
grant execute on function public.save_library_test(uuid, public.skill, text, public.cefr_level, jsonb, jsonb, jsonb, text) to authenticated;

select app.p13_patch('app.academic_band(text,integer,integer)', $o$('reading',4,2.5),('reading',2,2.0),('reading',1,1.0))$o$, $n$('reading',4,2.5),('reading',2,2.0),('reading',1,1.0),
    ('reading_general',40,9.0),('reading_general',39,8.5),('reading_general',37,8.0),('reading_general',36,7.5),('reading_general',35,7.0),
    ('reading_general',32,6.5),('reading_general',30,6.0),('reading_general',27,5.5),('reading_general',23,5.0),('reading_general',19,4.5),
    ('reading_general',15,4.0),('reading_general',12,3.5),('reading_general',9,3.0),('reading_general',6,2.5),('reading_general',3,2.0),('reading_general',1,1.0))$n$);
create function app.objective_band(p_skill text, p_course text, p_raw int, p_total int) returns numeric language sql immutable set search_path = '' as $$
  select app.academic_band(case when p_skill = 'reading' and p_course = 'ielts_general' then 'reading_general' else p_skill end, p_raw, p_total);
$$;
select app.p13_patch('app.finalize_attempt(uuid)', 'v_band := app.academic_band(a.skill::text, v_raw, v_total);',
  'v_band := app.objective_band(a.skill::text, (select course from public.library_tests where id = a.test_id), v_raw, v_total);');

-- ============================================================ 2. which parts a test has
/** The task types of a test or of written and spoken homework, in order, without follow-ups. */
create function app.exam_parts(p_content jsonb) returns text[] language sql immutable set search_path = '' as $$
  select array_agg(task order by o) from (
    select coalesce(q->>'task', app.question_task(p_content, q->>'id')) as task, min(o) as o
      from jsonb_array_elements(coalesce(p_content->'questions', '[]')) with ordinality t(q, o)
     where q->>'type' in ('open', 'speak') and not q ? 'followup' group by 1) x where task is not null;
$$;
/** Speaking has an overall band only with all three parts; work without spoken questions is not concerned. */
create function app.speaking_is_whole(p_content jsonb) returns boolean language sql immutable set search_path = '' as $$
  select not exists (select 1 from jsonb_array_elements(coalesce(p_content->'questions', '[]')) q where q->>'type' = 'speak')
      or coalesce(app.exam_parts(p_content) @> array['speaking_p1', 'speaking_p2', 'speaking_p3'], false);
$$;
select app.p13_patch('app.has_band(uuid)', $o$select a.course <> 'general' and coalesce($o$, $n$select a.course <> 'general' and app.speaking_is_whole(a.content) and coalesce($n$);

create function app.exam_minutes(p_exam text, p_content jsonb) returns int language sql immutable set search_path = '' as $$
  select case p_exam when 'reading' then 60 when 'listening' then 40
    when 'writing' then case app.exam_parts(p_content) when array['writing_t2'] then 40 when array['writing_academic_t1'] then 20 when array['writing_general_t1'] then 20 else 60 end
    when 'speaking' then case when app.speaking_is_whole(p_content) then 45 else 25 end end;
$$;
select app.p13_patch('public.start_exam(uuid)', 'app.exam_minutes((select exam from public.homework where id = p_homework))',
  '(select app.exam_minutes(h.exam, a.content) from public.homework h join public.assignments a on a.id = h.assignment_id where h.id = p_homework)');
drop function app.exam_minutes(text);

select app.p13_patch('app.check_exam(text,jsonb,skill)', $o$if cardinality(v_tasks) <> 2 or v_tasks[1] not in ('writing_academic_t1', 'writing_general_t1') or v_tasks[2] <> 'writing_t2' then
      raise exception 'A writing test is Task 1 and then Task 2.';$o$, $n$if not (cardinality(v_tasks) = 1 and v_tasks[1] in ('writing_t2', 'writing_academic_t1', 'writing_general_t1'))
       and (cardinality(v_tasks) <> 2 or v_tasks[1] not in ('writing_academic_t1', 'writing_general_t1') or v_tasks[2] <> 'writing_t2') then
      raise exception 'A writing test is Task 1 and then Task 2, or one of them.';$n$);
select app.p13_patch('app.check_exam(text,jsonb,skill)', $o$
     or not 'speaking_p1' = any (v_tasks) or not 'speaking_p3' = any (v_tasks)
     or cardinality(array_positions(v_tasks, 'speaking_p2')) <> 1 then
    raise exception 'A speaking test is Part 1 questions, one Part 2 card, then Part 3 questions.';$o$, $n$
     or cardinality(array_positions(v_tasks, 'speaking_p2')) > 1 then
    raise exception 'A speaking test is Part 1 questions, one Part 2 card, then Part 3 questions, or some of these parts.';$n$);
select app.p13_patch('app.check_exam(text,jsonb,skill)', $o$
     or not exists (select 1 from jsonb_array_elements(p_questions) q where q->>'task' = 'speaking_p3' and not q ? 'followup')$o$, '');

alter table public.homework drop constraint homework_exam_check;
alter table public.homework add constraint homework_exam_check check (exam in ('speaking', 'writing', 'reading', 'listening'));
-- shown to the student before the test is opened, when the questions are not
alter table public.homework add column exam_parts text[];
update public.homework h set exam_parts = app.exam_parts(a.content) from public.assignments a where a.id = h.assignment_id and h.exam is not null;

create or replace function app.homework_exam() returns trigger language plpgsql security definer set search_path = '' as $$
declare a public.assignments;
begin
  select * into a from public.assignments where id = new.assignment_id;
  new.exam := a.content->>'exam';
  if new.exam is not null then new.exam_title := a.title; new.exam_parts := app.exam_parts(a.content); else new.exam_title := null; new.exam_parts := null; end if;
  -- the answers are shown after homework is handed in
  if a.library_test_id is not null and exists (select 1 from public.mock_sessions m where m.center_id = new.center_id and m.status not in ('completed', 'cancelled')
       and a.library_test_id in (m.reading_test_id, m.listening_test_id)) then
    raise exception 'This test is chosen for a mock that is not finished. Homework shows the answers, so choose another test.';
  end if;
  return new;
end $$;
select app.p13_patch(p.oid::regprocedure, 'update public.homework set exam_title = n.title where', 'update public.homework set exam_title = n.title, exam_parts = app.exam_parts(n.content) where')
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'update_custom_assignment';

-- one task alone counts for itself; some speaking parts have criteria and no overall band
select app.p13_patch('app.exam_estimate(text,jsonb,jsonb)', $o$(select floor((sum(case when task = 'writing_t2' then 2 else 1 end * band)) * 2 / 3) / 2 from part)$o$,
  $n$(select floor(sum(case when task = 'writing_t2' then 2 else 1 end * band) * 2 / sum(case when task = 'writing_t2' then 2 else 1 end)) / 2 from part)
                 when not app.speaking_is_whole(jsonb_build_object('questions', p_questions)) then null$n$);
select app.p13_patch('app.exam_estimate(text,jsonb,jsonb)', $o$
  from t where p_exam in ('speaking', 'writing');$o$, $n$
    || case when cardinality(app.exam_parts(jsonb_build_object('questions', p_questions))) < case p_exam when 'writing' then 2 else 3 end then '{"partial": true}'::jsonb else '{}'::jsonb end
  from t where p_exam in ('speaking', 'writing');$n$);

-- ============================================================ 3. Library tests as homework
alter table public.assignments add column library_test_id uuid references public.library_tests (id), add column library_test_section text;
create index assignments_library_test_idx on public.assignments (library_test_id, center_id) where library_test_id is not null;

/** Does this homework play this Library recording? */
create function app.plays_library_audio(p_content jsonb, p_name text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_content->>'library_audio' = p_name, false) or exists (select 1 from jsonb_array_elements(coalesce(p_content->'sections', '[]')) s where s->>'audio_path' = p_name);
$$;
-- in use, so it is not deleted (the storage policy asks), also after the test itself got a new recording
create or replace function app.library_audio_used(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.library_tests t, jsonb_array_elements(t.sections) s
                 where t.id = app.library_audio_test(p_name) and s->>'audio_path' = p_name)
      or exists (select 1 from public.assignments a where a.library_test_id = app.library_audio_test(p_name) and app.plays_library_audio(a.content, p_name));
$$;
/** Staff and mentors of a centre that set it; a student or parent only through homework asked of them, a test only once it is open. */
create function app.can_hear_homework_library(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.assignments a where a.library_test_id = app.library_audio_test(p_name) and app.plays_library_audio(a.content, p_name)
      and (app.is_staff(a.center_id) or app.has_role(a.center_id, '{mentor}')
        or exists (select 1 from public.homework h where h.assignment_id = a.id and h.center_id = a.center_id and app.can_see_group(h.group_id)
                     and app.homework_for_me(h.id) and (h.exam is null or app.exam_opened(h.id)))));
$$;
select app.p13_patch('app.can_hear_library_audio(text)', 'select app.is_platform_admin()', 'select app.is_platform_admin() or app.can_hear_homework_library(p_name)');

create or replace function app.library_allowance() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.center_library_access where center_id = new.center_id)
     or exists (select 1 from public.centers where id = new.center_id and is_demo) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('library-items:' || new.center_id::text, 0));
  if new.library_test_id is not null and exists (select 1 from public.assignments where center_id = new.center_id and library_test_id = new.library_test_id) then return new; end if;
  if (select count(distinct coalesce(library_item_id, library_test_id::text)) from public.assignments where center_id = new.center_id and (library_item_id is not null or library_test_id is not null)) >= 10 then
    raise exception 'Your centre has set 10 different Library items. Ask Jamy to open the whole Library for it.';
  end if;
  return new;
end $$;
drop trigger assignments_library_allowance on public.assignments;
create trigger assignments_library_allowance before insert on public.assignments for each row
  when (new.library_item_id is not null or new.library_test_id is not null) execute function app.library_allowance();

/** A published Library test, or one section of it, as homework. p_section null: the whole test, timed. */
create function public.assign_library_test(p_center uuid, p_test uuid, p_section text, p_group uuid, p_due_at timestamptz, p_instructions text default null, p_students uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.library_tests; k public.library_test_keys; v_sections jsonb; v_questions jsonb; v_content jsonb; v_answers jsonb; v_script text; v_title text; v_id uuid; v_me uuid;
begin
  if not (app.is_academic_manager(p_center)
          or (app.is_mentor_of_group(p_group) and exists (select 1 from public.groups where id = p_group and center_id = p_center))) then
    perform app.forbid();
  end if;
  select * into t from public.library_tests where id = p_test and status = 'published' for share;
  if t.id is null then raise exception 'This test is not in the Library any more.'; end if;
  select * into k from public.library_test_keys where test_id = p_test;
  select coalesce(jsonb_agg(s order by o), '[]') into v_sections from jsonb_array_elements(t.sections) with ordinality x(s, o) where p_section is null or s->>'id' = p_section;
  if jsonb_array_length(v_sections) = 0 then raise exception 'This part is not in the test any more. Reload the page.'; end if;
  v_questions := app.test_questions(v_sections);
  if jsonb_array_length(v_questions) = 0 then raise exception 'This part has no questions.'; end if;
  select coalesce(jsonb_object_agg(q->>'id', k.answers->(q->>'id')) filter (where k.answers ? (q->>'id')), '{}') into v_answers from jsonb_array_elements(v_questions) q;
  select string_agg(case when p_section is null then coalesce(s->>'title', '') || E'\n' else '' end || (k.transcripts->>(s->>'id')), E'\n\n' order by o) into v_script
    from jsonb_array_elements(v_sections) with ordinality x(s, o) where coalesce(k.transcripts->>(s->>'id'), '') <> '';
  v_content := jsonb_build_object('questions', v_questions, 'groups', app.test_groups(v_sections)) ||
    case when p_section is null then jsonb_build_object('exam', t.skill, 'sections', (
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', s->>'id', 'title', s->>'title', 'passage', s->>'passage', 'audio_path', s->>'audio_path',
                 'questions', (select jsonb_agg(q->>'id' order by n) from jsonb_array_elements(coalesce(s->'questions', '[]')) with ordinality y(q, n)))) order by o)
          from jsonb_array_elements(v_sections) with ordinality x(s, o)))
      else jsonb_strip_nulls(jsonb_build_object('passage', v_sections->0->>'passage', 'library_audio', v_sections->0->>'audio_path')) end;
  v_title := left(t.title || case when p_section is null then '' else ' · ' || coalesce(nullif(btrim(v_sections->0->>'title'), ''), p_section) end, 200);

  perform pg_advisory_xact_lock(hashtextextended('library-test:' || p_center || p_test || coalesce(p_section, ''), 0));
  select a.id into v_id from public.assignments a join public.assignment_keys x on x.assignment_id = a.id
   where a.center_id = p_center and a.library_test_id = p_test and a.library_test_section is not distinct from p_section and a.status = 'approved'
     and a.title = v_title and a.course = t.course and a.content = v_content and x.answers = v_answers and x.transcript is not distinct from v_script limit 1;
  if v_id is null then
    v_me := app.my_staff_membership(p_center);
    insert into public.assignments (center_id, title, skill, level, course, source, library_test_id, library_test_section, content, status, created_by, approved_by, approved_at)
    values (p_center, v_title, t.skill, t.level, t.course, 'library', p_test, p_section, v_content, 'approved', v_me, v_me, now()) returning id into v_id;
    insert into public.assignment_keys (assignment_id, center_id, answers, transcript) values (v_id, p_center, v_answers, v_script);
  end if;
  return public.set_homework(v_id, p_group, p_due_at, p_instructions, p_students);
end $$;

-- and the other way round: a mock is not the place for a test whose answers these students have seen
select app.p13_patch('public.set_mock_tests(uuid,uuid,uuid)', $o$  update public.mock_sessions set reading_test_id = p_reading$o$, $n$  if exists (select 1 from public.assignments a join public.homework h on h.assignment_id = a.id join public.submissions b on b.homework_id = h.id
              join public.mock_results r on r.student_id = b.student_id and r.mock_session_id = p_session
              where a.center_id = s.center_id and h.withdrawn_at is null
                and ((a.library_test_id = p_reading and p_reading is distinct from s.reading_test_id) or (a.library_test_id = p_listening and p_listening is distinct from s.listening_test_id))) then
    raise exception 'Some of these students had this test, or a part of it, as homework. Choose another test.';
  end if;
  update public.mock_sessions set reading_test_id = p_reading$n$);

-- ============================================================ 4. taking and marking a whole Reading or Listening test
select app.p13_patch('app.exam_state(uuid)', $o$jsonb_build_object('questions', app.asked_questions(s.id, a.content->'questions'))$o$,
  $n$jsonb_strip_nulls(jsonb_build_object('questions', app.asked_questions(s.id, a.content->'questions'), 'groups', a.content->'groups', 'sections', a.content->'sections'))$n$);
select app.p13_patch('public.save_exam(uuid,jsonb,boolean)', $o$    if h.exam = 'writing' then$o$, $n$    if h.exam in ('reading', 'listening') then
      if jsonb_typeof(v) = 'null' then v_new := v_new - (q->>'id');
      elsif jsonb_typeof(v) in ('string', 'number', 'array') and length(v::text) <= 2000 then v_new := v_new || jsonb_build_object(q->>'id', v); end if;
    elsif h.exam = 'writing' then$n$);

create or replace function app.finish_exam(p_submission uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.submissions;
begin
  update public.submissions x set status = 'submitted', submitted_at = now(),
         score = (select app.grade_answers(h.assignment_id, x.answers) from public.homework h where h.id = x.homework_id and h.exam in ('reading', 'listening'))
   where x.id = p_submission and x.status = 'in_progress' returning * into s;
  if s.id is null then return; end if;
  perform app.add_activity(s.center_id, s.student_id, 'homework', 'Homework submitted',
    (select h.exam_title from public.homework h where h.id = s.homework_id) || coalesce(' · ' || round(s.score)::text || '%', ''), null, s.homework_id);
end $$;

/** Right answers out of all, and the estimated band of a whole test of 40. Null for anything but a handed-in Reading or Listening test. */
create function app.test_result(p_submission uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('exam', h.exam, 'course', a.course, 'raw', m.raw, 'total', m.total,
           'band', case when m.total = 40 then app.objective_band(h.exam, a.course, m.raw, m.total) end)
    from public.submissions s join public.homework h on h.id = s.homework_id and h.exam in ('reading', 'listening') join public.assignments a on a.id = h.assignment_id
    join public.assignment_keys k on k.assignment_id = a.id
    cross join lateral (select coalesce(sum((x.value->>'earned')::int), 0)::int as raw, coalesce(sum((x.value->>'total')::int), 0)::int as total
                          from jsonb_each(app.mark_map(a.content->'questions', k.answers, s.answers)) x) m
   where s.id = p_submission and s.status in ('submitted', 'reviewed');
$$;
/** For the mentor's page: the results of a whole Reading or Listening test, by submission. */
create function public.homework_test_results(p_homework uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.homework;
begin
  select * into h from public.homework where id = p_homework;
  if h.id is null or not (app.has_role(h.center_id, '{owner,admin,academic_manager}') or app.can_teach_group(h.group_id)) then perform app.forbid(); end if;
  return (select coalesce(jsonb_object_agg(s.id, app.test_result(s.id)), '{}') from public.submissions s where s.homework_id = h.id and s.status in ('submitted', 'reviewed') and h.exam in ('reading', 'listening'));
end $$;

select app.p13_patch('public.my_homework_result(uuid)', $o$'by_teacher', v_r.kind <> 'auto', 'exam', v_a.exam,$o$,
  $n$'by_teacher', v_r.kind <> 'auto', 'exam', v_a.exam, 'by_hand', case when v_a.source = 'mentor' and v_a.based_on is null then true end,$n$);
select app.p13_patch('public.my_homework_result(uuid)', $o$    || case when v_t is not null then$o$, $n$    || case when v_h.exam in ('reading', 'listening') then jsonb_build_object('test', app.test_result(v_s.id)) else '{}'::jsonb end
    || case when v_t is not null then$n$);
create or replace function public.child_exam_results(p_student uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_student is null or not p_student in (select app.my_student_ids()) then perform app.forbid(); end if;
  return (select coalesce(jsonb_object_agg(id, r), '{}') from (
    select s.homework_id as id, jsonb_build_object('exam', h.exam, 'band', r.band, 'estimate', a.exam) as r
      from public.submissions s
      join public.homework h on h.id = s.homework_id and h.exam in ('speaking', 'writing')
      cross join lateral app.current_release(s.id) r
      join public.submission_assessments a on a.id = r.assessment_id
      where s.student_id = p_student and s.status = 'reviewed'
    union all
    select s.homework_id, app.test_result(s.id) from public.submissions s join public.homework h on h.id = s.homework_id and h.exam in ('reading', 'listening')
      where s.student_id = p_student and s.status in ('submitted', 'reviewed')) x);
end $$;

-- ============================================================ 5. criteria by hand
create function app.task_criteria(p_task text) returns text[] language sql immutable set search_path = '' as $$
  select case when p_task in ('writing_academic_t1', 'writing_general_t1') then array['Task Achievement', 'Coherence and Cohesion', 'Lexical Resource', 'Grammatical Range and Accuracy']
              when p_task = 'writing_t2' then array['Task Response', 'Coherence and Cohesion', 'Lexical Resource', 'Grammatical Range and Accuracy']
              when p_task in ('speaking_p1', 'speaking_p2', 'speaking_p3') then array['Fluency and Coherence', 'Lexical Resource', 'Grammatical Range and Accuracy', 'Pronunciation'] end;
$$;

/**
 * A mentor's marks as they are stored: for each written IELTS question, and
 * once for all the speaking (":speaking", as an examiner does). Each has its
 * four criteria, a note on any of them, and feedback of its own.
 */
create function app.hand_items(p_assignment uuid, p_items jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.assignments; r record; c jsonb; v_task text; v_names text[]; v_out jsonb := '{}'; v_crit jsonb; v_sum numeric; n text; v_band numeric;
begin
  if p_items is null or p_items = '{}'::jsonb then return null; end if;
  if jsonb_typeof(p_items) <> 'object' or length(p_items::text) > 60000 then raise exception 'The marks by criterion could not be read. Reload the page.'; end if;
  select * into a from public.assignments where id = p_assignment;
  for r in select key, value from jsonb_each(p_items) loop
    if r.key = ':speaking' then
      v_task := (select x from unnest(app.exam_parts(a.content)) x where x like 'speaking%' limit 1);
    else
      v_task := (select app.question_task(a.content, r.key) from jsonb_array_elements(a.content->'questions') q where q->>'id' = r.key and q->>'type' = 'open');
    end if;
    if a.course = 'general' or not app.is_ielts_task(v_task) then raise exception 'This is not an IELTS task, so it has no band. Give a score only.'; end if;
    v_names := app.task_criteria(v_task);
    v_crit := '[]'; v_sum := 0;
    foreach n in array v_names loop
      select x into c from jsonb_array_elements(case when jsonb_typeof(r.value->'criteria') = 'array' then r.value->'criteria' else '[]' end) x where x->>'name' = n limit 1;
      if c is null or jsonb_typeof(c->'band') is distinct from 'number' then raise exception 'Give a band for every criterion.'; end if;
      v_band := (c->>'band')::numeric;
      if v_band < 0 or v_band > 9 or v_band * 2 <> floor(v_band * 2) then raise exception 'A band is 0 to 9 in steps of 0.5.'; end if;
      v_sum := v_sum + v_band;
      v_crit := v_crit || jsonb_strip_nulls(jsonb_build_object('name', n, 'band', v_band, 'comment', left(nullif(btrim(c->>'comment'), ''), 500)));
    end loop;
    v_out := v_out || jsonb_build_object(r.key, jsonb_strip_nulls(jsonb_build_object('type', case when r.key = ':speaking' then 'speak' else 'open' end, 'criteria', v_crit,
      'band', case when r.key <> ':speaking' or app.speaking_is_whole(a.content) then round(floor(v_sum * 2 / 4) / 2, 1) end, 'feedback', left(nullif(btrim(r.value->>'feedback'), ''), 2000))));
  end loop;
  return v_out;
end $$;

/** The band of the whole work from its tasks: writing Task 2 counts twice, spoken answers equally. Null when writing and speaking are mixed or, with p_all, when a task has no band. */
create function app.items_band(p_assignment uuid, p_items jsonb, p_all boolean) returns numeric language sql stable security definer set search_path = '' as $$
  with q as (
    select x->>'type' as type, app.question_task(a.content, x->>'id') as task,
           (case when p_items ? ':speaking' and x->>'type' = 'speak' then p_items->':speaking' else p_items->(x->>'id') end->>'band')::numeric as band
      from public.assignments a, jsonb_array_elements(a.content->'questions') x where a.id = p_assignment and x->>'type' in ('open', 'speak')
  )
  select case when count(band) > 0 and (not p_all or count(*) = count(band)) and count(distinct type) = 1 then
    floor(sum(band * case when task = 'writing_t2' then 2 else 1 end) * 2 / sum(case when task = 'writing_t2' then 2 else 1 end) filter (where band is not null)) / 2 end from q;
$$;

/** The whole of a writing or speaking test marked by hand, in the shape of exam_estimate. */
create function app.hand_estimate(p_assignment uuid, p_items jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select case a.content->>'exam'
    when 'writing' then app.exam_estimate('writing', a.content->'questions', p_items) || '{"policy": "jamy-writing-by-hand-1.0.0"}'
    when 'speaking' then case when p_items ? ':speaking' then jsonb_strip_nulls(jsonb_build_object('exam', 'speaking', 'policy', 'jamy-speaking-by-hand-1.0.0', 'complete', true,
        'partial', case when not app.speaking_is_whole(a.content) then true end, 'band', p_items->':speaking'->'band',
        'criteria', (select jsonb_agg(jsonb_build_object('name', c->'name', 'band', c->'band') order by o) from jsonb_array_elements(p_items->':speaking'->'criteria') with ordinality t(c, o)))) end end
    from public.assignments a where a.id = p_assignment and p_items is not null;
$$;

select app.p13_patch('app.shown_items(uuid,jsonb)', $o$a.course <> 'general' and app.is_ielts_task(app.question_task(a.content, e.key))$o$, $n$a.course <> 'general' and (e.key = ':speaking' or app.is_ielts_task(app.question_task(a.content, e.key)))$n$);

do $$
declare v_def text := pg_get_functiondef('public.review_submission(uuid,numeric,text,numeric)'::regprocedure); v_new text;
begin
  v_new := replace(v_def, 'p_band numeric DEFAULT NULL::numeric)', 'p_band numeric DEFAULT NULL::numeric, p_items jsonb DEFAULT NULL::jsonb)');
  if v_new = v_def then raise exception '0101: review_submission looks different'; end if;
  drop function public.review_submission(uuid, numeric, text, numeric);
  execute v_new;
end $$;
select app.p13_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', 'v_new uuid; v_version int;', 'v_new uuid; v_version int; v_items jsonb; v_band numeric := p_band;');
select app.p13_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', '  v_me := app.my_staff_membership(v_h.center_id);', $n$  v_items := app.hand_items(v_h.assignment_id, p_items);
  if v_band is null and v_items is not null and app.submission_has_band(p_submission) then v_band := app.items_band(v_h.assignment_id, v_items, true); end if;
  v_me := app.my_staff_membership(v_h.center_id);$n$);
select app.p13_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', 'feedback, band, final_score, created_by)', 'feedback, band, final_score, created_by, items, exam)');
select app.p13_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', $o$left(nullif(btrim(p_feedback), ''), 2000), p_band, round(p_score, 2), v_me)$o$,
  $n$left(nullif(btrim(p_feedback), ''), 2000), v_band, round(p_score, 2), v_me, coalesce(v_items, '{}'), app.hand_estimate(v_h.assignment_id, v_items))$n$);
select app.p13_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', '                               p_score, p_band, p_feedback, v_me);', '                               p_score, v_band, p_feedback, v_me);');
-- homework of several IELTS tasks (not a timed test) weighs them the same way when the AI marks it
select app.p13_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', 'v_band := floor((select avg(b) from unnest(v_bands) b) * 2) / 2;', 'v_band := app.items_band(v_assignment, v_items, false);');

select app.p13_patch(f, $o$    raise exception 'This is not an IELTS task, so it has no band. Give a score only.';$o$, $n$    raise exception '%', case when app.speaking_is_whole((select w.content from public.assignments w join public.homework y on y.assignment_id = w.id join public.submissions z on z.homework_id = y.id where z.id = p_submission))
      then 'This is not an IELTS task, so it has no band. Give a score only.' else 'Speaking has a band only when all three parts are in the homework. Give a score only.' end;$n$)
  from unnest(array['public.review_submission(uuid,numeric,text,numeric,jsonb)', 'public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)']::regprocedure[]) f;

revoke all on function public.review_submission(uuid, numeric, text, numeric, jsonb), public.assign_library_test(uuid, uuid, text, uuid, timestamptz, text, uuid[]), public.homework_test_results(uuid) from public, anon;
grant execute on function public.review_submission(uuid, numeric, text, numeric, jsonb), public.assign_library_test(uuid, uuid, text, uuid, timestamptz, text, uuid[]), public.homework_test_results(uuid) to authenticated;
revoke execute on function app.objective_band(text, text, int, int), app.exam_parts(jsonb), app.speaking_is_whole(jsonb), app.exam_minutes(text, jsonb), app.plays_library_audio(jsonb, text),
  app.test_result(uuid), app.task_criteria(text), app.hand_items(uuid, jsonb), app.items_band(uuid, jsonb, boolean), app.hand_estimate(uuid, jsonb), app.can_hear_homework_library(text) from public, anon, authenticated;

drop function app.p13_patch(regprocedure, text, text, int);
