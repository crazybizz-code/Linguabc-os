-- 0109: Library sets. Grammar, vocabulary, mixed, reading, listening, writing and speaking work of the Library, A1 to C2, General English
-- and IELTS, next to the articles, podcasts and whole tests.
--
-- A set is homework that Jamy wrote: the same content, the same key and the same checks (0107), so students work, are marked and get
-- their results exactly as with their centre's own homework, with or without AI. Setting it for a group copies it, so later changes
-- in the Library change nothing that students have. Students never read a set itself, and it is never offered for practice.
-- What stays with staff: the key, the script, model answers and notes for teachers (0108 says when students see which).
--
-- Pictures, documents and recordings come with 0110; until then a set that names one is refused, and listening cannot be published.
-- No existing row changes. Needs 0106 to 0108. Way back: supabase/rollback/0109_library_sets.down.sql.

-- ==================================================== 1. tables
create table public.library_sets (
  id             uuid primary key,
  kind           text not null check (kind in ('grammar_set', 'vocabulary_set', 'mixed_set', 'reading_passage', 'listening_section', 'writing_task', 'speaking_task')),
  title          text not null check (length(btrim(title)) between 3 and 200),
  description    text not null,
  topics         text[] not null default '{}',
  skill          public.skill not null,
  level          public.cefr_level not null,
  course         text not null check (course in ('general', 'ielts_academic', 'ielts_general')),
  mixed          boolean not null default false,
  content        jsonb not null check (jsonb_typeof(content) = 'object'),   -- as assignments.content: staff may read it, it has no answers
  question_count int not null,
  status         text not null default 'draft' check (status in ('draft', 'published', 'hidden')),
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  published_at   timestamptz
);
create index library_sets_browse_idx on public.library_sets (status, kind, level, created_at desc);
create index library_sets_created_by_fkx on public.library_sets (created_by);
create table public.library_set_keys (
  set_id      uuid primary key references public.library_sets(id) on delete cascade,
  answers     jsonb not null default '{}',
  transcript  text,
  staff_notes jsonb not null default '{}' check (jsonb_typeof(staff_notes) = 'object')
);
do $p$ declare t text; begin
  foreach t in array array['library_sets', 'library_set_keys'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy aal_required on public.%I as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $p$;
create policy library_sets_select on public.library_sets for select to authenticated
  using ((status = 'published' and (select app.is_any_staff())) or (select app.is_platform_admin()));
create policy library_set_keys_select on public.library_set_keys for select to authenticated using ((select app.is_platform_admin()));

alter table public.library_imports
  add column set_id uuid unique references public.library_sets(id) on delete cascade,
  drop constraint library_imports_check, drop constraint library_imports_external_id_check, drop constraint library_imports_material_check,
  add constraint library_imports_check check (num_nonnulls(item_id, test_id, set_id) = 1),
  add constraint library_imports_external_id_check check (external_id ~ '^(((article|podcast)-(a1|a2|b1|b2|c1|c2)|(reading|listening)-mock)-[0-9]{2}|(grammar|vocabulary|mixed|passage|section|writing|speaking)-(a1|a2|b1|b2|c1|c2)-[0-9]{3})$'),
  add constraint library_imports_material_check check (material in ('article', 'podcast', 'reading_test', 'listening_test', 'grammar_set', 'vocabulary_set', 'mixed_set', 'reading_passage', 'listening_section', 'writing_task', 'speaking_task'));

alter table public.assignments add column library_set_id uuid references public.library_sets(id);
create index assignments_library_set_idx on public.assignments (library_set_id, center_id) where library_set_id is not null;

-- ==================================================== 2. what a set is
create function app.is_library_set(p_material text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_material in ('grammar_set', 'vocabulary_set', 'mixed_set', 'reading_passage', 'listening_section', 'writing_task', 'speaking_task'), false);
$$;
create function app.library_set_skill(e jsonb) returns public.skill language sql immutable set search_path = '' as $$
  select case e->>'material' when 'grammar_set' then 'grammar' when 'vocabulary_set' then 'vocabulary' when 'reading_passage' then 'reading' when 'listening_section' then 'listening'
    when 'writing_task' then 'writing' when 'speaking_task' then 'speaking' else case when btrim(coalesce(e->>'passage', '')) = '' then 'listening' else 'reading' end end::public.skill;
$$;
create function app.library_set_content(e jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select app.homework_content(e->>'passage', e->'questions', e->'answers', e->'groups', null, null, e->>'exam', e->>'course', null, e->>'material' = 'mixed_set');
$$;

/* One entry of the importer. The homework rules are check_homework's; here is only what belongs to the Library. */
create function app.check_library_set(e jsonb) returns void language plpgsql stable set search_path = '' as $$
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
end $$;

-- ==================================================== 3. duplicates
/* The words of a set that are its own. The sentences every IELTS task has are left out: they repeat by design. */
create function app.library_set_text(p_passage text, p_script text, p_questions jsonb) returns text language sql immutable set search_path = '' as $$
  select concat_ws(' ', p_passage, regexp_replace(p_script, '^[A-Z][A-Za-z0-9 .''-]{0,30}: ', '', 'gn'), regexp_replace(
    (select string_agg(q->>'prompt', ' | ' order by o) from jsonb_array_elements(case when jsonb_typeof(p_questions) = 'array' then p_questions else '[]' end) with ordinality x(q, o)),
    'summari[sz]e the information by selecting and reporting the main features,?( and make comparisons where relevant)?|you should spend about \d+ minutes on this task|write (at least )?\d+( to \d+|-\d+)? words|write about the following topic'
    '|give reasons for your answer and include any relevant examples from your own knowledge or experience|discuss both (these )?views and give your own opinion|to what extent do you agree or disagree|do the advantages of this outweigh the disadvantages'
    '|you do not need to write any addresses|begin your letter( as follows)?|in your letter|you should say|some people (think|believe|say) that|the (chart|graph|table|diagram|map|plan|picture)s? below (show|give|illustrate|compare)s?( information about)?', ' | ', 'gi'));
$$;
/* A question with its options, to find one that is used again. */
create function app.library_question_marks(p_questions jsonb, p_groups jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct md5(concat_ws('|', q->>'type', app.library_title(q->>'prompt'), q->'options', (select g->'options' from jsonb_array_elements(case when jsonb_typeof(p_groups) = 'array' then p_groups else '[]' end) g where g->>'id' = q->>'group')))), '{}')
  from jsonb_array_elements(case when jsonb_typeof(p_questions) = 'array' then p_questions else '[]' end) q;
$$;

-- ==================================================== 4. import, review, publish: the functions of 0094 learn a third kind
create function app.p21_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> p_times then raise exception '0109: expected "%" % times in %', p_old, p_times, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;
select app.p21_patch('app.library_event(text,text,text,uuid,text)', 'or l.test_id::text = p_ref)', 'or l.test_id::text = p_ref or l.set_id::text = p_ref)');
create trigger library_sets_log_status after update of status on public.library_sets for each row when (old.status is distinct from new.status) execute function app.log_library_status();
create trigger library_sets_log_delete before delete on public.library_sets for each row execute function app.log_library_status();

-- p_test: a test or a set. Their ids are made from different names, so one never means the other.
select app.p21_patch('app.library_fingerprint(text,uuid,boolean)', $o$on k.test_id = t.id where t.id = p_test) z$o$, $n$on k.test_id = t.id where t.id = p_test
    union all
    select jsonb_build_array(s.kind, s.title, s.description, s.topics, s.skill, s.level, s.course, s.mixed, case when p_audio then s.content else s.content - 'library_audio' end, k.answers, k.transcript, k.staff_notes)
    from public.library_sets s left join public.library_set_keys k on k.set_id = s.id where s.id = p_test) z$n$);
create function app.check_library_set_ready(p_set uuid) returns void language plpgsql stable security definer set search_path = '' as $$
declare s public.library_sets; k public.library_set_keys;
begin
  select * into s from public.library_sets where id = p_set; select * into k from public.library_set_keys where set_id = p_set;
  if btrim(coalesce(k.transcript, '')) <> '' and s.content->>'library_audio' is null then raise exception 'Add the recording before publishing.'; end if;
  perform app.check_homework(null, s.title, s.skill, s.content->>'passage', s.content->'questions', coalesce(k.answers, '{}'), s.content->'groups', null, null, s.content->>'exam', s.course, null, s.mixed, null);
end $$;
select app.p21_patch('app.check_library_ready(text,uuid)', $o$perform app.check_library_questions(i.kind, i.questions, coalesce(k, '{}'));
  else$o$, $n$perform app.check_library_questions(i.kind, i.questions, coalesce(k, '{}'));
  elsif exists (select 1 from public.library_sets where id = p_test) then perform app.check_library_set_ready(p_test);
  else$n$);
select app.p21_patch('app.check_library_publish(text,uuid)', 'where item_id = p_item or test_id = p_test;', 'where item_id = p_item or test_id = p_test or set_id = p_test;');
select app.p21_patch('public.library_review_state(text)', 'l.item_id, l.test_id', 'l.item_id, coalesce(l.test_id, l.set_id)', 4);
select app.p21_patch('public.review_library_import(text,text,text)', 'l.item_id, l.test_id,', 'l.item_id, coalesce(l.test_id, l.set_id),');
select app.p21_patch('public.review_library_import(text,text,text)', 'check_library_ready(l.item_id, l.test_id)', 'check_library_ready(l.item_id, coalesce(l.test_id, l.set_id))');
select app.p21_patch('public.review_library_import(text,text,text)', 'coalesce(l.item_id, l.test_id::text)', 'coalesce(l.item_id, l.test_id::text, l.set_id::text)');
select app.p21_patch('public.review_library_import(text,text,text)', $o$  if v_status = 'published'$o$, $n$  if l.set_id is not null then select status, title into v_status, v_title from public.library_sets where id = l.set_id; end if;
  if v_status = 'published'$n$);

select app.p21_patch('app.check_library_import(jsonb)', $o$begin
  if not coalesce(m in ($o$, $n$begin
  if app.is_library_set(m) then perform app.check_library_set(e); return; end if;
  if not coalesce(m in ($n$);
select app.p21_patch('public.import_library_batch(uuid,jsonb,boolean,jsonb,boolean)', x.o, x.n, x.c) from (values
  ('v_test uuid; v_status', 'v_test uuid; v_set uuid; v_status', 1),
  ('v_item := null; v_test := null;', 'v_item := null; v_test := null; v_set := null;', 1),
  ($o$      v_title := m || '|' || app.library_title(e->>'title');
      if m in$o$, $n$      v_title := m || '|' || case when app.is_library_set(m) then (e->>'level') || '|' else '' end || app.library_title(e->>'title');
      if app.is_library_set(m) then v_set := md5('jamy-library/' || v_ext)::uuid; elsif m in$n$, 1),
  ($o$      if l.external_id is null then
        if v_status$o$, $n$      if v_set is not null then select status into v_status from public.library_sets where id = v_set for update; end if;
      if l.external_id is null then
        if v_status$n$, 1),
  ('app.library_fingerprint(l.item_id, l.test_id, false)', 'app.library_fingerprint(l.item_id, coalesce(l.test_id, l.set_id), false)', 1),
  ($o$t.id <> v_test and app.library_title(t.title) = app.library_title(e->>'title')) then$o$, $n$t.id <> v_test and app.library_title(t.title) = app.library_title(e->>'title'))
           or exists (select 1 from public.library_sets s where s.kind = m and s.id <> v_set and s.level::text = e->>'level' and app.library_title(s.title) = app.library_title(e->>'title')) then$n$, 1),
  ($o$case when m = 'reading_test' then left(e->>'course', 20) end$o$, $n$case when m = 'reading_test' or app.is_library_set(m) then left(e->>'course', 20) end$n$, 1),
  ($o$'test_id', v_test));$o$, $n$'test_id', v_test, 'set_id', v_set));$n$, 1),
  -- texts of sets count too; a set also repeats another one when three of its questions are the same
  ($o$app.text_grams(app.library_text(x->>'body_html', x->'transcript', x->'sections', x->'transcripts')) as g, v_report$o$, $n$app.text_grams(case when app.is_library_set(x->>'material') then app.library_set_text(x->>'passage', x->>'script', x->'questions') else app.library_text(x->>'body_html', x->'transcript', x->'sections', x->'transcripts') end) as g,
      case when app.is_library_set(x->>'material') then app.library_question_marks(x->'questions', x->'groups') else '{}' end as qs, v_report$n$, 1),
  ($o$as g from public.library_items li where exists$o$, $n$as g, '{}'::text[] as qs from public.library_items li where exists$n$, 1),
  ($o$app.text_grams(app.library_text(null, null, t.sections, k.transcripts)) from$o$, $n$app.text_grams(app.library_text(null, null, t.sections, k.transcripts)), '{}'::text[] from$n$, 1),
  ($o$    union all
    select 'batch:' || f.i, f.rep->>'title', f.g from fresh f$o$, $n$    union all
    select s.id::text, s.title, app.text_grams(app.library_set_text(s.content->>'passage', k.transcript, s.content->'questions')), app.library_question_marks(s.content->'questions', s.content->'groups')
    from public.library_sets s left join public.library_set_keys k on k.set_id = s.id where exists (select 1 from fresh)
    union all
    select 'batch:' || f.i, f.rep->>'title', f.g, f.qs from fresh f$n$, 1),
  ($o$coalesce(v_report->g.i->>'item_id', v_report->g.i->>'test_id')
    group by g.i, k.ref, k.title having count(*) >= 10
  )$o$, $n$coalesce(v_report->g.i->>'item_id', v_report->g.i->>'test_id', v_report->g.i->>'set_id')
    group by g.i, k.ref, k.title having count(*) >= 10
  ), same as (
    select f.i, k.title, count(*)::numeric / cardinality(f.qs) as share from fresh f, unnest(f.qs) u(m) join known k on u.m = any (k.qs)
    where k.ref <> 'batch:' || f.i and k.ref is distinct from (f.rep->>'set_id') group by f.i, f.qs, k.ref, k.title having count(*) >= 3
  ), both_ways as (
    select i, title, max(share) as share from (select i, title, share from hits where share >= 0.15 union all select i, title, share from same) z group by i, title
  )$n$, 1),
  ('as s from hits where share >= 0.15 group by i) z', 'as s from both_ways group by i) z', 1),
  ($o$v_test := (r->>'test_id')::uuid;$o$, $n$v_test := (r->>'test_id')::uuid; v_set := (r->>'set_id')::uuid;$n$, 1),
  ($o$    if v_item is not null then
      if r->>'action' = 'create' then$o$, $n$    if v_set is not null then
      insert into public.library_sets as s (id, kind, title, description, topics, skill, level, course, mixed, content, question_count, created_by)
      values (v_set, m, btrim(e->>'title'), btrim(e->>'description'), (select array_agg(distinct lower(btrim(t))) from jsonb_array_elements_text(e->'topics') t), app.library_set_skill(e), (e->>'level')::public.cefr_level, e->>'course',
              m = 'mixed_set', app.library_set_content(e), jsonb_array_length(e->'questions'), v_me)
      on conflict (id) do update set title = excluded.title, description = excluded.description, topics = excluded.topics, skill = excluded.skill, course = excluded.course, content = excluded.content,
        question_count = excluded.question_count, updated_at = now();
      insert into public.library_set_keys (set_id, answers, transcript, staff_notes) values (v_set, e->'answers', nullif(btrim(coalesce(e->>'script', '')), ''), e->'staff_notes')
      on conflict (set_id) do update set answers = excluded.answers, transcript = excluded.transcript, staff_notes = excluded.staff_notes;
    elsif v_item is not null then
      if r->>'action' = 'create' then$n$, 1),
  ('insert into public.library_imports (external_id, material, item_id, test_id, revision,', 'insert into public.library_imports (external_id, material, item_id, test_id, set_id, revision,', 1),
  ($o$values (v_ext, m, v_item, v_test, (e->>'revision')::int, v_hash, app.library_fingerprint(v_item, v_test, false)$o$, $n$values (v_ext, m, v_item, v_test, v_set, (e->>'revision')::int, v_hash, app.library_fingerprint(v_item, coalesce(v_test, v_set), false)$n$, 1),
  ('coalesce(v_item, v_test::text), btrim', 'coalesce(v_item, v_test::text, v_set::text), btrim', 1)
) x(o, n, c);

create function public.set_library_set_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_status is null or p_status not in ('draft', 'published', 'hidden') then raise exception 'Unknown status.'; end if;
  perform 1 from public.library_sets where id = p_id for update;
  if not found then raise exception 'This item is not in the Library any more.'; end if;
  if p_status = 'published' then perform app.check_library_publish(null, p_id); end if;
  update public.library_sets set status = p_status, updated_at = now(), published_at = case when p_status = 'published' then coalesce(published_at, now()) else published_at end where id = p_id;
end $$;
create function public.delete_library_set(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if exists (select 1 from public.assignments where library_set_id = p_id) then raise exception 'This item was set as homework; hide it instead.'; end if;
  delete from public.library_sets where id = p_id and status = 'draft';
  if not found then raise exception 'Only drafts can be deleted.'; end if;
end $$;

-- ==================================================== 5. homework
select app.p21_patch('app.library_allowance()', x.o, x.n) from (values
  ($o$  if (select count(distinct coalesce(library_item_id, library_test_id::text)) from public.assignments where center_id = new.center_id and (library_item_id is not null or library_test_id is not null)) >= 10 then$o$,
   $n$  if new.library_set_id is not null and exists (select 1 from public.assignments where center_id = new.center_id and library_set_id = new.library_set_id) then return new; end if;
  if (select count(distinct coalesce(library_item_id, library_test_id::text, library_set_id::text)) from public.assignments where center_id = new.center_id and num_nonnulls(library_item_id, library_test_id, library_set_id) > 0) >= 10 then$n$)) x(o, n);
drop trigger assignments_library_allowance on public.assignments;
create trigger assignments_library_allowance before insert on public.assignments for each row
  when (new.library_item_id is not null or new.library_test_id is not null or new.library_set_id is not null) execute function app.library_allowance();
select app.p21_patch('public.homework_answer_state(uuid)', 'or b.library_test_id = a.library_test_id)', 'or b.library_test_id = a.library_test_id or b.library_set_id = a.library_set_id)');
-- storage cleanup (0105) never takes a file that a set names
select app.p21_patch('app.file_in_use(text,text)', 'or exists (select 1 from public.library_tests where strpos(sections::text, p_name) > 0)', 'or exists (select 1 from public.library_tests where strpos(sections::text, p_name) > 0)
      or exists (select 1 from public.library_sets where strpos(content::text, p_name) > 0)');
drop function app.p21_patch(regprocedure, text, text, int);

create function public.assign_library_set(p_center uuid, p_set uuid, p_group uuid, p_due_at timestamptz, p_instructions text default null, p_students uuid[] default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.library_sets; k public.library_set_keys; v_id uuid; v_me uuid;
begin
  if not (app.is_academic_manager(p_center) or (app.is_mentor_of_group(p_group) and exists (select 1 from public.groups where id = p_group and center_id = p_center))) then perform app.forbid(); end if;
  select * into s from public.library_sets where id = p_set and status = 'published' for share;
  if s.id is null then raise exception 'This item is not in the Library any more.'; end if;
  select * into k from public.library_set_keys where set_id = p_set;
  perform pg_advisory_xact_lock(hashtextextended('library-set:' || p_center || p_set, 0));
  -- a centre has one copy of each version; a corrected set makes a new one and the old homework keeps its own
  select a.id into v_id from public.assignments a join public.assignment_keys x on x.assignment_id = a.id
   where a.center_id = p_center and a.library_set_id = p_set and a.status = 'approved' and a.title = s.title and a.level = s.level and a.course = s.course and a.content = s.content
     and x.answers = k.answers and x.transcript is not distinct from k.transcript and x.staff_notes = k.staff_notes limit 1;
  if v_id is null then
    v_me := app.my_staff_membership(p_center);
    insert into public.assignments (center_id, title, skill, level, course, mixed, source, library_set_id, content, status, created_by, approved_by, approved_at)
    values (p_center, s.title, s.skill, s.level, s.course, s.mixed, 'library', p_set, s.content, 'approved', v_me, v_me, now()) returning id into v_id;
    insert into public.assignment_keys (assignment_id, center_id, answers, transcript, staff_notes) values (v_id, p_center, k.answers, k.transcript, k.staff_notes);
  end if;
  return public.set_homework(v_id, p_group, p_due_at, p_instructions, p_students);
end $$;
/* Before setting it: the key, the script and the notes, only where the whole Library is open (as library_item_key). */
create function public.library_set_key(p_center uuid, p_set uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('answers', k.answers, 'transcript', k.transcript, 'staff_notes', k.staff_notes) from public.library_set_keys k join public.library_sets s on s.id = k.set_id and s.status = 'published'
   where k.set_id = p_set and app.aal_ok() and app.can_author(p_center) and exists (select 1 from public.center_library_access l where l.center_id = p_center);
$$;
revoke all on function app.is_library_set(text), app.library_set_skill(jsonb), app.library_set_content(jsonb), app.check_library_set(jsonb), app.library_set_text(text, text, jsonb), app.library_question_marks(jsonb, jsonb),
  app.check_library_set_ready(uuid) from public, anon, authenticated;
revoke all on function public.set_library_set_status(uuid, text), public.delete_library_set(uuid), public.assign_library_set(uuid, uuid, uuid, timestamptz, text, uuid[]), public.library_set_key(uuid, uuid) from public, anon;
grant execute on function public.set_library_set_status(uuid, text), public.delete_library_set(uuid), public.assign_library_set(uuid, uuid, uuid, timestamptz, text, uuid[]), public.library_set_key(uuid, uuid) to authenticated;
