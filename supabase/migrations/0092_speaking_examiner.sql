-- 0092: a speaking test with follow-up questions and a recorded examiner
-- (docs/SPEAKING-EXAMINER-PLAN.md)
--
--  1. Follow-up questions. The author writes a follow-up after the Part 2
--     card and after Part 3 questions (at most 4). It is an ordinary question
--     of the test, with its own recorded answer, so the order, the deadline,
--     marking and the estimate work as they do. When AI follow-ups are on, the
--     examiner may ask something about what the student really said INSTEAD of
--     it; the author's question is the spare that is always there.
--  2. submission_followups: what one student was really asked in such a
--     place. Written only by the server; final once it is answered. One paid
--     try for each place, inside the centre's plan and every limit.
--  3. AI follow-ups are OFF until a Jamy admin switches them on. They send a
--     student's recording to a model, so they also need the app's privacy
--     setting and a model that is set (AI_FOLLOWUP_MODEL).
--  4. examiner_clips: a question's recording in the examiner's voice, made
--     once for each centre and used for every student.
--
-- WHY A MIGRATION: what a student was asked belongs to the submission. If
-- only the browser knew it, the mentor would mark an answer against a
-- question that was never asked.
--
-- DEPLOY ORDER: after 0091; this migration first, then the app that uses it.
-- The older app keeps working: it reads the follow-ups as ordinary questions.

-- Same technique as 0075, 0079-0083, 0090 and 0091; dropped at the end.
create function app.p8_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0092: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- =====================================================================
-- 1. Where a follow-up may stand
-- =====================================================================
do $p$ begin
  perform app.p8_patch('app.check_exam(text, jsonb, public.skill)', $o$  if p_exam is null then return; end if;$o$,
    $n$  if exists (select 1 from jsonb_array_elements(p_questions) q where q ? 'followup' and (p_exam is distinct from 'speaking' or q->'followup' <> 'true')) then
    raise exception 'Only a speaking test has follow-up questions.';
  end if;
  if p_exam is null then return; end if;$n$);
  perform app.p8_patch('app.check_exam(text, jsonb, public.skill)', $o$  if cardinality(v_tasks) > 14 then$o$,
    $n$  if exists (select 1 from (select q, lag(q) over (order by o) as before from jsonb_array_elements(p_questions) with ordinality t(q, o)) x
              where x.q ? 'followup' and (x.q->>'task' <> 'speaking_p3' or x.before is null or x.before ? 'followup' or x.before->>'task' = 'speaking_p1'))
     or not exists (select 1 from jsonb_array_elements(p_questions) q where q->>'task' = 'speaking_p3' and not q ? 'followup')
     or (select count(*) from jsonb_array_elements(p_questions) q where q ? 'followup') > 4 then
    raise exception 'A follow-up comes right after the Part 2 card or a Part 3 question, one each, and 4 at most.';
  end if;
  if cardinality(v_tasks) > 14 then$n$);
  perform app.p8_patch('public.create_custom_assignment(uuid, text, public.skill, public.cefr_level, public.assignment_source, text, jsonb, jsonb, jsonb, text, text, text)',
    $o$'max_seconds', case when x->>'type' = 'speak' then x->'max_seconds' end,$o$,
    $n$'max_seconds', case when x->>'type' = 'speak' then x->'max_seconds' end,
                                          'followup', x->'followup',$n$);
end $p$;

-- =====================================================================
-- 2. What was really asked
-- =====================================================================
create table public.submission_followups (
  id            uuid primary key default gen_random_uuid(),
  center_id     uuid not null,
  submission_id uuid not null,
  question_id   text not null check (question_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  prompt        text check (length(prompt) between 5 and 300),   -- the AI's question; null: not there, or the spare was asked
  spare_at      timestamptz,                                     -- the author's question was asked; no other can take its place
  request_id    bigint references public.ai_requests(id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (submission_id, question_id),
  foreign key (submission_id, center_id) references public.submissions(id, center_id) on delete cascade,
  check (prompt is null or spare_at is null)
);
create index submission_followups_request_idx on public.submission_followups (request_id);
alter table public.submission_followups enable row level security;
create policy aal_required on public.submission_followups as restrictive to authenticated using ((select app.aal_ok()));
-- whoever may read the submission
create policy submission_followups_select on public.submission_followups for select to authenticated
  using (exists (select 1 from public.submissions s where s.id = submission_id));
revoke all on public.submission_followups from anon, authenticated;
grant select on public.submission_followups to authenticated;
grant all on public.submission_followups to service_role;

-- The questions as this student got them. asked: 'ai' or 'spare' once it is settled.
create function app.asked_questions(p_submission uuid, p_questions jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.submission_followups f where f.submission_id = p_submission) then p_questions else
    (select jsonb_agg(case when f.prompt is not null then q || jsonb_build_object('prompt', f.prompt, 'asked', 'ai')
                           when f.spare_at is not null then q || '{"asked": "spare"}'
                           else q end order by o)
       from jsonb_array_elements(p_questions) with ordinality t(q, o)
       left join public.submission_followups f on f.submission_id = p_submission and f.question_id = q->>'id') end;
$$;
do $p$ begin
  perform app.p8_patch('app.exam_state(uuid)', $o$jsonb_build_object('questions', a.content->'questions')$o$,
    $n$jsonb_build_object('questions', app.asked_questions(s.id, a.content->'questions'))$n$);
  perform app.p8_patch('app.assessment_questions(uuid)', $o$left(x.q->>'prompt', 2000)$o$,
    $n$coalesce((select f.prompt from public.submission_followups f where f.submission_id = s.id and f.question_id = x.q->>'id'), left(x.q->>'prompt', 2000))$n$);
end $p$;

-- =====================================================================
-- 3. Asking the AI for one (the server only)
-- =====================================================================
alter table app.ai_total add column followups_on boolean not null default false;   -- may AI follow-ups be asked at all

create function public.set_ai_followups(p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_on is null or length(btrim(coalesce(p_reason, ''))) not between 10 and 500 then
    raise exception 'Say in a sentence why: before switching it on, what shows that the follow-up questions are good.';
  end if;
  update app.ai_total set followups_on = p_on, updated_at = now() where id;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (null, app.current_uid(), 'ai_total', null, 'ai_followups', jsonb_build_object('on', p_on, 'reason', btrim(p_reason)));
end $$;
do $p$ begin
  perform app.p8_patch('public.ai_total()', $o$'speaking_on', t.speaking_on,$o$, $n$'speaking_on', t.speaking_on, 'followups_on', t.followups_on,$n$);
end $p$;

-- run:   reserved; send the recording, then save_followup and finish_ai_usage
-- asked: there is one already (a reload); it is free
-- spare: ask the author's question, for whatever reason
create function public.claim_followup(p_submission uuid, p_question text, p_model text, p_max_output int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.submissions; h public.homework; a public.assignments; f public.submission_followups; v_q jsonb; v_before jsonb; v_path text;
        lim record; sp record; v_audio int; v_need numeric; v_id bigint;
        v_spare constant jsonb := '{"state": "spare"}';
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or s.status <> 'in_progress' or s.deadline_at is null or s.deadline_at <= now() or p_model is null or coalesce(p_max_output, 0) <= 0 then return v_spare; end if;
  select * into h from public.homework where id = s.homework_id;
  select * into a from public.assignments where id = h.assignment_id;
  select x.q, x.before into v_q, v_before from (select q, lag(q) over (order by o) as before from jsonb_array_elements(a.content->'questions') with ordinality t(q, o)) x
   where x.q->>'id' = p_question;
  if h.exam is distinct from 'speaking' or v_q is null or not v_q ? 'followup' or s.answers ? p_question then return v_spare; end if;
  select * into f from public.submission_followups where submission_id = s.id and question_id = p_question;
  if f.prompt is not null then return jsonb_build_object('state', 'asked', 'prompt', f.prompt); end if;
  if f.id is not null then return v_spare; end if;   -- one try: never paid for twice
  v_path := s.answers->>(v_before->>'id');
  if not (select t.followups_on from app.ai_total t where t.id) or app.ai_blocked(s.center_id, 'assessment') is not null
     or not exists (select 1 from app.speak_path(v_path) p where p.center_id = s.center_id and p.homework_id = h.id and p.student_id = s.student_id and p.question_id = v_before->>'id') then
    return v_spare;
  end if;
  -- the same lock and the same sums as every other paid request of the centre
  perform pg_advisory_xact_lock(hashtextextended('assessment-limits:' || s.center_id::text, 0));
  select * into lim from app.ai_limits(s.center_id);
  v_audio := 32 * (coalesce((v_before->>'max_seconds')::int, 120) + 5);
  v_need := round(app.ai_reservation('assessment', p_model, 7500 + v_audio, p_max_output, lim.reserve_usd_per_item, true, v_audio), 6);
  if lim.budget_usd is not null then
    select * into sp from app.ai_spend(s.center_id);
    if sp.spent + sp.held + v_need > lim.budget_usd then return v_spare; end if;
  end if;
  if not app.ai_total_room(v_need) then return v_spare; end if;
  insert into public.ai_requests (center_id, user_id, kind, model, reserved_usd) values (s.center_id, null, 'speaking', left(p_model, 100), v_need) returning id into v_id;
  insert into public.submission_followups (center_id, submission_id, question_id, request_id) values (s.center_id, s.id, p_question, v_id);
  return jsonb_build_object('state', 'run', 'id', v_id, 'path', v_path, 'level', a.level, 'after', v_before->>'prompt', 'max_audio', v_audio,
    'asked', (select jsonb_agg(q->>'prompt') from jsonb_array_elements(app.asked_questions(s.id, a.content->'questions')) q));
end $$;

-- False when it came too late: the spare was asked, the answer is saved, or the test is over.
create function public.save_followup(p_request bigint, p_prompt text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare f public.submission_followups;
begin
  select * into f from public.submission_followups where request_id = p_request;
  if f.id is null then return false; end if;
  perform 1 from public.submissions s where s.id = f.submission_id and s.status = 'in_progress' and s.deadline_at > now() and not s.answers ? f.question_id for update;
  if not found then return false; end if;
  update public.submission_followups set prompt = btrim(p_prompt) where id = f.id and prompt is null and spare_at is null;
  return found;
end $$;

-- The student's page asked the author's question (nothing came in time): that is what is marked.
create function public.use_spare_question(p_homework uuid, p_question text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.submissions := app.my_exam(p_homework);
begin
  if s.status <> 'in_progress' or s.answers ? p_question then return; end if;
  if not exists (select 1 from public.homework h join public.assignments a on a.id = h.assignment_id, jsonb_array_elements(a.content->'questions') q
                 where h.id = p_homework and q->>'id' = p_question and q ? 'followup') then return; end if;
  insert into public.submission_followups (center_id, submission_id, question_id, spare_at) values (s.center_id, s.id, p_question, now())
  on conflict (submission_id, question_id) do update set prompt = null, spare_at = now() where submission_followups.spare_at is null;
end $$;

-- =====================================================================
-- 4. The examiner's voice
-- =====================================================================
-- One recording for each line, voice and model of a centre. Centres never
-- share one: a line can be a centre's own question.
create table public.examiner_clips (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null references public.centers(id) on delete cascade,
  hash       text not null check (hash ~ '^[0-9a-f]{64}$'),   -- SHA-256 of the words, the voice and the model
  path       text not null,
  created_at timestamptz not null default now(),
  unique (center_id, hash),
  check (path = center_id::text || '/' || hash || '.mp3')
);
alter table public.examiner_clips enable row level security;
create policy aal_required on public.examiner_clips as restrictive to authenticated using ((select app.aal_ok()));
create policy examiner_clips_select on public.examiner_clips for select to authenticated
  using (center_id = (select app.my_center('{owner,admin,academic_manager,mentor}'::public.member_role[])));
revoke all on public.examiner_clips from anon, authenticated;
grant select on public.examiner_clips to authenticated;
grant all on public.examiner_clips to service_role;
-- Private, with no policy: only the server reads and writes it. A clip says
-- its question aloud, so a student gets a short-lived link after starting.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('examiner-voice', 'examiner-voice', false, 2097152, array['audio/mpeg']) on conflict (id) do nothing;

-- =====================================================================
-- 5. Access
-- =====================================================================
revoke execute on function app.asked_questions(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.set_ai_followups(boolean, text), public.use_spare_question(uuid, text) from public, anon;
grant execute on function public.set_ai_followups(boolean, text), public.use_spare_question(uuid, text) to authenticated;
revoke execute on function public.claim_followup(uuid, text, text, int), public.save_followup(bigint, text) from public, anon, authenticated;
grant execute on function public.claim_followup(uuid, text, text, int), public.save_followup(bigint, text) to service_role;

drop function app.p8_patch(regprocedure, text, text);
