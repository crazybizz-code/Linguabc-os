-- 0053: discount rules the owner defines (for example "Sibling 10%",
-- "Teacher's child 50%"), and a list of a student's brothers and sisters.
--
-- A rule is a named preset: staff pick it in "Change fee or discount"
-- (0045), which fills the percent, the reason and the note. The change
-- itself still goes through change_enrollment_fee, so its history, its
-- re-pricing rules and its monthly-plan check (0050) all apply.
-- Siblings are other students of the centre who share a parent: the same
-- parent login, or the same parent phone number (last 9 digits).
--
-- Rollback: supabase/rollback/0053_discount_rules.down.sql

create table public.discount_rules (
  id         uuid primary key default gen_random_uuid(),
  center_id  uuid not null references public.centers(id) on delete cascade,
  name       text not null check (length(trim(name)) between 2 and 60),
  percent    numeric(5,2) not null check (percent > 0 and percent <= 100 and percent = round(percent, 2)),
  reason     public.fee_change_reason not null default 'other',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, center_id),
  unique (center_id, name)
);
alter table public.discount_rules enable row level security;
revoke all on public.discount_rules from anon, authenticated;
grant select on public.discount_rules to authenticated;
create policy discount_rules_select on public.discount_rules for select to authenticated using (app.is_admin(center_id));
create trigger discount_rules_audit after insert or update on public.discount_rules for each row execute function app.audit();

create function public.save_discount_rule(p_center uuid, p_name text, p_percent numeric,
  p_reason public.fee_change_reason default 'other', p_rule uuid default null, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.has_role(p_center, '{owner}') then perform app.forbid(); end if;
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'name the discount'; end if;
  if p_percent is null or p_percent <= 0 or p_percent > 100 or p_percent <> round(p_percent, 2) then
    raise exception 'the discount is more than 0 and at most 100 percent, with at most two decimals';
  end if;
  if p_reason = 'correction' then raise exception 'a correction is not a discount rule'; end if;
  begin
    if p_rule is null then
      insert into public.discount_rules (center_id, name, percent, reason, active)
      values (p_center, trim(p_name), p_percent, coalesce(p_reason, 'other'), coalesce(p_active, true)) returning id into v_id;
    else
      update public.discount_rules set name = trim(p_name), percent = p_percent, reason = coalesce(p_reason, 'other'), active = coalesce(p_active, true)
       where id = p_rule and center_id = p_center returning id into v_id;
      if v_id is null then perform app.forbid(); end if;
    end if;
  exception when unique_violation then
    raise exception 'a discount with this name already exists';
  end;
  return v_id;
end $$;

-- Other students of the centre with a parent in common.
create function public.student_siblings(p_student uuid)
returns table (student_id uuid, full_name text, status public.student_status, discount_percent numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_center uuid;
begin
  select center_id into v_center from public.students where id = p_student;
  if v_center is null or not app.is_admin(v_center) then perform app.forbid(); end if;
  return query
  with mine as (
    select g.membership_id, nullif(right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 9), '') as digits
    from public.guardians g where g.student_id = p_student
  )
  select distinct s.id, s.full_name, s.status,
         (select max(e.discount_percent) from public.enrollments e where e.student_id = s.id and e.status = 'active')
  from public.guardians g join public.students s on s.id = g.student_id
  where s.center_id = v_center and s.id <> p_student
    and exists (select 1 from mine m
                 where (m.membership_id is not null and m.membership_id = g.membership_id)
                    or (m.digits is not null and m.digits = nullif(right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 9), '')))
  order by s.full_name;
end $$;

revoke execute on function public.save_discount_rule(uuid, text, numeric, public.fee_change_reason, uuid, boolean),
  public.student_siblings(uuid) from public, anon;
grant execute on function public.save_discount_rule(uuid, text, numeric, public.fee_change_reason, uuid, boolean),
  public.student_siblings(uuid) to authenticated;
