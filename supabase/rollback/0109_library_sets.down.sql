-- Way back from 0109_library_sets. What is lost: the sets themselves with their keys, notes and reviews, so export library_sets,
-- library_set_keys and library_imports first. Homework that was set from a set is a copy: it stays, with its answers and results.
-- 0108 can go back only after that homework's notes for teachers are exported too (see there).
do $$ begin
  if exists (select 1 from public.library_sets) and coalesce(current_setting('jamy.sets_exported', true), '') <> 'yes' then
    raise exception 'There are Library sets. Export library_sets, library_set_keys and library_imports, then: set jamy.sets_exported = ''yes'''; end if;
end $$;
drop function public.library_set_key(uuid, uuid), public.assign_library_set(uuid, uuid, uuid, timestamptz, text, uuid[]), public.delete_library_set(uuid), public.set_library_set_status(uuid, text);
drop trigger assignments_library_allowance on public.assignments;
create trigger assignments_library_allowance before insert on public.assignments for each row
  when (new.library_item_id is not null or new.library_test_id is not null) execute function app.library_allowance();
delete from public.library_imports where set_id is not null;
alter table public.library_imports drop constraint library_imports_check, drop constraint library_imports_external_id_check, drop constraint library_imports_material_check, drop column set_id,
  add constraint library_imports_check check ((item_id is null) <> (test_id is null)),
  add constraint library_imports_external_id_check check (external_id ~ '^((article|podcast)-(a1|a2|b1|b2|c1|c2)|(reading|listening)-mock)-[0-9]{2}$'),
  add constraint library_imports_material_check check (material in ('article', 'podcast', 'reading_test', 'listening_test'));
alter table public.assignments drop column library_set_id;
drop table public.library_set_keys, public.library_sets;

-- the functions as they were at 0108
CREATE OR REPLACE FUNCTION app.library_event(p_action text, p_ref text, p_title text, p_batch uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into public.library_events (actor, action, ref, external_id, title, batch_id, note)
  values (app.current_uid(), p_action, p_ref, (select l.external_id from public.library_imports l where l.item_id = p_ref or l.test_id::text = p_ref), p_title, p_batch, p_note);
$function$;

CREATE OR REPLACE FUNCTION app.library_fingerprint(p_item text, p_test uuid, p_audio boolean)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select encode(sha256(convert_to(x::text, 'UTF8')), 'hex') from (
    select jsonb_build_array(i.kind, i.title, i.description, i.level_min, i.level_max, i.topics, i.body_html, i.body_format, i.transcript,
             i.vocabulary, i.questions, i.discussion, k.answers, case when p_audio then i.audio_path end) as x
    from public.library_items i left join public.library_answer_keys k on k.item_id = i.id where i.id = p_item
    union all
    select jsonb_build_array(t.skill, t.title, t.level, k.answers, k.transcripts,
             (select jsonb_agg(case when p_audio then s else s - 'audio_path' end order by o) from jsonb_array_elements(t.sections) with ordinality y(s, o))) || case when t.skill = 'reading' and t.course = 'ielts_general' then '["ielts_general"]'::jsonb else '[]'::jsonb end
    from public.library_tests t left join public.library_test_keys k on k.test_id = t.id where t.id = p_test) z;
$function$;

CREATE OR REPLACE FUNCTION app.check_library_ready(p_item text, p_test uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i public.library_items; t public.library_tests; k jsonb;
begin
  if p_item is not null then
    select * into i from public.library_items where id = p_item;
    select answers into k from public.library_answer_keys where item_id = p_item;
    if i.kind = 'article' and length(btrim(coalesce(i.body_html, ''))) < 200 then raise exception 'The article has no text.'; end if;
    if i.kind = 'podcast' and i.audio_url is null then raise exception 'Record the podcast before publishing.'; end if;
    if jsonb_array_length(i.questions) < 3 then raise exception '%', case i.kind when 'podcast' then 'A podcast needs at least 3 questions.' else 'An article needs at least 3 questions.' end; end if;
    perform app.check_library_questions(i.kind, i.questions, coalesce(k, '{}'));
  else
    select * into t from public.library_tests where id = p_test;
    select answers into k from public.library_test_keys where test_id = p_test;
    if t.question_count <> 40 then raise exception 'A full test has 40 questions; this one has %.', t.question_count; end if;
    if t.skill = 'listening' and (jsonb_array_length(t.sections) <> 4 or exists (select 1 from jsonb_array_elements(t.sections) s where coalesce(s->>'audio_path', '') = '')) then
      raise exception 'A listening test needs four sections, each with its recording.'; end if;
    if t.skill = 'reading' and (jsonb_array_length(t.sections) <> 3 or exists (select 1 from jsonb_array_elements(t.sections) s where length(btrim(coalesce(s->>'passage', ''))) < 500)) then
      raise exception 'A reading test needs three passages.'; end if;
    perform app.check_library_questions(t.skill::text || '_test', app.test_questions(t.sections), coalesce(k, '{}'), app.test_groups(t.sections));
  end if;
end $function$;

CREATE OR REPLACE FUNCTION app.check_library_publish(p_item text, p_test uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.library_imports;
begin
  perform app.check_library_ready(p_item, p_test);
  select * into l from public.library_imports where item_id = p_item or test_id = p_test;
  if l.external_id is not null and (l.reviewed_at is null or l.reviewed_fingerprint is distinct from app.library_fingerprint(p_item, p_test, true)) then
    raise exception '%', case when l.reviewed_at is null then 'Review this item before publishing it.' else 'This item changed after its review. Review it again.' end;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.library_review_state(p_external_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.library_imports; v_problem text;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  select * into l from public.library_imports where external_id = p_external_id;
  if l.external_id is null then return null; end if;
  begin perform app.check_library_ready(l.item_id, l.test_id); exception when raise_exception then v_problem := sqlerrm; end;
  return jsonb_build_object('fingerprint', app.library_fingerprint(l.item_id, l.test_id, true), 'problem', v_problem,
    'edited', app.library_fingerprint(l.item_id, l.test_id, false) <> l.saved_fingerprint,
    'reviewed', l.reviewed_at is not null and l.reviewed_fingerprint = app.library_fingerprint(l.item_id, l.test_id, true));
end $function$;

CREATE OR REPLACE FUNCTION public.review_library_import(p_external_id text, p_fingerprint text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.library_imports; v_status text; v_title text;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  select * into l from public.library_imports where external_id = p_external_id for update;
  if l.external_id is null then raise exception 'This item was not imported.'; end if;
  select status, title into v_status, v_title from public.library_items where id = l.item_id;
  if l.test_id is not null then select status, title into v_status, v_title from public.library_tests where id = l.test_id; end if;
  if v_status = 'published' then raise exception 'This item is already published.'; end if;
  perform app.check_library_ready(l.item_id, l.test_id);
  if p_fingerprint is distinct from app.library_fingerprint(l.item_id, l.test_id, true) then raise exception 'The item changed while you were reading. Refresh the page.'; end if;
  update public.library_imports set reviewed_by = app.current_uid(), reviewed_at = now(), review_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''), reviewed_fingerprint = p_fingerprint
   where external_id = p_external_id;
  perform app.library_event('reviewed', coalesce(l.item_id, l.test_id::text), v_title, null, nullif(left(btrim(coalesce(p_note, '')), 500), ''));
end $function$;

CREATE OR REPLACE FUNCTION app.check_library_import(e jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m text := e->>'material'; v_test boolean := m in ('reading_test', 'listening_test'); v_q jsonb; v_ids text[]; s jsonb; n int := 0; v_ext text := e->>'external_id';
begin
  if not coalesce(m in ('article', 'podcast', 'reading_test', 'listening_test'), false) then raise exception 'Unknown kind of material.'; end if;
  if not coalesce(v_ext ~ case m when 'article' then '^article-(a1|a2|b1|b2|c1|c2)-[0-9]{2}$' when 'podcast' then '^podcast-(a1|a2|b1|b2|c1|c2)-[0-9]{2}$'
        when 'reading_test' then '^reading-mock-[0-9]{2}$' else '^listening-mock-[0-9]{2}$' end, false) then raise exception 'The external id does not fit the material.'; end if;
  if jsonb_typeof(e->'revision') is distinct from 'number' or (e->>'revision')::numeric not between 1 and 9999 or (e->>'revision')::numeric % 1 <> 0 then raise exception 'The revision must be a whole number from 1.'; end if;
  if length(btrim(coalesce(e->>'title', ''))) not between 3 and 200 then raise exception 'The title needs 3 to 200 characters.'; end if;
  if (e->>'level') is null then raise exception 'The level is missing.'; end if;
  perform (e->>'level')::public.cefr_level;

  if v_test then
    if m = 'reading_test' and not coalesce(e->>'course' in ('ielts_academic', 'ielts_general'), false) then raise exception 'Say which IELTS this Reading test is: Academic or General Training.'; end if;
    if (case when m = 'reading_test' then e - 'course' else e end) - array['external_id', 'material', 'revision', 'title', 'level', 'sections', 'answers', 'transcripts'] <> '{}' then raise exception 'There are fields that do not belong here.'; end if;
    if jsonb_typeof(e->'sections') is distinct from 'array' or jsonb_array_length(e->'sections') <> (case when m = 'reading_test' then 3 else 4 end) then
      raise exception '%', case when m = 'reading_test' then 'A reading test has three passages.' else 'A listening test has four parts.' end;
    end if;
    if length((e->'sections')::text) > 400000 then raise exception 'The test is too long.'; end if;
    if jsonb_typeof(e->'transcripts') is distinct from 'object' then raise exception 'The scripts are malformed.'; end if;
    for s in select * from jsonb_array_elements(e->'sections') loop
      n := n + 1;
      -- a script or a key inside a section would be sent to students
      if jsonb_typeof(s) <> 'object' or s - (case when m = 'reading_test' then '{id,title,passage,groups,questions}' else '{id,title,groups,questions}' end)::text[] <> '{}' then
        raise exception 'Section % has fields that do not belong there.', n;
      end if;
      if s->>'id' is distinct from 's' || n then raise exception 'Section % has the wrong id.', n; end if;
      if length(btrim(coalesce(s->>'title', ''))) not between 1 and 200 then raise exception 'Section % needs a title.', n; end if;
      if jsonb_typeof(s->'questions') is distinct from 'array' or jsonb_typeof(s->'groups') is distinct from 'array' then raise exception 'Section % is malformed.', n; end if;
      if jsonb_array_length(s->'questions') <> (case when m = 'listening_test' then 10 when n = 3 then 14 else 13 end) then raise exception 'Section % has the wrong number of questions.', n; end if;
      if exists (select 1 from jsonb_array_elements(s->'questions') q where q->>'group' is not null and not exists (select 1 from jsonb_array_elements(s->'groups') g where g->>'id' = q->>'group')) then
        raise exception 'Section % uses a question group of another section.', n;
      end if;
      if m = 'reading_test' and length(btrim(coalesce(s->>'passage', ''))) not between 500 and 20000 then raise exception 'Passage % needs 500 to 20,000 characters.', n; end if;
      if m = 'listening_test' and length(btrim(coalesce(e->'transcripts'->>(s->>'id'), ''))) not between 100 and 12000 then raise exception 'The script of part % needs 100 to 12,000 characters.', n; end if;
    end loop;
    if (select count(*) from jsonb_object_keys(e->'transcripts')) <> (case when m = 'listening_test' then 4 else 0 end) then raise exception 'The scripts do not match the parts.'; end if;
    v_q := app.test_questions(e->'sections');
    if exists (select 1 from jsonb_array_elements(v_q) q where q->>'type' = 'multi') then raise exception 'A test has 40 marks, so it has no questions with several answers.'; end if;
    perform app.check_library_questions(m, v_q, e->'answers', app.test_groups(e->'sections'));
  else
    if e - array['external_id', 'material', 'revision', 'title', 'level', 'description', 'topics', 'minutes', 'body_html', 'body_format', 'transcript', 'vocabulary', 'discussion', 'questions', 'answers'] <> '{}' then
      raise exception 'There are fields that do not belong here.'; end if;
    if lower(e->>'level') <> split_part(v_ext, '-', 2) then raise exception 'The external id names another level.'; end if;
    if length(btrim(coalesce(e->>'description', ''))) not between 10 and 300 then raise exception 'The description needs 10 to 300 characters.'; end if;
    if jsonb_typeof(e->'topics') is distinct from 'array' or jsonb_array_length(e->'topics') not between 1 and 5
       or exists (select 1 from jsonb_array_elements(e->'topics') t where jsonb_typeof(t) <> 'string' or length(btrim(t #>> '{}')) not between 1 and 40) then raise exception 'Give 1 to 5 short topics.'; end if;
    if jsonb_typeof(e->'vocabulary') is distinct from 'array' or length((e->'vocabulary')::text) > 20000
       or exists (select 1 from jsonb_array_elements(e->'vocabulary') v where jsonb_typeof(v) <> 'object' or coalesce(btrim(v->>'word'), '') = '' or coalesce(btrim(v->>'definition'), '') = '') then
      raise exception 'The vocabulary is malformed.'; end if;
    if jsonb_typeof(e->'discussion') is distinct from 'array' or length((e->'discussion')::text) > 5000
       or exists (select 1 from jsonb_array_elements(e->'discussion') d where jsonb_typeof(d) <> 'string') then raise exception 'The discussion questions are malformed.'; end if;
    if m = 'article' then
      if length(btrim(coalesce(e->>'body_html', ''))) not between 200 and 40000 then raise exception 'The text needs 200 to 40,000 characters.'; end if;
      if not coalesce(e->>'body_format' in ('text', 'html'), false) then raise exception 'The format is text or html.'; end if;
      if jsonb_typeof(e->'minutes') is distinct from 'number' or (e->>'minutes')::numeric not between 1 and 120 then raise exception 'The reading time is missing.'; end if;
    else
      if jsonb_typeof(e->'transcript') is distinct from 'array' or jsonb_array_length(e->'transcript') = 0 or length((e->'transcript')::text) > 60000
         or exists (select 1 from jsonb_array_elements(e->'transcript') l where jsonb_typeof(l) <> 'object' or coalesce(btrim(l->>'text'), '') = '') then raise exception 'The transcript is malformed.'; end if;
      if e ? 'body_html' then raise exception 'A podcast has a transcript, not a text.'; end if;
    end if;
    v_q := e->'questions';
    if jsonb_typeof(v_q) is distinct from 'array' or jsonb_array_length(v_q) not between 3 and 40 then raise exception 'Give 3 to 40 questions.'; end if;
    perform app.check_library_questions(m, v_q, e->'answers');
  end if;

  select array_agg(q->>'id' order by o) into v_ids from jsonb_array_elements(v_q) with ordinality x(q, o);
  if v_ids <> (select array_agg('q' || i order by i) from generate_series(1, cardinality(v_ids)) i) then raise exception 'Number the questions q1, q2, q3 in order.'; end if;
  if exists (select 1 from jsonb_array_elements(v_q) q where q - '{id,type,prompt,options,group,max_words}'::text[] <> '{}') then raise exception 'A question has fields that do not belong there.'; end if;
  if exists (select 1 from jsonb_each(e->'answers') a where jsonb_typeof(a.value) <> 'object' or a.value - '{answer,accepted,explanation}'::text[] <> '{}'
             or length(coalesce(a.value->>'explanation', '')) > 500) then raise exception 'An answer in the key is malformed.'; end if;
  -- the screen always says "Choose TWO"
  if exists (select 1 from jsonb_array_elements(v_q) q where q->>'type' = 'multi' and jsonb_array_length(e->'answers'->(q->>'id')->'answer') <> 2) then raise exception 'A question with several answers has exactly two correct ones.'; end if;
  if exists (select 1 from jsonb_array_elements(v_q) q, jsonb_array_elements_text(e->'answers'->(q->>'id')->'accepted') a where q->>'type' = 'gap' and app.norm_answer(a) = '') then
    raise exception 'An accepted answer has no letters or digits that marking can read.'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.import_library_batch(p_batch uuid, p_items jsonb, p_dry_run boolean DEFAULT true, p_errors jsonb DEFAULT '[]'::jsonb, p_accept_similar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e jsonb; n int := 0; m text; v_ext text; v_err text; v_errs text[]; v_action text; v_hash text; v_title text; l public.library_imports;
        v_item text; v_test uuid; v_status text; v_report jsonb := '[]'; v_seen_ids text[] := '{}'; v_seen_hash text[] := '{}'; v_seen_titles text[] := '{}';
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
    n := n + 1; v_errs := '{}'; v_action := null; v_item := null; v_test := null; l := null; v_status := null;
    v_ext := left(e->>'external_id', 40); m := e->>'material';
    begin
      perform app.check_library_import(e);
    exception
      when raise_exception then v_errs := array[left(sqlerrm, 300)];
      when others then v_errs := array['The file is malformed.'];
    end;
    if v_errs = '{}' then
      v_hash := encode(sha256(convert_to((e - 'external_id' - 'revision' - case when e->>'course' = 'ielts_academic' then 'course' else '' end)::text, 'UTF8')), 'hex');
      v_title := m || '|' || app.library_title(e->>'title');
      if m in ('article', 'podcast') then v_item := 'jamy-' || v_ext; else v_test := md5('jamy-library/' || v_ext)::uuid; end if;
      if v_ext = any (v_seen_ids) then v_errs := v_errs || 'Another file of this batch has the same external id.'::text; end if;
      if v_hash = any (v_seen_hash) then v_errs := v_errs || 'Another file of this batch has the same content.'::text;
      elsif v_title = any (v_seen_titles) then v_errs := v_errs || 'Another file of this batch has the same title.'::text; end if;
      v_seen_ids := v_seen_ids || v_ext; v_seen_hash := v_seen_hash || v_hash; v_seen_titles := v_seen_titles || v_title;

      select * into l from public.library_imports where external_id = v_ext for update;
      select status into v_status from public.library_items where id = v_item for update;
      if v_test is not null then select status into v_status from public.library_tests where id = v_test for update; end if;
      if l.external_id is null then
        if v_status is not null then v_errs := v_errs || 'The library already has an item with this id that was not imported.'::text; end if;
        v_action := 'create';
      elsif l.content_hash = v_hash then v_action := 'unchanged';
      else
        v_action := 'update';
        if v_status <> 'draft' then v_errs := v_errs || 'This item is published or hidden. Import the correction with a new external id.'::text;
        elsif (e->>'revision')::int <= l.revision then v_errs := v_errs || format('The content changed. Give it a revision above %s.', l.revision);
        elsif app.library_fingerprint(l.item_id, l.test_id, false) <> l.saved_fingerprint then v_errs := v_errs || 'This draft was edited in Jamy after the import. Delete the draft to import it again.'::text; end if;
      end if;
      if v_action <> 'unchanged' then
        select x.external_id into v_err from public.library_imports x where x.external_id <> v_ext and x.content_hash in (v_hash, encode(sha256(convert_to((case e->>'course' when 'ielts_general' then e - 'course' else e || '{"course": "ielts_general"}' end - 'external_id' - 'revision')::text, 'UTF8')), 'hex')) limit 1;
        if v_err is not null then v_errs := v_errs || format('The same content was imported as %s.', v_err);
        elsif exists (select 1 from public.library_items i where i.kind = m and i.id <> v_item and app.library_title(i.title) = app.library_title(e->>'title'))
           or exists (select 1 from public.library_tests t where t.skill::text || '_test' = m and t.id <> v_test and app.library_title(t.title) = app.library_title(e->>'title')) then
          v_errs := v_errs || 'The library already has this title.'::text;
        end if;
      end if;
    end if;
    v_report := v_report || jsonb_strip_nulls(jsonb_build_object('external_id', v_ext, 'material', left(m, 20), 'title', left(e->>'title', 200),
      'course', case when m = 'reading_test' then left(e->>'course', 20) end, 'action', case when v_errs = '{}' then v_action else 'refused' end, 'errors', to_jsonb(v_errs), 'item_id', v_item, 'test_id', v_test));
  end loop;

  -- texts that repeat each other or something in the library
  with fresh as materialized (
    select (o - 1)::int as i, app.text_grams(app.library_text(x->>'body_html', x->'transcript', x->'sections', x->'transcripts')) as g, v_report->(o - 1)::int as rep
    from jsonb_array_elements(p_items) with ordinality y(x, o) where v_report->(o - 1)::int->>'action' in ('create', 'update')
  ), grams as materialized (select f.i, u.h from fresh f, unnest(f.g) u(h)
  ), known as (
    select li.id as ref, li.title, app.text_grams(app.library_text(li.body_html, li.transcript, null, null)) as g from public.library_items li where exists (select 1 from fresh)
    union all
    select t.id::text, t.title, app.text_grams(app.library_text(null, null, t.sections, k.transcripts)) from public.library_tests t left join public.library_test_keys k on k.test_id = t.id where exists (select 1 from fresh)
    union all
    select 'batch:' || f.i, f.rep->>'title', f.g from fresh f
  ), hits as (
    select g.i, k.title, count(*)::numeric / greatest((select cardinality(f.g) from fresh f where f.i = g.i), 1) as share
    from known k, unnest(k.g) u(h) join grams g on g.h = u.h
    where k.ref <> 'batch:' || g.i and k.ref is distinct from coalesce(v_report->g.i->>'item_id', v_report->g.i->>'test_id')
    group by g.i, k.ref, k.title having count(*) >= 10
  )
  select coalesce(jsonb_object_agg(i, s), '{}') into v_similar from (
    select i, jsonb_agg(jsonb_build_object('title', title, 'percent', least(round(share * 100), 100)) order by share desc) as s from hits where share >= 0.15 group by i) z;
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
    v_ext := e->>'external_id'; m := e->>'material'; v_item := r->>'item_id'; v_test := (r->>'test_id')::uuid;
    v_hash := encode(sha256(convert_to((e - 'external_id' - 'revision' - case when e->>'course' = 'ielts_academic' then 'course' else '' end)::text, 'UTF8')), 'hex');
    if v_item is not null then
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
    insert into public.library_imports (external_id, material, item_id, test_id, revision, content_hash, saved_fingerprint, batch_id, imported_by)
    values (v_ext, m, v_item, v_test, (e->>'revision')::int, v_hash, app.library_fingerprint(v_item, v_test, false), p_batch, v_me)
    on conflict (external_id) do update set revision = excluded.revision, content_hash = excluded.content_hash, saved_fingerprint = excluded.saved_fingerprint, batch_id = excluded.batch_id,
      imported_by = excluded.imported_by, imported_at = now(), reviewed_by = null, reviewed_at = null, review_note = null, reviewed_fingerprint = null;
    perform app.library_event(case when r->>'action' = 'create' then 'imported' else 'updated' end, coalesce(v_item, v_test::text), btrim(e->>'title'), p_batch);
  end loop;
  return jsonb_build_object('batch', p_batch, 'outcome', v_out, 'report', v_report, 'dropped_audio', v_dropped);
end $function$;

CREATE OR REPLACE FUNCTION app.library_allowance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.center_library_access where center_id = new.center_id)
     or exists (select 1 from public.centers where id = new.center_id and is_demo) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('library-items:' || new.center_id::text, 0));
  if new.library_test_id is not null and exists (select 1 from public.assignments where center_id = new.center_id and library_test_id = new.library_test_id) then return new; end if;
  if (select count(distinct coalesce(library_item_id, library_test_id::text)) from public.assignments where center_id = new.center_id and (library_item_id is not null or library_test_id is not null)) >= 10 then
    raise exception 'Your centre has set 10 different Library items. Ask Jamy to open the whole Library for it.';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.homework_answer_state(p_homework uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare h public.homework; k public.assignment_keys; a public.assignments;
begin
  select * into h from public.homework where id = p_homework;
  if h.id is null or not (app.is_staff(h.center_id) or app.can_teach_group(h.group_id)) then perform app.forbid(); end if;
  select * into k from public.assignment_keys where assignment_id = h.assignment_id;
  select * into a from public.assignments where id = h.assignment_id;
  return jsonb_build_object('closed', app.homework_closed(h.id), 'waiting', app.homework_open_count(h.id),
    'answers', app.has_answers(k.answers, k.transcript), 'answers_at', h.answers_released_at, 'by_rule', h.answers_released_at is not null and h.answers_released_by is null,
    'models', exists (select 1 from jsonb_each_text(coalesce(k.staff_notes->'models', '{}')) m where btrim(m.value) <> ''), 'models_at', h.models_released_at,
    -- the same work in other groups that are not finished with it: their students would hear the answers
    'elsewhere', (select count(*) from public.homework o where o.id <> h.id and o.center_id = h.center_id and o.withdrawn_at is null and not app.homework_closed(o.id)
                    and (o.assignment_id = h.assignment_id or exists (select 1 from public.assignments b where b.id = o.assignment_id
                          and (b.library_item_id = a.library_item_id or b.library_test_id = a.library_test_id)))));
end $function$;

CREATE OR REPLACE FUNCTION app.file_in_use(p_bucket text, p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.assignment_files where path = p_name)
      or exists (select 1 from public.learning_materials where file_path = p_name or strpos(coalesce(url, ''), p_name) > 0)
      or exists (select 1 from public.assignment_materials where audio_path = p_name or strpos(concat_ws(' ', audio_url, source_url, transcript::text), p_name) > 0)
      or exists (select 1 from public.library_items where audio_path = p_name or strpos(concat_ws(' ', audio_url, source_url, questions::text, transcript::text), p_name) > 0)
      or exists (select 1 from public.library_tests where strpos(sections::text, p_name) > 0)
      or app.audio_run_file(p_name)
      or exists (select 1 from public.examiner_clips where path = p_name)
      or exists (select 1 from public.assignments where strpos(content::text, p_name) > 0)
      or exists (select 1 from public.assignment_keys where strpos(answers::text, p_name) > 0)
      or exists (select 1 from public.assignment_drafts where strpos(body::text, p_name) > 0)
      or exists (select 1 from public.submissions where strpos(answers::text, p_name) > 0)
      or exists (select 1 from public.submission_attempts where strpos(answers::text, p_name) > 0)
      or exists (select 1 from public.submission_assessments where strpos(items::text, p_name) > 0 or strpos(exam::text, p_name) > 0)
      or exists (select 1 from public.assessment_job_items where strpos(item::text, p_name) > 0)
      or exists (select 1 from public.mock_attempts where strpos(answers::text, p_name) > 0);
$function$;

drop function app.check_library_set_ready(uuid), app.library_question_marks(jsonb, jsonb), app.library_set_text(text, text, jsonb), app.check_library_set(jsonb), app.library_set_content(jsonb), app.library_set_skill(jsonb), app.is_library_set(text);
