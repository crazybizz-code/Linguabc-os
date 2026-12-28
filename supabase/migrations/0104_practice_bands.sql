-- 0104: right answers first, and never a band that looks official.
-- A mock's Reading and Listening bands come from the number of right answers through a table of Jamy's own (app.academic_band).
-- IELTS publishes no fixed table: the real conversion changes a little with every test, and most of all for General Training
-- Reading. So every screen shows the right answers first and calls the band an estimated practice band. For that each result
-- also keeps how many questions there were and whether the Reading was Academic or General Training.
-- No band changes. Way back: supabase/rollback/0104_practice_bands.down.sql.

alter table public.mock_results
  add column reading_total int check (reading_total > 0),
  add column listening_total int check (listening_total > 0),
  add column reading_course text check (reading_course in ('ielts_academic', 'ielts_general'));

-- the results that are there: a note on them, not a change of the result (no message to families, no audit entry)
alter table public.mock_results disable trigger user;
update public.mock_results r set reading_total = nullif(a.total, 0), reading_course = (select t.course from public.library_tests t where t.id = a.test_id and t.course in ('ielts_academic', 'ielts_general'))
  from public.mock_attempts a where a.mock_session_id = r.mock_session_id and a.student_id = r.student_id and a.skill = 'reading' and a.submitted_at is not null and r.reading_raw is not null;
update public.mock_results r set listening_total = nullif(a.total, 0)
  from public.mock_attempts a where a.mock_session_id = r.mock_session_id and a.student_id = r.student_id and a.skill = 'listening' and a.submitted_at is not null and r.listening_raw is not null;
alter table public.mock_results enable trigger user;

create function app.p16_patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then raise exception '0104: expected "%" once in %', p_old, p_fn; end if;
  execute replace(v_def, p_old, p_new);
end $$;
select app.p16_patch('app.finalize_attempt(uuid)', 'reading_raw = least(v_raw, 40)', $n$reading_raw = least(v_raw, 40), reading_total = nullif(v_total, 0),
           reading_course = (select t.course from public.library_tests t where t.id = a.test_id and t.course in ('ielts_academic', 'ielts_general'))$n$);
select app.p16_patch('app.finalize_attempt(uuid)', 'listening_raw = least(v_raw, 40)', 'listening_raw = least(v_raw, 40), listening_total = nullif(v_total, 0)');

create or replace view public.mock_result_scores with (security_invoker = true) as
 select id, center_id, mock_session_id, student_id, status, reading_band, listening_band, writing_band, speaking_band, weaknesses, notes, updated_at, released_at, reading_raw, listening_raw,
    app.overall_band(reading_band, listening_band, writing_band, speaking_band) as overall_band,
    reading_score, listening_score, writing_score, speaking_score,
    app.multilevel_overall(reading_score::integer, listening_score::integer, writing_score::integer, speaking_score::integer) as overall_score,
    app.multilevel_level(app.multilevel_overall(reading_score::integer, listening_score::integer, writing_score::integer, speaking_score::integer)) as cefr_level,
    reading_total, listening_total, reading_course
   from public.mock_results r;

-- the parents' bot shows the same, and the message says what kind of band it is
select app.p16_patch('public.tg_child_results(bigint,uuid)', $o$'reading', r.reading_band,$o$, $n$'reading_raw', r.reading_raw, 'reading_total', r.reading_total, 'general', r.reading_course = 'ielts_general',
                 'listening_raw', r.listening_raw, 'listening_total', r.listening_total, 'reading', r.reading_band,$n$);
select app.p16_patch('app.notify_mock_released()', '%s: overall band %s.', '%s: practice band %s (not an official IELTS result).');
drop function app.p16_patch(regprocedure, text, text);
