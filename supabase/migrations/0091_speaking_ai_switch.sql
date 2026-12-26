-- 0091: AI marking of speaking is off until it is proven
-- (docs/ASSESSMENT-ENGINE.md, "Speaking is marked by mentors for now")
--
--  1. One switch over AI marking of every spoken answer, OFF here. No
--     assessment job is made for work with a spoken answer, a mentor's
--     request for one is refused with the reason, and no paid call about a
--     spoken answer can be registered, whichever app version asks. The
--     mentor marks the recordings, as in a centre without AI.
--  2. Only a Jamy admin can switch it on, and must say what shows that it is
--     ready (docs/CALIBRATION.md). Every change is in the audit log.
--  3. List prices of the models that are being compared, so that their calls
--     are reserved at no less than the list price. Azure Speech names no cost
--     in its answers: here its price is the only one there is.
--
-- WHY A MIGRATION: the jobs are made by a trigger and paid calls are
-- registered in the database, so a switch in the app alone would not hold
-- for the older app, for a second deployment or after a rollback.
--
-- DEPLOY ORDER: after 0090. Before or after the app that shows the switch:
-- either works without the other. Marks already given are not touched.

-- Same technique as 0075, 0079-0083 and 0090; dropped at the end.
create function app.p7_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0091: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

alter table app.ai_total add column speaking_on boolean not null default false;   -- may AI mark spoken answers at all

create function app.speaking_ai_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select t.speaking_on from app.ai_total t where t.id), false);
$$;
create function app.has_spoken_answer(p_submission uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.assessment_questions(p_submission) q where q.type = 'speak');
$$;
-- For the app: whether to offer it. The database refuses either way.
create function public.speaking_ai_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.speaking_ai_on();
$$;

-- Work already waiting for the AI goes to the mentor.
create function app.stop_spoken_jobs() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.assessment_jobs j set status = 'cancelled', last_error = 'speaking_off', finished_at = now(), hold_reason = null
   where j.status = 'pending' and app.has_spoken_answer(j.submission_id);
  get diagnostics n = row_count;
  return n;
end $$;

create function public.set_speaking_ai(p_on boolean, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if p_on is null or length(btrim(coalesce(p_reason, ''))) not between 10 and 500 then
    raise exception 'Say in a sentence why: before switching it on, what shows that AI speaking marks can be trusted.';
  end if;
  update app.ai_total set speaking_on = p_on, updated_at = now() where id;
  if not p_on then n := app.stop_spoken_jobs(); end if;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (null, app.current_uid(), 'ai_total', null, 'speaking_ai', jsonb_build_object('on', p_on, 'reason', btrim(p_reason), 'stopped', n));
  return n;
end $$;

do $p$
declare c constant regprocedure := 'public.assessment_call_start(uuid, uuid, text, text, int, int, boolean, int)';
begin
  perform app.p7_patch('app.enqueue_assessment()', $o$  if not app.needs_review(v_assignment) then return null; end if;$o$,
    $n$  if not app.needs_review(v_assignment) then return null; end if;
  if not app.speaking_ai_on() and app.has_spoken_answer(new.id) then return null; end if;$n$);
  perform app.p7_patch('public.retry_assessment(uuid)', $o$  if not (select assessment_enabled from$o$,
    $n$  if not app.speaking_ai_on() and app.has_spoken_answer(s.id) then
    raise exception 'AI does not mark speaking yet. Listen to the recordings and mark this work yourself.';
  end if;
  if not (select assessment_enabled from$n$);
  -- a job that was already running, or made by hand: stopped before it pays
  perform app.p7_patch(c, $o$  if (select count(*) from public.ai_requests r where r.job_id = j.id and r.question_id = p_question$o$,
    $n$  if not app.speaking_ai_on() and app.has_spoken_answer(j.submission_id) then
    update public.assessment_jobs set status = 'cancelled', last_error = 'speaking_off', finished_at = now(), lease_token = null, lease_until = null where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if (select count(*) from public.ai_requests r where r.job_id = j.id and r.question_id = p_question$n$);
  perform app.p7_patch('public.ai_total()', $o$'library_on', t.library_on,$o$, $n$'library_on', t.library_on, 'speaking_on', t.speaking_on,$n$);
end $p$;
select app.stop_spoken_jobs();

-- Read on 26 December 2026 from OpenRouter's public list; the highest of the
-- hosts src/lib/ai/routes.ts allows. Audio is counted at 32 tokens a second.
insert into public.ai_model_prices (model, effective_from, input_usd_per_mtok, output_usd_per_mtok, audio_usd_per_mtok, source) values
  ('openai/gpt-6.1-sol',               '2026-12-26', 2,   10,  null,   '0091: OpenRouter list, Azure'),
  ('openai/gpt-6.1-terra',             '2026-12-26', 1,   5,   null,   '0091: OpenRouter list, Azure'),
  ('anthropic/claude-sonnet-5.6',      '2026-12-26', 2,   10,  null,   '0091: OpenRouter list, Google Vertex global'),
  ('anthropic/claude-opus-5.5',        '2026-12-26', 4,   20,  null,   '0091: OpenRouter list, Google Vertex global'),
  ('mistralai/mistral-large-4-0',      '2026-12-26', 0.7, 2.1, null,   '0091: OpenRouter list, Mistral'),
  ('mistralai/voxtral-small-24b-2507', '2026-12-26', 0.1, 0.3, 3.125,  '0091: OpenRouter list, Mistral; audio $0.0001 a second'),
  ('xiaomi/mimo-v2.6-pro',             '2026-12-26', 0.4, 0.8, 0.4,    '0091: OpenRouter list, DeepInfra and Inworld; audio as text'),
  ('meta/muse-spark-open',             '2026-12-26', 1.25, 4.25, 1.25, '0091: OpenRouter list, Modal, Together and Fireworks; audio as text'),
  ('azure/speech-pronunciation',       '2026-12-26', 0,   0,   11.285, '0091: $1.00 an hour of audio + $0.30 for prosody, not confirmed by Microsoft: check on the Azure invoice')
on conflict do nothing;

revoke execute on function app.speaking_ai_on(), app.has_spoken_answer(uuid), app.stop_spoken_jobs() from public, anon, authenticated;
revoke execute on function public.speaking_ai_on(), public.set_speaking_ai(boolean, text) from public, anon;
grant execute on function public.speaking_ai_on() to authenticated, service_role;
grant execute on function public.set_speaking_ai(boolean, text) to authenticated;

drop function app.p7_patch(regprocedure, text, text);
