-- Way back from 0102_homework_levels.
-- Stops while something only 0102 can show or mark is in use: whole-sentence
-- questions, mixed homework, marks for the level, or the level release of the AI
-- (current, or with jobs of its own). Nothing a student or a mentor did is lost.
do $$
begin
  if exists (select 1 from public.assignments where jsonb_path_exists(content, '$.questions[*] ? (@.type == "sentence")')) then
    raise exception '0102 rollback: there is homework with whole-sentence questions';
  end if;
  if exists (select 1 from public.assignments where mixed) then
    raise exception '0102 rollback: there is mixed-skill homework';
  end if;
  if exists (select 1 from public.submission_assessments where jsonb_path_exists(items, '$.* ? (@.scale == "level")')) then
    raise exception '0102 rollback: there are marks for the level';
  end if;
  if exists (select 1 from public.assessment_engines where scale = 'level' and is_current)
     or exists (select 1 from public.assessment_jobs j join public.assessment_engines e on e.version = j.engine_version where e.scale = 'level') then
    raise exception '0102 rollback: the level release of the AI is in use';
  end if;
end $$;

set local check_function_bodies = off;
drop function create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text,jsonb,boolean,text);
drop function update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,integer,jsonb,boolean,text);

CREATE OR REPLACE FUNCTION app.grade_one(q jsonb, k jsonb, a jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare t text := coalesce(q->>'type', 'mc'); n int; got int; txt text;
begin
  if k is null or a is null or jsonb_typeof(a) = 'null' then return 0; end if;

  if t = 'multi' then
    n := coalesce(jsonb_array_length(k->'answer'), 0);
    if n = 0 or jsonb_typeof(a) <> 'array' then return 0; end if;
    -- Selecting more than asked scores nothing, as in the exam.
    if jsonb_array_length(a) > n then return 0; end if;
    select count(distinct x) into got from jsonb_array_elements(a) x
     where exists (select 1 from jsonb_array_elements(k->'answer') y where y = x);
    return got;

  elsif t = 'gap' then
    txt := app.norm_answer(a #>> '{}');
    if txt = '' then return 0; end if;
    -- Over the word limit is wrong, as in the exam.
    if app.word_count(txt) > coalesce((q->>'max_words')::int, 3) then return 0; end if;
    return case when exists (
      select 1 from jsonb_array_elements_text(coalesce(k->'accepted', '[]'::jsonb)) acc
       where app.norm_answer(acc) = txt) then 1 else 0 end;

  elsif t = 'open' then
    return 0;

  else -- mc, tfng, ynng, matching, headings
    return case when k->'answer' is not null
                 and (a #>> '{}') is not distinct from (k->'answer' #>> '{}') then 1 else 0 end;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION app.check_questions(p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
    perform app.check_task_data(q->'data', n);
    perform app.check_picture(q->'image', 'question ' || n);

    if v_type in ('open', 'speak') then
      if q->>'marks' is not null and (q->>'marks' !~ '^\d{1,3}$' or (q->>'marks')::int not between 1 and 100) then
        raise exception 'Question % needs marks between 1 and 100.', n;
      end if;
      if q->>'task' is not null and q->>'task' <> all (case when v_type = 'open'
           then array['writing_academic_t1', 'writing_general_t1', 'writing_t2', 'writing_practice']
           else array['speaking_p1', 'speaking_p2', 'speaking_p3'] end) then
        raise exception 'Question % has an unknown task type.', n;
      end if;
    end if;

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
      if exists (select 1 from jsonb_array_elements(p_groups) g, jsonb_array_elements_text(g->'options') o
                  where g->>'id' = v_grp and btrim(o) = '') then
        raise exception 'The group for question % has an empty option.', n;
      end if;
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

    elsif v_type = 'speak' then
      -- answered with a recording; max_seconds is how long the recorder runs
      if coalesce((q->>'max_seconds')::int, 120) not between 15 and 300 then
        raise exception 'Question % needs a recording limit between 15 and 300 seconds.', n;
      end if;

    elsif v_type <> 'open' then
      raise exception 'Question % has an unknown type.', n;
    end if;
  end loop;

  for q in select * from jsonb_array_elements(coalesce(p_groups, '[]')) loop
    perform app.check_picture(q->'image', 'a shared list');
    perform app.check_task_data(q->'data', (select min(o)::int from jsonb_array_elements(p_questions) with ordinality t(x, o) where x->>'group' = q->>'id'));
  end loop;
  if (select count(distinct x->>'id') from jsonb_array_elements(p_questions) x) <> n then raise exception 'Question ids must be unique.'; end if;
  if (select count(distinct g->>'id') from jsonb_array_elements(p_groups) g) <> jsonb_array_length(p_groups) then
    raise exception 'Group ids must be unique.';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION app.hand_items(p_assignment uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.assessment_item_save(p_job uuid, p_token uuid, p_question text, p_item jsonb, p_flags text[] DEFAULT '{}'::text[], p_usage jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.assessment_jobs; q record; v_clean jsonb; v_req bigint[]; v_flags text[] := '{}'; f text; v_saved boolean;
begin
  select * into j from public.assessment_jobs where id = p_job for update;
  if j.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_job'); end if;
  v_req := app.assessment_usage(j, p_usage);
  if j.status <> 'processing' or j.lease_token is distinct from p_token then
    perform app.settle_lost_call(j.id, p_usage);
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  select * into q from app.assessment_questions(j.submission_id) x where x.id = p_question;
  if q.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_question'); end if;
  foreach f in array coalesce(p_flags, '{}') loop
    if f = any(app.assessment_flags()) and not f = any(v_flags) then v_flags := v_flags || f; end if;
  end loop;
  if p_item is null then
    if not (v_flags && array['no_audio', 'audio_too_long', 'unassessable']) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_output');
    end if;
  else
    v_clean := app.clean_assessment_item(q.type, p_item);
    if v_clean is null then return jsonb_build_object('ok', false, 'reason', 'invalid_output'); end if;
  end if;
  insert into public.assessment_job_items (job_id, center_id, question_id, attempt, item, flags, ai_request_ids)
  values (j.id, j.center_id, q.id, j.attempts, v_clean, v_flags, v_req)
  on conflict (job_id, question_id) do nothing;
  v_saved := found;
  if v_saved then
    update public.assessment_jobs set reserved_usd = greatest(reserved_usd - reserved_item_usd, 0) where id = j.id;
  end if;
  return jsonb_build_object('ok', true, 'saved', v_saved);
end $function$;

CREATE OR REPLACE FUNCTION app.assessment_job_pin()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'INSERT' then
    -- (with no current release the job simply waits; a hand-in never fails for it)
    new.engine_version := (select version from public.assessment_engines where is_current);
  elsif new.engine_version is distinct from old.engine_version then
    raise exception 'an assessment job keeps the engine release it was created with';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.tg_child_homework(p_tg_user bigint, p_student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.tg_guard(p_tg_user, p_student);
  return jsonb_build_object(
    'timezone', (select c.timezone from public.students s join public.centers c on c.id = s.center_id where s.id = p_student),
    'items', coalesce((
      select jsonb_agg(x order by x->>'due' desc) from (
        select jsonb_build_object('title', a.title, 'skill', a.skill, 'due', h.due_at,
                 'status', coalesce(sb.status::text, 'not_started'),
                 'late', sb.submitted_at is null and coalesce(sb.attempt, 1) = 1 and h.due_at < now(),
                 'score', case when sb.status in ('submitted','reviewed') then round(sb.score) end) as x
        from public.homework h
        join public.assignments a on a.id = h.assignment_id
        left join public.submissions sb on sb.homework_id = h.id and sb.student_id = p_student
        where h.group_id in (select e.group_id from public.enrollments e where e.student_id = p_student and e.status = 'active') and app.homework_expected(h.id, p_student)
          and h.due_at >= now() - interval '30 days'
        order by h.due_at desc limit 12) t), '[]'));
end $function$;

CREATE OR REPLACE FUNCTION app.shown_items(p_assignment uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
           'type', e.value->'type', 'corrections', e.value->'corrections', 'feedback', e.value->'feedback', 'transcript', e.value->'transcript')
         || case when a.course <> 'general' and (e.key = ':speaking' or app.is_ielts_task(app.question_task(a.content, e.key)))
              then jsonb_build_object('band', e.value->'band', 'criteria', e.value->'criteria')
              else jsonb_build_object('percent', e.value->'percent', 'criteria', (
                select jsonb_agg(jsonb_build_object('name', c->'name', 'percent', app.band_percent((c->>'band')::numeric), 'comment', c->'comment'))
                  from jsonb_array_elements(coalesce(e.value->'criteria', '[]')) c)) end)), '{}'::jsonb)
    from public.assignments a, jsonb_each(coalesce(p_items, '{}'::jsonb)) e where a.id = p_assignment;
$function$;

CREATE OR REPLACE FUNCTION public.update_custom_assignment(p_assignment uuid, p_title text, p_skill skill, p_level cefr_level, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text, p_course text DEFAULT NULL::text, p_revision integer DEFAULT NULL::integer, p_files jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.assignments; n public.assignments; v_new uuid;
begin
  select * into a from public.assignments where id = p_assignment for update;
  if a.id is null or not app.can_edit_assignment(p_assignment) then perform app.forbid(); end if;
  if p_revision is not null and p_revision <> a.revision then raise exception 'Someone else changed this assignment. Reload the page.'; end if;
  if a.status = 'archived' then raise exception 'This assignment is archived. Bring it back first.'; end if;
  if exists (select 1 from public.submissions s join public.homework h on h.id = s.homework_id where h.assignment_id = a.id and s.status <> 'not_started') then
    raise exception 'Students have already started this. Save your changes as a copy.';
  end if;
  if not app.is_academic_manager(a.center_id) and exists (select 1 from public.homework h where h.assignment_id = a.id and h.withdrawn_at is null) then
    raise exception 'This is already set as homework. Save your changes as a copy, or withdraw the homework first.';
  end if;
  -- every check and the shape of the content are create_custom_assignment's
  v_new := public.create_custom_assignment(a.center_id, p_title, p_skill, p_level, a.source, p_passage, p_questions, p_answers, p_groups, p_audio_url, p_audio_path,
                                           a.content->>'exam', p_course, p_files);
  select * into n from public.assignments where id = v_new;
  update public.assignments set title = n.title, skill = n.skill, level = n.level, course = n.course, content = n.content, status = n.status,
         approved_by = n.approved_by, approved_at = n.approved_at, revision = a.revision + 1 where id = a.id;
  update public.assignment_keys k set answers = x.answers, transcript = x.transcript from public.assignment_keys x where k.assignment_id = a.id and x.assignment_id = v_new;
  delete from public.assignments where id = v_new;
  update public.homework set exam_title = n.title, exam_parts = app.exam_parts(n.content) where assignment_id = a.id and exam is not null;
  return a.id;
end $function$;

CREATE OR REPLACE FUNCTION public.create_custom_assignment(p_center uuid, p_title text, p_skill skill, p_level cefr_level, p_source assignment_source, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text, p_exam text DEFAULT NULL::text, p_course text DEFAULT NULL::text, p_files jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid; v_me uuid; v_staff boolean := app.is_academic_manager(p_center);
        v_passage text := nullif(btrim(coalesce(p_passage, '')), '');
begin
  if not app.can_author(p_center) then perform app.forbid(); end if;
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
  end if;
  perform app.check_questions(p_questions, p_answers, coalesce(p_groups, '[]'));
  perform app.check_exam(p_exam, p_questions, p_skill);
  perform app.check_files(p_files);
  perform app.check_course(p_course, p_exam, p_questions);
  v_me := app.my_staff_membership(p_center);

  insert into public.assignments (center_id, title, skill, level, course, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_course, p_source,
          jsonb_strip_nulls(jsonb_build_object(
            'passage', case when p_audio_path is null then v_passage end,
            'exam', p_exam,
            'audio_url', p_audio_url,
            'audio_path', p_audio_path,
            'files', case when jsonb_array_length(coalesce(p_files, '[]')) > 0 then p_files end,
            'groups', coalesce(p_groups, '[]'),
            'questions', (
              select jsonb_agg(jsonb_strip_nulls(
                       jsonb_build_object('id', x->>'id', 'type', coalesce(x->>'type', 'mc'),
                                          'prompt', btrim(x->>'prompt'), 'group', x->>'group',
                                          'options', x->'options', 'max_words', x->'max_words',
                                          'marks', case when x->>'type' in ('open', 'speak') then x->'marks' end,
                                          'task', case when p_course = 'general' and x->>'type' = 'open' then '"writing_practice"'::jsonb
                                                       when x->>'type' in ('open', 'speak') then x->'task' end,
                                          'data', x->'data', 'image', x->'image',
                                          'max_seconds', case when x->>'type' = 'speak' then x->'max_seconds' end,
                                          'followup', x->'followup',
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
end $function$;
revoke all on function update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,integer,jsonb) from public, anon;
grant execute on function update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,integer,jsonb) to authenticated;
revoke all on function create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text,jsonb) from public, anon;
grant execute on function create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text,jsonb) to authenticated;
drop function app.level_criteria(text);
drop function app.norm_sentence(text);
drop function app.level_item(text,text,jsonb);

alter table public.assignments drop column mixed;
-- the guard protects releases that marked work; this one never did (checked above)
alter table public.assessment_engines disable trigger assessment_engines_guard;
delete from public.assessment_engines where scale = 'level';
alter table public.assessment_engines enable trigger assessment_engines_guard;
drop index public.assessment_engines_current_idx;
alter table public.assessment_engines drop column scale;
create unique index assessment_engines_current_idx on public.assessment_engines (is_current) where is_current;
