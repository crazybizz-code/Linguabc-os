-- 0052: coins, a prize shop and group rankings (research/reports/Uzbek
-- learning centre software.md, "A gamification design for IELTS centres").
--
-- Off for every centre until the owner switches it on. Coins live in an
-- append-only ledger, like payments: a mistake is undone with a reversal row.
-- Automatic awards come only from events the database already checks:
--   attendance      marked present (late earns nothing)
--   homework        submitted by the deadline; scored at or above the bar
--   mock_completed  a released, completed mock result
--   personal_best   a released skill band at least 0.5 above the student's
--                   best earlier released band in that skill (the first mock
--                   is the baseline; the same mock version again earns nothing)
-- Teachers give coins by hand (capped per week, always with a reason).
-- Students spend coins in the centre's shop; staff approve or reject each
-- request, and a rejection refunds the coins.
-- Amounts are owner settings; the defaults are design guesses, not findings.
--
-- Rollback: supabase/rollback/0052_gamification.down.sql

alter table public.centers
  add column coins_enabled boolean not null default false,
  add column coin_rules jsonb not null default '{
    "attendance": 2, "homework_on_time": 5, "homework_score": 3, "homework_score_min": 70,
    "mock_completed": 10, "personal_best": 20, "manual_weekly_cap": 100, "ranking": "group"}';

create type public.coin_kind as enum (
  'attendance', 'homework_on_time', 'homework_score', 'mock_completed', 'personal_best',
  'manual', 'redemption', 'refund', 'reversal');

create table public.coin_ledger (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null references public.centers(id) on delete cascade,
  student_id uuid not null,
  amount     int not null check (amount <> 0 and abs(amount) <= 100000),
  kind       public.coin_kind not null,
  ref_id     uuid,                -- lesson, submission, mock result, redemption
  skill      public.skill,        -- personal_best only
  note       text check (note is null or length(note) <= 300),
  reverses   uuid,
  created_by uuid,                -- null for automatic awards
  created_at timestamptz not null default now(),
  unique (id, center_id),
  unique (reverses),
  foreign key (student_id, center_id) references public.students(id, center_id),
  foreign key (created_by, center_id) references public.memberships(id, center_id),
  foreign key (reverses, center_id)   references public.coin_ledger(id, center_id),
  check ((kind = 'reversal') = (reverses is not null)),
  check ((kind = 'personal_best') = (skill is not null)),
  check (kind not in ('manual', 'reversal') or note is not null)
);
-- one automatic award per event
create unique index coin_ledger_award_once on public.coin_ledger (student_id, kind, ref_id, coalesce(skill, 'reading'::public.skill))
  where kind in ('homework_on_time', 'homework_score', 'mock_completed', 'personal_best');
create index coin_ledger_ref_idx on public.coin_ledger (ref_id, student_id) where ref_id is not null;
create index coin_ledger_student_idx on public.coin_ledger (student_id, created_at desc);
create index coin_ledger_center_idx on public.coin_ledger (center_id, created_at);

create function app.coins_never_edited() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and (not exists (select 1 from public.centers where id = old.center_id)
                           or current_setting('app.cleanup', true) = 'on') then
    return old;
  end if;
  raise exception 'coins are never edited or deleted: reverse an entry instead' using errcode = '42501';
end $$;
create trigger coin_ledger_never_edited before update or delete on public.coin_ledger
  for each row execute function app.coins_never_edited();

create table public.coin_shop_items (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null references public.centers(id) on delete cascade,
  name        text not null check (length(trim(name)) between 2 and 80),
  description text check (description is null or length(description) <= 300),
  price       int not null check (price between 1 and 100000),
  stock       int check (stock is null or stock >= 0),   -- null = unlimited
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (id, center_id)
);

create type public.redemption_status as enum ('requested', 'approved', 'rejected', 'cancelled');
create table public.coin_redemptions (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null references public.centers(id) on delete cascade,
  student_id   uuid not null,
  item_id      uuid not null,
  item_name    text not null,
  price        int not null,
  status       public.redemption_status not null default 'requested',
  decided_by   uuid,
  decided_at   timestamptz,
  note         text check (note is null or length(note) <= 300),
  created_at   timestamptz not null default now(),
  unique (id, center_id),
  foreign key (student_id, center_id) references public.students(id, center_id),
  foreign key (item_id, center_id)    references public.coin_shop_items(id, center_id),
  foreign key (decided_by, center_id) references public.memberships(id, center_id)
);
create index coin_redemptions_open_idx on public.coin_redemptions (center_id, created_at) where status = 'requested';

create trigger coin_ledger_audit after insert on public.coin_ledger for each row execute function app.audit();
create trigger coin_redemptions_audit after insert or update on public.coin_redemptions for each row execute function app.audit();
create trigger coin_shop_items_audit after insert or update on public.coin_shop_items for each row execute function app.audit();

alter table public.coin_ledger      enable row level security;
alter table public.coin_shop_items  enable row level security;
alter table public.coin_redemptions enable row level security;
revoke all on public.coin_ledger, public.coin_shop_items, public.coin_redemptions from anon, authenticated;
grant select on public.coin_ledger, public.coin_shop_items, public.coin_redemptions to authenticated;
-- staff, the student's mentors, the student and their parents
create policy coin_ledger_select on public.coin_ledger for select to authenticated using (app.can_see_student(student_id));
create policy coin_redemptions_select on public.coin_redemptions for select to authenticated using (app.can_see_student(student_id));
create policy coin_shop_items_select on public.coin_shop_items for select to authenticated using (app.is_member(center_id));

create view public.coin_balances with (security_invoker = true) as
select l.center_id, l.student_id, sum(l.amount)::int as balance,
       coalesce(sum(l.amount) filter (where l.kind not in ('redemption', 'refund')), 0)::int as earned
from public.coin_ledger l group by l.center_id, l.student_id;
revoke all on public.coin_balances from anon;
grant select on public.coin_balances to authenticated;

-- ------------------------------------------------------------- awards
create function app.coin_rule(p_center uuid, p_key text) returns int
language sql stable security definer set search_path = '' as $$
  select case when c.coins_enabled then coalesce((c.coin_rules->>p_key)::int, 0) else 0 end
  from public.centers c where c.id = p_center;
$$;

-- Award once; a zero rule (or coins switched off) awards nothing.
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

-- Take back a live automatic award (attendance corrected from present).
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

create function app.coins_on_attendance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_net int;
begin
  -- coins currently held for this lesson: awards minus their reversals
  select coalesce(sum(l.amount), 0) into v_net from public.coin_ledger l
   where l.student_id = new.student_id
     and ((l.kind = 'attendance' and l.ref_id = new.lesson_id)
          or l.reverses in (select a.id from public.coin_ledger a
                             where a.student_id = new.student_id and a.kind = 'attendance' and a.ref_id = new.lesson_id));
  if new.status = 'present' and v_net = 0 then
    if app.coin_rule(new.center_id, 'attendance') > 0 then
      insert into public.coin_ledger (center_id, student_id, amount, kind, ref_id)
      values (new.center_id, new.student_id, app.coin_rule(new.center_id, 'attendance'), 'attendance', new.lesson_id);
    end if;
  elsif new.status <> 'present' and v_net > 0 then
    perform app.unaward_coins(new.student_id, 'attendance', new.lesson_id);
  end if;
  return null;
end $$;
create trigger attendance_coins after insert or update of status on public.attendance_records
  for each row execute function app.coins_on_attendance();

-- A lesson no longer held (cancelled, or deleted with its attendance) takes back its attendance coins.
create function app.coins_on_lesson_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_student uuid;
begin
  if current_setting('app.cleanup', true) = 'on' or not exists (select 1 from public.centers where id = old.center_id) then
    return null;
  end if;
  if tg_table_name = 'attendance_records' then
    perform app.unaward_coins(old.student_id, 'attendance', old.lesson_id);
  else
    for v_student in select distinct l.student_id from public.coin_ledger l where l.kind = 'attendance' and l.ref_id = old.id loop
      perform app.unaward_coins(v_student, 'attendance', old.id);
    end loop;
  end if;
  return null;
end $$;
create trigger lesson_coins_unheld after update of status on public.lessons
  for each row when (old.status = 'held' and new.status <> 'held') execute function app.coins_on_lesson_change();
create trigger attendance_coins_deleted after delete on public.attendance_records
  for each row execute function app.coins_on_lesson_change();

create function app.coins_on_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_due timestamptz; v_min int;
begin
  if new.status not in ('submitted', 'reviewed') then return null; end if;
  select due_at into v_due from public.homework where id = new.homework_id;
  if new.submitted_at is not null and new.submitted_at <= v_due then
    perform app.award_coins(new.center_id, new.student_id, 'homework_on_time', new.id,
                            app.coin_rule(new.center_id, 'homework_on_time'));
  end if;
  v_min := coalesce((select (coin_rules->>'homework_score_min')::int from public.centers where id = new.center_id), 70);
  if new.score is not null and new.score >= v_min then
    perform app.award_coins(new.center_id, new.student_id, 'homework_score', new.id,
                            app.coin_rule(new.center_id, 'homework_score'));
  elsif new.score is not null then   -- re-marked below the bar: the coins go back
    perform app.unaward_coins(new.student_id, 'homework_score', new.id);
  end if;
  return null;
end $$;
create trigger submission_coins after insert or update of status, score on public.submissions
  for each row execute function app.coins_on_submission();

create function app.coins_on_mock_result() returns trigger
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
create trigger mock_result_coins after insert or update of released_at, status on public.mock_results
  for each row execute function app.coins_on_mock_result();

-- ------------------------------------------------------------- RPCs
create function public.set_coin_rules(p_center uuid, p_enabled boolean, p_rules jsonb)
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

-- A teacher's or staff member's award (or deduction), with a reason.
create function public.give_coins(p_student uuid, p_amount int, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_s public.students; v_me uuid; v_cap int; v_given int; v_id uuid; v_staff boolean;
begin
  select * into v_s from public.students where id = p_student;
  if v_s.id is null or not app.can_see_student(p_student) or p_student in (select app.my_student_ids()) then perform app.forbid(); end if;
  v_staff := app.is_staff(v_s.center_id);
  v_me := app.my_staff_membership(v_s.center_id);
  if v_me is null then perform app.forbid(); end if;
  if not (select coins_enabled from public.centers where id = v_s.center_id) then raise exception 'coins are switched off for this centre'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 1000 then raise exception 'give 1 to 1000 coins (minus to take away)'; end if;
  if p_note is null or length(trim(p_note)) < 3 then raise exception 'give a reason'; end if;
  if p_amount < 0 and not v_staff then raise exception 'only staff can take coins away'; end if;
  if p_amount > 0 and not v_staff then
    v_cap := coalesce((select (coin_rules->>'manual_weekly_cap')::int from public.centers where id = v_s.center_id), 100);
    perform pg_advisory_xact_lock(hashtextextended('coins:' || v_me::text, 0));
    select coalesce(sum(amount), 0) into v_given from public.coin_ledger
     where created_by = v_me and kind = 'manual' and amount > 0
       and created_at >= date_trunc('week', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent';
    if v_given + p_amount > v_cap then
      raise exception 'weekly limit reached: % of % coins given this week', v_given, v_cap;
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('coins:' || p_student::text, 0));
  if p_amount < 0 then
    select coalesce(sum(amount), 0) into v_given from public.coin_ledger where student_id = p_student;
    if v_given + p_amount < 0 then raise exception 'the student has only % coins', greatest(v_given, 0); end if;
  end if;
  insert into public.coin_ledger (center_id, student_id, amount, kind, note, created_by)
  values (v_s.center_id, p_student, p_amount, 'manual', left(trim(p_note), 300), v_me)
  returning id into v_id;
  return v_id;
end $$;

-- Staff: undo any entry with a reason.
create function public.reverse_coins(p_entry uuid, p_note text)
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

-- The student (own login only) asks for a prize; the coins are held at once.
create function public.request_prize(p_item uuid)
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

-- Staff hands the prize over (approve) or turns it down (coins and stock back).
create function public.decide_prize(p_redemption uuid, p_approve boolean, p_note text default null)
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

-- Coins earned this month in one group, ranked. Staff, the group's mentor,
-- and the group's students and parents. Students see first names only.
create function public.group_coin_ranking(p_group uuid, p_month date default null)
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

revoke execute on function app.coins_never_edited(), app.coin_rule(uuid, text),
  app.award_coins(uuid, uuid, public.coin_kind, uuid, int, public.skill), app.unaward_coins(uuid, public.coin_kind, uuid),
  app.coins_on_attendance(), app.coins_on_submission(), app.coins_on_mock_result(), app.coins_on_lesson_change()
  from public, anon, authenticated;
revoke execute on function public.set_coin_rules(uuid, boolean, jsonb), public.give_coins(uuid, int, text),
  public.reverse_coins(uuid, text), public.save_shop_item(uuid, text, int, uuid, int, text, boolean),
  public.request_prize(uuid), public.decide_prize(uuid, boolean, text), public.group_coin_ranking(uuid, date) from public, anon;
grant execute on function public.set_coin_rules(uuid, boolean, jsonb), public.give_coins(uuid, int, text),
  public.reverse_coins(uuid, text), public.save_shop_item(uuid, text, int, uuid, int, text, boolean),
  public.request_prize(uuid), public.decide_prize(uuid, boolean, text), public.group_coin_ranking(uuid, date) to authenticated;
