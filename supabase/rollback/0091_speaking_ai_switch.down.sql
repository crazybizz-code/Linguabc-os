-- Rollback of 0091_speaking_ai_switch. Restores the schema exactly as it was
-- after 0090 (checked by supabase/tests/49_speaking_switch.sh). The app may
-- stay: without the switch it treats AI speaking marks as off, but the
-- DATABASE NO LONGER REFUSES THEM: homework with recordings is queued for
-- the pinned release again. To keep speaking with mentors, leave
-- AI_SPEAKING_EXAM_OPENROUTER_API_KEY unset or AI_STUDENT_PRIVACY unconfirmed.
--
-- DATA LOSS: the switch itself, and the list prices added here. Marks, jobs
-- that were stopped, costs and the audit log stay.
create function app.p7_patch(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then
    raise exception '0091 rollback: expected exactly one "%" in %, found %', p_old, p_fn, v_n;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

do $p$ begin
  perform app.p7_patch('app.enqueue_assessment()', $o$
  if not app.speaking_ai_on() and app.has_spoken_answer(new.id) then return null; end if;$o$, '');
  perform app.p7_patch('public.retry_assessment(uuid)', $o$  if not app.speaking_ai_on() and app.has_spoken_answer(s.id) then
    raise exception 'AI does not mark speaking yet. Listen to the recordings and mark this work yourself.';
  end if;
$o$, '');
  perform app.p7_patch('public.assessment_call_start(uuid, uuid, text, text, int, int, boolean, int)', $o$  if not app.speaking_ai_on() and app.has_spoken_answer(j.submission_id) then
    update public.assessment_jobs set status = 'cancelled', last_error = 'speaking_off', finished_at = now(), lease_token = null, lease_until = null where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
$o$, '');
  perform app.p7_patch('public.ai_total()', $o$ 'speaking_on', t.speaking_on,$o$, '');
end $p$;

drop function public.set_speaking_ai(boolean, text);
drop function public.speaking_ai_on();
drop function app.stop_spoken_jobs();
drop function app.has_spoken_answer(uuid);
drop function app.speaking_ai_on();
alter table app.ai_total drop column speaking_on;
delete from public.ai_model_prices where source like '0091:%';
drop function app.p7_patch(regprocedure, text, text);
