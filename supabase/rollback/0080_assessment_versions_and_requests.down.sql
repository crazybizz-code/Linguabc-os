-- Rollback of 0080_assessment_versions_and_requests. Restores the schema
-- exactly as it was after 0079 (checked by supabase/tests/24_assessment_versions.sh).
-- Revert the app to the previous deploy with it: the step 2 app cannot claim
-- jobs without 0080.
--
-- DATA LOSS: which release each job was pinned to (assessment_jobs.engine_version).
-- Results keep their stamp in submission_assessments.prompt_version. Homework
-- saved under 0080 keeps its marks, limits and task types.

create function app.p3_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0080 rollback: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

drop function public.request_assessment(uuid, uuid);

do $p$ begin
  perform app.p3_patch('public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text)',
    $o$'options', x->'options', 'max_words', x->'max_words',
                                          'marks', case when x->>'type' in ('open', 'speak') then x->'marks' end,
                                          'task', case when x->>'type' in ('open', 'speak') then x->'task' end,
                                          'max_seconds', case when x->>'type' = 'speak' then x->'max_seconds' end,$o$,
    $n$'options', x->'options', 'max_words', x->'max_words',$n$);
  perform app.p3_patch('app.check_questions(jsonb, jsonb, jsonb)',
    $o$    v_ans := p_answers->v_id->'answer';

    if v_type in ('open', 'speak') then
      if q->>'marks' is not null and (q->>'marks' !~ '^\d{1,3}$' or (q->>'marks')::int not between 1 and 100) then
        raise exception 'Question % needs marks between 1 and 100.', n;
      end if;
      if q->>'task' is not null and q->>'task' <> all (case when v_type = 'open'
           then array['writing_academic_t1', 'writing_general_t1', 'writing_t2', 'writing_practice']
           else array['speaking_p1', 'speaking_p2', 'speaking_p3'] end) then
        raise exception 'Question % has an unknown task type.', n;
      end if;
    end if;$o$,
    $n$    v_ans := p_answers->v_id->'answer';$n$);
  perform app.p3_patch('public.claim_ai_request(uuid, text)',
    $o$if p_kind in ('assessment', 'feedback', 'speaking') then$o$,
    $n$if p_kind = 'assessment' then$n$);
  perform app.p3_patch('public.assessment_complete(uuid, uuid, jsonb, jsonb)',
    $o$coalesce(left(p_result->>'prompt_version', 40), j.engine_version)$o$,
    $n$left(p_result->>'prompt_version', 40)$n$);
  perform app.p3_patch('public.assessment_complete(uuid, uuid, jsonb, jsonb)',
    $o$  if p_result->>'prompt_version' is not null and not coalesce(app.assessment_stamp_fits(p_result->>'prompt_version', j.engine_version), false) then
    return public.assessment_fail(p_job, p_token, 'version_mismatch', false, null);
  end if;

  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;$o$,
    $n$  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;$n$);
  perform app.p3_patch('public.assessment_input(uuid, uuid)',
    $o$'answers_hash', j.input_hash, 'engine_version', j.engine_version,$o$,
    $n$'answers_hash', j.input_hash,$n$);
  perform app.p3_patch('public.assessment_input(uuid, uuid)',
    $o$'type', 'speak', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt,$o$,
    $n$'type', 'speak', 'prompt', q.prompt,$n$);
  perform app.p3_patch('public.assessment_input(uuid, uuid)',
    $o$'type', 'open', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt,$o$,
    $n$'type', 'open', 'prompt', q.prompt,$n$);
end $p$;

do $p$
declare v_def text;
begin
  perform app.p3_patch('public.assessment_claim(text, boolean, int, int, text[])',
    $o$where status = 'pending' and run_after <= now() and engine_version = any (coalesce(p_versions, '{}'))$o$,
    $n$where status = 'pending' and run_after <= now()$n$);
  v_def := pg_get_functiondef('public.assessment_claim(text, boolean, int, int, text[])'::regprocedure);
  drop function public.assessment_claim(text, boolean, int, int, text[]);
  execute replace(v_def, ', p_versions text[] DEFAULT NULL::text[])', ')');
end $p$;
revoke execute on function public.assessment_claim(text, boolean, int, int) from public, anon, authenticated;
grant execute on function public.assessment_claim(text, boolean, int, int) to service_role;

drop trigger assessment_jobs_pin on public.assessment_jobs;
drop function app.assessment_job_pin();
alter table public.assessment_jobs drop column engine_version;
drop table public.assessment_engines;
drop function app.assessment_engine_guard(), app.assessment_stamp_fits(text, text), app.question_task(jsonb, text);
drop function app.p3_patch(regprocedure, text, text);
