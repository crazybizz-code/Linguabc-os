-- Way back from 0104_practice_bands. Only the added notes on each result go (questions in the test, Academic or
-- General Training); they can be worked out again from the attempts. No band and no right answer changes.
drop view public.mock_result_scores;
create view public.mock_result_scores with (security_invoker = true) as
 select id, center_id, mock_session_id, student_id, status, reading_band, listening_band, writing_band, speaking_band, weaknesses, notes, updated_at, released_at, reading_raw, listening_raw,
    app.overall_band(reading_band, listening_band, writing_band, speaking_band) as overall_band,
    reading_score, listening_score, writing_score, speaking_score,
    app.multilevel_overall(reading_score::integer, listening_score::integer, writing_score::integer, speaking_score::integer) as overall_score,
    app.multilevel_level(app.multilevel_overall(reading_score::integer, listening_score::integer, writing_score::integer, speaking_score::integer)) as cefr_level
   from public.mock_results r;
revoke all on public.mock_result_scores from anon;
set local check_function_bodies = off;

CREATE OR REPLACE FUNCTION app.finalize_attempt(p_attempt uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.mock_attempts; v_q jsonb; v_k jsonb; v_m jsonb; v_raw int; v_total int; v_band numeric;
begin
  select * into a from public.mock_attempts where id = p_attempt for update;
  if a.id is null or a.submitted_at is not null then return; end if;
  select coalesce(jsonb_agg(q order by s.o, t.o), '[]') into v_q
  from public.library_tests lt,
       jsonb_array_elements(lt.sections) with ordinality s(sec, o),
       jsonb_array_elements(coalesce(s.sec->'questions', '[]')) with ordinality t(q, o)
  where lt.id = a.test_id;
  select answers into v_k from public.library_test_keys where test_id = a.test_id;
  v_m := app.mark_map(v_q, coalesce(v_k, '{}'), a.answers);
  select coalesce(sum((x.value->>'earned')::int), 0), coalesce(sum((x.value->>'total')::int), 0)
    into v_raw, v_total from jsonb_each(v_m) x;
  v_band := app.objective_band(a.skill::text, (select course from public.library_tests where id = a.test_id), v_raw, v_total);
  update public.mock_attempts
     set submitted_at = now(), raw_score = v_raw, total = v_total, band = v_band, marks = v_m
   where id = a.id;
  if a.skill = 'reading' then
    update public.mock_results set reading_band = v_band, reading_raw = least(v_raw, 40)
     where mock_session_id = a.mock_session_id and student_id = a.student_id;
  else
    update public.mock_results set listening_band = v_band, listening_raw = least(v_raw, 40)
     where mock_session_id = a.mock_session_id and student_id = a.student_id;
  end if;
  perform app.refresh_mock_status(a.mock_session_id);
end $function$;

CREATE OR REPLACE FUNCTION app.notify_mock_released()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_name text; v_exam text; v_overall numeric; v_score int; v_level text;
begin
  if new.released_at is null or old.released_at is not null or new.status <> 'completed' then return new; end if;
  select name, exam into v_name, v_exam from public.mock_sessions where id = new.mock_session_id;
  if v_exam = 'multilevel' then
    v_score := app.multilevel_overall(new.reading_score, new.listening_score, new.writing_score, new.speaking_score);
    v_level := app.multilevel_level(v_score);
    perform app.notify(new.center_id, app.family_of(new.student_id), 'mock_released', 'Mock results',
      format('%s: %s (%s).', v_name, coalesce(v_score::text, '—'), coalesce(v_level, '—')),
      jsonb_build_object('name', v_name, 'session_id', new.mock_session_id, 'student_id', new.student_id,
                         'score', v_score, 'level', v_level));
    return new;
  end if;
  v_overall := app.overall_band(new.reading_band, new.listening_band, new.writing_band, new.speaking_band);
  perform app.notify(new.center_id, app.family_of(new.student_id), 'mock_released', 'Mock results',
    format('%s: overall band %s.', v_name, coalesce(v_overall::text, '—')),
    jsonb_build_object('name', v_name, 'session_id', new.mock_session_id, 'student_id', new.student_id, 'overall', v_overall));
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.tg_child_results(p_tg_user bigint, p_student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.tg_guard(p_tg_user, p_student);
  return jsonb_build_object(
    'mocks', coalesce((
      select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('name', ms.name, 'at', ms.scheduled_at, 'status', r.status,
                 'reading', r.reading_band, 'listening', r.listening_band, 'writing', r.writing_band,
                 'speaking', r.speaking_band, 'overall', r.overall_band) as x
        from public.mock_result_scores r join public.mock_sessions ms on ms.id = r.mock_session_id
        where r.student_id = p_student and r.released_at is not null
        order by ms.scheduled_at desc limit 5) t), '[]'),
    'homework_avg_30d', (select round(avg(sb.score)) from public.submissions sb
                         where sb.student_id = p_student and sb.status in ('submitted','reviewed')
                           and sb.score is not null and sb.submitted_at >= now() - interval '30 days'),
    'homework_done_30d', (select jsonb_build_object('set', count(*), 'done', count(sb.id) filter (where sb.status in ('submitted','reviewed') or sb.attempt > 1))
                          from public.homework h
                          left join public.submissions sb on sb.homework_id = h.id and sb.student_id = p_student
                          where h.group_id in (select e.group_id from public.enrollments e where e.student_id = p_student and e.status = 'active') and app.homework_expected(h.id, p_student)
                            and h.due_at >= now() - interval '30 days' and h.due_at < now()));
end $function$;
alter table public.mock_results drop column reading_total, drop column listening_total, drop column reading_course;
