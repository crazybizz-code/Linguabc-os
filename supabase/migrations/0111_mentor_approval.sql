-- 0111: a mentor's approval keeps the AI's result exactly; a mentor's change is always an override; everybody sees one result.
--
-- 1. correct_assessment: a mentor's marks by criterion beside ONE AI result, the one on the mentor's screen. A criterion the
--    mentor left alone stays exactly as the AI gave it (for speaking: the mean of its answers, not rounded), the others are the
--    mentor's. Every criterion has to be there. The band and the score are worked out here, not taken from the browser.
-- 2. `approved` means nothing changed: not the band, not the score, not one criterion. Anything else is `override`.
-- 3. A band or score of the mentor's own, given without criteria, is stored and shown without the AI's criteria and estimate:
--    they belong to another result. The AI's version keeps them.
-- 4. Speaking counts the same as a timed test and as homework: every answer's criteria go into one sum, and nothing is rounded
--    before it. All three parts: a band. A part: criteria and feedback, no band. The percentage follows the same sum.
-- 5. The percentage is divided once, at the end, so an exact half never falls the wrong way.
--
-- Results that exist are not touched. New ones say how they were counted (submission_assessments.scoring_policy; null is
-- jamy-result-1.0.0, before this file). Marks of single answers, writing bands and the CEFR marks are counted as before.
-- Needs 0101-0103 and nothing later: it applies after 0105 and after 0110 alike.
-- Order: this file first, then the app. Way back: the older app first, then supabase/rollback/0111_mentor_approval.down.sql.

create function app.p23_patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then raise exception '0111: expected "%" once in %', p_old, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;

alter table public.submission_assessments add column if not exists scoring_policy text check (length(scoring_policy) <= 40);

-- ============================================================ 1. counting
/** How results are counted from this migration on. */
create function app.result_policy() returns text language sql immutable set search_path = '' as $$ select 'jamy-result-1.1.0' $$;

/** Is the speaking of this homework IELTS speaking (and not General English)? */
create function app.ielts_speaking(p_assignment uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select a.course <> 'general' and coalesce((select bool_or(app.is_ielts_task(app.question_task(a.content, q->>'id')))
           from jsonb_array_elements(coalesce(a.content->'questions', '[]')) q where q->>'type' = 'speak'), false)
    from public.assignments a where a.id = p_assignment;
$$;

/**
 * What the AI's marks are worth in the score, for each answer. IELTS speaking: one percentage for all of it, from one sum over every
 * answer's criteria and each question's own marks, rounded once. Anything else as the item says.
 */
create function app.item_percents(p_assignment uuid, p_items jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  with i as (select e.key, e.value as it, coalesce(app.subjective_marks(q), 0) as m, e.value->>'type' = 'speak' and e.value ? 'band' and app.ielts_speaking(p_assignment) as spoken
               from public.assignments a cross join lateral jsonb_each(coalesce(p_items, '{}')) e left join lateral jsonb_array_elements(a.content->'questions') q on q->>'id' = e.key where a.id = p_assignment)
  select coalesce(jsonb_object_agg(i.key, case when i.spoken then to_jsonb(s.p) else i.it->'percent' end), '{}')
    from i cross join (select round(sum((c->>'band')::numeric * m) * 100 / nullif(9 * sum(m), 0), 2) as p from i cross join lateral jsonb_array_elements(it->'criteria') c where spoken) s;
$$;

-- one division, at the end
select app.p23_patch('app.assessment_score(uuid,jsonb,jsonb)', 'v_final := v_w * (100.0 * oe / ot) / 100.0 + (100 - v_w) * (100.0 * se / stt) / 100.0;',
  'v_final := (v_w * oe::numeric * stt + (100 - v_w) * se * ot) / (ot::numeric * stt);');

select app.p23_patch('app.exam_estimate(text,jsonb,jsonb)', $o$'jamy-' || p_exam || '-test-1.0.0'$o$,
  $n$'jamy-' || p_exam || case p_exam when 'speaking' then '-test-1.1.0' else '-test-1.0.0' end$n$);

/** The estimate for the whole of the work: a test as before, and now also homework that is IELTS speaking and nothing else, in the same way. */
create function app.result_estimate(p_assignment uuid, p_items jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when a.content->>'exam' is not null then app.exam_estimate(a.content->>'exam', a.content->'questions', p_items)
              when s.qs is not null then app.exam_estimate('speaking', s.qs, p_items) end
    from public.assignments a cross join lateral (
      select case when bool_and(q->>'type' = 'speak' and app.is_ielts_task(app.question_task(a.content, q->>'id')))
                  then jsonb_agg(q || jsonb_build_object('task', app.question_task(a.content, q->>'id')) order by o) end as qs
        from jsonb_array_elements(coalesce(a.content->'questions', '[]')) with ordinality t(q, o) where q->>'type' in ('open', 'speak')) s
   where a.id = p_assignment and (a.content->>'exam' is not null or a.course <> 'general');
$$;

select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', 'app.assessment_score(v_assignment, s.answers, v_percent)', 'app.assessment_score(v_assignment, s.answers, app.item_percents(v_assignment, v_items))');
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)',
  $o$select app.exam_estimate(a.content->>'exam', a.content->'questions', v_items) into v_exam from public.assignments a where a.id = v_assignment;$o$,
  $n$v_exam := app.result_estimate(v_assignment, v_items);$n$);
-- a timed test with an answer missing has no result; homework keeps its score (what is missing counts 0) and has no band
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)',
  $o$    if not (v_exam->>'complete')::boolean then v_final := null; v_flags := v_flags || 'incomplete'::text; end if;
    if v_exam->>'exam' = 'speaking' then v_feedback := null; end if;$o$,
  $n$    if not (v_exam->>'complete')::boolean then
      if exists (select 1 from public.assignments w where w.id = v_assignment and w.content->>'exam' is not null) then v_final := null; v_flags := v_flags || 'incomplete'::text;
      elsif app.has_band(v_assignment) then v_flags := v_flags || 'incomplete'::text; end if;
    end if;
    if v_exam->>'exam' = 'speaking' and exists (select 1 from public.assignments w where w.id = v_assignment and w.content->>'exam' is not null) then v_feedback := null; end if;$n$);
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', 'model, prompt_version, ai_request_ids, exam)', 'model, prompt_version, ai_request_ids, exam, scoring_policy)');
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', $o$j.engine_version), v_req, v_exam)$o$, $n$j.engine_version), v_req, v_exam, app.result_policy())$n$);

-- ============================================================ 2. a mentor's marks
/**
 * A mentor's marks by criterion, checked and counted. p_ai: the items of the AI result they correct, or null.
 * A criterion is {"name", "band" | "mark"} or {"name", "ai": true}: left as the AI gave it. Every part of the work needs all four.
 * Returns the items to store, whether the mentor changed anything, the band and the score.
 *
 * Sums stay whole: for speaking, `s` is the sum of the AI's marks of a criterion over `n` answers (for the band, where every
 * answer counts the same) and `w` the same times each question's own marks (for the score, as the author set them).
 */
create function app.mentor_marks(p_assignment uuid, p_answers jsonb, p_ai jsonb, p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.assignments; r record; e jsonb; c jsonb; n text; v_level boolean; v_unit text; v_max int; v_names text[]; v_missing text;
        v_ids text[]; v_from boolean; v_n int; v_m numeric; v_s numeric; v_w numeric; v_v numeric; v_kept boolean; v_changed boolean := false;
        v_sum numeric; v_wsum numeric; v_crit jsonb; v_band numeric; v_pct numeric; v_item jsonb; v_out jsonb := '{}'; v_percent jsonb := '{}'; v_whole boolean;
begin
  if jsonb_typeof(p_items) is distinct from 'object' or length(p_items::text) > 60000 then raise exception 'The marks by criterion could not be read. Reload the page.'; end if;
  select * into a from public.assignments where id = p_assignment;
  v_whole := app.speaking_is_whole(a.content);
  if exists (select 1 from jsonb_object_keys(p_items) k where not (k = ':speaking' and exists (select 1 from jsonb_array_elements(a.content->'questions') q where q->>'type' = 'speak'))
       and not exists (select 1 from jsonb_array_elements(a.content->'questions') q where q->>'id' = k and q->>'type' = 'open')) then
    raise exception 'The marks by criterion could not be read. Reload the page.';
  end if;
  for r in   -- each written answer, and all the speaking once
    select case q->>'type' when 'speak' then ':speaking' else q->>'id' end as key, q->>'type' as type, min(o) as o, array_agg(q->>'id' order by o) as ids, sum(app.subjective_marks(q))::numeric as marks,
           (array_agg(app.question_task(a.content, q->>'id') order by not app.is_ielts_task(app.question_task(a.content, q->>'id')), o))[1] as task
      from jsonb_array_elements(coalesce(a.content->'questions', '[]')) with ordinality t(q, o) where q->>'type' in ('open', 'speak') group by 1, 2 order by 3
  loop
    e := p_items->r.key; v_ids := r.ids;
    v_level := a.course = 'general' or not app.is_ielts_task(r.task);
    if v_level and jsonb_path_exists(coalesce(e, '{}'), '$.criteria[*].band') then raise exception 'This is not an IELTS task, so it has no band. Give a score only.'; end if;
    v_unit := case when v_level then 'mark' else 'band' end; v_max := case when v_level then 5 else 9 end;
    v_names := case when v_level then app.level_criteria(r.type) else app.task_criteria(r.task) end;
    v_missing := case when v_level then 'Give a mark from 0 to 5 for every criterion.' else 'Give a band for every criterion.' end;
    -- the AI's marks count only when it marked every answer of this part, in the same unit
    v_from := p_ai is not null and (select bool_and(coalesce(jsonb_typeof(p_ai->i->'criteria') = 'array' and (select count(distinct x->>'name') = 4 and bool_and(jsonb_typeof(x->v_unit) = 'number' and x->>'name' = any(v_names))
                from jsonb_array_elements(p_ai->i->'criteria') x), false)) from unnest(v_ids) i);
    v_n := case when v_from then cardinality(v_ids) else 1 end;
    v_m := r.marks; v_crit := '[]'; v_sum := 0; v_wsum := 0;
    foreach n in array v_names loop
      select x into c from jsonb_array_elements(case when jsonb_typeof(e->'criteria') = 'array' then e->'criteria' else '[]' end) x where x->>'name' = n limit 1;
      if not found then raise exception '%', v_missing; end if;
      if v_from then
        select sum((x->>v_unit)::numeric), sum((x->>v_unit)::numeric * app.subjective_marks(q)) into v_s, v_w
          from jsonb_array_elements(a.content->'questions') q cross join lateral jsonb_array_elements(p_ai->(q->>'id')->'criteria') x where q->>'id' = any(v_ids) and x->>'name' = n;
      end if;
      if c->'ai' = 'true' then
        if not v_from then raise exception '%', v_missing; end if;
        v_kept := true;
      else
        if jsonb_typeof(c->v_unit) is distinct from 'number' then raise exception '%', v_missing; end if;
        v_v := (c->>v_unit)::numeric;
        if v_v < 0 or v_v > v_max or v_v * 2 <> floor(v_v * 2) then raise exception '%', case when v_level then v_missing else 'A band is 0 to 9 in steps of 0.5.' end; end if;
        v_kept := v_from and v_v * v_n = v_s;   -- the AI's own number, chosen again
      end if;
      if v_kept then v_sum := v_sum + v_s; v_wsum := v_wsum + v_w; v_v := round(v_s / v_n, 2);
      else v_sum := v_sum + v_v * v_n; v_wsum := v_wsum + v_v * v_m; v_changed := true; end if;
      v_v := case when v_kept and v_v * 2 <> floor(v_v * 2) then v_v else (c->>v_unit)::numeric end;
      if v_v is null then v_v := trim_scale(v_s / v_n); end if;
      v_crit := v_crit || jsonb_strip_nulls(jsonb_build_object('name', n, v_unit, v_v, 'percent', case when v_level then trim_scale(round(v_v * 20, 2)) end,
                  'from', case when v_kept then 'ai' end, 'comment', left(nullif(btrim(c->>'comment'), ''), 500)));
    end loop;
    v_band := case when not v_level then round(floor(v_sum * 2 / (4 * v_n)) / 2, 1) end;
    v_pct := case when r.type = 'speak' or v_level then round(v_wsum * 100 / (v_max * 4 * v_m), 2) else app.band_percent(v_band) end;
    v_item := jsonb_build_object('type', r.type, 'criteria', v_crit, 'feedback', left(nullif(btrim(e->>'feedback'), ''), 2000))
      || case when v_level then jsonb_build_object('scale', 'level', 'level', a.level::text, 'percent', trim_scale(v_pct))
              when r.type = 'open' or v_whole then jsonb_build_object('band', v_band) else '{}' end;
    v_out := v_out || jsonb_build_object(r.key, jsonb_strip_nulls(v_item));
    v_percent := v_percent || (select jsonb_object_agg(i, v_pct) from unnest(v_ids) i);
  end loop;
  if v_out = '{}'::jsonb then raise exception 'The marks by criterion could not be read. Reload the page.'; end if;
  return jsonb_build_object('items', v_out, 'changed', v_changed,
    'band', case when app.has_band(p_assignment) then app.items_band(p_assignment, v_out, true) end,
    'score', (app.assessment_score(p_assignment, p_answers, v_percent)->>'final')::numeric);
end $$;

/** What the AI wrote without what it counted: for a result whose band or score is the mentor's own. */
create function app.item_words(p_items jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value - 'band' - 'percent' - 'criteria' - 'scale' - 'level'), '{}') from jsonb_each(coalesce(p_items, '{}')) e;
$$;

select app.p23_patch('app.hand_estimate(uuid,jsonb)', 'jamy-speaking-by-hand-1.0.0', 'jamy-speaking-by-hand-1.1.0');

/**
 * Releases a mentor's marks by criterion beside the AI result they correct (p_assessment: the one on the mentor's screen).
 * p_expected_release: the release the mentor saw. p_score: null, or a score of the mentor's own. p_band: null, or what the screen showed: beside changed criteria it has to agree.
 */
create function public.correct_assessment(p_submission uuid, p_assessment uuid, p_items jsonb, p_score numeric default null, p_feedback text default null, p_expected_release uuid default null, p_band numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.submissions; a public.submission_assessments; v_cur public.assessment_releases; v_was public.submission_assessments; v_assignment uuid; m jsonb; v_items jsonb; v_exam jsonb;
        v_band numeric; v_score numeric; v_feedback text; v_same boolean; v_changed boolean; v_new uuid; v_version int; v_me uuid;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_mark_submission(p_submission) then perform app.forbid(); end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'nothing to review yet'; end if;
  select * into a from public.submission_assessments where id = p_assessment and submission_id = p_submission and source = 'ai';
  if a.id is null then perform app.forbid(); end if;
  if a.created_at <= s.returned_at then raise exception 'This result was changed by someone else. Reload and try again.'; end if;
  if p_score is not null and (p_score < 0 or p_score > 100) then raise exception 'Enter a score from 0 to 100.'; end if;
  if length(p_feedback) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;
  m := app.mentor_marks(v_assignment, s.answers, a.items, p_items);
  v_changed := (m->>'changed')::boolean; v_items := m->'items';
  -- nothing changed: the AI's own band and score, to the last digit
  v_band := case when v_changed then (m->>'band')::numeric else a.band end;
  v_score := case when v_changed or a.final_score is null then (m->>'score')::numeric else a.final_score end;
  if p_band is not null and p_band is distinct from v_band then
    if v_changed then raise exception 'The band does not fit the criteria. Change the criteria, or undo them and give a band of your own.'; end if;
    if p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2) then raise exception 'A band is 0 to 9 in steps of 0.5.'; end if;
    if not app.has_band(v_assignment) then raise exception 'This is not an IELTS task, so it has no band. Give a score only.'; end if;
    v_band := p_band;   -- no criterion changed: a band of the mentor's own, as in release_assessment
  end if;
  if p_score is not null and abs(round(p_score, 2) - coalesce(v_score, -1)) > 0.01 then v_score := round(p_score, 2); end if;   -- 0.01: an older app rounds differently
  if v_score is null then raise exception 'Enter a score from 0 to 100.'; end if;
  -- nothing here is the mentor's own by criterion: an approval, or a band or score of their own
  if not v_changed and not jsonb_path_exists(v_items, '$.*.feedback') then return public.release_assessment(p_submission, a.id, v_score, p_feedback, p_expected_release, v_band); end if;
  v_feedback := app.plain_note(p_feedback);
  v_same := not v_changed and v_score is not distinct from a.final_score and v_band is not distinct from a.band;
  if v_changed then
    -- the AI's corrections of a written answer stay with the mentor's marks: the mentor saw them and releases the whole
    v_items := (select jsonb_object_agg(i.key, i.value || case when i.value->>'type' = 'open' and jsonb_typeof(a.items->i.key->'corrections') = 'array' then jsonb_build_object('corrections', a.items->i.key->'corrections') else '{}' end) from jsonb_each(v_items) i);
    v_exam := app.hand_estimate(v_assignment, v_items);
  else   -- only words are the mentor's: the AI's items with the mentor's notes
    v_items := (case when v_same then a.items else app.item_words(a.items) end)
      || coalesce((select jsonb_object_agg(i.key, coalesce(case when v_same then a.items->i.key else app.item_words(a.items)->i.key end, jsonb_build_object('type', 'speak')) || jsonb_build_object('feedback', i.value->'feedback'))
           from jsonb_each(v_items) i where i.value ? 'feedback'), '{}');
    v_exam := case when v_same then a.exam end;
  end if;
  v_cur := app.current_release(p_submission);
  if v_cur.created_at <= s.returned_at then v_cur := null; end if;
  if v_cur.id is not null then   -- the same thing again (a double click): nothing to do
    select * into v_was from public.submission_assessments where id = v_cur.assessment_id;
    if v_was.based_on = a.id and v_was.by_criteria = v_changed and v_was.items = v_items and v_cur.score = v_score and v_cur.band is not distinct from v_band and app.plain_note(v_cur.feedback) is not distinct from v_feedback then return v_cur.id; end if;
  end if;
  if v_cur.id is distinct from p_expected_release then raise exception 'This result was changed by someone else. Reload and try again.'; end if;
  v_me := app.my_staff_membership(s.center_id);
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = s.id;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, items, feedback, band,
         objective_earned, objective_total, subjective_total, objective_weight, final_score, created_by, exam, by_criteria, scoring_policy)
  values (s.center_id, s.id, v_version, 'mentor', a.id, a.answers_hash, v_items, v_feedback, v_band,
          a.objective_earned, a.objective_total, a.subjective_total, a.objective_weight, v_score, v_me, v_exam, v_changed, case when v_same then a.scoring_policy else app.result_policy() end)
  returning id into v_new;
  return app.release_internal(s.id, v_new, (case when v_same then 'approved' else 'override' end)::public.assessment_release_kind, v_score, v_band, v_feedback, v_me);
end $$;
revoke all on function public.correct_assessment(uuid, uuid, jsonb, numeric, text, uuid, numeric) from public, anon;
grant execute on function public.correct_assessment(uuid, uuid, jsonb, numeric, text, uuid, numeric) to authenticated;

-- the app before this file sends marks beside an AI result here: the same rules
select app.p23_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', '  v_items := app.hand_items(v_h.assignment_id, p_items);
  if v_band is null and v_items is not null and app.submission_has_band(p_submission) then v_band := app.items_band(v_h.assignment_id, v_items, true); end if;',
  $n$  if p_items is not null and p_items <> '{}'::jsonb then
    select * into a from public.submission_assessments where submission_id = p_submission and source = 'ai' and created_at > coalesce(v_s.returned_at, '-infinity') order by version desc limit 1;
    if a.id is not null then
      perform public.correct_assessment(p_submission, a.id, p_items, p_score, p_feedback, (select c.id from app.current_release(p_submission) c where v_s.returned_at is null or c.created_at > v_s.returned_at), p_band);
      return;
    end if;
    -- by hand, without an AI result: every part of the work, and a band that fits
    v_items := app.mentor_marks(v_h.assignment_id, v_s.answers, null, p_items);
    if v_band is null then v_band := (v_items->>'band')::numeric;
    elsif v_band is distinct from (v_items->>'band')::numeric then raise exception 'The band does not fit the criteria. Change the criteria, or undo them and give a band of your own.'; end if;
    if abs(round(p_score, 2) - (v_items->>'score')::numeric) <= 0.01 then p_score := (v_items->>'score')::numeric; end if;
    v_items := v_items->'items';
  end if;$n$);
select app.p23_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', 'created_by, items, exam, by_criteria)', 'created_by, items, exam, by_criteria, scoring_policy)');
select app.p23_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', 'app.hand_estimate(v_h.assignment_id, v_items), v_items is not null)', 'app.hand_estimate(v_h.assignment_id, v_items), v_items is not null, app.result_policy())');
select app.p23_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', $o$when round(p_score, 2) = a.final_score then 'approved'$o$,
  $n$when round(p_score, 2) = a.final_score and v_band is not distinct from a.band and v_items is null then 'approved'$n$);

-- a band or score of the mentor's own: without the AI's criteria and estimate
select app.p23_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', 'objective_weight, final_score, created_by, exam)', 'objective_weight, final_score, created_by, exam, by_criteria, scoring_policy)');
select app.p23_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', $o$'mentor', a.id, a.answers_hash, a.items, v_feedback, v_band,
          a.objective_earned, a.objective_total, a.subjective_earned, a.subjective_total, a.objective_weight, v_score, v_me, a.exam)$o$,
  $n$'mentor', a.id, a.answers_hash, case when v_same then a.items else app.item_words(a.items) end, v_feedback, v_band,
          a.objective_earned, a.objective_total, case when v_same then a.subjective_earned end, a.subjective_total, a.objective_weight, v_score, v_me, case when v_same then a.exam end,
          v_same and a.by_criteria, case when v_same then a.scoring_policy else app.result_policy() end)$n$);
select app.p23_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', 'v_new uuid; v_version int; v_band numeric;', 'v_new uuid; v_version int; v_band numeric; v_same boolean;');
select app.p23_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', '  v_me := app.my_staff_membership(s.center_id);', '  v_me := app.my_staff_membership(s.center_id);
  v_same := v_score is not distinct from a.final_score and v_band is not distinct from a.band;');

-- ============================================================ 3. one result for everybody
/** The estimate as it is shown with a release: only when it is this result's own; a part of Speaking has criteria and no band. */
create function app.shown_exam(r public.assessment_releases, a public.submission_assessments) returns jsonb language sql stable set search_path = '' as $$
  select case when a.exam is null or (r.kind = 'override' and a.based_on is not null and not a.by_criteria) or (a.exam->>'band')::numeric is distinct from r.band and not coalesce((a.exam->>'partial')::boolean and a.exam->>'exam' = 'speaking', false) then null
              when (a.exam->>'partial')::boolean and a.exam->>'exam' = 'speaking' then (a.exam - 'band') || jsonb_build_object('parts', coalesce((select jsonb_agg(p - 'band') from jsonb_array_elements(case when jsonb_typeof(a.exam->'parts') = 'array' then a.exam->'parts' else '[]' end) p), '[]'))
              else a.exam end;
$$;
/** The items that go with a release: not the AI's numbers beside a band or score of the mentor's own (older results still carry them). */
create function app.released_items(r public.assessment_releases, a public.submission_assessments) returns jsonb language sql stable set search_path = '' as $$
  select case when r.kind = 'override' and a.based_on is not null and not a.by_criteria then app.item_words(a.items) else a.items end;
$$;
select app.p23_patch('public.my_homework_result(uuid)', $o$'exam', v_a.exam,$o$, $n$'exam', app.shown_exam(v_r, v_a),$n$);
select app.p23_patch('public.my_homework_result(uuid)', 'app.shown_items(v_h.assignment_id, v_a.items)', 'app.shown_items(v_h.assignment_id, app.released_items(v_r, v_a))');
select app.p23_patch('public.my_homework_result(uuid)', '(v_a.based_on is null or v_a.by_criteria)', $n$(v_a.based_on is null or v_a.by_criteria or v_r.kind = 'override')$n$);
-- the parent also gets the band of ordinary homework, as the student does, and who gave it
select app.p23_patch('public.child_exam_results(uuid)', $o$'estimate', a.exam)$o$, $n$'estimate', app.shown_exam(r, a), 'by_hand', a.source = 'mentor' and (a.based_on is null or a.by_criteria or r.kind = 'override'))$n$);
select app.p23_patch('public.child_exam_results(uuid)', $o$h.id = s.homework_id and h.exam in ('speaking', 'writing')$o$, $n$h.id = s.homework_id and (h.exam is null or h.exam in ('speaking', 'writing'))$n$);
select app.p23_patch('public.child_exam_results(uuid)', $o$where s.student_id = p_student and s.status = 'reviewed'$o$, $n$where s.student_id = p_student and s.status = 'reviewed' and (h.exam is not null or r.band is not null or app.shown_exam(r, a) is not null)$n$);
-- one part of Speaking: criteria and feedback, no band on an answer either
select app.p23_patch('app.shown_items(uuid,jsonb)', $o$then jsonb_build_object('band', e.value->'band', 'criteria', e.value->'criteria')$o$,
  $n$then jsonb_build_object('band', case when e.value->>'type' is distinct from 'speak' or app.speaking_is_whole(a.content) then e.value->'band' end, 'criteria', e.value->'criteria')$n$);

-- ============================================================ 4. comparing the AI with the mentors
-- Before this file, "Use these marks" with nothing changed was stored as the mentor's marks, rounded to the half. Those rows stay as
-- they are, but they are no second opinion: a row whose every mark is the AI's, rounded, is left out. And a note alone no longer hides the correction after it.
create function app.only_rounded(p_ai jsonb, p_mentor jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(bool_and(coalesce(d->>'mark', d->>'band')::numeric is not distinct from round(x.m * 2) / 2), false)
    from jsonb_each(p_mentor) k cross join lateral jsonb_array_elements(case when jsonb_typeof(k.value->'criteria') = 'array' then k.value->'criteria' else '[]' end) d
    left join lateral (select avg(coalesce(c->>'mark', c->>'band')::numeric) as m from jsonb_each(p_ai) i cross join lateral jsonb_array_elements(case when jsonb_typeof(i.value->'criteria') = 'array' then i.value->'criteria' else '[]' end) c
                        where (i.key = k.key or (k.key = ':speaking' and i.value->>'type' = 'speak')) and c->>'name' = d->>'name') x on true;
$$;
select app.p23_patch('app.ai_pairs()', $o$where m.source = 'mentor' order by m.based_on, m.version)$o$,
  $n$where m.source = 'mentor' and not (m.scoring_policy is null and m.by_criteria and m.band is not distinct from app.items_band(h.assignment_id, m.items, true) and app.only_rounded(x.items, m.items))
       and (m.by_criteria or m.final_score is distinct from x.final_score or m.band is distinct from x.band)
     order by m.based_on, m.version)$n$);
select app.p23_patch('public.platform_ai_agreement()', $o$count(*) filter (where exists (select 1 from public.assessment_releases r where r.assessment_id = a.id)) as accepted,$o$,
  $n$count(*) filter (where exists (select 1 from public.assessment_releases r left join public.submission_assessments m on m.id = r.assessment_id where r.assessment_id = a.id or (m.based_on = a.id and not m.by_criteria and m.final_score is not distinct from a.final_score and m.band is not distinct from a.band))) as accepted,$n$);
select app.p23_patch('public.platform_ai_agreement()', 'where m.based_on = a.id)) as corrected', 'where m.based_on = a.id and (m.by_criteria or m.final_score is distinct from a.final_score or m.band is distinct from a.band))) as corrected');

revoke all on function app.result_policy(), app.ielts_speaking(uuid), app.item_percents(uuid, jsonb), app.result_estimate(uuid, jsonb), app.mentor_marks(uuid, jsonb, jsonb, jsonb), app.item_words(jsonb),
  app.shown_exam(public.assessment_releases, public.submission_assessments), app.released_items(public.assessment_releases, public.submission_assessments), app.only_rounded(jsonb, jsonb) from public, anon, authenticated;
drop function app.p23_patch(regprocedure, text, text);
