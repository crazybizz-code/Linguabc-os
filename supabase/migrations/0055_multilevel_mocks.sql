-- 0055: mocks in the national Multilevel (CEFR) format.
--
-- A session is IELTS (as before) or Multilevel. Multilevel results are
-- scores of 0 to 75 per skill, kept in their own columns next to the IELTS
-- bands; the overall score is the rounded mean of the skills taken, and the
-- CEFR level follows from it (B1 from 38, B2 from 51, C1 from 65).
-- Teachers enter the scaled scores: the official raw-to-scale tables are
-- not published, so the system does not convert raw marks. Online
-- auto-marked tests stay IELTS-only (they convert raw marks to bands).
-- Personal-best coins (0052) compare Multilevel with Multilevel only:
-- +4 points in a skill over the best so far.
--
-- Rollback: supabase/rollback/0055_multilevel_mocks.down.sql

alter table public.mock_sessions
  add column exam text not null default 'ielts' check (exam in ('ielts', 'multilevel')),
  add constraint mock_sessions_multilevel_offline check (exam = 'ielts' or (reading_test_id is null and listening_test_id is null));

alter table public.mock_results
  add column reading_score   smallint check (reading_score   between 0 and 75),
  add column listening_score smallint check (listening_score between 0 and 75),
  add column writing_score   smallint check (writing_score   between 0 and 75),
  add column speaking_score  smallint check (speaking_score  between 0 and 75);

create function app.multilevel_overall(r int, l int, w int, s int) returns int
language sql immutable set search_path = '' as $$
  select case when coalesce(r, l, w, s) is null then null
              else round((coalesce(r, 0) + coalesce(l, 0) + coalesce(w, 0) + coalesce(s, 0))::numeric
                         / ((r is not null)::int + (l is not null)::int + (w is not null)::int + (s is not null)::int))::int end;
$$;
create function app.multilevel_level(p_score int) returns text
language sql immutable set search_path = '' as $$
  select case when p_score is null then null when p_score >= 65 then 'C1' when p_score >= 51 then 'B2'
              when p_score >= 38 then 'B1' else 'below B1' end;
$$;

-- Same columns as 0019, in the same order, then the Multilevel ones.
create or replace view public.mock_result_scores with (security_invoker = true) as
select r.id, r.center_id, r.mock_session_id, r.student_id, r.status, r.reading_band, r.listening_band,
       r.writing_band, r.speaking_band, r.weaknesses, r.notes, r.updated_at, r.released_at, r.reading_raw, r.listening_raw,
       app.overall_band(r.reading_band, r.listening_band, r.writing_band, r.speaking_band) as overall_band,
       r.reading_score, r.listening_score, r.writing_score, r.speaking_score,
       app.multilevel_overall(r.reading_score, r.listening_score, r.writing_score, r.speaking_score) as overall_score,
       app.multilevel_level(app.multilevel_overall(r.reading_score, r.listening_score, r.writing_score, r.speaking_score)) as cefr_level
from public.mock_results r;

-- Staff choose the format before any result is entered.
create function public.set_mock_exam(p_session uuid, p_exam text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.mock_sessions;
begin
  select * into s from public.mock_sessions where id = p_session for update;
  if s.id is null or not app.is_staff(s.center_id) then perform app.forbid(); end if;
  if p_exam not in ('ielts', 'multilevel') then raise exception 'the exam is IELTS or Multilevel'; end if;
  if exists (select 1 from public.mock_results where mock_session_id = p_session and status not in ('pending'))
     or exists (select 1 from public.mock_attempts where mock_session_id = p_session) then
    raise exception 'results are already entered: the format cannot change';
  end if;
  if p_exam = 'multilevel' and (s.reading_test_id is not null or s.listening_test_id is not null) then
    raise exception 'online tests are IELTS only: remove them first';
  end if;
  update public.mock_sessions set exam = p_exam where id = p_session;
end $$;

-- 0019's save_mock_results, plus Multilevel scores (whole numbers 0 to 75).
create or replace function public.save_mock_results(p_session uuid, p_records jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  s public.mock_sessions; r jsonb; v_n int := 0; v_st uuid; v_absent boolean; v_ml boolean; k text; v numeric;
begin
  select * into s from public.mock_sessions where id = p_session;
  if s.id is null or not app.can_run_mock(p_session) then perform app.forbid(); end if;
  if s.status = 'cancelled' then raise exception 'This session was cancelled.'; end if;
  if jsonb_typeof(p_records) <> 'array' then raise exception 'records must be an array'; end if;
  v_ml := s.exam = 'multilevel';

  for r in select * from jsonb_array_elements(p_records) loop
    v_st := (r->>'student_id')::uuid;
    v_absent := coalesce((r->>'absent')::boolean, false);
    if exists (select 1 from public.mock_results where mock_session_id = s.id and student_id = v_st and released_at is not null) then
      continue;  -- released results are final
    end if;
    if v_ml then
      foreach k in array array['reading', 'listening', 'writing', 'speaking'] loop
        v := (r->>k)::numeric;
        if v is not null and (v < 0 or v > 75 or v <> trunc(v)) then
          raise exception 'Multilevel scores are whole numbers from 0 to 75.';
        end if;
      end loop;
      update public.mock_results
         set reading_score   = case when v_absent or not 'reading'   = any(s.modules) then null else (r->>'reading')::smallint end,
             listening_score = case when v_absent or not 'listening' = any(s.modules) then null else (r->>'listening')::smallint end,
             writing_score   = case when v_absent or not 'writing'   = any(s.modules) then null else (r->>'writing')::smallint end,
             speaking_score  = case when v_absent or not 'speaking'  = any(s.modules) then null else (r->>'speaking')::smallint end,
             status = case when v_absent then 'absent'::public.mock_result_status
                           when status = 'absent' then 'pending'::public.mock_result_status else status end
       where mock_session_id = s.id and student_id = v_st;
    else
      update public.mock_results
         set reading_band   = case when v_absent or not 'reading'   = any(s.modules) then null else (r->>'reading')::numeric end,
             listening_band = case when v_absent or not 'listening' = any(s.modules) then null else (r->>'listening')::numeric end,
             writing_band   = case when v_absent or not 'writing'   = any(s.modules) then null else (r->>'writing')::numeric end,
             speaking_band  = case when v_absent or not 'speaking'  = any(s.modules) then null else (r->>'speaking')::numeric end,
             status = case when v_absent then 'absent'::public.mock_result_status
                           when status = 'absent' then 'pending'::public.mock_result_status else status end
       where mock_session_id = s.id and student_id = v_st;
    end if;
    if not found then raise exception 'student % is not in this session', v_st; end if;
    v_n := v_n + 1;
  end loop;
  perform app.refresh_mock_status(s.id);
  return v_n;
end $$;

-- 0019's refresh_mock_status, counting a Multilevel score like a band.
create or replace function app.refresh_mock_status(p_session uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.mock_sessions;
begin
  select * into s from public.mock_sessions where id = p_session;
  update public.mock_results r
     set status = case
           when r.status = 'absent' then 'absent'
           when ((coalesce(r.reading_band, r.reading_score) is not null)::int + (coalesce(r.listening_band, r.listening_score) is not null)::int
               + (coalesce(r.writing_band, r.writing_score) is not null)::int + (coalesce(r.speaking_band, r.speaking_score) is not null)::int) = cardinality(s.modules) then 'completed'
           when coalesce(r.reading_band, r.listening_band, r.writing_band, r.speaking_band,
                         r.reading_score, r.listening_score, r.writing_score, r.speaking_score) is not null then 'in_progress'
           else 'pending' end::public.mock_result_status
   where r.mock_session_id = p_session
     and r.status is distinct from 'absent';
  update public.mock_sessions set status =
    case when not exists (select 1 from public.mock_results where mock_session_id = p_session and status in ('pending','in_progress'))
              and exists (select 1 from public.mock_results where mock_session_id = p_session) then 'completed'::public.mock_status
         when exists (select 1 from public.mock_results where mock_session_id = p_session and status <> 'pending')
              or exists (select 1 from public.mock_attempts where mock_session_id = p_session) then 'in_progress'::public.mock_status
         else 'scheduled'::public.mock_status end
  where id = p_session and status <> 'cancelled';
end $$;

-- 0052's mock coins, with Multilevel personal bests (+4 over the best Multilevel score in the skill).
create or replace function app.coins_on_mock_result() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_version text; v_exam text; v_skill public.skill; v_new numeric; v_prev numeric; v_pb int; v_step numeric;
begin
  if new.released_at is null or new.status <> 'completed' then return null; end if;
  perform app.award_coins(new.center_id, new.student_id, 'mock_completed', new.id,
                          app.coin_rule(new.center_id, 'mock_completed'));
  select version, exam into v_version, v_exam from public.mock_sessions where id = new.mock_session_id;
  if v_version is not null and exists (
       select 1 from public.mock_results r join public.mock_sessions s on s.id = r.mock_session_id
        where r.student_id = new.student_id and r.id <> new.id and r.released_at is not null
          and s.version = v_version and s.exam = v_exam) then
    return null;
  end if;
  v_pb := app.coin_rule(new.center_id, 'personal_best');
  v_step := case when v_exam = 'multilevel' then 4 else 0.5 end;
  foreach v_skill in array array['reading', 'listening', 'writing', 'speaking']::public.skill[] loop
    v_new := case when v_exam = 'multilevel' then
               case v_skill when 'reading' then new.reading_score when 'listening' then new.listening_score
                            when 'writing' then new.writing_score else new.speaking_score end
             else
               case v_skill when 'reading' then new.reading_band when 'listening' then new.listening_band
                            when 'writing' then new.writing_band else new.speaking_band end
             end;
    continue when v_new is null;
    -- a disqualified online attempt (band 0) is neither a personal best nor a baseline
    continue when exists (select 1 from public.mock_attempts a where a.mock_session_id = new.mock_session_id
                           and a.student_id = new.student_id and a.skill = v_skill and a.disqualified_at is not null);
    select max(case when v_exam = 'multilevel' then
                 case v_skill when 'reading' then r.reading_score when 'listening' then r.listening_score
                              when 'writing' then r.writing_score else r.speaking_score end
               else
                 case v_skill when 'reading' then r.reading_band when 'listening' then r.listening_band
                              when 'writing' then r.writing_band else r.speaking_band end
               end)
      into v_prev
      from public.mock_results r
     where r.student_id = new.student_id and r.id <> new.id and r.released_at is not null and r.status = 'completed'
       and not exists (select 1 from public.mock_attempts a where a.mock_session_id = r.mock_session_id
                        and a.student_id = r.student_id and a.skill = v_skill and a.disqualified_at is not null);
    if v_prev is not null and v_new >= v_prev + v_step then
      perform app.award_coins(new.center_id, new.student_id, 'personal_best', new.id, v_pb, v_skill);
    end if;
  end loop;
  return null;
end $$;

revoke execute on function app.multilevel_overall(int, int, int, int), app.multilevel_level(int) from public, anon;
grant execute on function app.multilevel_overall(int, int, int, int), app.multilevel_level(int) to authenticated;
revoke execute on function public.set_mock_exam(uuid, text) from public, anon;
grant execute on function public.set_mock_exam(uuid, text) to authenticated;

-- Multilevel results are announced with their score and level, not a band.
create or replace function app.notify_mock_released() returns trigger
language plpgsql security definer set search_path = '' as $$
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
end $$;
