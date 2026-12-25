-- 0089: a public lead form with a short level test, one link per centre.
--
-- A centre puts /c/<slug> on Instagram, Telegram or its website. A visitor
-- leaves a name and phone number, which become a lead at once, and may then
-- take a 20-question English test whose result is written on that lead. Off
-- until an owner or admin turns it on.
--
-- Nobody signed out may call the database: the three visitor functions are
-- for the server only (service_role), which passes a keyed hash of the
-- visitor's address for the rate limit. The hash is removed after a day.
-- Marking happens here and the answers never leave the database. A phone
-- number that is already an open lead gets a history line, not a second lead,
-- and the visitor is not told that the number was known.
--
-- Rollback: supabase/rollback/0089_lead_form.down.sql

create table public.lead_forms (
  center_id  uuid primary key references public.centers(id) on delete cascade,
  enabled    boolean not null default false,
  with_test  boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  foreign key (updated_by, center_id) references public.memberships(id, center_id)
);
alter table public.lead_forms enable row level security;
revoke all on public.lead_forms from public, anon, authenticated;
grant select on public.lead_forms to authenticated;
create policy aal_required on public.lead_forms as restrictive to authenticated
  using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy lead_forms_select on public.lead_forms for select to authenticated using (app.is_admin(center_id));

alter table public.leads
  add column test_correct smallint,
  add column test_total   smallint,
  add column test_level   text,
  add constraint leads_test_check check (test_correct between 0 and test_total);
-- 'form': the visitor sent the form; 'test': the visitor finished the test.
alter table public.lead_events drop constraint lead_events_kind_check;
alter table public.lead_events add constraint lead_events_kind_check
  check (kind in ('created', 'stage', 'note', 'trial', 'converted', 'form', 'test'));

-- One row per sent form. Its id lets that visitor, and nobody else, add the test result.
create table app.lead_form_entries (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null,
  lead_id     uuid not null,
  ip_hash     text,
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (lead_id, center_id) references public.leads(id, center_id) on delete cascade
);
create index lead_form_entries_center_idx on app.lead_form_entries (center_id, created_at);
create index lead_form_entries_lead_idx on app.lead_form_entries (lead_id);

-- Four questions per level, in order. answer is the position in options, from 0.
create table app.placement_questions (
  id      smallint primary key,
  level   text not null check (level in ('A1', 'A2', 'B1', 'B2', 'C1')),
  prompt  text not null,
  options text[] not null check (cardinality(options) = 4),
  answer  smallint not null check (answer between 0 and 3)
);
revoke all on app.lead_form_entries, app.placement_questions from public, anon, authenticated;
insert into app.placement_questions (id, level, prompt, options, answer) values
  ( 1, 'A1', 'My sister ___ a doctor.',                                 '{am,is,are,be}', 1),
  ( 2, 'A1', '___ you like coffee?',                                    '{Do,Does,Are,Is}', 0),
  ( 3, 'A1', 'There are three ___ on the table.',                       '{apple,an apple,"apple''s",apples}', 3),
  ( 4, 'A1', 'What time do you ___ up in the morning?',                 '{gets,getting,get,got}', 2),
  ( 5, 'A2', 'We ___ to Samarkand last summer.',                        '{go,have gone,going,went}', 3),
  ( 6, 'A2', 'This bag is ___ than that one.',                          '{cheap,cheaper,cheapest,the cheapest}', 1),
  ( 7, 'A2', 'I can''t talk now. I ___ dinner.',                        '{cook,cooked,am cooking,have cook}', 2),
  ( 8, 'A2', 'You ___ eat in the library. It is not allowed.',          '{mustn''t,needn''t,don''t have to,should}', 0),
  ( 9, 'B1', 'I have lived here ___ 2019.',                             '{for,in,since,during}', 2),
  (10, 'B1', 'If it rains tomorrow, we ___ at home.',                   '{will stay,stayed,would stay,had stayed}', 0),
  (11, 'B1', 'The letter ___ yesterday.',                               '{sent,is sent,has sent,was sent}', 3),
  (12, 'B1', 'She is really good ___ solving problems.',                '{in,at,on,to}', 1),
  (13, 'B2', 'By the time we arrived, the film ___.',                   '{already starts,had already started,has already started,was already start}', 1),
  (14, 'B2', 'I wish I ___ more time to read these days.',              '{have,will have,having,had}', 3),
  (15, 'B2', 'He denied ___ the window.',                               '{breaking,to break,break,broke}', 0),
  (16, 'B2', '___ it was raining hard, they carried on playing.',       '{Despite,However,Although,In spite of}', 2),
  (17, 'C1', 'Hardly ___ the house when the phone rang.',               '{I had left,I left,had I left,have I left}', 2),
  (18, 'C1', 'Had I known about the delay, I ___ a later train.',       '{will take,would have taken,took,had taken}', 1),
  (19, 'C1', 'The new rules will ___ effect in January.',               '{make,get,put,take}', 3),
  (20, 'C1', 'The committee recommended that the plan ___ postponed.',  '{be,to be,being,been}', 0);

-- ------------------------------------------------------------- the centre
create function public.save_lead_form(p_center uuid, p_enabled boolean, p_with_test boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  insert into public.lead_forms (center_id, enabled, with_test, updated_by)
  values (p_center, coalesce(p_enabled, false), coalesce(p_with_test, true), app.my_staff_membership(p_center))
  on conflict (center_id) do update
     set enabled = excluded.enabled, with_test = excluded.with_test, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke execute on function public.save_lead_form(uuid, boolean, boolean) from public, anon;
grant execute on function public.save_lead_form(uuid, boolean, boolean) to authenticated;

-- ------------------------------------------------- the visitor (server only)
-- The centre's name and the questions without their answers; null when the
-- centre does not exist or its form is off.
create function public.lead_form_open(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', c.name, 'with_test', f.with_test, 'questions',
    case when f.with_test then (select jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'options', q.options) order by q.id)
                                  from app.placement_questions q) else '[]'::jsonb end)
    from public.centers c join public.lead_forms f on f.center_id = c.id and f.enabled
   where c.slug = p_slug;
$$;

create function public.lead_form_submit(p_slug text, p_full_name text, p_phone text, p_source text default 'website',
                                        p_comment text default null, p_ip_hash text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_center uuid; v public.leads; v_entry uuid;
  v_name    text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_digits  text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select c.id into v_center from public.centers c join public.lead_forms f on f.center_id = c.id and f.enabled where c.slug = p_slug;
  if v_center is null then raise exception 'lead form: closed'; end if;
  if length(v_name) not between 2 and 100 then raise exception 'lead form: name'; end if;
  if length(v_digits) not between 9 and 15 then raise exception 'lead form: phone'; end if;
  if length(v_comment) > 500 then raise exception 'lead form: comment'; end if;

  -- One at a time per centre, so the limits and the duplicate check hold when forms race.
  perform pg_advisory_xact_lock(hashtextextended('lead_form:' || v_center, 0));
  update app.lead_form_entries set ip_hash = null
   where center_id = v_center and ip_hash is not null and created_at < now() - interval '1 day';
  -- Generous per address: a whole class can share one Wi-Fi or mobile address.
  if (select count(*) from app.lead_form_entries where center_id = v_center and created_at > now() - interval '1 day') >= 300
     or (select count(*) from app.lead_form_entries where center_id = v_center and ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'lead form: busy';
  end if;

  select * into v from public.leads
   where center_id = v_center and phone_digits = right(v_digits, 9) and stage not in ('enrolled', 'lost')
   order by created_at desc limit 1 for update;
  if v.id is null then
    insert into public.leads (center_id, full_name, phone, source, next_follow_up_on)
    values (v_center, v_name,
            case when length(v_digits) = 9 then '+998' || v_digits else '+' || v_digits end,
            case when p_source in ('instagram', 'telegram') then p_source::public.lead_source else 'website' end,
            app.center_today(v_center))
    returning * into v;
    perform app.lead_event(v, 'created', 'new', null);
    perform app.lead_event(v, 'form', null, v_comment);
    perform app.notify(v_center,
      array(select m.id from public.memberships m where m.center_id = v_center and m.status = 'active' and m.role in ('owner', 'admin')),
      'lead_form', 'New lead from your link', v_name, jsonb_build_object('lead_id', v.id, 'name', v_name));
  elsif not exists (select 1 from public.lead_events e where e.lead_id = v.id and e.kind = 'form'
                       and e.at > now() - interval '1 hour' and e.note is not distinct from v_comment) then
    -- Staff keep the name they wrote; the name typed now goes in the history.
    perform app.lead_event(v, 'form', null, concat_ws(E'\n', nullif(v_name, v.full_name), v_comment));
    update public.leads set next_follow_up_on = least(coalesce(next_follow_up_on, app.center_today(v_center)), app.center_today(v_center)),
           updated_at = now() where id = v.id;
  end if;
  insert into app.lead_form_entries (center_id, lead_id, ip_hash) values (v_center, v.id, p_ip_hash) returning id into v_entry;
  return v_entry;
end $$;

-- p_answers: {"1": 1, "2": 0, ...}, question id to chosen position. Missing
-- means "I don't know". A level is passed with 3 of 4, or with 2 of 4 when
-- the next level is passed with 3; the result is the last level passed in a
-- row from A1. Below A1 the level is 'A0'.
create function public.lead_form_finish(p_entry uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_entry app.lead_form_entries; v public.leads; v_n int[]; v_total int; v_correct int; v_level text := 'A0';
  v_levels constant text[] := '{A1,A2,B1,B2,C1}'; i int;
begin
  select * into v_entry from app.lead_form_entries where id = p_entry for update;
  if v_entry.id is null or v_entry.finished_at is not null or v_entry.created_at < now() - interval '1 day' then
    raise exception 'lead form: finished';
  end if;
  if not exists (select 1 from public.lead_forms where center_id = v_entry.center_id and enabled and with_test) then
    raise exception 'lead form: closed';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then raise exception 'lead form: answers'; end if;

  select array_agg(n order by l) into v_n from (
    select array_position(v_levels, q.level) as l, count(*) filter (where p_answers ->> q.id::text = q.answer::text) as n
      from app.placement_questions q group by 1) x;
  select count(*) into v_total from app.placement_questions;
  select sum(n) into v_correct from unnest(v_n) n;
  for i in 1..5 loop
    exit when not (v_n[i] >= 3 or (v_n[i] = 2 and i < 5 and v_n[i + 1] >= 3));
    v_level := v_levels[i];
  end loop;

  update app.lead_form_entries set finished_at = now() where id = p_entry;
  update public.leads set test_correct = v_correct, test_total = v_total, test_level = v_level,
         level = coalesce(level, v_level), updated_at = now()   -- a level the staff wrote stays
   where id = v_entry.lead_id returning * into v;
  perform app.lead_event(v, 'test', null, format('%s/%s · %s', v_correct, v_total, v_level));
  return jsonb_build_object('correct', v_correct, 'total', v_total, 'level', v_level);
end $$;

revoke execute on function public.lead_form_open(text), public.lead_form_submit(text, text, text, text, text, text),
  public.lead_form_finish(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.lead_form_open(text), public.lead_form_submit(text, text, text, text, text, text),
  public.lead_form_finish(uuid, jsonb) to service_role;
