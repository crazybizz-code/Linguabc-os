-- Rollback of 0092_speaking_examiner. Restores the schema exactly as it was
-- after 0091 (checked by supabase/tests/49b_speaking_examiner.sh). Revert the
-- app first: the newer app writes tests with follow-ups.
--
-- Tests that have follow-up questions keep them, as ordinary Part 3 questions.
--
-- DATA LOSS: which question the AI asked a student instead of the author's
-- (the review would then show the author's), the list of the examiner's
-- recordings. REFUSED while an AI question has been answered: export
-- submission_followups first, then empty it. The files stay in the bucket
-- "examiner-voice"; empty and delete it in the Supabase dashboard.
do $$ begin
  if exists (select 1 from public.submission_followups f join public.submissions s on s.id = f.submission_id where f.prompt is not null and s.answers ? f.question_id) then
    raise exception '0092 rollback: students have answered AI follow-up questions. Export submission_followups, then empty it.';
  end if;
end $$;
create function app.p8_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0092 rollback: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;
do $p$ begin
  perform app.p8_patch('app.check_exam(text, jsonb, public.skill)', $o$  if exists (select 1 from jsonb_array_elements(p_questions) q where q ? 'followup' and (p_exam is distinct from 'speaking' or q->'followup' <> 'true')) then
    raise exception 'Only a speaking test has follow-up questions.';
  end if;
$o$, '');
  perform app.p8_patch('app.check_exam(text, jsonb, public.skill)', $o$  if exists (select 1 from (select q, lag(q) over (order by o) as before from jsonb_array_elements(p_questions) with ordinality t(q, o)) x
              where x.q ? 'followup' and (x.q->>'task' <> 'speaking_p3' or x.before is null or x.before ? 'followup' or x.before->>'task' = 'speaking_p1'))
     or not exists (select 1 from jsonb_array_elements(p_questions) q where q->>'task' = 'speaking_p3' and not q ? 'followup')
     or (select count(*) from jsonb_array_elements(p_questions) q where q ? 'followup') > 4 then
    raise exception 'A follow-up comes right after the Part 2 card or a Part 3 question, one each, and 4 at most.';
  end if;
$o$, '');
  perform app.p8_patch('public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text, text)',
    $o$
                                          'followup', x->'followup',$o$, '');
  perform app.p8_patch('app.exam_state(uuid)', $o$app.asked_questions(s.id, a.content->'questions')$o$, $n$a.content->'questions'$n$);
  perform app.p8_patch('app.assessment_questions(uuid)', $o$coalesce((select f.prompt from public.submission_followups f where f.submission_id = s.id and f.question_id = x.q->>'id'), left(x.q->>'prompt', 2000))$o$,
    $n$left(x.q->>'prompt', 2000)$n$);
  perform app.p8_patch('public.ai_total()', $o$ 'followups_on', t.followups_on,$o$, '');
end $p$;
drop function public.use_spare_question(uuid, text);
drop function public.save_followup(bigint, text);
drop function public.claim_followup(uuid, text, text, int);
drop function public.set_ai_followups(boolean, text);
drop function app.asked_questions(uuid, jsonb);
drop table public.submission_followups;
drop table public.examiner_clips;
alter table app.ai_total drop column followups_on;
drop function app.p8_patch(regprocedure, text, text);
