-- 0098: homework results that are right, and a guarded answer bank
-- (docs/HOMEWORK-P0.md, batch 1)
--
--  1. app.norm_answer reads English, Uzbek and Russian. It kept only a-z and
--     0-9, so a Russian answer became empty and was always wrong, and
--     "doesn’t" (what phones type) was not "doesn't".
--  2. A list of options cannot hold an empty one: every answer after it would
--     point at the wrong option.
--  3. assignments.course: General English, IELTS Academic or IELTS General
--     Training, apart from the skill and the CEFR level. An IELTS band exists
--     only for IELTS work whose written and spoken questions are all IELTS
--     tasks. The database drops it anywhere else, whoever sends it.
--  4. The Library's answer keys: Jamy administrators, and the academic staff
--     of centres Jamy has opened the Library for. Registering a centre gives
--     nothing. A centre that is not opened can set 10 different items and
--     sees the keys of those only.
--
-- DEPLOY ORDER: after 0097, before the app of the same branch. The older app
-- keeps working (it sends no course; the task types decide), but it shows no
-- answers on a Library page that the centre has not set as homework.

-- Same technique as 0075-0097; dropped at the end.
create function app.p10_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0098: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ============================================================ 1. reading answers
-- Ignored, as before: capitals, spacing, stray punctuation, thousands commas.
-- New: letters of any Latin or Cyrillic alphabet count; every kind of
-- apostrophe is one apostrophe (also in Uzbek oʻ and gʻ); every short dash is
-- a hyphen; ё is е, and é is e; quotation marks around the whole answer and
-- invisible characters are dropped. Still a difference: a missing apostrophe
-- or hyphen, and any other letter.
-- The same rules in the app: norm() in src/lib/library/import.ts.
create or replace function app.norm_answer(p text) returns text
language sql immutable set search_path = '' as $$
  with a as (
    select translate(lower(normalize(coalesce(p, ''), NFC)),
      U&'\2018\2019\201B\02BB\02BC\02B9\0060\00B4\2032\FF07' || U&'\2010\2011\2012\2013\2212' || U&'\0451'
        || 'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ' || U&'\00AD\200B\200C\200D\2060\FEFF',
      '''''''''''''''''''''' || '-----' || U&'\0435' || 'aaaaaaceeeeiiiinooooouuuuyy') as s
  ), b as (
    select btrim(regexp_replace(
             regexp_replace(
               regexp_replace(
                 regexp_replace(
                   regexp_replace(s, '([0-9]),([0-9])', '\1\2', 'g'),
                   '[^a-z0-9\u00DF-\u00F6\u00F8-\u024F\u0400-\u052F/''\-\s.]', ' ', 'g'),
                 '\.(?![0-9])', ' ', 'g'),
               '(^|[^0-9])\.', '\1 ', 'g'),
             '\s+', ' ', 'g')) as s from a
  )
  select case when s ~ '^''.*''$' then btrim(s, ''' ') else s end from b;
$$;

-- ============================================================ 2. no empty options
do $p$ begin
  perform app.p10_patch('app.check_questions(jsonb, jsonb, jsonb)',
    $o$      if v_pool < 2 or v_pool > 14 then raise exception 'The group for question % needs 2 to 14 options.', n; end if;$o$,
    $n$      if v_pool < 2 or v_pool > 14 then raise exception 'The group for question % needs 2 to 14 options.', n; end if;
      if exists (select 1 from jsonb_array_elements(p_groups) g, jsonb_array_elements_text(g->'options') o
                  where g->>'id' = v_grp and btrim(o) = '') then
        raise exception 'The group for question % has an empty option.', n;
      end if;$n$);
end $p$;

-- ============================================================ 3. the course
alter table public.assignments add column course text check (course in ('general', 'ielts_academic', 'ielts_general'));

create function app.is_ielts_task(p_task text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_task in ('writing_academic_t1', 'writing_general_t1', 'writing_t2', 'speaking_p1', 'speaking_p2', 'speaking_p3'), false);
$$;
-- For work saved without a course: a test or a question marked as an IELTS
-- task says IELTS. Nothing is guessed from the wording.
create function app.course_of(p_content jsonb) returns text language sql immutable set search_path = '' as $$
  with t as (select app.question_task(p_content, q->>'id') as task from jsonb_array_elements(
               case when jsonb_typeof(p_content->'questions') = 'array' then p_content->'questions' else '[]' end) q)
  select case when exists (select 1 from t where task = 'writing_general_t1') then 'ielts_general'
              when p_content->>'exam' is not null or exists (select 1 from t where app.is_ielts_task(task)) then 'ielts_academic'
              else 'general' end;
$$;
create function app.assignment_course() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.course is null then new.course := app.course_of(new.content); end if;
  return new;
end $$;
create trigger assignments_course before insert or update of course on public.assignments for each row execute function app.assignment_course();
alter table public.assignments disable trigger assignments_updated_at;
update public.assignments set course = app.course_of(content);
alter table public.assignments enable trigger assignments_updated_at;
alter table public.assignments alter column course set not null;

-- May this assignment's result carry a band for the whole of it?
create function app.has_band(p_assignment uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select a.course <> 'general' and coalesce((
           select bool_and(app.is_ielts_task(app.question_task(a.content, q->>'id')))
             from jsonb_array_elements(coalesce(a.content->'questions', '[]')) q where q->>'type' in ('open', 'speak')), false)
    from public.assignments a where a.id = p_assignment;
$$;
create function app.submission_has_band(p_submission uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select app.has_band(h.assignment_id) from public.submissions s join public.homework h on h.id = s.homework_id where s.id = p_submission), false);
$$;
-- In triggers, so that no way of saving a result goes round it.
create function app.only_real_bands() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.band is not null and not app.submission_has_band(new.submission_id) then new.band := null; end if;
  return new;
end $$;
create trigger submission_assessments_band before insert on public.submission_assessments for each row execute function app.only_real_bands();
create trigger assessment_releases_band before insert on public.assessment_releases for each row execute function app.only_real_bands();

-- A mentor who types a band where there is none is told, not ignored.
do $p$ declare f text; begin
  foreach f in array array['public.review_submission(uuid, numeric, text, numeric)', 'public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)'] loop
    perform app.p10_patch(f::regprocedure, $o$    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;$o$, $n$    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  if p_band is not null and not app.submission_has_band(p_submission) then
    raise exception 'This is not an IELTS task, so it has no band. Give a score only.';
  end if;$n$);
  end loop;
end $p$;

-- What the student sees of one answer: bands for an IELTS task, else the
-- same judgement as percentages. (Bands are 0-9: percent = band / 9.)
create function app.shown_items(p_assignment uuid, p_items jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
           'type', e.value->'type', 'corrections', e.value->'corrections', 'feedback', e.value->'feedback', 'transcript', e.value->'transcript')
         || case when a.course <> 'general' and app.is_ielts_task(app.question_task(a.content, e.key))
              then jsonb_build_object('band', e.value->'band', 'criteria', e.value->'criteria')
              else jsonb_build_object('percent', e.value->'percent', 'criteria', (
                select jsonb_agg(jsonb_build_object('name', c->'name', 'percent', app.band_percent((c->>'band')::numeric), 'comment', c->'comment'))
                  from jsonb_array_elements(coalesce(e.value->'criteria', '[]')) c)) end)), '{}'::jsonb)
    from public.assignments a, jsonb_each(coalesce(p_items, '{}'::jsonb)) e where a.id = p_assignment;
$$;
do $p$ begin
  perform app.p10_patch('public.my_homework_result(uuid)', $o$(select coalesce(jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
                    'type', e.value->'type', 'band', e.value->'band', 'criteria', e.value->'criteria',
                    'corrections', e.value->'corrections', 'feedback', e.value->'feedback', 'transcript', e.value->'transcript'))), '{}'::jsonb)
                  from jsonb_each(coalesce(v_a.items, '{}'::jsonb)) e))));$o$,
    $n$app.shown_items(v_h.assignment_id, v_a.items))));$n$);
end $p$;

-- The author names the course; the tasks have to belong to it.
create function app.check_course(p_course text, p_exam text, p_questions jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_course is null then return; end if;
  if p_course not in ('general', 'ielts_academic', 'ielts_general') then raise exception 'unknown course'; end if;
  if p_course = 'general' and (p_exam is not null or exists (select 1 from jsonb_array_elements(p_questions) q where app.is_ielts_task(q->>'task'))) then
    raise exception 'An IELTS task belongs to an IELTS course. Change the course or the task type.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_questions) q where q->>'task' = case p_course when 'ielts_academic' then 'writing_general_t1' when 'ielts_general' then 'writing_academic_t1' end) then
    raise exception 'Task 1 is a letter in General Training and a chart, map or process in Academic. Change the course or the task type.';
  end if;
end $$;
do $p$
declare v_old regprocedure; v_def text; v_new text; f regprocedure;
begin
  select p.oid::regprocedure into strict v_old from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_custom_assignment';
  v_def := pg_get_functiondef(v_old);
  v_new := replace(v_def, 'p_exam text DEFAULT NULL::text)', 'p_exam text DEFAULT NULL::text, p_course text DEFAULT NULL::text)');
  if v_new = v_def then raise exception '0098: create_custom_assignment has an unexpected signature'; end if;
  execute format('drop function %s', v_old);
  execute v_new;
  select p.oid::regprocedure into strict f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_custom_assignment';
  perform app.p10_patch(f, $o$  perform app.check_exam(p_exam, p_questions, p_skill);$o$,
    $n$  perform app.check_exam(p_exam, p_questions, p_skill);
  perform app.check_course(p_course, p_exam, p_questions);$n$);
  perform app.p10_patch(f, $o$(center_id, title, skill, level, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_source,$o$,
    $n$(center_id, title, skill, level, course, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_course, p_source,$n$);
  -- General English writing is marked as what it is, never as a guessed Task 2
  perform app.p10_patch(f, $o$'task', case when x->>'type' in ('open', 'speak') then x->'task' end,$o$,
    $n$'task', case when p_course = 'general' and x->>'type' = 'open' then '"writing_practice"'::jsonb
                                                       when x->>'type' in ('open', 'speak') then x->'task' end,$n$);
  execute format('revoke execute on function %s from public, anon', f);
  execute format('grant execute on function %s to authenticated', f);
end $p$;

-- ============================================================ 4. the answer bank
create table public.center_library_access (
  center_id  uuid primary key references public.centers(id) on delete cascade,
  opened_at  timestamptz not null default now(),
  opened_by  uuid
);
alter table public.center_library_access enable row level security;
create policy aal_required on public.center_library_access as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy center_library_access_select on public.center_library_access for select to authenticated
  using ((select app.is_platform_admin()) or app.can_author(center_id));
revoke all on public.center_library_access from public, anon, authenticated;
grant select on public.center_library_access to authenticated;
create trigger center_library_access_audit after insert or update or delete on public.center_library_access for each row execute function app.audit();

-- Centres Jamy already gave a subscription to by hand keep the whole Library.
insert into public.center_library_access (center_id, opened_by)
select s.center_id, s.updated_by from public.center_subscriptions s join public.centers c on c.id = s.center_id where not c.is_demo;

create function public.platform_set_library_access(p_center uuid, p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid('platform admins only'); end if;
  if not exists (select 1 from public.centers where id = p_center) then raise exception 'That centre does not exist.'; end if;
  if p_open then
    insert into public.center_library_access (center_id, opened_by) values (p_center, app.current_uid()) on conflict (center_id) do nothing;
  else
    delete from public.center_library_access where center_id = p_center;
  end if;
end $$;

-- The table itself: Jamy administrators only.
alter policy library_answer_keys_select on public.library_answer_keys using ((select app.is_platform_admin()));

-- One published item's key, for an author of a centre that has the Library.
-- (What a centre has set as homework it reads from its own assignment.)
create function public.library_item_key(p_center uuid, p_item text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select k.answers from public.library_answer_keys k join public.library_items i on i.id = k.item_id and i.status = 'published'
   where k.item_id = p_item and app.aal_ok() and app.can_author(p_center)
     and exists (select 1 from public.center_library_access l where l.center_id = p_center);
$$;

-- A centre that is not opened: 10 different items. Counted under a lock, so
-- that several at once cannot go past it. Platform admins' demos are free.
create function app.library_allowance() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.center_library_access where center_id = new.center_id)
     or exists (select 1 from public.centers where id = new.center_id and is_demo) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('library-items:' || new.center_id::text, 0));
  if (select count(*) from public.assignments where center_id = new.center_id and library_item_id is not null) >= 10 then
    raise exception 'Your centre has set 10 different Library items. Ask Jamy to open the whole Library for it.';
  end if;
  return new;
end $$;
create trigger assignments_library_allowance before insert on public.assignments
  for each row when (new.library_item_id is not null) execute function app.library_allowance();

revoke execute on function app.is_ielts_task(text), app.course_of(jsonb), app.assignment_course(), app.has_band(uuid), app.submission_has_band(uuid),
  app.only_real_bands(), app.shown_items(uuid, jsonb), app.check_course(text, text, jsonb), app.library_allowance(),
  public.platform_set_library_access(uuid, boolean), public.library_item_key(uuid, text) from public, anon, authenticated;
grant execute on function public.platform_set_library_access(uuid, boolean), public.library_item_key(uuid, text) to authenticated;

drop function app.p10_patch(regprocedure, text, text);
