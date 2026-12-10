-- Rollback for 0058_coin_prizes.sql. Expired coins come back (the expiry
-- rows are removed); fee-discount credits already given stay on the invoices.
-- Postgres cannot drop an enum value, so coin_kind is rebuilt without 'expiry'.
begin;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.unschedule('coin-expiry'); end if;
end $$;
drop function public.coins_expiring(uuid);
drop function app.run_coin_expiry();
drop function app.expire_coins(uuid, date);
drop function app.coins_past(uuid, timestamptz);
drop function public.save_shop_item(uuid, text, int, uuid, int, text, boolean, int);
create function public.save_shop_item(p_center uuid, p_name text, p_price int, p_item uuid default null,
                                      p_stock int default null, p_description text default null, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'name the prize'; end if;
  if p_price is null or p_price not between 1 and 100000 then raise exception 'price is 1 to 100000 coins'; end if;
  if p_stock is not null and p_stock < 0 then raise exception 'stock cannot be negative'; end if;
  if p_item is null then
    insert into public.coin_shop_items (center_id, name, description, price, stock, active)
    values (p_center, trim(p_name), nullif(trim(p_description), ''), p_price, p_stock, coalesce(p_active, true))
    returning id into v_id;
  else
    update public.coin_shop_items set name = trim(p_name), description = nullif(trim(p_description), ''),
           price = p_price, stock = p_stock, active = coalesce(p_active, true)
     where id = p_item and center_id = p_center returning id into v_id;
    if v_id is null then perform app.forbid(); end if;
  end if;
  return v_id;
end $$;
revoke execute on function public.save_shop_item(uuid, text, int, uuid, int, text, boolean) from public, anon;
grant execute on function public.save_shop_item(uuid, text, int, uuid, int, text, boolean) to authenticated;

create or replace function public.request_prize(p_item uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_i public.coin_shop_items; v_student uuid; v_balance int; v_id uuid;
begin
  select * into v_i from public.coin_shop_items where id = p_item for update;
  if v_i.id is null then perform app.forbid(); end if;
  select s.id into v_student from public.students s join public.memberships m on m.id = s.membership_id
   where s.center_id = v_i.center_id and m.user_id = auth.uid() and m.status = 'active';
  if v_student is null then perform app.forbid(); end if;
  if not (select coins_enabled from public.centers where id = v_i.center_id) then raise exception 'coins are switched off for this centre'; end if;
  if not v_i.active then raise exception 'this prize is not available'; end if;
  if v_i.stock is not null and v_i.stock < 1 then raise exception 'out of stock'; end if;
  perform pg_advisory_xact_lock(hashtextextended('coins:' || v_student::text, 0));
  select coalesce(sum(amount), 0) into v_balance from public.coin_ledger where student_id = v_student;
  if v_balance < v_i.price then raise exception 'not enough coins: % of %', v_balance, v_i.price; end if;
  insert into public.coin_redemptions (center_id, student_id, item_id, item_name, price)
  values (v_i.center_id, v_student, v_i.id, v_i.name, v_i.price) returning id into v_id;
  insert into public.coin_ledger (center_id, student_id, amount, kind, ref_id)
  values (v_i.center_id, v_student, -v_i.price, 'redemption', v_id);
  if v_i.stock is not null then update public.coin_shop_items set stock = stock - 1 where id = v_i.id; end if;
  perform app.notify(v_i.center_id,
    array(select m.id from public.memberships m where m.center_id = v_i.center_id and m.status = 'active' and m.role in ('owner', 'admin')),
    'prize_requested', 'Prize requested', v_i.name, jsonb_build_object('redemption_id', v_id, 'item', v_i.name, 'price', v_i.price));
  return v_id;
end $$;

create or replace function public.decide_prize(p_redemption uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.coin_redemptions; v_me uuid;
begin
  select * into v from public.coin_redemptions where id = p_redemption for update;
  if v.id is null or not app.is_staff(v.center_id) then perform app.forbid(); end if;
  if v.status <> 'requested' then raise exception 'already decided'; end if;
  if not p_approve and (p_note is null or length(trim(p_note)) < 3) then raise exception 'give a reason'; end if;
  v_me := app.my_staff_membership(v.center_id);
  update public.coin_redemptions set status = case when p_approve then 'approved' else 'rejected' end::public.redemption_status,
         decided_by = v_me, decided_at = now(), note = nullif(trim(p_note), '') where id = v.id;
  if not p_approve then
    insert into public.coin_ledger (center_id, student_id, amount, kind, ref_id, note, created_by)
    values (v.center_id, v.student_id, v.price, 'refund', v.id, left(trim(p_note), 300), v_me);
    update public.coin_shop_items set stock = stock + 1 where id = v.item_id and stock is not null;
  end if;
end $$;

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
    elsif k in ('streak_4', 'streak_8') then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 1000 or (v::text)::numeric <> trunc((v::text)::numeric) then
        raise exception '% must be a whole number from 0 to 1000', k;
      end if;
    elsif k = 'streak_freezes' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not in (0, 1, 2, 3, 4) then raise exception 'free misses are 0 to 4 a month'; end if;
    elsif k = 'manual_weekly_cap' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 10000 then raise exception 'the weekly cap is 0 to 10000'; end if;
    else
      raise exception 'unknown coin rule %', k;
    end if;
  end loop;
  update public.centers set coins_enabled = p_enabled, coin_rules = coin_rules || p_rules where id = p_center;
end $$;

create or replace function public.group_coin_ranking(p_group uuid, p_month date default null)
returns table (student_id uuid, name text, earned int, rank int, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_g public.groups; v_from timestamptz; v_to timestamptz; v_full boolean;
begin
  select * into v_g from public.groups where id = p_group;
  if v_g.id is null or not app.can_see_group(p_group) then perform app.forbid(); end if;
  if (select coin_rules->>'ranking' from public.centers where id = v_g.center_id) = 'off'
     and not app.is_staff(v_g.center_id) and not app.is_mentor_of_group(p_group) then
    return;
  end if;
  v_full := app.is_staff(v_g.center_id) or app.is_mentor_of_group(p_group);
  v_from := coalesce(date_trunc('month', p_month), date_trunc('month', now() at time zone 'Asia/Tashkent')) at time zone 'Asia/Tashkent';
  v_to := (v_from at time zone 'Asia/Tashkent' + interval '1 month') at time zone 'Asia/Tashkent';
  return query
  with m as (
    select e.student_id, s.full_name from public.enrollments e join public.students s on s.id = e.student_id
     where e.group_id = p_group and e.status = 'active'
  ), x as (
    select m.student_id, m.full_name,
           coalesce((select sum(l.amount) from public.coin_ledger l
                      where l.student_id = m.student_id and l.kind not in ('redemption', 'refund')
                        and l.created_at >= v_from and l.created_at < v_to), 0)::int as earned
    from m
  )
  select x.student_id,
         case when v_full or x.student_id in (select app.my_student_ids()) then x.full_name
              else split_part(x.full_name, ' ', 1) end,
         x.earned, (rank() over (order by x.earned desc))::int,
         x.student_id in (select app.my_student_ids())
  from x order by x.earned desc, x.full_name;
end $$;

create or replace function public.reverse_coins(p_entry uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.coin_ledger; v_id uuid;
begin
  select * into v from public.coin_ledger where id = p_entry for update;
  if v.id is null or not app.is_staff(v.center_id) then perform app.forbid(); end if;
  if v.kind in ('reversal', 'redemption', 'refund') then raise exception 'this entry cannot be reversed'; end if;
  if exists (select 1 from public.coin_ledger where reverses = p_entry) then raise exception 'already reversed'; end if;
  if p_note is null or length(trim(p_note)) < 3 then raise exception 'give a reason'; end if;
  perform pg_advisory_xact_lock(hashtextextended('coins:' || v.student_id::text, 0));
  if v.amount > 0 and (select coalesce(sum(amount), 0) from public.coin_ledger where student_id = v.student_id) < v.amount then
    raise exception 'already spent: the student has fewer coins than this award';
  end if;
  insert into public.coin_ledger (center_id, student_id, amount, kind, reverses, note, created_by)
  values (v.center_id, v.student_id, -v.amount, 'reversal', v.id, left(trim(p_note), 300), app.my_staff_membership(v.center_id))
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.send_weekly_reports(p_center uuid, p_week_end date)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_tz text; v_coins boolean; v_from timestamptz; v_to timestamptz; v_week text; r record; v_parents uuid[]; v_sent int := 0;
begin
  select timezone, coins_enabled into v_tz, v_coins from public.centers where id = p_center and weekly_report;
  if v_tz is null then return 0; end if;
  v_from := (p_week_end - 6)::timestamp at time zone v_tz;
  v_to := (p_week_end + 1)::timestamp at time zone v_tz;
  v_week := (p_week_end - 6)::text;
  for r in
    select s.id, s.full_name,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id
        where a.student_id = s.id and l.status = 'held' and l.starts_at >= v_from and l.starts_at < v_to)::int as marked,
      (select count(*) from public.attendance_records a join public.lessons l on l.id = a.lesson_id
        where a.student_id = s.id and a.status in ('present', 'late') and l.status = 'held' and l.starts_at >= v_from and l.starts_at < v_to)::int as attended,
      (select count(*) from public.submissions sb join public.homework h on h.id = sb.homework_id
        where sb.student_id = s.id and h.due_at >= v_from and h.due_at < v_to)::int as hw_due,
      (select count(*) from public.submissions sb join public.homework h on h.id = sb.homework_id
        where sb.student_id = s.id and h.due_at >= v_from and h.due_at < v_to and sb.status in ('submitted', 'reviewed'))::int as hw_done,
      case when v_coins then (select coalesce(sum(c.amount), 0) from public.coin_ledger c
        where c.student_id = s.id and c.kind not in ('redemption', 'refund') and c.created_at >= v_from and c.created_at < v_to) end::int as coins,
      m.name as mock_name, m.overall_band, m.overall_score, m.cefr_level
    from public.students s
    left join lateral (
      select ms.name, x.overall_band, x.overall_score, x.cefr_level from public.mock_result_scores x
      join public.mock_sessions ms on ms.id = x.mock_session_id
      where x.student_id = s.id and x.status = 'completed' and x.released_at >= v_from and x.released_at < v_to
      order by x.released_at desc limit 1) m on true
    where s.center_id = p_center and s.status = 'active'
    order by s.id
  loop
    continue when r.marked = 0 and r.hw_due = 0 and r.mock_name is null;
    select coalesce(array_agg(distinct g.membership_id), '{}') into v_parents from public.guardians g
     where g.student_id = r.id and g.membership_id is not null
       and not exists (select 1 from public.notifications n where n.recipient_id = g.membership_id
                        and n.data->>'kind' = 'weekly_report' and n.data->>'student_id' = r.id::text and n.data->>'week' = v_week);
    continue when cardinality(v_parents) = 0;
    -- Uzbek text for Telegram (parents use Uzbek by default); the portal renders its own language from data.
    perform app.notify(p_center, v_parents, 'weekly_report', 'Haftalik hisobot: ' || r.full_name,
      concat_ws(' · ',
        case when r.marked > 0 then format('Darslar: %s/%s', r.attended, r.marked) end,
        case when r.hw_due > 0 then format('Uy vazifasi: %s/%s', r.hw_done, r.hw_due) end,
        case when r.coins is not null and r.coins <> 0 then format('Tangalar: %s', r.coins) end,
        case when r.overall_band is not null then format('%s: %s', r.mock_name, r.overall_band)
             when r.overall_score is not null then format('%s: %s (%s)', r.mock_name, r.overall_score, r.cefr_level) end),
      jsonb_build_object('student', r.full_name, 'student_id', r.id, 'week', v_week,
        'attended', r.attended, 'lessons', r.marked, 'hw_done', r.hw_done, 'hw_due', r.hw_due, 'coins', r.coins,
        'mock', r.mock_name, 'band', r.overall_band, 'score', r.overall_score, 'level', r.cefr_level));
    v_sent := v_sent + cardinality(v_parents);
  end loop;
  return v_sent;
end $$;

alter table public.coin_redemptions drop constraint coin_redemptions_credit_fkey;
alter table public.coin_redemptions drop column credit_id, drop column fee_percent;
alter table public.invoice_credits drop constraint invoice_credits_id_center_key;
alter table public.coin_shop_items drop column fee_percent;

alter table public.coin_ledger disable trigger coin_ledger_never_edited;
delete from public.coin_ledger where kind = 'expiry';
alter table public.coin_ledger enable trigger coin_ledger_never_edited;

drop view public.coin_balances;
drop index public.coin_ledger_award_once;
drop function app.unaward_coins(uuid, public.coin_kind, uuid);
drop function app.award_coins(uuid, uuid, public.coin_kind, uuid, int, public.skill);
alter table public.coin_ledger drop constraint coin_ledger_check, drop constraint coin_ledger_check1, drop constraint coin_ledger_check2;
alter type public.coin_kind rename to coin_kind_0058;
create type public.coin_kind as enum (
  'attendance', 'homework_on_time', 'homework_score', 'mock_completed', 'personal_best',
  'manual', 'redemption', 'refund', 'reversal', 'streak');
alter table public.coin_ledger alter column kind type public.coin_kind using kind::text::public.coin_kind;
drop type public.coin_kind_0058;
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

update public.centers set coin_rules = coin_rules - 'expiry_months' - 'fee_prize_cap';
alter table public.centers alter column coin_rules set default '{
    "attendance": 2, "homework_on_time": 5, "homework_score": 3, "homework_score_min": 70,
    "mock_completed": 10, "personal_best": 20, "manual_weekly_cap": 100, "ranking": "group",
    "streak_4": 15, "streak_8": 30, "streak_freezes": 2}';
commit;
