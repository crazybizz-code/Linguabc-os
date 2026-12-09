-- Undo 0055. Multilevel scores are lost: export them first.
begin;
create or replace function app.notify_mock_released() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_overall numeric;
begin
  if new.released_at is null or old.released_at is not null or new.status <> 'completed' then return new; end if;
  select name into v_name from public.mock_sessions where id = new.mock_session_id;
  v_overall := app.overall_band(new.reading_band, new.listening_band, new.writing_band, new.speaking_band);
  perform app.notify(new.center_id, app.family_of(new.student_id), 'mock_released', 'Mock results',
    format('%s: overall band %s.', v_name, coalesce(v_overall::text, '—')),
    jsonb_build_object('name', v_name, 'session_id', new.mock_session_id, 'student_id', new.student_id, 'overall', v_overall));
  return new;
end $$;
drop function public.set_mock_exam(uuid, text);
-- earlier definitions (0019, 0052)
create or replace function public.save_mock_results(p_session uuid, p_records jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  s public.mock_sessions; r jsonb; v_n int := 0; v_st uuid; v_absent boolean;
begin
  select * into s from public.mock_sessions where id = p_session;
  if s.id is null or not app.can_run_mock(p_session) then perform app.forbid(); end if;
  if s.status = 'cancelled' then raise exception 'This session was cancelled.'; end if;
  if jsonb_typeof(p_records) <> 'array' then raise exception 'records must be an array'; end if;

  for r in select * from jsonb_array_elements(p_records) loop
    v_st := (r->>'student_id')::uuid;
    v_absent := coalesce((r->>'absent')::boolean, false);
    if exists (select 1 from public.mock_results where mock_session_id = s.id and student_id = v_st and released_at is not null) then
      continue;  -- released results are final
    end if;
    update public.mock_results
       set reading_band   = case when v_absent or not 'reading'   = any(s.modules) then null else (r->>'reading')::numeric end,
           listening_band = case when v_absent or not 'listening' = any(s.modules) then null else (r->>'listening')::numeric end,
           writing_band   = case when v_absent or not 'writing'   = any(s.modules) then null else (r->>'writing')::numeric end,
           speaking_band  = case when v_absent or not 'speaking'  = any(s.modules) then null else (r->>'speaking')::numeric end,
           status = case when v_absent then 'absent'::public.mock_result_status
                         when status = 'absent' then 'pending'::public.mock_result_status else status end
     where mock_session_id = s.id and student_id = v_st;
    if not found then raise exception 'student % is not in this session', v_st; end if;
    v_n := v_n + 1;
  end loop;
  perform app.refresh_mock_status(s.id);
  return v_n;
end $$;

create or replace function app.refresh_mock_status(p_session uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.mock_sessions;
begin
  select * into s from public.mock_sessions where id = p_session;
  update public.mock_results r
     set status = case
           when r.status = 'absent' then 'absent'
           when ((r.reading_band is not null)::int + (r.listening_band is not null)::int
               + (r.writing_band is not null)::int + (r.speaking_band is not null)::int) = cardinality(s.modules) then 'completed'
           when coalesce(r.reading_band, r.listening_band, r.writing_band, r.speaking_band) is not null then 'in_progress'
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

create or replace function app.coins_on_mock_result() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_version text; v_skill public.skill; v_band numeric; v_prev numeric; v_pb int;
begin
  if new.released_at is null or new.status <> 'completed' then return null; end if;
  perform app.award_coins(new.center_id, new.student_id, 'mock_completed', new.id,
                          app.coin_rule(new.center_id, 'mock_completed'));
  select version into v_version from public.mock_sessions where id = new.mock_session_id;
  -- the same mock version taken again earns no personal best
  if v_version is not null and exists (
       select 1 from public.mock_results r join public.mock_sessions s on s.id = r.mock_session_id
        where r.student_id = new.student_id and r.id <> new.id and r.released_at is not null and s.version = v_version) then
    return null;
  end if;
  v_pb := app.coin_rule(new.center_id, 'personal_best');
  foreach v_skill in array array['reading', 'listening', 'writing', 'speaking']::public.skill[] loop
    v_band := case v_skill when 'reading' then new.reading_band when 'listening' then new.listening_band
                           when 'writing' then new.writing_band else new.speaking_band end;
    continue when v_band is null;
    select max(case v_skill when 'reading' then r.reading_band when 'listening' then r.listening_band
                            when 'writing' then r.writing_band else r.speaking_band end)
      into v_prev
      from public.mock_results r
     where r.student_id = new.student_id and r.id <> new.id and r.released_at is not null and r.status = 'completed';
    if v_prev is not null and v_band >= v_prev + 0.5 then
      perform app.award_coins(new.center_id, new.student_id, 'personal_best', new.id, v_pb, v_skill);
    end if;
  end loop;
  return null;
end $$;

drop view public.mock_result_scores;
drop function app.multilevel_level(int);
drop function app.multilevel_overall(int, int, int, int);
alter table public.mock_results drop column speaking_score, drop column writing_score, drop column listening_score, drop column reading_score;
alter table public.mock_sessions drop constraint mock_sessions_multilevel_offline, drop column exam;
create view public.mock_result_scores with (security_invoker = true) as
select r.*, app.overall_band(r.reading_band, r.listening_band, r.writing_band, r.speaking_band) as overall_band
from public.mock_results r;
revoke all on public.mock_result_scores from anon;
grant select on public.mock_result_scores to authenticated;
commit;
