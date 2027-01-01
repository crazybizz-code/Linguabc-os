-- Way back of 0110. Library sets with pictures, documents or recordings need it, and homework set with them would lose what the students
-- look at: so it refuses while there are any. With `set jamy.sets_exported = 'yes'` it goes on: the files stay in their buckets, closed to
-- everybody but the server, and 0110 applied again opens them for the same sets and homework.
do $$ begin
  if coalesce(current_setting('jamy.sets_exported', true), '') <> 'yes' and (exists (select 1 from public.library_sets s, app.library_set_files(s.content) p)
     or exists (select 1 from public.assignments a, app.library_set_files(a.content) p where a.library_set_id is not null and (app.library_file(p) or app.library_set_audio(p)))) then
    raise exception 'Library sets use files. Export library_sets, library_set_keys and both buckets first, then: set jamy.sets_exported = ''yes''.';
  end if;
end $$;

drop policy library_files_select on storage.objects;
drop policy library_files_insert on storage.objects;
drop policy library_files_delete on storage.objects;
alter policy library_audio_insert on storage.objects with check (bucket_id = 'library-audio' and app.is_platform_admin() and app.library_audio_test(name) is not null);

CREATE OR REPLACE FUNCTION app.check_picture(p jsonb, p_what text)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
begin
  if p is null or jsonb_typeof(p) = 'null' then return; end if;
  if jsonb_typeof(p) <> 'object' or exists (select 1 from jsonb_object_keys(p) k where k not in ('path', 'alt', 'w', 'h'))
     or app.homework_file_center(p->>'path') is null or p->>'path' !~ '\.(png|jpg|webp)$'
     or length(coalesce(p->>'alt', '')) > 1500
     or coalesce(p->>'w', '1') !~ '^[1-9]\d{0,4}$' or coalesce(p->>'h', '1') !~ '^[1-9]\d{0,4}$' then
    raise exception 'The picture of % is not valid. Add it again.', p_what;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION app.check_files(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
begin
  if p is null then return; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'The files are not valid.'; end if;
  if jsonb_array_length(p) > 10 then raise exception 'Add 10 files at most.'; end if;
  if exists (select 1 from jsonb_array_elements(p) f where jsonb_typeof(f) <> 'object'
               or exists (select 1 from jsonb_object_keys(f) k where k not in ('path', 'name', 'alt', 'w', 'h'))
               or app.homework_file_center(f->>'path') is null or length(btrim(coalesce(f->>'name', ''))) not between 1 and 200
               or length(coalesce(f->>'alt', '')) > 1500
               or coalesce(f->>'w', '1') !~ '^[1-9]\d{0,4}$' or coalesce(f->>'h', '1') !~ '^[1-9]\d{0,4}$') then
    raise exception 'The files are not valid.';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION app.collect_assignment_files()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_path text;
begin
  if tg_op = 'UPDATE' and new.content is not distinct from old.content then return null; end if;
  delete from public.assignment_files f where f.assignment_id = new.id and f.path not in (select app.content_files(new.content));
  for v_path in select app.content_files(new.content) loop
    continue when exists (select 1 from public.assignment_files f where f.assignment_id = new.id and f.path = v_path);
    if app.homework_file_center(v_path) is distinct from new.center_id
       or not exists (select 1 from storage.objects o where o.bucket_id = 'homework-files' and o.name = v_path) then
      raise exception 'A file was not found. Add it again.';
    end if;
    insert into public.assignment_files (center_id, assignment_id, path) values (new.center_id, new.id, v_path);
  end loop;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION app.library_audio_used(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.library_tests t, jsonb_array_elements(t.sections) s
                 where t.id = app.library_audio_test(p_name) and s->>'audio_path' = p_name)
      or exists (select 1 from public.assignments a where a.library_test_id = app.library_audio_test(p_name) and app.plays_library_audio(a.content, p_name));
$function$;

CREATE OR REPLACE FUNCTION app.can_hear_homework_library(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.assignments a where a.library_test_id = app.library_audio_test(p_name) and app.plays_library_audio(a.content, p_name)
      and (app.is_staff(a.center_id) or app.has_role(a.center_id, '{mentor}')
        or exists (select 1 from public.homework h where h.assignment_id = a.id and h.center_id = a.center_id and app.can_see_group(h.group_id)
                     and app.homework_for_me(h.id) and (h.exam is null or app.exam_opened(h.id)))));
$function$;

CREATE OR REPLACE FUNCTION app.can_hear_library_audio(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select app.is_platform_admin() or app.can_hear_homework_library(p_name)
      or (app.is_any_staff() and app.library_audio_used(p_name)
          and exists (select 1 from public.library_tests where id = app.library_audio_test(p_name) and status = 'published'))
      or (app.library_audio_used(p_name) and exists (
            select 1 from public.mock_attempts a
            join public.students s on s.id = a.student_id
            join public.memberships m on m.id = s.membership_id
            where a.test_id = app.library_audio_test(p_name) and a.submitted_at is null
              and now() <= a.deadline_at and m.id = app.acting_membership() and m.status = 'active'));
$function$;

CREATE OR REPLACE FUNCTION app.library_set_content(e jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select app.homework_content(e->>'passage', e->'questions', e->'answers', e->'groups', null, null, e->>'exam', e->>'course', null, e->>'material' = 'mixed_set');
$function$;

CREATE OR REPLACE FUNCTION app.check_library_set(e jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m text := e->>'material'; v_ext text := e->>'external_id'; v_course text := e->>'course'; v_exam text := e->>'exam'; v_q jsonb := e->'questions'; v_a jsonb := e->'answers'; v_ids text[]; q jsonb; a jsonb; n int := 0;
  v_script text := btrim(coalesce(e->>'script', '')); v_text text := btrim(coalesce(e->>'passage', ''));
  v_types text[] := case when m in ('grammar_set', 'vocabulary_set') then '{mc,multi,gap,sentence,matching}'::text[] when m = 'reading_passage' then '{mc,multi,tfng,ynng,gap,matching,headings}'
    when m = 'listening_section' then '{mc,multi,tfng,gap,matching}' when m = 'writing_task' then '{open}' when m = 'speaking_task' then '{speak}' else '{mc,multi,tfng,ynng,gap,sentence,matching,headings,open,speak}' end;
  v_least int := case when m in ('grammar_set', 'vocabulary_set', 'mixed_set') then 5 when m in ('reading_passage', 'listening_section') then 3 else 1 end;
  v_most int := case m when 'grammar_set' then 40 when 'vocabulary_set' then 40 when 'mixed_set' then 60 when 'writing_task' then 2 else 20 end;
begin
  if e - '{external_id,material,revision,title,level,course,description,topics,exam,passage,script,groups,questions,answers,staff_notes}'::text[] <> '{}' then raise exception 'There are fields that do not belong here.'; end if;
  if not coalesce(v_ext ~ ('^' || case m when 'grammar_set' then 'grammar' when 'vocabulary_set' then 'vocabulary' when 'mixed_set' then 'mixed' when 'reading_passage' then 'passage'
       when 'listening_section' then 'section' when 'writing_task' then 'writing' else 'speaking' end || '-(a1|a2|b1|b2|c1|c2)-[0-9]{3}$'), false) then raise exception 'The external id does not fit the material.'; end if;
  if jsonb_typeof(e->'revision') is distinct from 'number' or (e->>'revision')::numeric not between 1 and 9999 or (e->>'revision')::numeric % 1 <> 0 then raise exception 'The revision must be a whole number from 1.'; end if;
  if (e->>'level') is null then raise exception 'The level is missing.'; end if;
  perform (e->>'level')::public.cefr_level;
  if lower(e->>'level') <> split_part(v_ext, '-', 2) then raise exception 'The external id names another level.'; end if;
  if not coalesce(v_course in ('general', 'ielts_academic', 'ielts_general'), false) then raise exception 'Say which course: general, ielts_academic or ielts_general.'; end if;
  if m in ('grammar_set', 'vocabulary_set') and v_course <> 'general' then raise exception 'Grammar and vocabulary belong to General English.'; end if;
  if length(btrim(coalesce(e->>'description', ''))) not between 10 and 300 then raise exception 'The description needs 10 to 300 characters.'; end if;
  if jsonb_typeof(e->'topics') is distinct from 'array' or jsonb_array_length(e->'topics') not between 1 and 5
     or exists (select 1 from jsonb_array_elements(e->'topics') t where jsonb_typeof(t) <> 'string' or length(btrim(t #>> '{}')) not between 1 and 40) then raise exception 'Give 1 to 5 short topics.'; end if;

  -- text and script: which material has which
  if m = 'reading_passage' and v_text = '' then raise exception 'The text is missing.'; end if;
  if m = 'listening_section' and v_script = '' then raise exception 'The script is missing.'; end if;
  if v_text <> '' and m not in ('reading_passage', 'mixed_set') then raise exception 'This material has no text of its own.'; end if;
  if v_script <> '' and m not in ('listening_section', 'mixed_set') then raise exception 'This material has no script.'; end if;
  if m = 'mixed_set' and v_text = '' and v_script = '' then raise exception 'Mixed work needs a text or a recording.'; end if;
  if v_text <> '' and length(v_text) not between 40 and 20000 then raise exception 'The text needs 40 to 20,000 characters.'; end if;
  if v_script <> '' and length(v_script) not between 40 and 12000 then raise exception 'The script needs 40 to 12,000 characters.'; end if;

  -- questions, key and the words that would give an answer away
  if jsonb_typeof(v_q) is distinct from 'array' or jsonb_array_length(v_q) not between v_least and v_most then raise exception 'This material has % to % questions.', v_least, v_most; end if;
  if jsonb_typeof(v_a) is distinct from 'object' or jsonb_typeof(e->'groups') is distinct from 'array' then raise exception 'The questions or their answers are malformed.'; end if;
  if exists (select 1 from jsonb_array_elements(e->'groups') g where jsonb_typeof(g) <> 'object' or g - '{id,instructions,options,data}'::text[] <> '{}' or length(btrim(coalesce(g->>'instructions', ''))) not between 1 and 500) then
    raise exception 'A question group is malformed or carries answers.'; end if;
  for q in select * from jsonb_array_elements(v_q) loop
    n := n + 1;
    if jsonb_typeof(q) <> 'object' then raise exception 'Question % is malformed.', n; end if;
    if not coalesce(q->>'type' = any (v_types), false) then raise exception 'Question % has a type that is not used here.', n; end if;
    if q ?| '{answer,answers,accepted,explanation,choice,correct,key,model_answer}'::text[] then raise exception 'Question % carries its answer. Answers belong in the key.', n; end if;
    if q - '{id,type,prompt,options,group,max_words,marks,max_seconds,task,followup,data}'::text[] <> '{}' then raise exception 'A question has fields that do not belong there.'; end if;
    a := v_a->(q->>'id');
    if q->>'type' in ('open', 'speak') then
      if a is not null then raise exception 'Question % is marked by a person, so it has no key. A model answer goes to the notes.', n; end if;
    elsif a is null or jsonb_typeof(a) <> 'object' or a - (case when q->>'type' in ('gap', 'sentence') then '{accepted,explanation}' else '{answer,explanation}' end)::text[] <> '{}' or length(coalesce(a->>'explanation', '')) > 500 then
      raise exception 'An answer in the key is malformed.';
    end if;
    -- the screen always says "Choose TWO"
    if q->>'type' = 'multi' and jsonb_array_length(case when jsonb_typeof(a->'answer') = 'array' then a->'answer' else '[]' end) <> 2 then raise exception 'A question with several answers has exactly two correct ones.'; end if;
    if q->>'type' = 'gap' and exists (select 1 from jsonb_array_elements_text(a->'accepted') x where app.norm_answer(x) = '') then raise exception 'An accepted answer has no letters or digits that marking can read.'; end if;
  end loop;
  select array_agg(x->>'id' order by o) into v_ids from jsonb_array_elements(v_q) with ordinality y(x, o);
  if v_ids <> (select array_agg('q' || i order by i) from generate_series(1, n) i) then raise exception 'Number the questions q1, q2, q3 in order.'; end if;
  if exists (select 1 from jsonb_object_keys(v_a) k where k <> all (v_ids)) then raise exception 'The key has an answer without a question.'; end if;

  -- the same checks as for homework a centre writes
  if m not in ('writing_task', 'speaking_task') and v_exam is not null then raise exception 'Only writing and speaking can be timed.'; end if;
  perform app.check_homework(null, e->>'title', app.library_set_skill(e), e->>'passage', v_q, v_a, e->'groups', null, null, v_exam, v_course, null, m = 'mixed_set', null);

  -- notes for teachers: {"teacher": "...", "models": {"q1": "..."}}
  if jsonb_typeof(e->'staff_notes') is distinct from 'object' or (e->'staff_notes') - '{teacher,models}'::text[] <> '{}' or length(coalesce(e->'staff_notes'->>'teacher', '')) > 3000
     or jsonb_typeof(coalesce(e->'staff_notes'->'teacher', '""')) <> 'string' or jsonb_typeof(coalesce(e->'staff_notes'->'models', '{}')) <> 'object' then raise exception 'The notes for teachers are malformed.'; end if;
  if exists (select 1 from jsonb_each(coalesce(e->'staff_notes'->'models', '{}')) x where jsonb_typeof(x.value) <> 'string' or length(btrim(x.value #>> '{}')) not between 1 and 5000
             or not exists (select 1 from jsonb_array_elements(v_q) y where y->>'id' = x.key and y->>'type' in ('open', 'speak'))) then raise exception 'A model answer belongs to a written or spoken question.'; end if;
end $function$;

CREATE OR REPLACE FUNCTION app.check_library_set_ready(p_set uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.library_sets; k public.library_set_keys;
begin
  select * into s from public.library_sets where id = p_set; select * into k from public.library_set_keys where set_id = p_set;
  if btrim(coalesce(k.transcript, '')) <> '' and s.content->>'library_audio' is null then raise exception 'Add the recording before publishing.'; end if;
  perform app.check_homework(null, s.title, s.skill, s.content->>'passage', s.content->'questions', coalesce(k.answers, '{}'), s.content->'groups', null, null, s.content->>'exam', s.course, null, s.mixed, null);
end $function$;

CREATE OR REPLACE FUNCTION public.import_library_batch(p_batch uuid, p_items jsonb, p_dry_run boolean DEFAULT true, p_errors jsonb DEFAULT '[]'::jsonb, p_accept_similar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e jsonb; n int := 0; m text; v_ext text; v_err text; v_errs text[]; v_action text; v_hash text; v_title text; l public.library_imports;
        v_item text; v_test uuid; v_set uuid; v_status text; v_report jsonb := '[]'; v_seen_ids text[] := '{}'; v_seen_hash text[] := '{}'; v_seen_titles text[] := '{}';
        v_similar jsonb := '{}'; v_bad int; v_out text; v_dropped jsonb := '[]'; r jsonb; v_old jsonb; v_scripts jsonb; v_sections jsonb; v_me uuid := app.current_uid(); v_done public.library_import_batches;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_batch is null or p_dry_run is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_typeof(p_errors) is distinct from 'array' then raise exception 'The batch is malformed.'; end if;
  if jsonb_array_length(p_items) + jsonb_array_length(p_errors) not between 1 and 25 then raise exception 'A batch has 1 to 25 files.'; end if;
  if length(p_items::text) > 5000000 or length(p_errors::text) > 200000 then raise exception 'The batch is too large.'; end if;
  perform pg_advisory_xact_lock(hashtext('jamy-library-import'));   -- one import at a time

  -- sent again after a lost answer: the same result, nothing done twice
  select * into v_done from public.library_import_batches where id = p_batch;
  if v_done.id is not null then
    if v_done.created_by is distinct from v_me or v_done.dry_run <> p_dry_run then raise exception 'This batch number was used before.'; end if;
    return jsonb_build_object('batch', p_batch, 'outcome', v_done.outcome, 'report', v_done.report, 'dropped_audio', '[]'::jsonb);
  end if;

  -- ---------------------------------------------------- look at every entry
  for e in select * from jsonb_array_elements(p_items) loop
    n := n + 1; v_errs := '{}'; v_action := null; v_item := null; v_test := null; v_set := null; l := null; v_status := null;
    v_ext := left(e->>'external_id', 40); m := e->>'material';
    begin
      perform app.check_library_import(e);
    exception
      when raise_exception then v_errs := array[left(sqlerrm, 300)];
      when others then v_errs := array['The file is malformed.'];
    end;
    if v_errs = '{}' then
      v_hash := encode(sha256(convert_to((e - 'external_id' - 'revision' - case when e->>'course' = 'ielts_academic' then 'course' else '' end)::text, 'UTF8')), 'hex');
      v_title := m || '|' || case when app.is_library_set(m) then (e->>'level') || '|' else '' end || app.library_title(e->>'title');
      if app.is_library_set(m) then v_set := md5('jamy-library/' || v_ext)::uuid; elsif m in ('article', 'podcast') then v_item := 'jamy-' || v_ext; else v_test := md5('jamy-library/' || v_ext)::uuid; end if;
      if v_ext = any (v_seen_ids) then v_errs := v_errs || 'Another file of this batch has the same external id.'::text; end if;
      if v_hash = any (v_seen_hash) then v_errs := v_errs || 'Another file of this batch has the same content.'::text;
      elsif v_title = any (v_seen_titles) then v_errs := v_errs || 'Another file of this batch has the same title.'::text; end if;
      v_seen_ids := v_seen_ids || v_ext; v_seen_hash := v_seen_hash || v_hash; v_seen_titles := v_seen_titles || v_title;

      select * into l from public.library_imports where external_id = v_ext for update;
      select status into v_status from public.library_items where id = v_item for update;
      if v_test is not null then select status into v_status from public.library_tests where id = v_test for update; end if;
      if v_set is not null then select status into v_status from public.library_sets where id = v_set for update; end if;
      if l.external_id is null then
        if v_status is not null then v_errs := v_errs || 'The library already has an item with this id that was not imported.'::text; end if;
        v_action := 'create';
      elsif l.content_hash = v_hash then v_action := 'unchanged';
      else
        v_action := 'update';
        if v_status <> 'draft' then v_errs := v_errs || 'This item is published or hidden. Import the correction with a new external id.'::text;
        elsif (e->>'revision')::int <= l.revision then v_errs := v_errs || format('The content changed. Give it a revision above %s.', l.revision);
        elsif app.library_fingerprint(l.item_id, coalesce(l.test_id, l.set_id), false) <> l.saved_fingerprint then v_errs := v_errs || 'This draft was edited in Jamy after the import. Delete the draft to import it again.'::text; end if;
      end if;
      if v_action <> 'unchanged' then
        select x.external_id into v_err from public.library_imports x where x.external_id <> v_ext and x.content_hash in (v_hash, encode(sha256(convert_to((case e->>'course' when 'ielts_general' then e - 'course' else e || '{"course": "ielts_general"}' end - 'external_id' - 'revision')::text, 'UTF8')), 'hex')) limit 1;
        if v_err is not null then v_errs := v_errs || format('The same content was imported as %s.', v_err);
        elsif exists (select 1 from public.library_items i where i.kind = m and i.id <> v_item and app.library_title(i.title) = app.library_title(e->>'title'))
           or exists (select 1 from public.library_tests t where t.skill::text || '_test' = m and t.id <> v_test and app.library_title(t.title) = app.library_title(e->>'title'))
           or exists (select 1 from public.library_sets s where s.kind = m and s.id <> v_set and s.level::text = e->>'level' and app.library_title(s.title) = app.library_title(e->>'title')) then
          v_errs := v_errs || 'The library already has this title.'::text;
        end if;
      end if;
    end if;
    v_report := v_report || jsonb_strip_nulls(jsonb_build_object('external_id', v_ext, 'material', left(m, 20), 'title', left(e->>'title', 200),
      'course', case when m = 'reading_test' or app.is_library_set(m) then left(e->>'course', 20) end, 'action', case when v_errs = '{}' then v_action else 'refused' end, 'errors', to_jsonb(v_errs), 'item_id', v_item, 'test_id', v_test, 'set_id', v_set));
  end loop;

  -- texts that repeat each other or something in the library
  with fresh as materialized (
    select (o - 1)::int as i, app.text_grams(case when app.is_library_set(x->>'material') then app.library_set_text(x->>'passage', x->>'script', x->'questions') else app.library_text(x->>'body_html', x->'transcript', x->'sections', x->'transcripts') end) as g,
      case when app.is_library_set(x->>'material') then app.library_question_marks(x->'questions', x->'groups') else '{}' end as qs, v_report->(o - 1)::int as rep
    from jsonb_array_elements(p_items) with ordinality y(x, o) where v_report->(o - 1)::int->>'action' in ('create', 'update')
  ), grams as materialized (select f.i, u.h from fresh f, unnest(f.g) u(h)
  ), known as (
    select li.id as ref, li.title, app.text_grams(app.library_text(li.body_html, li.transcript, null, null)) as g, '{}'::text[] as qs from public.library_items li where exists (select 1 from fresh)
    union all
    select t.id::text, t.title, app.text_grams(app.library_text(null, null, t.sections, k.transcripts)), '{}'::text[] from public.library_tests t left join public.library_test_keys k on k.test_id = t.id where exists (select 1 from fresh)
    union all
    select s.id::text, s.title, app.text_grams(app.library_set_text(s.content->>'passage', k.transcript, s.content->'questions')), app.library_question_marks(s.content->'questions', s.content->'groups')
    from public.library_sets s left join public.library_set_keys k on k.set_id = s.id where exists (select 1 from fresh)
    union all
    select 'batch:' || f.i, f.rep->>'title', f.g, f.qs from fresh f
  ), hits as (
    select g.i, k.title, count(*)::numeric / greatest((select cardinality(f.g) from fresh f where f.i = g.i), 1) as share
    from known k, unnest(k.g) u(h) join grams g on g.h = u.h
    where k.ref <> 'batch:' || g.i and k.ref is distinct from coalesce(v_report->g.i->>'item_id', v_report->g.i->>'test_id', v_report->g.i->>'set_id')
    group by g.i, k.ref, k.title having count(*) >= 10
  ), same as (
    select f.i, k.title, count(*)::numeric / cardinality(f.qs) as share from fresh f, unnest(f.qs) u(m) join known k on u.m = any (k.qs)
    where k.ref <> 'batch:' || f.i and k.ref is distinct from (f.rep->>'set_id') group by f.i, f.qs, k.ref, k.title having count(*) >= 3
  ), both_ways as (
    select i, title, max(share) as share from (select i, title, share from hits where share >= 0.15 union all select i, title, share from same) z group by i, title
  )
  select coalesce(jsonb_object_agg(i, s), '{}') into v_similar from (
    select i, jsonb_agg(jsonb_build_object('title', title, 'percent', least(round(share * 100), 100)) order by share desc) as s from both_ways group by i) z;
  v_report := coalesce((select jsonb_agg(x || case when v_similar ? (o - 1)::text then jsonb_build_object('similar', v_similar->(o - 1)::text) else '{}' end
      || case when v_similar ? (o - 1)::text and not p_dry_run and not coalesce(p_accept_similar, false)
              then jsonb_build_object('action', 'refused', 'errors', jsonb_build_array('The text repeats another one. Look at both, then confirm.')) else '{}' end order by o)
    from jsonb_array_elements(v_report) with ordinality y(x, o)), '[]');

  for r in select * from jsonb_array_elements(p_errors) loop
    v_report := v_report || jsonb_strip_nulls(jsonb_build_object('external_id', left(r->>'external_id', 80), 'material', left(r->>'material', 20), 'title', left(r->>'title', 200), 'action', 'refused',
      'errors', (select coalesce(jsonb_agg(left(x #>> '{}', 300)), '["The file is malformed."]') from (select x from jsonb_array_elements(case when jsonb_typeof(r->'errors') = 'array' then r->'errors' else '[]' end) x limit 30) y)));
  end loop;
  select count(*) into v_bad from jsonb_array_elements(v_report) x where x->>'action' = 'refused';
  v_out := case when v_bad > 0 then 'refused' when p_dry_run then 'checked' else 'imported' end;
  insert into public.library_import_batches (id, created_by, dry_run, outcome, total, created, updated, unchanged, refused, report)
  select p_batch, v_me, p_dry_run, v_out, jsonb_array_length(v_report),
         count(*) filter (where x->>'action' = 'create'), count(*) filter (where x->>'action' = 'update'), count(*) filter (where x->>'action' = 'unchanged'), v_bad, v_report
  from jsonb_array_elements(v_report) x;
  if v_out <> 'imported' then return jsonb_build_object('batch', p_batch, 'outcome', v_out, 'report', v_report, 'dropped_audio', '[]'::jsonb); end if;

  -- --------------------------------- save: an error from here undoes it all
  n := 0;
  for e in select * from jsonb_array_elements(p_items) loop
    r := v_report->n; n := n + 1;
    continue when r->>'action' = 'unchanged';
    v_ext := e->>'external_id'; m := e->>'material'; v_item := r->>'item_id'; v_test := (r->>'test_id')::uuid; v_set := (r->>'set_id')::uuid;
    v_hash := encode(sha256(convert_to((e - 'external_id' - 'revision' - case when e->>'course' = 'ielts_academic' then 'course' else '' end)::text, 'UTF8')), 'hex');
    if v_set is not null then
      insert into public.library_sets as s (id, kind, title, description, topics, skill, level, course, mixed, content, question_count, created_by)
      values (v_set, m, btrim(e->>'title'), btrim(e->>'description'), (select array_agg(distinct lower(btrim(t))) from jsonb_array_elements_text(e->'topics') t), app.library_set_skill(e), (e->>'level')::public.cefr_level, e->>'course',
              m = 'mixed_set', app.library_set_content(e), jsonb_array_length(e->'questions'), v_me)
      on conflict (id) do update set title = excluded.title, description = excluded.description, topics = excluded.topics, skill = excluded.skill, course = excluded.course, content = excluded.content,
        question_count = excluded.question_count, updated_at = now();
      insert into public.library_set_keys (set_id, answers, transcript, staff_notes) values (v_set, e->'answers', nullif(btrim(coalesce(e->>'script', '')), ''), e->'staff_notes')
      on conflict (set_id) do update set answers = excluded.answers, transcript = excluded.transcript, staff_notes = excluded.staff_notes;
    elsif v_item is not null then
      if r->>'action' = 'create' then
        insert into public.library_items (id, kind, title, skill, status, created_by, source_name, licence)
        values (v_item, m, btrim(e->>'title'), case when m = 'article' then 'reading' else 'listening' end::public.skill, 'draft', v_me, 'Jamy', 'Jamy original');
      else
        -- another script needs another recording
        select v_dropped || jsonb_build_object('bucket', 'library-podcasts', 'path', i.audio_path) into v_old from public.library_items i
         where i.id = v_item and i.audio_path is not null and i.transcript is distinct from e->'transcript';
        v_dropped := coalesce(v_old, v_dropped);
      end if;
      update public.library_items i set
        title = btrim(e->>'title'), description = btrim(e->>'description'), level_min = (e->>'level')::public.cefr_level, level_max = (e->>'level')::public.cefr_level,
        topics = (select array_agg(distinct lower(btrim(t))) from jsonb_array_elements_text(e->'topics') t),
        body_html = e->>'body_html', body_format = coalesce(e->>'body_format', 'text'),
        minutes = case when m = 'article' then (e->>'minutes')::int when i.transcript is not distinct from e->'transcript' then i.minutes end,
        audio_url = case when i.transcript is not distinct from e->'transcript' then i.audio_url end, audio_path = case when i.transcript is not distinct from e->'transcript' then i.audio_path end,
        duration_seconds = case when i.transcript is not distinct from e->'transcript' then i.duration_seconds end,
        transcript = e->'transcript', vocabulary = e->'vocabulary', discussion = e->'discussion', questions = e->'questions', updated_at = now()
      where i.id = v_item;
      insert into public.library_answer_keys (item_id, answers) values (v_item, e->'answers') on conflict (item_id) do update set answers = excluded.answers;
    else
      v_sections := e->'sections';
      if r->>'action' = 'create' then
        insert into public.library_tests (id, skill, title, status, created_by)
        values (v_test, case when m = 'reading_test' then 'reading' else 'listening' end::public.skill, btrim(e->>'title'), 'draft', v_me);
      else
        select t.sections, k.transcripts into v_old, v_scripts from public.library_tests t join public.library_test_keys k on k.test_id = t.id where t.id = v_test;
        select jsonb_agg(case when o.sec->>'audio_path' is not null and v_scripts->>(s->>'id') = e->'transcripts'->>(s->>'id') then s || jsonb_build_object('audio_path', o.sec->>'audio_path') else s end order by ord),
               v_dropped || coalesce(jsonb_agg(jsonb_build_object('bucket', 'library-audio', 'path', o.sec->>'audio_path')) filter (where o.sec->>'audio_path' is not null and v_scripts->>(s->>'id') is distinct from e->'transcripts'->>(s->>'id')), '[]')
          into v_sections, v_dropped
        from jsonb_array_elements(e->'sections') with ordinality x(s, ord) left join lateral (select y as sec from jsonb_array_elements(v_old) y where y->>'id' = s->>'id') o on true;
      end if;
      update public.library_tests set course = coalesce(e->>'course', 'ielts_academic'), title = btrim(e->>'title'), level = (e->>'level')::public.cefr_level, sections = v_sections, question_count = 40, updated_at = now() where id = v_test;
      insert into public.library_test_keys (test_id, answers, transcripts) values (v_test, e->'answers', e->'transcripts')
      on conflict (test_id) do update set answers = excluded.answers, transcripts = excluded.transcripts;
    end if;
    insert into public.library_imports (external_id, material, item_id, test_id, set_id, revision, content_hash, saved_fingerprint, batch_id, imported_by)
    values (v_ext, m, v_item, v_test, v_set, (e->>'revision')::int, v_hash, app.library_fingerprint(v_item, coalesce(v_test, v_set), false), p_batch, v_me)
    on conflict (external_id) do update set revision = excluded.revision, content_hash = excluded.content_hash, saved_fingerprint = excluded.saved_fingerprint, batch_id = excluded.batch_id,
      imported_by = excluded.imported_by, imported_at = now(), reviewed_by = null, reviewed_at = null, review_note = null, reviewed_fingerprint = null;
    perform app.library_event(case when r->>'action' = 'create' then 'imported' else 'updated' end, coalesce(v_item, v_test::text, v_set::text), btrim(e->>'title'), p_batch);
  end loop;
  return jsonb_build_object('batch', p_batch, 'outcome', v_out, 'report', v_report, 'dropped_audio', v_dropped);
end $function$;

delete from public.assignment_files where app.library_file(path);
alter table public.assignment_files drop constraint assignment_files_check, add constraint assignment_files_check check (app.homework_file_center(path) = center_id);
drop index public.assignments_library_audio_idx;
drop function app.can_open_library_file(text), app.library_file_used(text), app.check_library_files(jsonb), app.library_set_files(jsonb), app.library_set_audio(text), app.library_file(text);
-- Supabase refuses SQL deletes in storage: the empty bucket stays, with no rule that opens it
update storage.buckets set file_size_limit = 31457280, allowed_mime_types = '{audio/mpeg}' where id = 'library-audio';
