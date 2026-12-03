-- 0044: leads pipeline (CRM plan, phase 1, item 1; design in docs/LEADS-PLAN.md).
--
-- A lead is an enquiry: a person (often a parent asking about a child) who
-- may become a student. Until now a lead was a students row with status
-- 'lead', with no source, stage, follow-up date or loss reason.
--
-- leads holds one row per enquiry. lead_events is its append-only history,
-- which the conversion report counts, so later edits cannot rewrite it.
-- Only owners and admins see leads: phone numbers of people who never
-- enrolled have no teaching use. All changes go through the functions
-- below, which re-check the role; the tables take no direct writes.
-- Converting a lead uses create_student, so enrolment and billing rules
-- are the same as the Add student dialog.

create type public.lead_source as enum ('instagram', 'telegram', 'referral', 'walk_in', 'website', 'other');
create type public.lead_stage as enum ('new', 'contacted', 'trial_booked', 'trial_attended', 'enrolled', 'lost');
create type public.lead_lost_reason as enum ('price', 'schedule', 'chose_competitor', 'no_answer', 'not_ready', 'other');

create table public.leads (
  id                 uuid primary key default gen_random_uuid(),
  center_id          uuid not null references public.centers(id) on delete cascade,
  branch_id          uuid,
  full_name          text not null check (length(trim(full_name)) >= 2),
  phone              text,
  -- Last 9 digits: the same Uzbek number with or without +998, spaces or dashes.
  phone_digits       text generated always as (nullif(right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9), '')) stored,
  contact_name       text,
  source             public.lead_source not null default 'other',
  source_note        text,
  stage              public.lead_stage not null default 'new',
  lost_reason        public.lead_lost_reason,
  lost_note          text,
  course_id          uuid,
  level              text,
  next_follow_up_on  date,
  assigned_to        uuid,
  trial_lesson_id    uuid,
  student_id         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, center_id),
  check ((stage = 'lost') = (lost_reason is not null)),
  check (stage <> 'enrolled' or student_id is not null),  -- imported leads already point at their students row
  foreign key (branch_id, center_id)       references public.branches(id, center_id),
  foreign key (course_id, center_id)       references public.courses(id, center_id),
  foreign key (assigned_to, center_id)     references public.memberships(id, center_id),
  foreign key (trial_lesson_id, center_id) references public.lessons(id, center_id) on delete set null (trial_lesson_id),
  -- No action on delete: a student linked to a lead is deleted only with its
  -- centre (both go in the same statement) or after its lead.
  foreign key (student_id, center_id)      references public.students(id, center_id)
);
create index leads_center_stage_idx on public.leads (center_id, stage, next_follow_up_on);
create index leads_phone_idx on public.leads (center_id, phone_digits);
-- A student who came from a lead has one lead row at most.
create unique index leads_student_unique on public.leads (student_id) where student_id is not null;

create table public.lead_events (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null,
  lead_id     uuid not null,
  kind        text not null check (kind in ('created', 'stage', 'note', 'trial', 'converted')),
  stage       public.lead_stage,
  lost_reason public.lead_lost_reason,
  note        text,
  actor_id    uuid,
  at          timestamptz not null default now(),
  foreign key (lead_id, center_id)  references public.leads(id, center_id) on delete cascade,
  foreign key (actor_id, center_id) references public.memberships(id, center_id)
);
create index lead_events_lead_idx on public.lead_events (lead_id, at);

-- History is never edited. Rows go only when their lead (or centre) is deleted.
create function app.lead_events_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'lead history is append-only';
end $$;
create trigger lead_events_no_update before update on public.lead_events
  for each row execute function app.lead_events_append_only();

alter table public.leads enable row level security;
alter table public.lead_events enable row level security;
create policy leads_select on public.leads for select to authenticated using (app.is_admin(center_id));
create policy lead_events_select on public.lead_events for select to authenticated using (app.is_admin(center_id));
revoke all on public.leads, public.lead_events from anon, authenticated;
grant select on public.leads, public.lead_events to authenticated;

-- Internal: one history line.
create function app.lead_event(p_lead public.leads, p_kind text, p_stage public.lead_stage, p_note text,
                               p_lost_reason public.lead_lost_reason default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.lead_events (center_id, lead_id, kind, stage, lost_reason, note, actor_id)
  values (p_lead.center_id, p_lead.id, p_kind, p_stage, p_lost_reason, nullif(trim(p_note), ''), app.my_staff_membership(p_lead.center_id));
$$;

-- Locks a lead and checks the caller is an owner or admin of its centre.
create function app.lead_for_update(p_lead uuid)
returns public.leads language plpgsql security definer set search_path = '' as $$
declare v public.leads;
begin
  select * into v from public.leads where id = p_lead for update;
  if v.id is null or not app.is_admin(v.center_id) then perform app.forbid(); end if;
  return v;
end $$;

revoke execute on function app.lead_event(public.leads, text, public.lead_stage, text, public.lead_lost_reason), app.lead_for_update(uuid),
  app.lead_events_append_only() from public, anon, authenticated;

-- New enquiry. A phone number already on a lead (any stage), a student or a
-- parent in this centre is refused, naming the lead to reopen, unless
-- p_allow_duplicate (for example a parent asking about a second child).
create function public.create_lead(
  p_center uuid, p_full_name text, p_phone text default null, p_source public.lead_source default 'other',
  p_contact_name text default null, p_source_note text default null, p_course uuid default null,
  p_branch uuid default null, p_level text default null, p_next_follow_up date default null,
  p_note text default null, p_allow_duplicate boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.leads; v_digits text := nullif(right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9), ''); v_dup uuid;
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if coalesce(length(trim(p_full_name)), 0) < 2 then raise exception 'Enter the name.'; end if;
  if v_digits is not null and not coalesce(p_allow_duplicate, false) then
    select id into v_dup from public.leads where center_id = p_center and phone_digits = v_digits
     order by (stage in ('enrolled', 'lost')), created_at desc limit 1;
    if v_dup is not null then raise exception 'duplicate phone: lead % already has this number', v_dup; end if;
    if exists (select 1 from public.students where center_id = p_center and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) = v_digits)
       or exists (select 1 from public.guardians where center_id = p_center and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) = v_digits) then
      raise exception 'duplicate phone: a student or parent already has this number';
    end if;
  end if;
  insert into public.leads (center_id, branch_id, full_name, phone, contact_name, source, source_note, course_id, level,
                            next_follow_up_on, assigned_to)
  values (p_center, p_branch, trim(p_full_name), nullif(trim(p_phone), ''), nullif(trim(p_contact_name), ''), p_source,
          nullif(trim(p_source_note), ''), p_course, nullif(trim(p_level), ''), p_next_follow_up, app.my_staff_membership(p_center))
  returning * into v;
  perform app.lead_event(v, 'created', 'new', p_note);
  return v.id;
end $$;

-- Move a lead to another stage. Lost needs a reason; enrolled only happens
-- through convert_lead, so a lead is never "enrolled" without a student.
create function public.move_lead(p_lead uuid, p_stage public.lead_stage, p_note text default null,
                                 p_lost_reason public.lead_lost_reason default null, p_next_follow_up date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.leads := app.lead_for_update(p_lead);
begin
  if v.stage = 'enrolled' then raise exception 'lead is already enrolled'; end if;
  if p_stage = 'enrolled' then raise exception 'use convert_lead to enrol a lead'; end if;
  if p_stage = 'lost' and p_lost_reason is null then raise exception 'a lost lead needs a reason'; end if;
  if p_stage in ('trial_booked', 'trial_attended') and v.trial_lesson_id is null then
    raise exception 'book a trial lesson first';
  end if;
  update public.leads
     set stage = p_stage,
         lost_reason = case when p_stage = 'lost' then p_lost_reason end,
         lost_note = case when p_stage = 'lost' then nullif(trim(p_note), '') end,
         next_follow_up_on = case when p_stage = 'lost' then null else coalesce(p_next_follow_up, next_follow_up_on) end,
         -- back to an earlier stage: the booked trial no longer applies
         trial_lesson_id = case when p_stage in ('new', 'contacted') then null else trial_lesson_id end,
         updated_at = now()
   where id = p_lead returning * into v;
  perform app.lead_event(v, 'stage', p_stage, p_note, case when p_stage = 'lost' then p_lost_reason end);
end $$;

-- A call or message: a note and, optionally, the next follow-up date.
create function public.add_lead_note(p_lead uuid, p_note text, p_next_follow_up date default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.leads := app.lead_for_update(p_lead);
begin
  if coalesce(trim(p_note), '') = '' then raise exception 'write a note'; end if;
  update public.leads set next_follow_up_on = coalesce(p_next_follow_up, next_follow_up_on), updated_at = now()
   where id = p_lead returning * into v;
  perform app.lead_event(v, 'note', null, p_note);
end $$;

-- Book a trial in a scheduled lesson of this centre.
create function public.book_trial(p_lead uuid, p_lesson uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.leads := app.lead_for_update(p_lead); v_at timestamptz; v_tz text;
begin
  if v.stage in ('enrolled', 'lost') then raise exception 'lead is closed'; end if;
  select timezone into v_tz from public.centers where id = v.center_id;
  select starts_at into v_at from public.lessons
   where id = p_lesson and center_id = v.center_id and status = 'scheduled' and starts_at > now();
  if v_at is null then raise exception 'choose a scheduled lesson in the future'; end if;
  update public.leads set trial_lesson_id = p_lesson, stage = 'trial_booked',
         next_follow_up_on = (v_at at time zone v_tz)::date + 1, updated_at = now()
   where id = p_lead returning * into v;
  perform app.lead_event(v, 'trial', 'trial_booked', to_char(v_at at time zone v_tz, 'YYYY-MM-DD HH24:MI'));
end $$;

-- Enrol. A new lead becomes a student (with parent, enrolment and first
-- invoice) through create_student; a lead imported from the students list
-- enrols that student through enroll_student, from p_start (default: today
-- in Tashkent). Returns the student id.
create function public.convert_lead(p_lead uuid, p_group uuid, p_monthly_fee bigint default null,
                                    p_discount_percent numeric default 0, p_due_day smallint default 5,
                                    p_parent_relationship text default null, p_start date default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.leads := app.lead_for_update(p_lead); v_student uuid; v_status public.student_status;
begin
  if v.stage = 'enrolled' then raise exception 'lead is already enrolled'; end if;
  if p_group is null then raise exception 'choose a group'; end if;
  if v.student_id is not null then
    select status into v_status from public.students where id = v.student_id for update;
    if v_status <> 'lead' then raise exception 'lead is already enrolled: the student is %', v_status; end if;
    perform public.enroll_student(v.student_id, p_group, p_monthly_fee, p_discount_percent, p_due_day,
                                  coalesce(p_start, app.local_today()));
    v_student := v.student_id;
  else
    v_student := public.create_student(v.center_id, v.full_name,
                   case when v.contact_name is null then v.phone end, null, null, v.branch_id, p_group,
                   p_monthly_fee, p_discount_percent, p_due_day,
                   v.contact_name, case when v.contact_name is not null then v.phone end, p_parent_relationship);
  end if;
  -- The students trigger below may already have closed an imported lead.
  select * into v from public.leads where id = p_lead;
  if v.stage <> 'enrolled' then
    update public.leads set stage = 'enrolled', student_id = v_student, lost_reason = null, lost_note = null,
           next_follow_up_on = null, updated_at = now()
     where id = p_lead returning * into v;
    perform app.lead_event(v, 'converted', 'enrolled', null);
  end if;
  return v_student;
end $$;

-- Keep leads in step with the students list, whichever page is used:
-- a student added as a lead (Add student without a group) gets a lead row;
-- a lead-status student who joins a group closes their lead as enrolled.
create function app.leads_follow_students()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.leads;
begin
  if tg_op = 'INSERT' and new.status = 'lead' then
    insert into public.leads (center_id, branch_id, full_name, phone, source, stage, student_id)
    values (new.center_id, new.branch_id, new.full_name, new.phone, 'other', 'new', new.id)
    returning * into v;
    perform app.lead_event(v, 'created', 'new', 'Added on the students list');
  elsif tg_op = 'UPDATE' and old.status = 'lead' and new.status <> 'lead' then
    for v in update public.leads set stage = 'enrolled', lost_reason = null, lost_note = null, next_follow_up_on = null,
                                     updated_at = now()
              where student_id = new.id and stage <> 'enrolled' returning * loop
      perform app.lead_event(v, 'converted', 'enrolled', 'Joined a group from the students list');
    end loop;
  end if;
  return null;
end $$;
create trigger leads_follow_students after insert or update of status on public.students
  for each row execute function app.leads_follow_students();

revoke execute on function
  public.create_lead(uuid, text, text, public.lead_source, text, text, uuid, uuid, text, date, text, boolean),
  public.move_lead(uuid, public.lead_stage, text, public.lead_lost_reason, date),
  public.add_lead_note(uuid, text, date),
  public.book_trial(uuid, uuid),
  public.convert_lead(uuid, uuid, bigint, numeric, smallint, text, date)
  from public, anon;
grant execute on function
  public.create_lead(uuid, text, text, public.lead_source, text, text, uuid, uuid, text, date, text, boolean),
  public.move_lead(uuid, public.lead_stage, text, public.lead_lost_reason, date),
  public.add_lead_note(uuid, text, date),
  public.book_trial(uuid, uuid),
  public.convert_lead(uuid, uuid, bigint, numeric, smallint, text, date)
  to authenticated;
revoke execute on function app.leads_follow_students() from public, anon, authenticated;

-- Conversion report, counted from the history so a later change cannot
-- rewrite it: leads per source and month of enquiry, how many were ever
-- enrolled or lost, and how many are open now. RLS on leads applies.
-- Months are Tashkent months, like the rest of the app (sessions run in UTC).
create view public.lead_conversion with (security_invoker = true) as
select l.center_id, date_trunc('month', l.created_at at time zone 'Asia/Tashkent')::date as month, l.source,
       count(*) as leads,
       count(*) filter (where exists (select 1 from public.lead_events e where e.lead_id = l.id and e.stage = 'enrolled')) as enrolled,
       count(*) filter (where exists (select 1 from public.lead_events e where e.lead_id = l.id and e.stage = 'lost'))     as ever_lost,
       count(*) filter (where l.stage not in ('enrolled', 'lost')) as open
  from public.leads l
 group by l.center_id, date_trunc('month', l.created_at at time zone 'Asia/Tashkent')::date, l.source;

-- Losses per reason and month they happened, from the history.
create view public.lead_losses with (security_invoker = true) as
select e.center_id, date_trunc('month', e.at at time zone 'Asia/Tashkent')::date as month, e.lost_reason, count(*) as lost
  from public.lead_events e
 where e.stage = 'lost'
 group by e.center_id, date_trunc('month', e.at at time zone 'Asia/Tashkent')::date, e.lost_reason;

revoke all on public.lead_conversion, public.lead_losses from anon, authenticated;
grant select on public.lead_conversion, public.lead_losses to authenticated;

-- Existing leads (students with status 'lead') get a lead row, stage new,
-- linked to their students row, so nothing disappears and converting one
-- enrols that student instead of creating a second.
insert into public.leads (center_id, branch_id, full_name, phone, source, stage, student_id, created_at)
select s.center_id, s.branch_id, s.full_name, s.phone, 'other', 'new', s.id, s.created_at
  from public.students s where s.status = 'lead';
insert into public.lead_events (center_id, lead_id, kind, stage, note, at)
select l.center_id, l.id, 'created', 'new', 'Imported from the students list', l.created_at from public.leads l;
