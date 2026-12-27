-- 0094: importing the Jamy library in bulk (docs/LIBRARY-IMPORT.md)
--
--  1. Homework keeps its own copy of a library item's text and recording, so
--     hiding, unpublishing or correcting the item takes nothing away from
--     students who already have it. (Questions and keys were copied before.)
--  2. Every library item's questions and key are checked in the database when
--     they are saved and again when they are published. Podcasts were not.
--  3. import_library_batch: articles, podcasts, reading and listening tests,
--     as drafts only, all of a batch or nothing. A dry run changes nothing.
--     The same file twice changes nothing; copies are refused.
--  4. Imported items are published only after somebody reviewed exactly what
--     is stored now, recording included.
--  5. An audit trail: every batch with its result, and every change of an
--     item's status, whoever made it. It never holds questions or answers.
--
-- Platform admins only. Nobody else can read the new tables or call these.
--
-- NUMBER: 0093 is kept for the assessment release (docs/P0-LAUNCH-PLAN.md).
-- Neither needs the other: they apply in either order.
-- DEPLOY ORDER: after 0092, before the app that has /platform/library. The
-- older app works with it; the newer app works without it, but the import.

-- Same technique as 0075, 0079-0083 and 0090-0092; dropped at the end.
create function app.p9_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0094: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ================================================= 1. homework keeps its text
create table public.assignment_materials (
  assignment_id    uuid primary key,
  center_id        uuid not null,
  library_item_id  text not null,
  kind             text not null check (kind in ('article', 'podcast')),
  title            text not null,
  body_html        text,
  body_format      text not null default 'text',
  audio_url        text,
  audio_path       text,
  transcript       jsonb,
  vocabulary       jsonb not null default '[]',
  author           text,
  source_name      text,
  source_url       text,
  licence          text,
  copied_at        timestamptz not null default now(),
  foreign key (assignment_id, center_id) references public.assignments(id, center_id) on delete cascade
);
create index assignment_materials_audio_idx on public.assignment_materials (audio_path) where audio_path is not null;
alter table public.assignment_materials enable row level security;
create policy aal_required on public.assignment_materials as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
-- whoever may read the assignment
create policy assignment_materials_select on public.assignment_materials for select to authenticated
  using (exists (select 1 from public.assignments a where a.id = assignment_id));
revoke all on public.assignment_materials from public, anon, authenticated;
grant select on public.assignment_materials to authenticated;

-- Published items only: naming a draft's id must not open the draft.
create function app.keep_assignment_material() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.assignment_materials (assignment_id, center_id, library_item_id, kind, title, body_html, body_format,
                                           audio_url, audio_path, transcript, vocabulary, author, source_name, source_url, licence)
  select new.id, new.center_id, i.id, i.kind, i.title, i.body_html, i.body_format,
         i.audio_url, i.audio_path, i.transcript, i.vocabulary, i.author, i.source_name, i.source_url, i.licence
  from public.library_items i where i.id = new.library_item_id and i.status = 'published'
  on conflict (assignment_id) do nothing;
  return null;
end $$;
create trigger assignments_keep_material after insert on public.assignments
  for each row when (new.library_item_id is not null) execute function app.keep_assignment_material();

-- Homework set before today, also of items hidden since (they were published then).
insert into public.assignment_materials (assignment_id, center_id, library_item_id, kind, title, body_html, body_format,
                                         audio_url, audio_path, transcript, vocabulary, author, source_name, source_url, licence)
select a.id, a.center_id, i.id, i.kind, i.title, i.body_html, i.body_format,
       i.audio_url, i.audio_path, i.transcript, i.vocabulary, i.author, i.source_name, i.source_url, i.licence
from public.assignments a join public.library_items i on i.id = a.library_item_id;

-- A recording that homework still plays stays when the podcast gets a new one.
create or replace function app.podcast_audio_used(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.library_items where audio_path = p_name)
      or exists (select 1 from public.assignment_materials where audio_path = p_name);
$$;

-- ================================================ 2. questions and their keys
-- check_questions, and what the library needs on top: only types its screens
-- can show, no answer inside a question, no answer without its question.
create function app.check_library_questions(p_material text, p_questions jsonb, p_answers jsonb, p_groups jsonb default '[]')
returns void language plpgsql stable set search_path = '' as $$
declare v_types text[] := case p_material when 'article' then '{mc,multi,tfng,ynng,gap}'::text[] when 'podcast' then '{mc,multi,tfng,gap}'
                                          else '{mc,multi,tfng,ynng,gap,matching,headings}' end;
        v_secret constant text[] := '{answer,answers,accepted,explanation,choice,correct,key}'; q jsonb; n int := 0; v_id text;
begin
  if jsonb_typeof(p_questions) is distinct from 'array' or jsonb_typeof(p_answers) is distinct from 'object' or jsonb_typeof(p_groups) is distinct from 'array' then
    raise exception 'The questions or their answers are malformed.';
  end if;
  for q in select * from jsonb_array_elements(p_questions) loop
    n := n + 1;
    if jsonb_typeof(q) <> 'object' then raise exception 'Question % is malformed.', n; end if;
    if not coalesce(q->>'type' = any (v_types), false) then raise exception 'Question % has a type that is not used here.', n; end if;
    if q ?| v_secret then raise exception 'Question % carries its answer. Answers belong in the key.', n; end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(p_groups) g where jsonb_typeof(g) <> 'object' or g ?| v_secret) then
    raise exception 'A question group is malformed or carries answers.';
  end if;
  perform app.check_questions(p_questions, p_answers, p_groups);
  select k into v_id from jsonb_object_keys(p_answers) k
   where not exists (select 1 from jsonb_array_elements(p_questions) x where x->>'id' = k) limit 1;
  if v_id is not null then raise exception 'The key has an answer without a question.'; end if;
end $$;

create function app.test_questions(p_sections jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(q order by s.o, t.o), '[]') from jsonb_array_elements(p_sections) with ordinality s(sec, o),
    jsonb_array_elements(coalesce(s.sec->'questions', '[]')) with ordinality t(q, o);
$$;
create function app.test_groups(p_sections jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(g), '[]') from jsonb_array_elements(p_sections) s, jsonb_array_elements(coalesce(s->'groups', '[]')) g;
$$;

-- ==================================================== 3. what was imported
create table public.library_import_batches (
  id          uuid primary key,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  dry_run     boolean not null,
  outcome     text not null check (outcome in ('checked', 'imported', 'refused')),
  total       int not null,
  created     int not null default 0,
  updated     int not null default 0,
  unchanged   int not null default 0,
  refused     int not null default 0,
  -- [{external_id, material, title, action, errors, similar, item_id|test_id}]: never questions, answers or texts
  report      jsonb not null
);
create index library_import_batches_at_idx on public.library_import_batches (created_at desc);
create index library_import_batches_created_by_fkx on public.library_import_batches (created_by);

create table public.library_imports (
  external_id          text primary key check (external_id ~ '^((article|podcast)-(a1|a2|b1|b2|c1|c2)|(reading|listening)-mock)-[0-9]{2}$'),
  material             text not null check (material in ('article', 'podcast', 'reading_test', 'listening_test')),
  item_id              text unique references public.library_items(id) on delete cascade,
  test_id              uuid unique references public.library_tests(id) on delete cascade,
  revision             int  not null check (revision > 0),
  content_hash         text not null unique,       -- of the imported content, without id and revision
  saved_fingerprint    text not null,              -- of what was stored; another one now: edited in Jamy since
  batch_id             uuid not null references public.library_import_batches(id),
  imported_by          uuid references auth.users(id) on delete set null,
  imported_at          timestamptz not null default now(),
  reviewed_by          uuid references auth.users(id) on delete set null,
  reviewed_at          timestamptz,
  review_note          text check (length(review_note) <= 500),
  reviewed_fingerprint text,                       -- of what the reviewer saw, recordings included
  check ((item_id is null) <> (test_id is null))
);
create index library_imports_batch_fkx on public.library_imports (batch_id);
create index library_imports_imported_by_fkx on public.library_imports (imported_by);
create index library_imports_reviewed_by_fkx on public.library_imports (reviewed_by);

create table public.library_events (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid,
  action      text not null check (action in ('imported', 'updated', 'reviewed', 'published', 'hidden', 'draft', 'deleted')),
  ref         text not null,                       -- the item's or the test's id
  external_id text,
  title       text not null,
  batch_id    uuid,
  note        text
);
create index library_events_at_idx on public.library_events (at desc);
create index library_events_ref_idx on public.library_events (ref, at desc);

do $p$ declare t text; begin
  foreach t in array array['library_import_batches', 'library_imports', 'library_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy aal_required on public.%I as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()))', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select app.is_platform_admin()))', t || '_select', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $p$;

create function app.library_event(p_action text, p_ref text, p_title text, p_batch uuid default null, p_note text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.library_events (actor, action, ref, external_id, title, batch_id, note)
  values (app.current_uid(), p_action, p_ref, (select l.external_id from public.library_imports l where l.item_id = p_ref or l.test_id::text = p_ref), p_title, p_batch, p_note);
$$;
-- In triggers, so that no way of publishing, hiding or deleting is left out.
create function app.log_library_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then perform app.library_event('deleted', old.id::text, old.title); return old; end if;
  perform app.library_event(new.status, new.id::text, new.title);
  return null;
end $$;
create trigger library_items_log_status after update of status on public.library_items
  for each row when (old.status is distinct from new.status) execute function app.log_library_status();
create trigger library_items_log_delete before delete on public.library_items for each row execute function app.log_library_status();
create trigger library_tests_log_status after update of status on public.library_tests
  for each row when (old.status is distinct from new.status) execute function app.log_library_status();
create trigger library_tests_log_delete before delete on public.library_tests for each row execute function app.log_library_status();

-- What an item says now, as a hash. Recordings count for a review, not for "was it edited".
create function app.library_fingerprint(p_item text, p_test uuid, p_audio boolean) returns text
language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(x::text, 'UTF8')), 'hex') from (
    select jsonb_build_array(i.kind, i.title, i.description, i.level_min, i.level_max, i.topics, i.body_html, i.body_format, i.transcript,
             i.vocabulary, i.questions, i.discussion, k.answers, case when p_audio then i.audio_path end) as x
    from public.library_items i left join public.library_answer_keys k on k.item_id = i.id where i.id = p_item
    union all
    select jsonb_build_array(t.skill, t.title, t.level, k.answers, k.transcripts,
             (select jsonb_agg(case when p_audio then s else s - 'audio_path' end order by o) from jsonb_array_elements(t.sections) with ordinality y(s, o)))
    from public.library_tests t left join public.library_test_keys k on k.test_id = t.id where t.id = p_test) z;
$$;

-- ================================================================ the import
-- One entry of a batch, already in the shape it is stored in. The app checked
-- it before; the database does not rely on that.
create function app.check_library_import(e jsonb) returns void
language plpgsql stable set search_path = '' as $$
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
    if e - array['external_id', 'material', 'revision', 'title', 'level', 'sections', 'answers', 'transcripts'] <> '{}' then raise exception 'There are fields that do not belong here.'; end if;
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
end $$;

create function app.library_title(p text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(lower(coalesce(p, '')), '[^[:alnum:]]+', ' ', 'g'));
$$;
-- Hashes of every five words in a row, to find texts that repeat each other.
create function app.text_grams(p text) returns int[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct hashtext(concat_ws(' ', a, b, c, d, e))) filter (where e is not null), '{}') from (
    select w as a, lead(w, 1) over z as b, lead(w, 2) over z as c, lead(w, 3) over z as d, lead(w, 4) over z as e
    from regexp_split_to_table(btrim(regexp_replace(lower(coalesce(p, '')), '[^[:alnum:]]+', ' ', 'g')), ' ') with ordinality x(w, o) window z as (order by o)) y;
$$;
-- The words of an entry; the announcements of a listening test are the same in all of them.
create function app.library_text(p_body text, p_transcript jsonb, p_sections jsonb, p_scripts jsonb) returns text
language sql immutable set search_path = '' as $$
  select concat_ws(' ', regexp_replace(p_body, '<[^>]*>', ' ', 'g'),
    (select string_agg(l->>'text', ' ' order by o) from jsonb_array_elements(case when jsonb_typeof(p_transcript) = 'array' then p_transcript else '[]' end) with ordinality x(l, o)),
    (select string_agg(s->>'passage', ' ' order by o) from jsonb_array_elements(case when jsonb_typeof(p_sections) = 'array' then p_sections else '[]' end) with ordinality x(s, o)),
    (select string_agg(regexp_replace(regexp_replace(t.value, '^(Narrator:.*|\[[^\]]*\])$', '', 'gn'), '^[A-Z][A-Za-z0-9 .''-]{0,30}: ', '', 'gn'), ' ' order by t.key)
     from jsonb_each_text(case when jsonb_typeof(p_scripts) = 'object' then p_scripts else '{}' end) t));
$$;

-- p_errors: files the app could not turn into entries. They refuse the batch too, and are kept in its report.
create function public.import_library_batch(p_batch uuid, p_items jsonb, p_dry_run boolean default true, p_errors jsonb default '[]', p_accept_similar boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
      v_hash := encode(sha256(convert_to((e - 'external_id' - 'revision')::text, 'UTF8')), 'hex');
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
        select x.external_id into v_err from public.library_imports x where x.content_hash = v_hash and x.external_id <> v_ext;
        if v_err is not null then v_errs := v_errs || format('The same content was imported as %s.', v_err);
        elsif exists (select 1 from public.library_items i where i.kind = m and i.id <> v_item and app.library_title(i.title) = app.library_title(e->>'title'))
           or exists (select 1 from public.library_tests t where t.skill::text || '_test' = m and t.id <> v_test and app.library_title(t.title) = app.library_title(e->>'title')) then
          v_errs := v_errs || 'The library already has this title.'::text;
        end if;
      end if;
    end if;
    v_report := v_report || jsonb_strip_nulls(jsonb_build_object('external_id', v_ext, 'material', left(m, 20), 'title', left(e->>'title', 200),
      'action', case when v_errs = '{}' then v_action else 'refused' end, 'errors', to_jsonb(v_errs), 'item_id', v_item, 'test_id', v_test));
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
    v_hash := encode(sha256(convert_to((e - 'external_id' - 'revision')::text, 'UTF8')), 'hex');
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
      update public.library_tests set title = btrim(e->>'title'), level = (e->>'level')::public.cefr_level, sections = v_sections, question_count = 40, updated_at = now() where id = v_test;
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
end $$;

-- ================================================== 4. review, then publish
-- Is everything there that publishing needs? Raises what is missing.
create function app.check_library_ready(p_item text, p_test uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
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
end $$;
create function app.check_library_publish(p_item text, p_test uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare l public.library_imports;
begin
  perform app.check_library_ready(p_item, p_test);
  select * into l from public.library_imports where item_id = p_item or test_id = p_test;
  if l.external_id is not null and (l.reviewed_at is null or l.reviewed_fingerprint is distinct from app.library_fingerprint(p_item, p_test, true)) then
    raise exception '%', case when l.reviewed_at is null then 'Review this item before publishing it.' else 'This item changed after its review. Review it again.' end;
  end if;
end $$;

-- "I read exactly this": p_fingerprint is what the reviewer's page showed.
create function public.library_review_state(p_external_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.library_imports; v_problem text;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  select * into l from public.library_imports where external_id = p_external_id;
  if l.external_id is null then return null; end if;
  begin perform app.check_library_ready(l.item_id, l.test_id); exception when raise_exception then v_problem := sqlerrm; end;
  return jsonb_build_object('fingerprint', app.library_fingerprint(l.item_id, l.test_id, true), 'problem', v_problem,
    'edited', app.library_fingerprint(l.item_id, l.test_id, false) <> l.saved_fingerprint,
    'reviewed', l.reviewed_at is not null and l.reviewed_fingerprint = app.library_fingerprint(l.item_id, l.test_id, true));
end $$;
create function public.review_library_import(p_external_id text, p_fingerprint text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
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
end $$;

create function public.set_library_article_status(p_id text, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_status is null or p_status not in ('draft', 'published', 'hidden') then raise exception 'Unknown status.'; end if;
  perform 1 from public.library_items where id = p_id and kind = 'article' for update;
  if not found then raise exception 'Article not found.'; end if;
  if p_status = 'published' then perform app.check_library_publish(p_id, null); end if;
  update public.library_items set status = p_status, updated_at = now() where id = p_id;
end $$;
-- Only drafts nobody ever used: deleting takes practice results and course materials along.
create function public.delete_library_article(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if exists (select 1 from public.assignments where library_item_id = p_id) or exists (select 1 from public.learning_materials where library_item_id = p_id)
     or exists (select 1 from public.practice_attempts where item_id = p_id) then raise exception 'This article was used by students; hide it instead.'; end if;
  delete from public.library_items where id = p_id and kind = 'article' and status = 'draft';
  if not found then raise exception 'Only draft articles can be deleted.'; end if;
end $$;

do $p$ begin
  -- a draft may still be without questions; what it has must be right
  perform app.p9_patch('public.save_library_podcast(text, text, text, public.cefr_level, public.cefr_level, text[], jsonb, jsonb, jsonb, jsonb, text, text, int)',
    $o$  if p_audio_path is not null then
    if not app.podcast_audio_ok$o$, $n$  if jsonb_array_length(p_questions) > 0 or p_answers <> '{}' then perform app.check_library_questions('podcast', p_questions, p_answers); end if;
  if p_audio_path is not null then
    if not app.podcast_audio_ok$n$);
  perform app.p9_patch('public.set_library_podcast_status(text, text)',
    $o$    if jsonb_array_length(v.questions) < 3 then raise exception 'A podcast needs at least 3 questions.'; end if;$o$,
    $n$    if jsonb_array_length(v.questions) < 3 then raise exception 'A podcast needs at least 3 questions.'; end if;
    perform app.check_library_publish(p_id, null);$n$);
  perform app.p9_patch('public.set_library_test_status(uuid, text)', $o$      raise exception 'A reading test needs three passages.';
    end if;$o$, $n$      raise exception 'A reading test needs three passages.';
    end if;
    perform app.check_library_publish(null, p_id);$n$);
end $p$;
drop function app.p9_patch(regprocedure, text, text);

revoke execute on function app.keep_assignment_material(), app.check_library_questions(text, jsonb, jsonb, jsonb), app.test_questions(jsonb), app.test_groups(jsonb),
  app.library_event(text, text, text, uuid, text), app.log_library_status(), app.library_fingerprint(text, uuid, boolean), app.check_library_import(jsonb), app.library_title(text),
  app.text_grams(text), app.library_text(text, jsonb, jsonb, jsonb), app.check_library_ready(text, uuid), app.check_library_publish(text, uuid) from public, anon, authenticated;
revoke execute on function public.import_library_batch(uuid, jsonb, boolean, jsonb, boolean), public.library_review_state(text), public.review_library_import(text, text, text),
  public.set_library_article_status(text, text), public.delete_library_article(text) from public, anon;
grant execute on function public.import_library_batch(uuid, jsonb, boolean, jsonb, boolean), public.library_review_state(text), public.review_library_import(text, text, text),
  public.set_library_article_status(text, text), public.delete_library_article(text) to authenticated;
