-- 0058: coins expire, and prizes can be a fee discount.
--
-- Expiry: coins not spent within expiry_months (default 6, 0 = never) of
-- being earned expire on the 1st of the month. Spending uses the oldest coins
-- first, so a student who spends regularly loses nothing. Expired coins are an
-- 'expiry' ledger row and do not lower "earned", rankings or the weekly report.
-- Students see how many coins expire on the next 1st.
--
-- Fee discounts: a shop item can carry fee_percent. When an admin hands it
-- over, the newest invoice still owing gets an invoice credit (reason
-- 'promotion') of that share of the invoice, never more than what is owed.
-- A student can take at most fee_prize_cap percent (default 10) in fee
-- discounts a calendar month; the owner sets the cap, up to 50.
--
-- Rollback: supabase/rollback/0058_coin_prizes.down.sql

alter type public.coin_kind add value 'expiry';

alter table public.centers alter column coin_rules set default '{
    "attendance": 2, "homework_on_time": 5, "homework_score": 3, "homework_score_min": 70,
    "mock_completed": 10, "personal_best": 20, "manual_weekly_cap": 100, "ranking": "group",
    "streak_4": 15, "streak_8": 30, "streak_freezes": 2, "expiry_months": 6, "fee_prize_cap": 10}';
update public.centers set coin_rules = '{"expiry_months": 6, "fee_prize_cap": 10}'::jsonb || coin_rules;

alter table public.coin_shop_items add column fee_percent smallint check (fee_percent between 1 and 50);
-- the discount is copied at request time: editing the prize later changes nothing already asked for
alter table public.coin_redemptions
  add column fee_percent smallint check (fee_percent between 1 and 50),
  add column credit_id uuid;
alter table public.invoice_credits add constraint invoice_credits_id_center_key unique (id, center_id);
alter table public.coin_redemptions add constraint coin_redemptions_credit_fkey
  foreign key (credit_id, center_id) references public.invoice_credits(id, center_id);

create or replace view public.coin_balances with (security_invoker = true) as
select l.center_id, l.student_id, sum(l.amount)::int as balance,
       -- compared as text: a new enum value cannot be used in the transaction that adds it
       coalesce(sum(l.amount) filter (where l.kind::text not in ('redemption', 'refund', 'expiry')), 0)::int as earned
from public.coin_ledger l group by l.center_id, l.student_id;

-- --------------------------------------------------------------- expiry
-- Coins earned before p_cutoff that later spending has not used up.
-- An award and its reversal cancel out and are both left out; a refund
-- cancels the spending of its prize request. Spending is prizes (net of
-- refunds), staff deductions and earlier expiry.
create function app.coins_past(p_student uuid, p_cutoff timestamptz)
returns int language sql stable security definer set search_path = '' as $$
  select greatest(
    coalesce(sum(l.amount) filter (where l.amount > 0 and l.kind <> 'refund' and l.created_at < p_cutoff), 0)
    + coalesce(sum(l.amount) filter (where l.amount < 0 or l.kind = 'refund'), 0), 0)::int
  from public.coin_ledger l
  where l.student_id = p_student and l.kind <> 'reversal'
    and not exists (select 1 from public.coin_ledger r where r.reverses = l.id);
$$;

create function app.expire_coins(p_center uuid, p_today date)
returns int language plpgsql security definer set search_path = '' as $$
declare v_tz text; v_months int; v_cutoff timestamptz; r record; v_amount int; v_n int := 0;
begin
  select timezone, coalesce((coin_rules->>'expiry_months')::int, 6) into v_tz, v_months
    from public.centers where id = p_center and coins_enabled;
  if v_tz is null or v_months = 0 then return 0; end if;
  v_cutoff := (p_today - make_interval(months => v_months))::timestamp at time zone v_tz;
  for r in select distinct l.student_id from public.coin_ledger l where l.center_id = p_center and l.created_at < v_cutoff loop
    perform pg_advisory_xact_lock(hashtextextended('coins:' || r.student_id::text, 0));
    v_amount := app.coins_past(r.student_id, v_cutoff);
    continue when v_amount <= 0;
    insert into public.coin_ledger (center_id, student_id, amount, kind, note)
    values (p_center, r.student_id, -v_amount, 'expiry', format('earned before %s', (p_today - make_interval(months => v_months))::date));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create function app.run_coin_expiry()
returns int language plpgsql security definer set search_path = '' as $$
declare c record; v_today date; v_total int := 0;
begin
  for c in select id, timezone from public.centers where coins_enabled loop
    v_today := (now() at time zone c.timezone)::date;
    continue when extract(day from v_today) <> 1;
    begin
      v_total := v_total + app.expire_coins(c.id, v_today);
    exception when others then
      raise warning 'run_coin_expiry: centre % failed: %', c.id, sqlerrm;
    end;
  end loop;
  return v_total;
end $$;

-- How many of a student's coins expire on the next 1st, and when.
create function public.coins_expiring(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_tz text; v_months int; v_next date; v_amount int;
begin
  if not app.can_see_student(p_student) then perform app.forbid(); end if;
  select c.timezone, coalesce((c.coin_rules->>'expiry_months')::int, 6) into v_tz, v_months
    from public.students s join public.centers c on c.id = s.center_id where s.id = p_student and c.coins_enabled;
  if v_tz is null or v_months = 0 then return null; end if;
  v_next := (date_trunc('month', now() at time zone v_tz) + interval '1 month')::date;
  v_amount := app.coins_past(p_student, (v_next - make_interval(months => v_months))::timestamp at time zone v_tz);
  return jsonb_build_object('amount', v_amount, 'on', v_next);
end $$;

-- ------------------------------------------------- prizes and settings
drop function public.save_shop_item(uuid, text, int, uuid, int, text, boolean);
create function public.save_shop_item(p_center uuid, p_name text, p_price int, p_item uuid default null,
                                      p_stock int default null, p_description text default null, p_active boolean default true,
                                      p_fee_percent int default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_cap int;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'name the prize'; end if;
  if p_price is null or p_price not between 1 and 100000 then raise exception 'price is 1 to 100000 coins'; end if;
  if p_stock is not null and p_stock < 0 then raise exception 'stock cannot be negative'; end if;
  if p_fee_percent is not null then
    v_cap := coalesce((select (coin_rules->>'fee_prize_cap')::int from public.centers where id = p_center), 10);
    if p_fee_percent < 1 or p_fee_percent > v_cap then raise exception 'a fee discount prize is 1 to % percent', v_cap; end if;
  end if;
  if p_item is null then
    insert into public.coin_shop_items (center_id, name, description, price, stock, active, fee_percent)
    values (p_center, trim(p_name), nullif(trim(p_description), ''), p_price, p_stock, coalesce(p_active, true), p_fee_percent)
    returning id into v_id;
  else
    update public.coin_shop_items set name = trim(p_name), description = nullif(trim(p_description), ''),
           price = p_price, stock = p_stock, active = coalesce(p_active, true), fee_percent = p_fee_percent
     where id = p_item and center_id = p_center returning id into v_id;
    if v_id is null then perform app.forbid(); end if;
  end if;
  return v_id;
end $$;

create or replace function public.request_prize(p_item uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_i public.coin_shop_items; v_student uuid; v_balance int; v_id uuid; v_cap int; v_tz text; v_taken int;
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
  -- fee discounts: at most the centre's cap per student per calendar month
  if v_i.fee_percent is not null then
    select coalesce((coin_rules->>'fee_prize_cap')::int, 10), timezone into v_cap, v_tz from public.centers where id = v_i.center_id;
    select coalesce(sum(r.fee_percent), 0) into v_taken
      from public.coin_redemptions r
     where r.student_id = v_student and r.status in ('requested', 'approved') and r.fee_percent is not null
       and date_trunc('month', r.created_at at time zone v_tz) = date_trunc('month', now() at time zone v_tz);
    if v_taken + v_i.fee_percent > v_cap then
      raise exception 'fee discounts are capped at % percent a month', v_cap;
    end if;
  end if;
  select coalesce(sum(amount), 0) into v_balance from public.coin_ledger where student_id = v_student;
  if v_balance < v_i.price then raise exception 'not enough coins: % of %', v_balance, v_i.price; end if;
  insert into public.coin_redemptions (center_id, student_id, item_id, item_name, price, fee_percent)
  values (v_i.center_id, v_student, v_i.id, v_i.name, v_i.price, v_i.fee_percent) returning id into v_id;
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
declare v public.coin_redemptions; v_me uuid; v_pct int; v_inv public.invoices; v_left bigint; v_amount bigint; v_credit uuid;
        v_cap int; v_already bigint;
begin
  select * into v from public.coin_redemptions where id = p_redemption for update;
  if v.id is null or not app.is_staff(v.center_id) then perform app.forbid(); end if;
  if v.status <> 'requested' then raise exception 'already decided'; end if;
  if not p_approve and (p_note is null or length(trim(p_note)) < 3) then raise exception 'give a reason'; end if;
  v_me := app.my_staff_membership(v.center_id);
  v_pct := v.fee_percent;
  if p_approve and v_pct is not null then
    -- a fee discount becomes a credit on the newest invoice still owing
    if not app.is_admin(v.center_id) then perform app.forbid(); end if;
    select i.* into v_inv from public.invoices i
     where i.student_id = v.student_id and i.status = 'open' and i.amount > app.invoice_settled(i.id)
     order by i.period desc, i.created_at desc limit 1 for update;
    if v_inv.id is null then raise exception 'no unpaid invoice to take the discount from yet'; end if;
    v_left := v_inv.amount - app.invoice_settled(v_inv.id);
    -- the monthly cap also holds per invoice: requests saved up cannot stack on one bill
    v_cap := coalesce((select (coin_rules->>'fee_prize_cap')::int from public.centers where id = v.center_id), 10);
    select coalesce(sum(c.amount), 0) into v_already from public.coin_redemptions r
      join public.invoice_credits c on c.id = r.credit_id
     where c.invoice_id = v_inv.id and not exists (select 1 from public.invoice_credits u where u.reverses = c.id);
    v_amount := least(round(v_inv.amount * v_pct / 100.0)::bigint, v_left,
                      round(v_inv.amount * v_cap / 100.0)::bigint - v_already);
    if v_amount <= 0 then raise exception 'this invoice already has the most fee discount allowed'; end if;
    insert into public.invoice_credits (center_id, invoice_id, student_id, amount, reason, note, actor_id)
    values (v.center_id, v_inv.id, v.student_id, v_amount, 'promotion', left('Coin prize: ' || v.item_name, 300), v_me)
    returning id into v_credit;
    perform app.add_activity(v.center_id, v.student_id, 'payment', 'Credit applied',
                             to_char(v_inv.period, 'YYYY-MM') || ' · ' || v_amount || ' UZS', v_me, v_credit);
  end if;
  update public.coin_redemptions set status = case when p_approve then 'approved' else 'rejected' end::public.redemption_status,
         decided_by = v_me, decided_at = now(), note = nullif(trim(p_note), ''), credit_id = v_credit where id = v.id;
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
    elsif k = 'expiry_months' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 24 or (v::text)::numeric <> trunc((v::text)::numeric) then
        raise exception 'coins last 0 (forever) to 24 months';
      end if;
    elsif k = 'fee_prize_cap' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 50 or (v::text)::numeric <> trunc((v::text)::numeric) then
        raise exception 'the fee discount cap is 0 to 50 percent';
      end if;
    elsif k = 'manual_weekly_cap' then
      if jsonb_typeof(v) <> 'number' or (v::text)::numeric not between 0 and 10000 then raise exception 'the weekly cap is 0 to 10000'; end if;
    else
      raise exception 'unknown coin rule %', k;
    end if;
  end loop;
  update public.centers set coins_enabled = p_enabled, coin_rules = coin_rules || p_rules where id = p_center;
end $$;

-- ------------------------------------------- 'expiry' is not earned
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
                      where l.student_id = m.student_id and l.kind not in ('redemption', 'refund', 'expiry')
                        and l.created_at >= v_from and l.created_at < v_to), 0)::int as earned
    from m
  )
  -- classmates get no ids, only a first name
  select case when v_full or x.student_id in (select app.my_student_ids()) then x.student_id end,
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
  if v.kind in ('reversal', 'redemption', 'refund', 'expiry') then raise exception 'this entry cannot be reversed'; end if;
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
        where c.student_id = s.id and c.kind not in ('redemption', 'refund', 'expiry') and c.created_at >= v_from and c.created_at < v_to) end::int as coins,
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

revoke execute on function app.coins_past(uuid, timestamptz), app.expire_coins(uuid, date), app.run_coin_expiry()
  from public, anon, authenticated;
revoke execute on function public.coins_expiring(uuid), public.save_shop_item(uuid, text, int, uuid, int, text, boolean, int) from public, anon;
grant execute on function public.coins_expiring(uuid), public.save_shop_item(uuid, text, int, uuid, int, text, boolean, int) to authenticated;

-- 1st of the month 05:30 Tashkent (00:30 UTC). Skipped where pg_cron is not
-- available (the local test database); there the function is called directly.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('coin-expiry', '30 0 1 * *', 'select app.run_coin_expiry()');
  end if;
end $$;
