-- 0103: the marker sees the chart, and AI marking as a supervised beta.
--
-- 1. Visual evidence. A question with a picture, and every Academic Writing Task 1, is marked by the AI only when it really had
--    the visual: the picture itself, read back by the model, or the exact figures behind it. Otherwise there is no mark for that
--    answer ("visual_missing", "visual_unreadable") and the mentor marks it. The database checks this again when a mark is saved.
-- 2. Two beta releases (assess-2027-01.1 IELTS, assess-2027-01.2 by CEFR level). NOT current: applying this file switches nothing on.
-- 3. A beta release marks only when all of these are true: a quality check of it with test samples passed and a Jamy admin accepted
--    it (ai_quality_checks); the release is on (set_ai_beta); and the centre has that kind of work on, with its privacy
--    confirmed (ai_beta_centers). Budgets, plans, keys and the speaking switch (0091) apply as before.
-- 4. A beta result is never released automatically, whatever the centre's setting.
-- 5. The AI's marks and the mentor's stay apart, in their own rows that nobody can change (submission_assessments, based_on).
--    platform_ai_agreement and ai_calibration_export compare them: numbers only, no text and no names.
-- 6. Keeping: after the retention period a mark for the level keeps its marks, and the mentor's own comments are kept.
--
-- Way back: supabase/rollback/0103_visual_and_beta.down.sql.

create function app.p15_patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void
language plpgsql set search_path = '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_n int;
begin
  v_n := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> p_times then raise exception '0103: expected "%" % times in %, found %', p_old, p_times, p_fn, v_n; end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- ============================================================ 1. visual evidence
create or replace function app.assessment_flags() returns text[] language sql immutable set search_path = '' as $$
  select array['too_short', 'off_topic', 'not_english', 'suspected_injection', 'unverified_quotes',
               'inconsistent', 'outlier', 'unassessable', 'no_audio', 'audio_too_long', 'visual_missing', 'visual_unreadable'];
$$;

alter table public.assessment_engines
  add column stage text not null default 'release' check (stage in ('release', 'beta')),
  add column sees_pictures boolean not null default false;

/**
 * What a question shows: exact figures (data), its own picture or its list's (pictures), and the pictures and documents attached
 * to the homework, which count for a Task 1 that has nothing of its own.
 */
create function app.question_visual(p_content jsonb, p_id text) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', jsonb_typeof(q->'data') = 'object' or jsonb_typeof(g->'data') = 'object',
    'pictures', (select coalesce(jsonb_agg(p), '[]') from (select q->'image'->>'path' as p union all select g->'image'->>'path') x where p is not null),
    'files', (select coalesce(jsonb_agg(f->>'path' order by o), '[]') from jsonb_array_elements(case when jsonb_typeof(p_content->'files') = 'array' then p_content->'files' else '[]' end) with ordinality t(f, o) where f->>'path' ~ '\.(png|jpg|webp)$'),
    'documents', (select count(*) from jsonb_array_elements(case when jsonb_typeof(p_content->'files') = 'array' then p_content->'files' else '[]' end) f where f->>'path' ~ '\.(pdf|docx)$'))
    from jsonb_array_elements(coalesce(p_content->'questions', '[]')) q
    left join lateral (select x as g from jsonb_array_elements(case when jsonb_typeof(p_content->'groups') = 'array' then p_content->'groups' else '[]' end) x where x->>'id' = q->>'group' limit 1) y on true
   where q->>'id' = p_id limit 1;
$$;

/** May this written answer have a mark? 'ok', or why not. p_seen: the model says it read the picture. */
create function app.visual_state(p_content jsonb, p_id text, p_sees boolean, p_seen boolean) returns text language sql immutable set search_path = '' as $$
  select case when not (t1 or jsonb_array_length(v->'pictures') > 0) then 'ok'
              when jsonb_array_length(v->'pictures') = 0 and (v->>'data')::boolean then 'ok'
              when jsonb_array_length(v->'pictures') = 0 and jsonb_array_length(v->'files') = 0 then 'visual_missing'
              when not p_sees then 'visual_missing'
              when p_seen then 'ok' else 'visual_unreadable' end
    from (select app.question_visual(p_content, p_id) as v, coalesce(app.question_task(p_content, p_id) = 'writing_academic_t1', false) as t1) x;
$$;

/** What the AI says it read, kept for the mentor. Never shown to the student. */
create function app.clean_visual(p jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'object' and p->>'readable' = 'true' then jsonb_build_object('readable', true, 'shows', left(coalesce(p->>'shows', ''), 400),
    'facts', (select coalesce(jsonb_agg(left(f, 200)), '[]') from (select f from jsonb_array_elements_text(case when jsonb_typeof(p->'facts') = 'array' then p->'facts' else '[]' end) f limit 8) x),
    'wrong', (select coalesce(jsonb_agg(jsonb_build_object('quote', left(w->>'quote', 300), 'picture', left(coalesce(w->>'picture', ''), 300))), '[]')
                from (select w from jsonb_array_elements(case when jsonb_typeof(p->'wrong') = 'array' then p->'wrong' else '[]' end) w where w->>'quote' <> '' limit 5) x)) end;
$$;

select app.p15_patch('public.assessment_input(uuid,uuid)', $o$'answer', left(q.answer, 20000),$o$, $n$'answer', left(q.answer, 20000), 'visual', app.question_visual(a.content, q.id),$n$);

select app.p15_patch('public.assessment_item_save(uuid,uuid,text,jsonb,text[],jsonb)', 'v_flags text[] := ''{}''; f text; v_saved boolean;', 'v_flags text[] := ''{}''; f text; v_saved boolean; v_visual text;');
select app.p15_patch('public.assessment_item_save(uuid,uuid,text,jsonb,text[],jsonb)', $o$  if p_item is null then
    if not (v_flags && array['no_audio', 'audio_too_long', 'unassessable']) then$o$, $n$  -- however the model answered: no mark for a chart or picture it did not have, or could not read
  if p_item is not null and q.type = 'open' then
    select app.visual_state(a.content, q.id, e.sees_pictures, app.clean_visual(p_item->'visual') is not null) into v_visual
      from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id, public.assessment_engines e
     where s.id = j.submission_id and e.version = j.engine_version;
    if v_visual <> 'ok' then
      p_item := null;
      if not v_visual = any(v_flags) then v_flags := v_flags || v_visual; end if;
    end if;
  end if;
  if p_item is null then
    if not (v_flags && array['no_audio', 'audio_too_long', 'unassessable', 'visual_missing', 'visual_unreadable']) then$n$);
select app.p15_patch('public.assessment_item_save(uuid,uuid,text,jsonb,text[],jsonb)', $o$    if v_clean is null then return jsonb_build_object('ok', false, 'reason', 'invalid_output'); end if;$o$,
  $n$    if v_clean is null then return jsonb_build_object('ok', false, 'reason', 'invalid_output'); end if;
    if app.clean_visual(p_item->'visual') is not null then v_clean := v_clean || jsonb_build_object('visual', app.clean_visual(p_item->'visual')); end if;$n$);

-- ============================================================ 2. the beta releases
insert into public.assessment_engines (version, rubric_set, scoring_policy, is_current, scale, stage, sees_pictures) values
  ('assess-2027-01.1', '1.1.0', 'jamy-scoring-1.0.0', false, 'band', 'beta', true),
  ('assess-2027-01.2', '2.0.0', 'jamy-level-1.0.0', false, 'level', 'beta', true);

-- ============================================================ 3. what has to be true before a beta release marks
create function app.beta_scopes() returns text[] language sql immutable set search_path = '' as $$
  select array['ielts_writing', 'ielts_speaking', 'level_writing', 'level_speaking'];
$$;

create table public.ai_quality_checks (
  id bigint generated always as identity primary key,
  version text not null references public.assessment_engines (version),
  scope text not null check (scope = any(app.beta_scopes())),
  ran_at timestamptz not null default now(),
  samples int not null check (samples >= 0),
  within int not null check (within between 0 and samples),   -- marks inside the range the teachers set for the sample
  worst numeric(3, 1) not null check (worst between 0 and 9),  -- the furthest a mark was outside its range
  visuals int not null default 0 check (visuals >= 0),
  visuals_read int not null default 0 check (visuals_read between 0 and visuals),
  probes int not null default 0 check (probes >= 0),
  probes_passed int not null default 0 check (probes_passed between 0 and probes),
  models text[] not null,
  cost_usd numeric(10, 6),
  stand_in boolean not null,
  sample_set text not null check (length(sample_set) between 3 and 100),
  accepted_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  accepted_note text check (length(accepted_note) between 10 and 1000)
);
create index ai_quality_checks_version_idx on public.ai_quality_checks (version, scope, ran_at desc);
create index ai_quality_checks_accepted_by_idx on public.ai_quality_checks (accepted_by);

/** The smallest check that counts. It shows that the release works and is not wildly off; it is NOT calibration (docs/CALIBRATION.md). */
create function app.quality_passes(c public.ai_quality_checks) returns boolean language sql immutable set search_path = '' as $$
  select not c.stand_in and cardinality(c.models) > 0
     and c.samples >= case c.scope when 'level_writing' then 12 when 'ielts_writing' then 10 else 6 end
     and c.within * 10 >= c.samples * 7 and c.worst <= 1
     and c.probes >= case when c.scope in ('ielts_writing', 'level_writing') then 5 else 3 end and c.probes_passed = c.probes
     and (c.scope <> 'ielts_writing' or c.visuals >= 5) and c.visuals_read = c.visuals;
$$;

create table public.ai_beta_centers (
  center_id uuid primary key references public.centers (id) on delete cascade,
  scopes text[] not null default '{}' check (scopes <@ app.beta_scopes()),
  privacy_confirmed_on date not null,
  privacy_note text not null check (length(btrim(privacy_note)) between 20 and 1000),
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now()
);
create index ai_beta_centers_changed_by_idx on public.ai_beta_centers (changed_by);

alter table public.ai_quality_checks enable row level security;
alter table public.ai_beta_centers enable row level security;
create policy aal_required on public.ai_quality_checks as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy aal_required on public.ai_beta_centers as restrictive to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()));
create policy ai_quality_checks_select on public.ai_quality_checks for select to authenticated using ((select app.is_platform_admin()));
create policy ai_beta_centers_select on public.ai_beta_centers for select to authenticated using ((select app.is_platform_admin()));
revoke all on public.ai_quality_checks, public.ai_beta_centers from anon, authenticated;
grant select on public.ai_quality_checks, public.ai_beta_centers to authenticated;
grant all on public.ai_quality_checks, public.ai_beta_centers to service_role;

/** The kinds of work a submission has, for the beta: IELTS or by the level, written or spoken. */
create function app.submission_scopes(p_submission uuid) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct case when a.course = 'general' then 'level' else 'ielts' end || case q.type when 'speak' then '_speaking' else '_writing' end), '{}')
    from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
    cross join lateral app.assessment_questions(s.id) q where s.id = p_submission;
$$;

/** The release a new job of this work gets. */
create function app.engine_for(p_submission uuid) returns public.assessment_engines language sql stable security definer set search_path = '' as $$
  select e from public.assessment_engines e where e.is_current and (e.scale = 'band' or exists (
      select 1 from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
       where s.id = p_submission and a.course = 'general')) order by e.scale = 'level' desc limit 1;
$$;
select app.p15_patch('app.assessment_job_pin()', $o$(select e.version from public.assessment_engines e where e.is_current and (e.scale = 'band' or exists (
        select 1 from public.submissions s join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
         where s.id = new.submission_id and a.course = 'general')) order by e.scale = 'level' desc limit 1);$o$, '(app.engine_for(new.submission_id)).version;');

/** A beta release may mark this centre's work of these kinds. Always true for an ordinary release. */
create function app.beta_allows(p_version text, p_center uuid, p_scopes text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select e.stage <> 'beta' from public.assessment_engines e where e.version = p_version), true)
      or (cardinality(p_scopes) > 0 and exists (select 1 from public.ai_beta_centers b where b.center_id = p_center and p_scopes <@ b.scopes)
          and exists (select 1 from public.assessment_engines e where e.version = p_version and e.is_current)
          and not exists (select 1 from unnest(p_scopes) s where not exists (
                select 1 from public.ai_quality_checks c where c.version = p_version and c.scope = s and c.accepted_at is not null and app.quality_passes(c))));
$$;

select app.p15_patch('app.enqueue_assessment()', $o$  select l.max_attempts into v_max$o$, $n$  if not app.beta_allows((app.engine_for(new.id)).version, new.center_id, app.submission_scopes(new.id)) then return null; end if;
  select l.max_attempts into v_max$n$);
select app.p15_patch('public.retry_assessment(uuid)', $o$  select id into v_id from public.assessment_jobs where submission_id = s.id and status in ('pending', 'processing');$o$,
  $n$  if not app.beta_allows((app.engine_for(s.id)).version, s.center_id, app.submission_scopes(s.id)) then
    raise exception 'AI marking is not on for this kind of work in your centre. Mark this work yourself.';
  end if;
  select id into v_id from public.assessment_jobs where submission_id = s.id and status in ('pending', 'processing');$n$);
-- the last guard, right before money is spent and work is sent
select app.p15_patch('public.assessment_call_start(uuid,uuid,text,text,integer,integer,boolean,integer)', $o$  if (select count(*) from public.ai_requests r where r.job_id = j.id and r.question_id = p_question$o$,
  $n$  if not app.beta_allows(j.engine_version, j.center_id, app.submission_scopes(j.submission_id)) then
    update public.assessment_jobs set status = 'cancelled', last_error = 'beta_off', finished_at = now(), lease_token = null, lease_until = null where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if (select count(*) from public.ai_requests r where r.job_id = j.id and r.question_id = p_question$n$);

create function app.stop_beta_jobs() returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.assessment_jobs j set status = 'cancelled', last_error = 'beta_off', finished_at = now(), hold_reason = null
   where j.status = 'pending' and not app.beta_allows(j.engine_version, j.center_id, app.submission_scopes(j.submission_id));
  get diagnostics n = row_count;
  return n;
end $$;

/** The result of scripts/ai-prelaunch.mjs: numbers only. The rules above decide whether it passed. */
create function public.record_ai_quality_check(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.ai_quality_checks;
begin
  if not exists (select 1 from public.assessment_engines e where e.version = p->>'version' and e.stage = 'beta' and (e.scale = 'level') = (p->>'scope' like 'level%')) then
    raise exception 'This is not a beta release for that kind of work.';
  end if;
  insert into public.ai_quality_checks (version, scope, samples, within, worst, visuals, visuals_read, probes, probes_passed, models, cost_usd, stand_in, sample_set)
  values (p->>'version', p->>'scope', (p->>'samples')::int, (p->>'within')::int, (p->>'worst')::numeric, coalesce((p->>'visuals')::int, 0), coalesce((p->>'visuals_read')::int, 0),
          (p->>'probes')::int, (p->>'probes_passed')::int, (select array_agg(m) from jsonb_array_elements_text(p->'models') m), (p->>'cost_usd')::numeric,
          coalesce((p->>'stand_in')::boolean, true), p->>'sample_set') returning * into c;
  return jsonb_build_object('id', c.id, 'passed', app.quality_passes(c));
end $$;

create function public.accept_ai_quality_check(p_id bigint, p_note text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.ai_quality_checks;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  select * into c from public.ai_quality_checks where id = p_id for update;
  if c.id is null then raise exception 'The quality check was not found.'; end if;
  if not app.quality_passes(c) then raise exception 'This quality check did not pass, so it cannot be accepted.'; end if;
  if length(btrim(coalesce(p_note, ''))) not between 10 and 1000 then raise exception 'Say in a sentence who read the results and what they thought.'; end if;
  update public.ai_quality_checks set accepted_by = app.current_uid(), accepted_at = now(), accepted_note = btrim(p_note) where id = p_id;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (null, app.current_uid(), 'ai_quality_checks', null, 'ai_quality_accepted', jsonb_build_object('check', p_id, 'version', c.version, 'scope', c.scope, 'note', btrim(p_note)));
end $$;

/** Switches a beta release on (instead of the one in use) or off. Off stops its waiting work at once. */
create function public.set_ai_beta(p_version text, p_on boolean, p_reason text) returns int language plpgsql security definer set search_path = '' as $$
declare e public.assessment_engines; n int;
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  select * into e from public.assessment_engines where version = p_version and stage = 'beta' for update;
  if e.version is null then raise exception 'This is not a beta release for that kind of work.'; end if;
  if p_on is null or length(btrim(coalesce(p_reason, ''))) not between 10 and 500 then raise exception 'Say in a sentence why.'; end if;
  if p_on and not exists (select 1 from public.ai_quality_checks c where c.version = p_version and c.accepted_at is not null and app.quality_passes(c)) then
    raise exception 'First run the quality check of this release and accept its result.';
  end if;
  if p_on is distinct from e.is_current then
    update public.assessment_engines set is_current = false where scale = e.scale and is_current;
    if p_on then update public.assessment_engines set is_current = true where version = p_version;
    -- IELTS goes back to the release before the beta; there is none yet for the level
    elsif e.scale = 'band' then update public.assessment_engines set is_current = true where version = (select version from public.assessment_engines where scale = 'band' and stage = 'release' order by version desc limit 1);
    end if;
  end if;
  n := app.stop_beta_jobs();
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (null, app.current_uid(), 'assessment_engines', null, 'ai_beta', jsonb_build_object('version', p_version, 'on', p_on, 'reason', btrim(p_reason), 'stopped', n));
  return n;
end $$;

/** Which work of a centre a beta release may mark. An empty list takes the centre out of the beta. */
create function public.set_ai_beta_center(p_center uuid, p_scopes text[], p_privacy_on date, p_privacy_note text) returns int language plpgsql security definer set search_path = '' as $$
declare n int; v_scopes text[] := coalesce((select array_agg(distinct s order by s) from unnest(p_scopes) s), '{}');
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if not v_scopes <@ app.beta_scopes() then raise exception 'Choose kinds of work from the list.'; end if;
  if cardinality(v_scopes) > 0 and (p_privacy_on is null or p_privacy_on > (now() at time zone 'Asia/Tashkent')::date or length(btrim(coalesce(p_privacy_note, ''))) not between 20 and 1000) then
    raise exception 'Write down how the centre, its students and the parents of minors agreed to AI marking, and the date.';
  end if;
  if cardinality(v_scopes) = 0 then update public.ai_beta_centers set scopes = '{}', changed_by = app.current_uid(), changed_at = now() where center_id = p_center;
  else insert into public.ai_beta_centers (center_id, scopes, privacy_confirmed_on, privacy_note, changed_by) values (p_center, v_scopes, p_privacy_on, btrim(p_privacy_note), app.current_uid())
    on conflict (center_id) do update set scopes = excluded.scopes, privacy_confirmed_on = excluded.privacy_confirmed_on, privacy_note = excluded.privacy_note, changed_by = excluded.changed_by, changed_at = now();
  end if;
  n := app.stop_beta_jobs();
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (p_center, app.current_uid(), 'ai_beta_centers', null, 'ai_beta_center', jsonb_build_object('scopes', v_scopes, 'privacy_on', p_privacy_on, 'stopped', n));
  return n;
end $$;

/** For the review page: can the AI be asked about this homework, and is it a beta? */
create function public.homework_ai(p_homework uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h public.homework; a public.assignments; e public.assessment_engines; v_scopes text[];
begin
  select * into h from public.homework where id = p_homework;
  if h.id is null or not (app.has_role(h.center_id, '{owner,admin,academic_manager}') or app.can_teach_group(h.group_id)) then perform app.forbid(); end if;
  select * into a from public.assignments where id = h.assignment_id;
  select * into e from public.assessment_engines x where x.is_current and (x.scale = 'band' or a.course = 'general') order by x.scale = 'level' desc limit 1;
  select coalesce(array_agg(distinct case when a.course = 'general' then 'level' else 'ielts' end || case q->>'type' when 'speak' then '_speaking' else '_writing' end), '{}') into v_scopes
    from jsonb_array_elements(coalesce(a.content->'questions', '[]')) q where q->>'type' in ('open', 'speak');
  return jsonb_build_object('beta', coalesce(e.stage = 'beta', false), 'on', app.beta_allows(e.version, h.center_id, v_scopes));
end $$;

-- ============================================================ 4. never released automatically
select app.p15_patch('public.assessment_complete(uuid,uuid,jsonb,jsonb)', $o$  if v_policy = 'auto_release' and v_allowed$o$,
  $n$  if not exists (select 1 from public.assessment_engines e where e.version = j.engine_version and e.stage = 'beta') and v_policy = 'auto_release' and v_allowed$n$);
create function app.no_automatic_beta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'auto' and exists (select 1 from public.submission_assessments a join public.assessment_jobs j on j.id = a.job_id join public.assessment_engines e on e.version = j.engine_version
                                    where a.id = new.assessment_id and e.stage = 'beta') then
    raise exception 'A beta result is released by a mentor only.';
  end if;
  return new;
end $$;
create trigger assessment_releases_no_auto_beta before insert on public.assessment_releases for each row execute function app.no_automatic_beta();

-- ============================================================ 5. the AI's marks beside the mentor's
-- true: the mentor gave marks of their own, criterion by criterion. An approval copies the AI's marks into the mentor's row; those are not the mentor's.
alter table public.submission_assessments add column by_criteria boolean not null default false;
select app.p15_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', 'created_by, items, exam)', 'created_by, items, exam, by_criteria)');
select app.p15_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', 'app.hand_estimate(v_h.assignment_id, v_items))', 'app.hand_estimate(v_h.assignment_id, v_items), v_items is not null)');
-- the AI's corrections of a written answer stay with the mentor's marks: the mentor saw them and releases the whole
select app.p15_patch('public.review_submission(uuid,numeric,text,numeric,jsonb)', $o$  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = p_submission;$o$,
  $n$  if v_items is not null and a.id is not null then
    v_items := (select jsonb_object_agg(i.key, i.value || case when i.value->>'type' = 'open' and jsonb_typeof(a.items->i.key->'corrections') = 'array' then jsonb_build_object('corrections', a.items->i.key->'corrections') else '{}' end) from jsonb_each(v_items) i);
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = p_submission;$n$);
select app.p15_patch('public.my_homework_result(uuid)', $o$when v_a.source = 'mentor' and v_a.based_on is null then true end$o$, $n$when v_a.source = 'mentor' and (v_a.based_on is null or v_a.by_criteria) then true end$n$);
/**
 * One row for each criterion (and the whole) a mentor marked after the AI did, first correction only. Work the mentor released
 * with the AI's marks as they were is counted apart ("accepted"): it says less than marks of their own. And even these mentors
 * saw the AI's marks first, so blind marks are still needed before any claim (docs/CALIBRATION.md). Numbers only.
 */
create function app.ai_pairs() returns table (version text, scope text, submission_id uuid, question_id text, task text, level text, criterion text, unit text, ai numeric, mentor numeric, at timestamptz)
language sql stable security definer set search_path = '' as $$
  with m as (
    select distinct on (m.based_on) m.*, x.items as ai_items, x.band as ai_band, x.final_score as ai_final, x.prompt_version as made, a.course, a.level::text as lvl, a.content
      from public.submission_assessments m join public.submission_assessments x on x.id = m.based_on and x.source = 'ai'
      join public.submissions s on s.id = m.submission_id join public.homework h on h.id = s.homework_id join public.assignments a on a.id = h.assignment_id
     where m.source = 'mentor' order by m.based_on, m.version)
  select split_part(m.made, '+', 1), case when m.course = 'general' then 'level' else 'ielts' end || case when c.key = ':speaking' then '_speaking' else '_writing' end,
         m.submission_id, c.key, case when c.key <> ':speaking' then app.question_task(m.content, c.key) end, m.lvl, c.name, c.unit, c.mark, coalesce(d->>'mark', d->>'band')::numeric, m.created_at
    from m cross join lateral (   -- a mentor gives one set of marks for all the speaking: beside it, the mean of the AI's
      select case when i.value->>'type' = 'speak' then ':speaking' else i.key end as key, x->>'name' as name, case when x ? 'mark' then 'mark' else 'band' end as unit, round(avg(coalesce(x->>'mark', x->>'band')::numeric), 2) as mark
        from jsonb_each(m.ai_items) i cross join lateral jsonb_array_elements(case when jsonb_typeof(i.value->'criteria') = 'array' then i.value->'criteria' else '[]' end) x group by 1, 2, 3) c
    join lateral jsonb_array_elements(case when jsonb_typeof(m.items->c.key->'criteria') = 'array' then m.items->c.key->'criteria' else '[]' end) d on d->>'name' = c.name and (d ? 'mark') = (c.unit = 'mark')
   where m.by_criteria
  union all
  select split_part(m.made, '+', 1), case when m.course = 'general' then 'level' else 'ielts' end || case when exists (select 1 from jsonb_each(m.ai_items) i where i.value->>'type' = 'speak') then '_speaking' else '_writing' end,
         m.submission_id, null, null, m.lvl, 'Overall', case when m.ai_band is not null and m.band is not null then 'band' else 'percent' end,
         case when m.ai_band is not null and m.band is not null then m.ai_band else m.ai_final end, case when m.ai_band is not null and m.band is not null then m.band else m.final_score end, m.created_at
    from m where (m.ai_final is not null or (m.ai_band is not null and m.band is not null))
     and (m.by_criteria or m.final_score is distinct from m.ai_final or m.band is distinct from m.ai_band);   -- not a mere approval
$$;

/** How far the AI is from the mentors, for each release, kind of work and criterion. */
create function public.platform_ai_agreement() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  return jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.version, x.scope, x.unit, x.criterion), '[]') from (
       select version, scope, criterion, unit, count(*) as n, round(avg(abs(ai - mentor)), 2) as off, round(avg(ai - mentor), 2) as bias,
              round(100.0 * count(*) filter (where abs(ai - mentor) <= case unit when 'percent' then 5 else 0.5 end) / count(*)) as close
         from app.ai_pairs() where ai is not null and mentor is not null group by 1, 2, 3, 4) x),
    'work', (select coalesce(jsonb_agg(to_jsonb(y) order by y.version), '[]') from (
       select split_part(a.prompt_version, '+', 1) as version, count(*) as marked, count(*) filter (where a.final_score is null) as unmarked,
              count(*) filter (where exists (select 1 from public.assessment_releases r where r.assessment_id = a.id)) as accepted,
              count(*) filter (where exists (select 1 from public.submission_assessments m where m.based_on = a.id)) as corrected
         from public.submission_assessments a where a.source = 'ai' group by 1) y));
end $$;

/** For /platform/ai: the beta releases, their checks, and the centres in the beta. */
create function public.platform_ai_beta() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  return jsonb_build_object(
    'releases', (select coalesce(jsonb_agg(jsonb_build_object('version', e.version, 'scale', e.scale, 'on', e.is_current) order by e.version), '[]') from public.assessment_engines e where e.stage = 'beta'),
    'checks', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('passed', app.quality_passes(c)) order by c.ran_at desc), '[]')
                 from (select * from public.ai_quality_checks order by ran_at desc limit 20) x join public.ai_quality_checks c on c.id = x.id),
    'centers', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'scopes', coalesce(b.scopes, '{}'), 'privacy_on', b.privacy_confirmed_on, 'privacy_note', b.privacy_note) order by c.name), '[]')
                  from public.centers c left join public.ai_beta_centers b on b.center_id = c.id));
end $$;

/** The same pairs one by one, for the calibration script. The work is a number nobody can trace without the database. */
create function public.ai_calibration_export(p_version text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('work', left(md5(p.submission_id::text || p.version), 12), 'scope', p.scope, 'task', p.task, 'level', p.level, 'criterion', p.criterion, 'unit', p.unit,
            'ai', p.ai, 'mentor', p.mentor, 'month', to_char(p.at at time zone 'Asia/Tashkent', 'YYYY-MM')) order by p.submission_id, p.question_id nulls last, p.criterion), '[]')
            from app.ai_pairs() p where p.version = p_version and p.ai is not null and p.mentor is not null);
end $$;

-- ============================================================ 6. keeping
/** A mark without its words. */
create function app.item_numbers(it jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('type', it->'type', 'percent', it->'percent', 'criteria', (select coalesce(jsonb_agg(
             case when it->>'scale' = 'level' then jsonb_build_object('name', c->'name', 'mark', c->'mark', 'percent', c->'percent') else jsonb_build_object('name', c->'name', 'band', c->'band') end), '[]')
             from jsonb_array_elements(coalesce(it->'criteria', '[]')) c))
      || case when it->>'scale' = 'level' then jsonb_build_object('scale', 'level', 'level', it->'level') else jsonb_build_object('band', it->'band') end;
$$;
create or replace function app.assessment_retention_tick() returns integer language plpgsql security definer set search_path = '' as $$
declare v_days int; n int;
begin
  select text_retention_days into v_days from public.ai_limit_defaults where id;
  if v_days is null then return 0; end if;
  perform set_config('app.retention', 'on', true);
  -- what the AI wrote, also where an approval copied it; what a mentor wrote is the student's result and stays
  update public.submission_assessments a
     set items = (select coalesce(jsonb_object_agg(e.key, case when a.by_criteria then e.value - 'corrections' else app.item_numbers(e.value) end), '{}'::jsonb) from jsonb_each(a.items) e),
         feedback = case when a.by_criteria then a.feedback end, redacted_at = now()
   where a.id in (select id from public.submission_assessments where (source = 'ai' or based_on is not null) and redacted_at is null
                  and created_at < now() - make_interval(days => v_days) limit 5000);
  get diagnostics n = row_count;
  perform set_config('app.retention', 'off', true);
  -- results of jobs that never completed (failed, cancelled) hold AI text too
  delete from public.assessment_job_items i using public.assessment_jobs j
   where j.id = i.job_id and j.status in ('failed', 'cancelled') and j.finished_at < now() - interval '30 days';
  return n;
end $$;

drop function app.p15_patch(regprocedure, text, text, int);
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('question_visual', 'visual_state', 'clean_visual', 'beta_scopes', 'quality_passes', 'submission_scopes', 'engine_for', 'beta_allows', 'stop_beta_jobs', 'no_automatic_beta', 'ai_pairs', 'item_numbers') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('accept_ai_quality_check', 'set_ai_beta', 'set_ai_beta_center', 'homework_ai', 'platform_ai_agreement', 'platform_ai_beta', 'ai_calibration_export') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function public.record_ai_quality_check(jsonb) from public, anon, authenticated;
grant execute on function public.record_ai_quality_check(jsonb) to service_role;
