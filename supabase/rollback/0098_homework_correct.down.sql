-- Rollback of 0098_homework_correct. Restores the schema exactly as it was
-- before (checked by supabase/tests/49g_homework_correct.sh). Put the older
-- app back first: the newer one asks for assignments.course.
--
-- DATA LOSS: the course of each assignment and the list of centres the
-- Library is opened for (that stays in the audit log). No homework, answer,
-- score or release is touched. Bands dropped while 0098 was in force stay
-- dropped. The Library's answers are readable by any centre's staff again.
create function app.p10_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0098 rollback: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

drop trigger assignments_library_allowance on public.assignments;
drop function app.library_allowance();
drop function public.library_item_key(uuid, text);
drop function public.platform_set_library_access(uuid, boolean);
drop table public.center_library_access;
alter policy library_answer_keys_select on public.library_answer_keys using ((( SELECT app.is_platform_admin() AS is_platform_admin) OR (( SELECT app.is_any_staff() AS is_any_staff) AND (EXISTS ( SELECT 1
   FROM library_items i
  WHERE ((i.id = library_answer_keys.item_id) AND (i.status = 'published'::text)))))));

do $p$
declare v_def text; v_new text; f regprocedure;
begin
  select p.oid::regprocedure into strict f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_custom_assignment';
  perform app.p10_patch(f, $n$  perform app.check_exam(p_exam, p_questions, p_skill);
  perform app.check_course(p_course, p_exam, p_questions);$n$,
    $o$  perform app.check_exam(p_exam, p_questions, p_skill);$o$);
  perform app.p10_patch(f, $n$(center_id, title, skill, level, course, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_course, p_source,$n$,
    $o$(center_id, title, skill, level, source, content, status, created_by, approved_by, approved_at)
  values (p_center, btrim(p_title), p_skill, p_level, p_source,$o$);
  perform app.p10_patch(f, $n$'task', case when p_course = 'general' and x->>'type' = 'open' then '"writing_practice"'::jsonb
                                                       when x->>'type' in ('open', 'speak') then x->'task' end,$n$,
    $o$'task', case when x->>'type' in ('open', 'speak') then x->'task' end,$o$);
  v_def := pg_get_functiondef(f);
  v_new := replace(v_def, ', p_course text DEFAULT NULL::text)', ')');
  if v_new = v_def then raise exception '0098 rollback: create_custom_assignment has an unexpected signature'; end if;
  execute format('drop function %s', f);
  execute v_new;
  select p.oid::regprocedure into strict f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'create_custom_assignment';
  execute format('revoke execute on function %s from public, anon', f);
  execute format('grant execute on function %s to authenticated', f);
end $p$;
do $p$ declare f text; begin
  perform app.p10_patch('public.my_homework_result(uuid)', $n$app.shown_items(v_h.assignment_id, v_a.items))));$n$, $o$(select coalesce(jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
                    'type', e.value->'type', 'band', e.value->'band', 'criteria', e.value->'criteria',
                    'corrections', e.value->'corrections', 'feedback', e.value->'feedback', 'transcript', e.value->'transcript'))), '{}'::jsonb)
                  from jsonb_each(coalesce(v_a.items, '{}'::jsonb)) e))));$o$);
  foreach f in array array['public.review_submission(uuid, numeric, text, numeric)', 'public.release_assessment(uuid, uuid, numeric, text, uuid, numeric)'] loop
    perform app.p10_patch(f::regprocedure, $n$    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  if p_band is not null and not app.submission_has_band(p_submission) then
    raise exception 'This is not an IELTS task, so it has no band. Give a score only.';
  end if;$n$, $o$    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;$o$);
  end loop;
  perform app.p10_patch('app.check_questions(jsonb, jsonb, jsonb)', $n$      if v_pool < 2 or v_pool > 14 then raise exception 'The group for question % needs 2 to 14 options.', n; end if;
      if exists (select 1 from jsonb_array_elements(p_groups) g, jsonb_array_elements_text(g->'options') o
                  where g->>'id' = v_grp and btrim(o) = '') then
        raise exception 'The group for question % has an empty option.', n;
      end if;$n$, $o$      if v_pool < 2 or v_pool > 14 then raise exception 'The group for question % needs 2 to 14 options.', n; end if;$o$);
end $p$;
drop function app.check_course(text, text, jsonb);
drop function app.shown_items(uuid, jsonb);
drop trigger assessment_releases_band on public.assessment_releases;
drop trigger submission_assessments_band on public.submission_assessments;
drop function app.only_real_bands();
drop function app.submission_has_band(uuid);
drop function app.has_band(uuid);
drop trigger assignments_course on public.assignments;
drop function app.assignment_course();
drop function app.course_of(jsonb);
drop function app.is_ielts_task(text);
alter table public.assignments drop column course;
CREATE OR REPLACE FUNCTION app.norm_answer(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select btrim(regexp_replace(
           regexp_replace(
             regexp_replace(
               regexp_replace(
                 regexp_replace(lower(coalesce(p, '')), '([0-9]),([0-9])', '\1\2', 'g'),
                 '[^a-z0-9/''’\-\s.]', ' ', 'g'),
               '\.(?![0-9])', ' ', 'g'),
             '(^|[^0-9])\.', '\1 ', 'g'),
           '\s+', ' ', 'g'));
$function$
;
drop function app.p10_patch(regprocedure, text, text);
