-- Rollback for 0057_streaks.sql. Removes streak bonuses from the coin ledger,
-- so students lose those coins. Postgres cannot drop an enum value, so the
-- coin_kind type is rebuilt without 'streak'.
begin;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.unschedule('study-weeks'); end if;
end $$;
drop function public.student_streak(uuid);
drop function app.run_study_weeks();
drop function app.close_study_week(uuid, date);
drop table public.study_weeks;

alter table public.coin_ledger disable trigger coin_ledger_never_edited;
delete from public.coin_ledger where reverses in (select id from public.coin_ledger where kind = 'streak');
delete from public.coin_ledger where kind = 'streak';
alter table public.coin_ledger enable trigger coin_ledger_never_edited;

drop view public.coin_balances;
drop index public.coin_ledger_award_once;
drop function app.unaward_coins(uuid, public.coin_kind, uuid);
drop function app.award_coins(uuid, uuid, public.coin_kind, uuid, int, public.skill);
alter table public.coin_ledger drop constraint coin_ledger_check, drop constraint coin_ledger_check1, drop constraint coin_ledger_check2;
alter type public.coin_kind rename to coin_kind_0057;
create type public.coin_kind as enum (
  'attendance', 'homework_on_time', 'homework_score', 'mock_completed', 'personal_best',
  'manual', 'redemption', 'refund', 'reversal');
alter table public.coin_ledger alter column kind type public.coin_kind using kind::text::public.coin_kind;
drop type public.coin_kind_0057;
alter table public.coin_ledger
  add constraint coin_ledger_check check ((kind = 'reversal') = (reverses is not null)),
  add constraint coin_ledger_check1 check ((kind = 'personal_best') = (skill is not null)),
  add constraint coin_ledger_check2 check (kind not in ('manual', 'reversal') or note is not null);
create unique index coin_ledger_award_once on public.coin_ledger (student_id, kind, ref_id, coalesce(skill, 'reading'::public.skill))
  where kind in ('homework_on_time', 'homework_score', 'mock_completed', 'personal_best');
create view public.coin_balances with (security_invoker = true) as
select l.center_id, l.student_id, sum(l.amount)::int as balance,
       coalesce(sum(l.amount) filter (where l.kind not in ('redemption', 'refund')), 0)::int as earned
from public.coin_ledger l group by l.center_id, l.student_id;
revoke all on public.coin_balances from anon;
grant select on public.coin_balances to authenticated;

create function app.award_coins(p_center uuid, p_student uuid, p_kind public.coin_kind, p_ref uuid,
                                p_amount int, p_skill public.skill default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_amount, 0) <= 0 then return; end if;
  insert into public.coin_ledger (center_id, student_id, amount, kind, ref_id, skill)
  values (p_center, p_student, p_amount, p_kind, p_ref, p_skill)
  on conflict (student_id, kind, ref_id, coalesce(skill, 'reading'::public.skill))
    where kind in ('homework_on_time', 'homework_score', 'mock_completed', 'personal_best')
    do nothing;
end $$;

create function app.unaward_coins(p_student uuid, p_kind public.coin_kind, p_ref uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.coin_ledger;
begin
  select * into v from public.coin_ledger l
   where l.student_id = p_student and l.kind = p_kind and l.ref_id = p_ref
     and not exists (select 1 from public.coin_ledger r where r.reverses = l.id);
  if v.id is null then return; end if;
  insert into public.coin_ledger (center_id, student_id, amount, kind, reverses, note)
  values (v.center_id, v.student_id, -v.amount, 'reversal', v.id,
          case p_kind when 'attendance' then 'attendance corrected' else 'score corrected' end);
end $$;
revoke execute on function app.award_coins(uuid, uuid, public.coin_kind, uuid, int, public.skill),
  app.unaward_coins(uuid, public.coin_kind, uuid) from public, anon, authenticated;

create or replace function public.set_coin_rules(p_center uuid, p_enabled boolean, p_rules jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb;
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  if p_enabled is null or p_rules is null or jsonb_typeof(p_rules) <> 'object' then raise exception 'choose the coin rules'; end if;
  for k, v in select * from jsonb_each(p_rules) loop
    if k = 'ranking' then
      if v #>> '{}' not in ('group', 'off') then raise exception 'ranking is group or off'; end if;
    elsif k in ('attendance', 'homework_on_time', 'homework_score', 'mock_completed', 'personal_best') then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 1000 or (v::text)::numeric <> trunc((v::text)::numeric) then
        raise exception '% must be a whole number from 0 to 1000', k;
      end if;
    elsif k = 'homework_score_min' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 100 then raise exception 'the homework bar is 0 to 100'; end if;
    elsif k = 'manual_weekly_cap' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 10000 then raise exception 'the weekly cap is 0 to 10000'; end if;
    else
      raise exception 'unknown coin rule %', k;
    end if;
  end loop;
  update public.centers set coins_enabled = p_enabled, coin_rules = coin_rules || p_rules where id = p_center;
end $$;

update public.centers set coin_rules = coin_rules - 'streak_4' - 'streak_8' - 'streak_freezes';
alter table public.centers alter column coin_rules set default '{
    "attendance": 2, "homework_on_time": 5, "homework_score": 3, "homework_score_min": 70,
    "mock_completed": 10, "personal_best": 20, "manual_weekly_cap": 100, "ranking": "group"}';
commit;
