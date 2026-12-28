-- 0102: General English by CEFR level, A1 to C2.
--
-- 1. A new question type, "sentence": the student writes a whole sentence (correction, transformation, translation),
--    marked against every sentence the author accepts. Capitals, punctuation and short forms (don't / do not) do not matter.
-- 2. Mixed-skill homework (assignments.mixed): a text to read AND a recording with its own hidden script in one assignment.
--    Its score is progress in "mixed", not in one skill.
-- 3. Marks for the level instead of IELTS bands: four criteria, 0 to 5, where 3 is "what the level asks for". A mentor gives them
--    (review_submission, p_items) and a level release of the AI may (assessment_engines.scale). Stored with the work's own level.
-- 4. The level release assess-2026-12.3 is known to the database but NOT current: General English is marked as before until
--      update public.assessment_engines set is_current = true where version = 'assess-2026-12.3';
--    is run, after the app that has the release is live. New jobs of General English homework then use it; IELTS jobs never do.
--
-- Way back: supabase/rollback/0102_homework_levels.down.sql.

create function app.p14_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> p_times then raise exception '0102: expected "%" % times in %, found %', p_old, p_times, p_fn, v_n; end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ============================================================ 1. whole sentences
/** A sentence for comparing: norm_answer, and the short forms written out. What 's and 'd stand for is not certain, so they stay. */
create function app.norm_sentence(p text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           app.norm_answer(p),
           '\y(cannot|can''t)(?!\w)', 'can not', 'g'), '\ywon''t(?!\w)', 'will not', 'g'), '\yshan''t(?!\w)', 'shall not', 'g'),
           '(\w)n''t(?!\w)', '\1 not', 'g'), '\yi''m(?!\w)', 'i am', 'g'),
           '\y(you|we|they|who|there|what)''re(?!\w)', '\1 are', 'g'),
           '\y(i|you|we|they|who|should|would|could|might|must)''ve(?!\w)', '\1 have', 'g'),
           '\y(i|you|he|she|it|we|they|who|that|there)''ll(?!\w)', '\1 will', 'g'));
$$;

select app.p14_patch('app.grade_one(jsonb,jsonb,jsonb)', $o$  elsif t = 'open' then$o$, $n$  elsif t = 'sentence' then
    txt := app.norm_sentence(a #>> '{}');
    if txt = '' then return 0; end if;
    return case when exists (
      select 1 from jsonb_array_elements_text(coalesce(k->'accepted', '[]'::jsonb)) acc
       where app.norm_sentence(acc) = txt) then 1 else 0 end;

  elsif t = 'open' then$n$);

select app.p14_patch('app.check_questions(jsonb,jsonb,jsonb)', $o$    elsif v_type = 'speak' then$o$, $n$    elsif v_type = 'sentence' then
      if jsonb_typeof(p_answers->v_id->'accepted') is distinct from 'array' or jsonb_array_length(p_answers->v_id->'accepted') = 0 then
        raise exception 'Question % needs at least one accepted answer.', n;
      end if;
      if jsonb_array_length(p_answers->v_id->'accepted') > 20 then raise exception 'Question % has more than 20 accepted sentences.', n; end if;
      if exists (select 1 from jsonb_array_elements_text(p_answers->v_id->'accepted') acc where app.norm_sentence(acc) = '') then
        raise exception 'Question % has an empty accepted answer.', n;
      end if;
      if exists (select 1 from jsonb_array_elements_text(p_answers->v_id->'accepted') acc where length(acc) > 500) then
        raise exception 'An accepted sentence of question % is longer than 500 characters.', n;
      end if;

    elsif v_type = 'speak' then$n$);

-- ============================================================ 2. mixed skills
alter table public.assignments add column mixed boolean not null default false;

do $$
declare f regprocedure; d text; n text;
begin
  f := 'public.create_custom_assignment(uuid,text,skill,cefr_level,assignment_source,text,jsonb,jsonb,jsonb,text,text,text,text,jsonb)';
  d := pg_get_functiondef(f);
  n := regexp_replace(d, '(p_files jsonb DEFAULT [^,)]*)\)', E'\\1, p_mixed boolean DEFAULT false, p_transcript text DEFAULT NULL::text)');
  if n = d then raise exception '0102: create_custom_assignment has an unexpected signature'; end if;
  execute 'drop function ' || f; execute n;
  f := 'public.update_custom_assignment(uuid,text,skill,cefr_level,text,jsonb,jsonb,jsonb,text,text,text,int,jsonb)';
  d := pg_get_functiondef(f);
  n := regexp_replace(d, '(p_files jsonb DEFAULT [^,)]*)\)', E'\\1, p_mixed boolean DEFAULT false, p_transcript text DEFAULT NULL::text)');
  if n = d then raise exception '0102: update_custom_assignment has an unexpected signature'; end if;
  execute 'drop function ' || f; execute n;
end $$;

select app.p14_patch(p.oid::regprocedure, x.o, x.n) from pg_proc p, (values
  ($o$  if p_audio_url is not null and p_audio_url !~ '^https://'$o$, $n$  if p_mixed and p_exam is not null then raise exception 'A timed test cannot be mixed homework.'; end if;
  if not p_mixed and p_transcript is not null then raise exception 'Only mixed homework has a separate script.'; end if;
  if length(coalesce(p_transcript, '')) > 30000 then raise exception 'The script is too long (30,000 characters at most).'; end if;
  if btrim(coalesce(p_transcript, '')) <> '' and p_audio_path is null and p_audio_url is null then
    raise exception 'The script has no recording. Record it, upload your own, or delete the script.';
  end if;
  if p_audio_url is not null and p_audio_url !~ '^https://'$n$),
  ('case when p_audio_path is null then v_passage end', 'case when p_audio_path is null or p_mixed then v_passage end'),
  ('case when p_audio_path is not null then v_passage end', $n$case when p_mixed then nullif(btrim(coalesce(p_transcript, '')), '') when p_audio_path is not null then v_passage end$n$),
  ('(center_id, title, skill, level, course, source, content, status', '(center_id, title, skill, level, course, mixed, source, content, status'),
  ('p_skill, p_level, p_course, p_source,', 'p_skill, p_level, p_course, p_mixed, p_source,')) x(o, n)
 where p.pronamespace = 'public'::regnamespace and p.proname = 'create_custom_assignment';
select app.p14_patch(p.oid::regprocedure, x.o, x.n) from pg_proc p, (values
  ($o$a.content->>'exam', p_course, p_files)$o$, $n$a.content->>'exam', p_course, p_files, p_mixed, p_transcript)$n$),
  ('course = n.course, content = n.content', 'course = n.course, mixed = n.mixed, content = n.content')) x(o, n)
 where p.pronamespace = 'public'::regnamespace and p.proname = 'update_custom_assignment';
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('create_custom_assignment', 'update_custom_assignment') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
select app.p14_patch('public.tg_child_homework(bigint,uuid)', $o$'skill', a.skill,$o$, $n$'skill', case when a.mixed then 'mixed' else a.skill::text end,$n$);

-- ============================================================ 3. marks for the level
/** What written ("open") and spoken ("speak") work that is no IELTS task is marked by (src/lib/assessment/levels.ts). */
create function app.level_criteria(p_type text) returns text[] language sql immutable set search_path = '' as $$
  select case p_type when 'open' then array['Task completion', 'Organisation', 'Vocabulary', 'Grammar and spelling']
                     when 'speak' then array['Task completion', 'Fluency', 'Vocabulary and grammar', 'Pronunciation'] end;
$$;

/** Checks marks for the level and works out the percentage; null when they are not complete. Used for a mentor's marks and the AI's. */
create function app.level_item(p_type text, p_level text, it jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare c jsonb; n text; v_mark numeric; v_sum numeric := 0; v_crit jsonb := '[]'; v_corr jsonb := '[]'; x jsonb; v_names text[] := app.level_criteria(p_type);
begin
  if v_names is null or jsonb_typeof(it) is distinct from 'object' or jsonb_typeof(it->'criteria') is distinct from 'array' or jsonb_array_length(it->'criteria') <> 4 then return null; end if;
  foreach n in array v_names loop
    c := null;
    select e into c from jsonb_array_elements(it->'criteria') e where e->>'name' = n limit 1;
    if c is null or jsonb_typeof(c->'mark') is distinct from 'number' then return null; end if;
    v_mark := (c->>'mark')::numeric;
    if v_mark < 0 or v_mark > 5 or v_mark * 2 <> floor(v_mark * 2) then return null; end if;
    v_sum := v_sum + v_mark;
    v_crit := v_crit || jsonb_strip_nulls(jsonb_build_object('name', n, 'mark', trim_scale(v_mark), 'percent', trim_scale(v_mark * 20), 'comment', left(nullif(btrim(c->>'comment'), ''), 500)));
  end loop;
  if jsonb_typeof(coalesce(it->'corrections', '[]')) <> 'array' then return null; end if;
  for x in select * from jsonb_array_elements(coalesce(it->'corrections', '[]')) limit 6 loop
    continue when jsonb_typeof(x) <> 'object' or coalesce(x->>'original', '') = '';
    v_corr := v_corr || jsonb_build_object('original', left(x->>'original', 300), 'better', left(coalesce(x->>'better', ''), 300), 'why', left(coalesce(x->>'why', ''), 200));
  end loop;
  return jsonb_strip_nulls(jsonb_build_object('type', p_type, 'scale', 'level', 'level', p_level, 'percent', trim_scale(round(v_sum * 5, 2)), 'criteria', v_crit,
    'corrections', case when jsonb_array_length(v_corr) > 0 then v_corr end, 'feedback', left(nullif(btrim(it->>'feedback'), ''), 2000),
    'words', case when it->>'words' ~ '^\d{1,6}$' then (it->>'words')::int end, 'transcript', case when p_type = 'speak' then left(it->>'transcript', 6000) end));
end $$;

-- a mentor's marks: bands for an IELTS task, marks for the level for everything else
create or replace function app.hand_items(p_assignment uuid, p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.assignments; r record; c jsonb; v_type text; v_task text; v_names text[]; v_out jsonb := '{}'; v_crit jsonb; v_sum numeric; n text; v_band numeric; v_item jsonb;
begin
  if p_items is null or p_items = '{}'::jsonb then return null; end if;
  if jsonb_typeof(p_items) <> 'object' or length(p_items::text) > 60000 then raise exception 'The marks by criterion could not be read. Reload the page.'; end if;
  select * into a from public.assignments where id = p_assignment;
  for r in select key, value from jsonb_each(p_items) loop
    v_type := null; v_task := null;
    if r.key = ':speaking' then
      v_type := (select 'speak' from jsonb_array_elements(a.content->'questions') q where q->>'type' = 'speak' limit 1);
      v_task := (select x from unnest(app.exam_parts(a.content)) x where x like 'speaking%' limit 1);
    else
      select 'open', app.question_task(a.content, r.key) into v_type, v_task from jsonb_array_elements(a.content->'questions') q where q->>'id' = r.key and q->>'type' = 'open';
    end if;
    if v_type is null then raise exception 'The marks by criterion could not be read. Reload the page.'; end if;
    if a.course = 'general' or not app.is_ielts_task(v_task) then
      if jsonb_path_exists(r.value, '$.criteria[*].band') then raise exception 'This is not an IELTS task, so it has no band. Give a score only.'; end if;
      v_item := app.level_item(v_type, a.level::text, r.value - 'corrections' - 'words' - 'transcript');
      if v_item is null then raise exception 'Give a mark from 0 to 5 for every criterion.'; end if;
      v_out := v_out || jsonb_build_object(r.key, v_item);
      continue;
    end if;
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

-- what a student sees: marks for the level as they were given; an older General English result keeps its percentages
select app.p14_patch('app.shown_items(uuid,jsonb)', $o$         || case when a.course <> 'general'$o$, $n$         || case when e.value->>'scale' = 'level'
              then jsonb_build_object('scale', 'level', 'level', e.value->'level', 'percent', e.value->'percent', 'criteria', e.value->'criteria')
              when a.course <> 'general'$n$);

-- ============================================================ 4. the AI, by the level
alter table public.assessment_engines add column scale text not null default 'band' check (scale in ('band', 'level'));
drop index public.assessment_engines_current_idx;
create unique index assessment_engines_current_idx on public.assessment_engines (scale) where is_current;
insert into public.assessment_engines (version, rubric_set, scoring_policy, is_current, scale) values ('assess-2026-12.3', '2.0.0', 'jamy-level-1.0.0', false, 'level');

select app.p14_patch('app.assessment_job_pin()', 'new.engine_version := (select version from public.assessment_engines where is_current);',
  $n$-- General English goes to the level release once there is a current one; IELTS never does
    new.engine_version := (select e.version from public.assessment_engines e where e.is_current and (e.scale = 'band' or exists (
        select 1 from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
         where s.id = new.submission_id and a.course = 'general')) order by e.scale = 'level' desc limit 1);$n$);
-- a release returns the kind of marks it is for, never the other kind
select app.p14_patch('public.assessment_item_save(uuid,uuid,text,jsonb,text[],jsonb)', 'v_clean := app.clean_assessment_item(q.type, p_item);',
  $n$if (select e.scale from public.assessment_engines e where e.version = j.engine_version) = 'level' then
      if coalesce(p_item->>'feedback', '') <> '' then
        v_clean := app.level_item(q.type, (select a.level::text from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id where s.id = j.submission_id), p_item);
      end if;
    else
      v_clean := app.clean_assessment_item(q.type, p_item);
    end if;$n$);

drop function app.p14_patch(regprocedure, text, text, int);
revoke all on function app.norm_sentence(text), app.level_criteria(text), app.level_item(text, text, jsonb) from public, anon;
