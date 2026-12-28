-- Way back from 0100_homework_materials.
-- Stops while an assignment uses a picture, a file, an M4A or WAV recording, or
-- a pie chart or process: the older app would show those questions without them.
-- Take them out of (or delete) those assignments and empty the homework-files
-- bucket first; this script deletes no file.
do $$
begin
  if exists (select 1 from public.assignment_files) or exists (select 1 from storage.objects where bucket_id = 'homework-files') then
    raise exception '0100 rollback: homework files are in use';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'listening-audio' and name !~ '\.mp3$') then
    raise exception '0100 rollback: there are M4A or WAV recordings';
  end if;
  if exists (select 1 from public.assignments a, jsonb_path_query(a.content, 'lax $.questions[*].data') d where d->>'chart' in ('pie', 'process'))
     or exists (select 1 from public.assignments a, jsonb_path_query(a.content, 'lax $.groups[*].data') d) then
    raise exception '0100 rollback: assignments use the new figures';
  end if;
end $$;
set local check_function_bodies = off;
drop function create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text,jsonb);
drop function update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,integer,jsonb);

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

    if v_type in ('open', 'speak') then
      if q->>'marks' is not null and (q->>'marks' !~ '^\d{1,3}$' or (q->>'marks')::int not between 1 and 100) then
        raise exception 'Question % needs marks between 1 and 100.', n;
      end if;
      if q->>'task' is not null and q->>'task' <> all (case when v_type = 'open'
           then array['writing_academic_t1', 'writing_general_t1', 'writing_t2', 'writing_practice']
           else array['speaking_p1', 'speaking_p2', 'speaking_p3'] end) then
        raise exception 'Question % has an unknown task type.', n;
      end if;
      if v_type = 'open' then perform app.check_task_data(q->'data', n); end if;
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

  if (select count(distinct x->>'id') from jsonb_array_elements(p_questions) x) <> n then raise exception 'Question ids must be unique.'; end if;
  if (select count(distinct g->>'id') from jsonb_array_elements(p_groups) g) <> jsonb_array_length(p_groups) then
    raise exception 'Group ids must be unique.';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION app.audio_center(p_name text)
 RETURNS uuid
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp3$'
              then split_part(p_name, '/', 1)::uuid end;
$function$;

CREATE OR REPLACE FUNCTION public.assessment_input(p_job uuid, p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j public.assessment_jobs; s public.submissions; a public.assignments; q record; v_items jsonb := '[]'::jsonb;
begin
  select * into j from public.assessment_jobs where id = p_job;
  if j.id is null or j.status <> 'processing' or j.lease_token is distinct from p_token then raise exception 'stale lease'; end if;
  select * into s from public.submissions where id = j.submission_id;
  select a2.* into a from public.homework h join public.assignments a2 on a2.id = h.assignment_id where h.id = s.homework_id;
  for q in select * from app.assessment_questions(s.id) order by ord loop
    if q.type = 'open' then
      v_items := v_items || jsonb_build_object('id', q.id, 'type', 'open', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt, 'answer', left(q.answer, 20000),
        'material', (select app.task_data_text(x->'data') from jsonb_array_elements(a.content->'questions') x where x->>'id' = q.id limit 1));
    else
      v_items := v_items || jsonb_build_object('id', q.id, 'type', 'speak', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt,
                                               'audio_path', case when q.audio_ok then q.answer end);
    end if;
  end loop;
  return jsonb_build_object('center_id', s.center_id, 'submission_id', s.id, 'level', a.level, 'skill', a.skill,
                            'passage', left(a.content->>'passage', 6000), 'answers_hash', j.input_hash, 'engine_version', j.engine_version, 'exam', a.content->>'exam', 'items', v_items,
                            'done', coalesce((select jsonb_agg(i.question_id) from public.assessment_job_items i where i.job_id = j.id), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION app.check_task_data(d jsonb, n integer)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.create_custom_assignment(p_center uuid, p_title text, p_skill skill, p_level cefr_level, p_source assignment_source, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text, p_exam text DEFAULT NULL::text, p_course text DEFAULT NULL::text)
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
  perform app.check_course(p_course, p_exam, p_questions);
  v_me := app.my_staff_membership(p_center);

  insert into public.assignments (center_id, title, skill, level, course, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_course, p_source,
          jsonb_strip_nulls(jsonb_build_object(
            'passage', case when p_audio_path is null then v_passage end,
            'exam', p_exam,
            'audio_url', p_audio_url,
            'audio_path', p_audio_path,
            'groups', coalesce(p_groups, '[]'),
            'questions', (
              select jsonb_agg(jsonb_strip_nulls(
                       jsonb_build_object('id', x->>'id', 'type', coalesce(x->>'type', 'mc'),
                                          'prompt', btrim(x->>'prompt'), 'group', x->>'group',
                                          'options', x->'options', 'max_words', x->'max_words',
                                          'marks', case when x->>'type' in ('open', 'speak') then x->'marks' end,
                                          'task', case when p_course = 'general' and x->>'type' = 'open' then '"writing_practice"'::jsonb
                                                       when x->>'type' in ('open', 'speak') then x->'task' end,
                                          'data', case when x->>'type' = 'open' then x->'data' end,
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

CREATE OR REPLACE FUNCTION public.update_custom_assignment(p_assignment uuid, p_title text, p_skill skill, p_level cefr_level, p_passage text, p_questions jsonb, p_answers jsonb, p_groups jsonb DEFAULT '[]'::jsonb, p_audio_url text DEFAULT NULL::text, p_audio_path text DEFAULT NULL::text, p_course text DEFAULT NULL::text, p_revision integer DEFAULT NULL::integer)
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
                                           a.content->>'exam', p_course);
  select * into n from public.assignments where id = v_new;
  update public.assignments set title = n.title, skill = n.skill, level = n.level, course = n.course, content = n.content, status = n.status,
         approved_by = n.approved_by, approved_at = n.approved_at, revision = a.revision + 1 where id = a.id;
  update public.assignment_keys k set answers = x.answers, transcript = x.transcript from public.assignment_keys x where k.assignment_id = a.id and x.assignment_id = v_new;
  delete from public.assignments where id = v_new;
  update public.homework set exam_title = n.title where assignment_id = a.id and exam is not null;
  return a.id;
end $function$;
revoke all on function create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text) from public, anon;
grant execute on function create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text) to authenticated;
revoke all on function update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,integer) from public, anon;
grant execute on function update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,integer) to authenticated;

drop policy homework_files_select on storage.objects;
drop policy homework_files_insert on storage.objects;
drop policy homework_files_delete on storage.objects;
drop trigger assignments_files on public.assignments;
drop table public.assignment_files;
drop function app.collect_assignment_files();
drop function app.can_store_homework_file(text);
drop function app.can_open_homework_file(text);
drop function app.homework_file_unused(text);
drop function app.check_picture(jsonb,text);
drop function app.check_files(jsonb);
drop function app.content_files(jsonb);
drop function app.homework_file_center(text);
delete from storage.buckets where id = 'homework-files';
update storage.buckets set file_size_limit = 20971520, allowed_mime_types = '{audio/mpeg}' where id = 'listening-audio';
