-- Way back from 0111_mentor_approval. Put the older app back FIRST: the newer one calls correct_assessment.
-- No result changes. What was made with 0111 keeps its marks, its band and its score, and also the note on how it was counted:
-- the column scoring_policy goes only when nothing uses it. The functions get back, piece by piece, exactly the text they had,
-- so this works with or without 0106-0110 in between. The older form cannot show an uneven mark (6.17) of a result made with 0111:
-- there the mentor chooses that criterion again.
create function app.p23_patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then raise exception '0111 back: expected "%" once in %', p_old, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;

drop function public.correct_assessment(uuid, uuid, jsonb, numeric, text, uuid, numeric);
select app.p23_patch('public.platform_ai_agreement()', 'where m.based_on = a.id and (m.by_criteria or m.final_score is distinct from a.final_score or m.band is distinct from a.band))) as corrected', 'where m.based_on = a.id)) as corrected');
select app.p23_patch('public.platform_ai_agreement()', $n$count(*) filter (where exists (select 1 from public.assessment_releases r left join public.submission_assessments m on m.id = r.assessment_id where r.assessment_id = a.id or (m.based_on = a.id and not m.by_criteria and m.final_score is not distinct from a.final_score and m.band is not distinct from a.band))) as accepted,$n$, $o$count(*) filter (where exists (select 1 from public.assessment_releases r where r.assessment_id = a.id)) as accepted,$o$);
select app.p23_patch('app.ai_pairs()', $n$where m.source = 'mentor' and not (m.scoring_policy is null and m.by_criteria and m.band is not distinct from app.items_band(h.assignment_id, m.items, true) and app.only_rounded(x.items, m.items))
       and (m.by_criteria or m.final_score is distinct from x.final_score or m.band is distinct from x.band)
     order by m.based_on, m.version)$n$, $o$where m.source = 'mentor' order by m.based_on, m.version)$o$);
select app.p23_patch('app.shown_items(uuid,jsonb)', $n$then jsonb_build_object('band', case when e.value->>'type' is distinct from 'speak' or app.speaking_is_whole(a.content) then e.value->'band' end, 'criteria', e.value->'criteria')$n$, $o$then jsonb_build_object('band', e.value->'band', 'criteria', e.value->'criteria')$o$);
select app.p23_patch('public.child_exam_results(uuid)', $n$where s.student_id = p_student and s.status = 'reviewed' and (h.exam is not null or r.band is not null or app.shown_exam(r, a) is not null)$n$, $o$where s.student_id = p_student and s.status = 'reviewed'$o$);
select app.p23_patch('public.child_exam_results(uuid)', $n$h.id = s.homework_id and (h.exam is null or h.exam in ('speaking', 'writing'))$n$, $o$h.id = s.homework_id and h.exam in ('speaking', 'writing')$o$);
select app.p23_patch('public.child_exam_results(uuid)', $n$'estimate', app.shown_exam(r, a), 'by_hand', a.source = 'mentor' and (a.based_on is null or a.by_criteria or r.kind = 'override'))$n$, $o$'estimate', a.exam)$o$);
select app.p23_patch('public.my_homework_result(uuid)', $n$(v_a.based_on is null or v_a.by_criteria or v_r.kind = 'override')$n$, '(v_a.based_on is null or v_a.by_criteria)');
select app.p23_patch('public.my_homework_result(uuid)', 'app.shown_items(v_h.assignment_id, app.released_items(v_r, v_a))', 'app.shown_items(v_h.assignment_id, v_a.items)');
select app.p23_patch('public.my_homework_result(uuid)', $n$'exam', app.shown_exam(v_r, v_a),$n$, $o$'exam', v_a.exam,$o$);
select app.p23_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', '  v_me := app.my_staff_membership(s.center_id);
  v_same := v_score is not distinct from a.final_score and v_band is not distinct from a.band;', '  v_me := app.my_staff_membership(s.center_id);');
select app.p23_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', 'v_new uuid; v_version int; v_band numeric; v_same boolean;', 'v_new uuid; v_version int; v_band numeric;');
select app.p23_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', $n$'mentor', a.id, a.answers_hash, case when v_same then a.items else app.item_words(a.items) end, v_feedback, v_band,
          a.objective_earned, a.objective_total, case when v_same then a.subjective_earned end, a.subjective_total, a.objective_weight, v_score, v_me, case when v_same then a.exam end,
          v_same and a.by_criteria, case when v_same then a.scoring_policy else app.result_policy() end)$n$, $o$'mentor', a.id, a.answers_hash, a.items, v_feedback, v_band,
          a.objective_earned, a.objective_total, a.subjective_earned, a.subjective_total, a.objective_weight, v_score, v_me, a.exam)$o$);
select app.p23_patch('public.release_assessment(uuid,uuid,numeric,text,uuid,numeric)', 'objective_weight, final_score, created_by, exam, by_criteria, scoring_policy)', 'objective_weight, final_score, created_by, exam)');
select app.p23_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', $n$when round(p_score, 2) = a.final_score and v_band is not distinct from a.band and v_items is null then 'approved'$n$, $o$when round(p_score, 2) = a.final_score then 'approved'$o$);
select app.p23_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', 'app.hand_estimate(v_h.assignment_id, v_items), v_items is not null, app.result_policy())', 'app.hand_estimate(v_h.assignment_id, v_items), v_items is not null)');
select app.p23_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', 'created_by, items, exam, by_criteria, scoring_policy)', 'created_by, items, exam, by_criteria)');
select app.p23_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', $n$  if p_items is not null and p_items <> '{}'::jsonb then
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
  end if;$n$, '  v_items := app.hand_items(v_h.assignment_id, p_items);
  if v_band is null and v_items is not null and app.submission_has_band(p_submission) then v_band := app.items_band(v_h.assignment_id, v_items, true); end if;');
select app.p23_patch('app.hand_estimate(uuid,jsonb)', 'jamy-speaking-by-hand-1.1.0', 'jamy-speaking-by-hand-1.0.0');
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', $n$j.engine_version), v_req, v_exam, app.result_policy())$n$, $o$j.engine_version), v_req, v_exam)$o$);
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', 'model, prompt_version, ai_request_ids, exam, scoring_policy)', 'model, prompt_version, ai_request_ids, exam)');
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', $n$    if not (v_exam->>'complete')::boolean then
      if exists (select 1 from public.assignments w where w.id = v_assignment and w.content->>'exam' is not null) then v_final := null; v_flags := v_flags || 'incomplete'::text;
      elsif app.has_band(v_assignment) then v_flags := v_flags || 'incomplete'::text; end if;
    end if;
    if v_exam->>'exam' = 'speaking' and exists (select 1 from public.assignments w where w.id = v_assignment and w.content->>'exam' is not null) then v_feedback := null; end if;$n$, $o$    if not (v_exam->>'complete')::boolean then v_final := null; v_flags := v_flags || 'incomplete'::text; end if;
    if v_exam->>'exam' = 'speaking' then v_feedback := null; end if;$o$);
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', $n$v_exam := app.result_estimate(v_assignment, v_items);$n$, $o$select app.exam_estimate(a.content->>'exam', a.content->'questions', v_items) into v_exam from public.assignments a where a.id = v_assignment;$o$);
select app.p23_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', 'app.assessment_score(v_assignment, s.answers, app.item_percents(v_assignment, v_items))', 'app.assessment_score(v_assignment, s.answers, v_percent)');
select app.p23_patch('app.exam_estimate(text,jsonb,jsonb)', $n$'jamy-' || p_exam || case p_exam when 'speaking' then '-test-1.1.0' else '-test-1.0.0' end$n$, $o$'jamy-' || p_exam || '-test-1.0.0'$o$);
select app.p23_patch('app.assessment_score(uuid,jsonb,jsonb)', 'v_final := (v_w * oe::numeric * stt + (100 - v_w) * se * ot) / (ot::numeric * stt);', 'v_final := v_w * (100.0 * oe / ot) / 100.0 + (100 - v_w) * (100.0 * se / stt) / 100.0;');
drop function app.shown_exam(public.assessment_releases, public.submission_assessments), app.released_items(public.assessment_releases, public.submission_assessments);
drop function app.only_rounded(jsonb, jsonb), app.item_words(jsonb), app.mentor_marks(uuid, jsonb, jsonb, jsonb), app.result_estimate(uuid, jsonb), app.item_percents(uuid, jsonb), app.ielts_speaking(uuid), app.result_policy();
do $$ begin
  if not exists (select 1 from public.submission_assessments where scoring_policy is not null) then alter table public.submission_assessments drop column scoring_policy; end if;
end $$;
drop function app.p23_patch(regprocedure, text, text);
