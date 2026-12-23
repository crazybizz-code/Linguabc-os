-- 0080: one assessment engine (Sprint A2, step 2)
--
--  1. Every assessment job is pinned, when it is created, to one release of
--     the engine: prompt version + rubric set + scoring policy. The pin never
--     changes, only a worker that has that exact release may claim the job,
--     and a result stamped with another release is refused. Nothing is mixed
--     when a new version is deployed while a job waits or runs.
--  2. request_assessment: the mentor's "assess with AI". It replaces the old
--     "Draft with AI" calls, which marked work outside the queue. Repeated
--     or out-of-date clicks never start (or pay for) a second assessment, and
--     answers a failed job already paid for are kept.
--  3. claim_ai_request no longer accepts the old marking kinds.
--  4. create_custom_assignment keeps marks, max_seconds and task. It used to
--     rebuild each question without them, so a teacher's marks and recording
--     limit were silently lost.
--
-- DEPLOY ORDER: this migration first, then the app. A worker from an older
-- app claims nothing after this runs (it does not say which releases it
-- has); jobs wait in the queue until the new app is live. The new app
-- without this migration claims nothing either.
--
-- TO PUBLISH A NEW RELEASE later: deploy an app that has the old AND the new
-- release, then insert the new row and move is_current in a migration. Drop
-- the old release from the app only when no live job is pinned to it.

-- Replaces one exact piece of a function's current definition, and fails if
-- it is not there exactly once (same technique as 0075 and 0079).
create function app.p3_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0080: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================
-- 1. Engine releases and the pin
-- =====================================================================
-- Mirrors RELEASES in src/lib/assessment/release.ts (tested to match).
create table public.assessment_engines (
  version        text primary key check (version ~ '^[a-z0-9.-]{1,24}$'),   -- the prompt version; names the release
  rubric_set     text not null check (rubric_set ~ '^\d+\.\d+\.\d+$'),
  scoring_policy text not null check (length(scoring_policy) between 1 and 60),
  is_current     boolean not null default false,
  created_at     timestamptz not null default now()
);
create unique index assessment_engines_current_idx on public.assessment_engines (is_current) where is_current;
insert into public.assessment_engines (version, rubric_set, scoring_policy, is_current)
values ('assess-2026-12.2', '1.1.0', 'jamy-scoring-1.0.0', true);

-- a published release is never edited or removed; only which one is current
create function app.assessment_engine_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'is_current') = (to_jsonb(old) - 'is_current') then return new; end if;
  raise exception 'a published assessment engine release is never changed';
end $$;
create trigger assessment_engines_guard before update or delete on public.assessment_engines
  for each row execute function app.assessment_engine_guard();

-- Null: a job made before pinning existed (finished ones only, see below).
alter table public.assessment_jobs add column engine_version text references public.assessment_engines(version);

-- Jobs in the queue right now: what marked their saved answers is not
-- recorded, so those answers are dropped and marked again under one release.
-- A worker still on such a job loses its lease and writes nothing.
delete from public.assessment_job_items i using public.assessment_jobs j
 where j.id = i.job_id and j.status in ('pending', 'processing');
update public.assessment_jobs
   set engine_version = (select version from public.assessment_engines where is_current),
       attempts = case when status = 'processing' then greatest(attempts - 1, 0) else attempts end,
       status = 'pending', lease_token = null, lease_until = null
 where status in ('pending', 'processing');

-- The database sets the pin, whoever creates the job, and nobody moves it.
create function app.assessment_job_pin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- (with no current release the job simply waits; a hand-in never fails for it)
    new.engine_version := (select version from public.assessment_engines where is_current);
  elsif new.engine_version is distinct from old.engine_version then
    raise exception 'an assessment job keeps the engine release it was created with';
  end if;
  return new;
end $$;
create trigger assessment_jobs_pin before insert or update on public.assessment_jobs
  for each row execute function app.assessment_job_pin();

-- 'assess-2026-12.2+r1.1.0:Gw' (release.ts) belongs to release assess-2026-12.2
create function app.assessment_stamp_fits(p_stamp text, p_version text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(p_stamp, '+', 1) = e.version
     and (position('+' in p_stamp) = 0 or split_part(split_part(p_stamp, '+', 2), ':', 1) = 'r' || e.rubric_set)
  from public.assessment_engines e where e.version = p_version;
$$;

-- The task type the teacher chose for a question. Until this migration it
-- was stored as a tagged option (create_custom_assignment dropped `task`).
create function app.question_task(p_content jsonb, p_id text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(q->>'task', case when q->'options'->>0 like 'jamy-task:%' then substr(q->'options'->>0, 11) end)
  from jsonb_array_elements(coalesce(p_content->'questions', '[]'::jsonb)) q where q->>'id' = p_id limit 1;
$$;

-- claim: only jobs whose release the worker has (p_versions)
do $p$
declare v_def text := pg_get_functiondef('public.assessment_claim(text, boolean, int, int)'::regprocedure); v_new text;
begin
  v_new := replace(v_def, 'p_lease_seconds integer DEFAULT 240)', 'p_lease_seconds integer DEFAULT 240, p_versions text[] DEFAULT NULL::text[])');
  if v_new = v_def then raise exception '0080: assessment_claim has an unexpected signature'; end if;
  drop function public.assessment_claim(text, boolean, int, int);
  execute v_new;
  perform app.p3_patch('public.assessment_claim(text, boolean, int, int, text[])',
    $o$where status = 'pending' and run_after <= now()$o$,
    $n$where status = 'pending' and run_after <= now() and engine_version = any (coalesce(p_versions, '{}'))$n$);
end $p$;
revoke execute on function public.assessment_claim(text, boolean, int, int, text[]) from public, anon, authenticated;
grant execute on function public.assessment_claim(text, boolean, int, int, text[]) to service_role;

-- input: the pinned release, and each question's task type
do $p$ begin
  perform app.p3_patch('public.assessment_input(uuid, uuid)',
    $o$'type', 'open', 'prompt', q.prompt,$o$, $n$'type', 'open', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt,$n$);
  perform app.p3_patch('public.assessment_input(uuid, uuid)',
    $o$'type', 'speak', 'prompt', q.prompt,$o$, $n$'type', 'speak', 'task', app.question_task(a.content, q.id), 'prompt', q.prompt,$n$);
  perform app.p3_patch('public.assessment_input(uuid, uuid)',
    $o$'answers_hash', j.input_hash,$o$, $n$'answers_hash', j.input_hash, 'engine_version', j.engine_version,$n$);
end $p$;

-- complete: a result made with another release is refused, and the job fails
do $p$ begin
  perform app.p3_patch('public.assessment_complete(uuid, uuid, jsonb, jsonb)',
    $o$  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;$o$,
    $n$  if p_result->>'prompt_version' is not null and not coalesce(app.assessment_stamp_fits(p_result->>'prompt_version', j.engine_version), false) then
    return public.assessment_fail(p_job, p_token, 'version_mismatch', false, null);
  end if;

  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;$n$);
  perform app.p3_patch('public.assessment_complete(uuid, uuid, jsonb, jsonb)',
    $o$left(p_result->>'prompt_version', 40)$o$, $n$coalesce(left(p_result->>'prompt_version', 40), j.engine_version)$n$);
end $p$;

-- =====================================================================
-- 2. A mentor asks for an AI assessment
-- =====================================================================
-- p_seen is the latest AI result on the mentor's screen (null: none).
--   running: a job is already waiting or running; nothing new is started
--   ready:   a newer AI result than p_seen exists for these answers (it
--            arrived while the page was open); nothing new is started
--   queued:  a new job
-- Permissions, the on/off switch and the 5-request limit are those of
-- retry_assessment. When the last job failed or was cancelled, the answers
-- it had marked are moved to the new one if the student's text and the
-- release are the same, so they are not paid for twice.
create function public.request_assessment(p_submission uuid, p_seen uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.submissions; v_job uuid; v_ai uuid; v_prev public.assessment_jobs; v_new public.assessment_jobs;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_mark_submission(p_submission) then perform app.forbid(); end if;

  select id into v_job from public.assessment_jobs where submission_id = s.id and status in ('pending', 'processing');
  if v_job is not null then return jsonb_build_object('state', 'running', 'job', v_job); end if;

  select id into v_ai from public.submission_assessments
   where submission_id = s.id and source = 'ai' order by version desc limit 1;
  if v_ai is distinct from p_seen and exists (select 1 from public.submission_assessments
      where id = v_ai and answers_hash = md5(s.answers::text)) then return jsonb_build_object('state', 'ready', 'assessment', v_ai); end if;

  select * into v_prev from public.assessment_jobs where submission_id = s.id order by created_at desc, id limit 1;
  v_job := public.retry_assessment(p_submission);
  select * into v_new from public.assessment_jobs where id = v_job;
  if v_prev.status in ('failed', 'cancelled') and v_prev.input_hash = v_new.input_hash and v_prev.engine_version = v_new.engine_version then
    update public.assessment_job_items set job_id = v_new.id where job_id = v_prev.id and item is not null;
  end if;
  return jsonb_build_object('state', 'queued', 'job', v_job);
end $$;
revoke execute on function public.request_assessment(uuid, uuid) from public, anon;
grant execute on function public.request_assessment(uuid, uuid) to authenticated;

-- =====================================================================
-- 3. Marking never goes through the assignment-drafting counter again
-- =====================================================================
-- 'generate', 'extract', 'audio' and 'test' (making assignments) stay as
-- they are. Old 'feedback' and 'speaking' rows stay in ai_requests.
do $p$ begin perform app.p3_patch('public.claim_ai_request(uuid, text)',
  $o$if p_kind = 'assessment' then$o$, $n$if p_kind in ('assessment', 'feedback', 'speaking') then$n$); end $p$;

-- =====================================================================
-- 4. Homework keeps marks, recording limits and task types
-- =====================================================================
do $p$ begin
  perform app.p3_patch('app.check_questions(jsonb, jsonb, jsonb)',
    $o$    v_ans := p_answers->v_id->'answer';$o$,
    $n$    v_ans := p_answers->v_id->'answer';

    if v_type in ('open', 'speak') then
      if q->>'marks' is not null and (q->>'marks' !~ '^\d{1,3}$' or (q->>'marks')::int not between 1 and 100) then
        raise exception 'Question % needs marks between 1 and 100.', n;
      end if;
      if q->>'task' is not null and q->>'task' <> all (case when v_type = 'open'
           then array['writing_academic_t1', 'writing_general_t1', 'writing_t2', 'writing_practice']
           else array['speaking_p1', 'speaking_p2', 'speaking_p3'] end) then
        raise exception 'Question % has an unknown task type.', n;
      end if;
    end if;$n$);
  perform app.p3_patch('public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text)',
    $o$'options', x->'options', 'max_words', x->'max_words',$o$,
    $n$'options', x->'options', 'max_words', x->'max_words',
                                          'marks', case when x->>'type' in ('open', 'speak') then x->'marks' end,
                                          'task', case when x->>'type' in ('open', 'speak') then x->'task' end,
                                          'max_seconds', case when x->>'type' = 'speak' then x->'max_seconds' end,$n$);
end $p$;

-- =====================================================================
-- 5. Access
-- =====================================================================
alter table public.assessment_engines enable row level security;
-- no policy for people: the release behind a job is on the job itself
create policy aal_required on public.assessment_engines as restrictive for all to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
revoke all on public.assessment_engines from anon, authenticated;
revoke execute on function app.assessment_engine_guard(), app.assessment_job_pin(),
  app.assessment_stamp_fits(text, text), app.question_task(jsonb, text) from public, anon, authenticated;

drop function app.p3_patch(regprocedure, text, text);
