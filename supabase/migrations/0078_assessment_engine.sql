-- 0078: automatic AI assessment of written and spoken homework (Sprint 1).
--
-- What happens
--   1. A student submits homework that has written ("open") or spoken
--      ("speak") questions. save_submission is unchanged: objective questions
--      are marked by the existing database logic and the submission waits
--      with no score (0061). A trigger queues one assessment job.
--   2. A server worker (service role only) claims the job with a lease,
--      reads the answers through assessment_input (never the answer keys),
--      asks the AI, and hands the validated result to assessment_complete.
--      A stale worker whose lease was given to another worker is refused
--      (fencing by lease token).
--   3. The result is stored as an immutable assessment version. The final
--      homework percentage is computed here, deterministically, from the
--      maximum marks of every question and the assignment's optional
--      objective/subjective weight. IELTS bands are stored separately.
--   4. Review policy per centre: mentor_approval (default) keeps the result
--      for the mentor; auto_release releases it at once, but only when the
--      platform has allowed it for the centre after calibration, and never
--      when the result carries a flag.
--   5. Releasing (automatic, mentor approval, mentor override, or the old
--      manual review) appends a release record; the submission's score,
--      feedback and status are written only there, under a row lock, so
--      coins, notifications and parent Telegram messages fire once.
--
-- Also
--   * AI usage: finish_ai_request is closed to users (it trusted the
--     caller's cost); usage is recorded by the server through the service
--     role, with input, output, reasoning and audio tokens. Cost is the
--     provider's figure, or computed from ai_model_prices, or explicitly
--     'unknown' (never silently zero).
--   * Limits: AI plans (assessments per day and month, monthly AI budget)
--     defined by Jamy platform admins; a centre gets a plan (later from its
--     subscription) and optional overrides. No plan, no automatic
--     assessment. A claim reserves the estimated cost of the batch it takes,
--     under a per-centre lock, so parallel workers cannot spend past the
--     budget. Assessments do not use the mentors' drafting allowance.
--   * Large homework: each question's result is saved as soon as the AI
--     returns it; a long homework is marked in batches over several
--     attempts, and a result exists only once every answered question has
--     one (never a partial result).
--   * KPIs: automatic releases no longer count as mentor reviews;
--     assessment_stats reports AI and manual work, overrides, processing time,
--     time saved and AI cost per centre.
--   * Retention: AI texts (transcripts, comments) are redacted after a set
--     time; old speaking recordings are listed for deletion by the server.
--
-- Existing centres start with automatic assessment off (the owner turns it
-- on in Settings); new centres start with it on, in mentor_approval.
--
-- Rollback: supabase/rollback/0078_assessment_engine.down.sql

-- =====================================================================
-- 1. Types and columns
-- =====================================================================
create type public.assessment_job_status as enum ('pending', 'processing', 'completed', 'failed', 'cancelled');
create type public.assessment_policy as enum ('mentor_approval', 'auto_release');
create type public.assessment_release_kind as enum ('auto', 'approved', 'override', 'manual');

alter table public.centers
  add column assessment_enabled boolean not null default true,
  add column assessment_policy public.assessment_policy not null default 'mentor_approval';
-- centres that exist today opt in themselves
update public.centers set assessment_enabled = false;

-- how the current score was given (null: before 0078, a manual review)
alter table public.submissions
  add column reviewed_via public.assessment_release_kind,
  add constraint submissions_id_center_key unique (id, center_id);

-- =====================================================================
-- 2. Limits: AI plans, platform defaults, per-centre values
-- =====================================================================
-- An AI plan: assessments a day and a month and the monthly AI budget (USD).
-- Jamy platform admins define plans (set_ai_plan). The subscription module
-- (V1 item 5) assigns a centre its plan through set_center_ai_limits, the
-- same function the admin screen uses. No plan is seeded: allowances and
-- budgets are a commercial decision. A centre with no plan and no complete
-- override gets no automatic assessment (its jobs wait as 'no_plan').
create table public.ai_plans (
  code                  text primary key check (code ~ '^[a-z0-9_-]{1,40}$'),
  name                  text not null check (length(btrim(name)) between 1 and 80),
  assessments_per_day   int not null check (assessments_per_day >= 0),
  assessments_per_month int not null check (assessments_per_month >= 0),
  monthly_budget_usd    numeric(10,2) check (monthly_budget_usd >= 0),
  no_budget_cap         boolean not null default false,
  updated_at            timestamptz not null default now(),
  updated_by            uuid,
  check (no_budget_cap = (monthly_budget_usd is null))        -- a budget, or explicitly none
);

-- One row. Jamy platform admins change it; nothing here is a price list.
create table public.ai_limit_defaults (
  id                        boolean primary key default true check (id),
  default_plan_code         text references public.ai_plans(code) on update cascade on delete set null,  -- null: each centre needs a plan
  reserve_usd_per_item      numeric(8,4) not null default 0.05 check (reserve_usd_per_item > 0 and reserve_usd_per_item <= 10),
  max_attempts              smallint not null default 3 check (max_attempts between 1 and 10),
  audio_retention_days      int check (audio_retention_days >= 30),                   -- null: keep
  text_retention_days       int check (text_retention_days >= 30),                    -- null: keep
  minutes_per_written_review numeric(5,1) not null default 6 check (minutes_per_written_review >= 0),
  minutes_per_spoken_review  numeric(5,1) not null default 8 check (minutes_per_spoken_review >= 0),
  updated_at                timestamptz not null default now()
);
-- audio: null = recordings are kept and never deleted automatically (founder, 17 Dec 2026)
insert into public.ai_limit_defaults (id, audio_retention_days, text_retention_days) values (true, null, 730);

-- A centre's plan and its own values; a null column means "from the plan".
create table public.center_ai_limits (
  center_id             uuid primary key references public.centers(id) on delete cascade,
  plan_code             text references public.ai_plans(code) on update cascade,   -- null: the default plan
  assessments_per_day   int check (assessments_per_day >= 0),
  assessments_per_month int check (assessments_per_month >= 0),
  monthly_budget_usd    numeric(10,2) check (monthly_budget_usd >= 0),
  no_budget_cap         boolean not null default false,   -- true: no money cap whatever the plan says
  auto_release_allowed  boolean not null default false,   -- set after calibration against mentor marks
  updated_at            timestamptz not null default now(),
  updated_by            uuid
);

-- The limits that apply to a centre: its overrides, else its plan, else
-- the default plan. configured is false when no limit can be worked out:
-- then nothing is assessed automatically.
create function app.ai_limits(p_center uuid)
returns table (per_day int, per_month int, budget_usd numeric, auto_release_allowed boolean,
               max_attempts smallint, audio_days int, text_days int, plan_code text, plan_name text,
               configured boolean, reserve_usd_per_item numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce(l.assessments_per_day, p.assessments_per_day),
         coalesce(l.assessments_per_month, p.assessments_per_month),
         case when coalesce(l.no_budget_cap, false) then null
              when l.monthly_budget_usd is not null then l.monthly_budget_usd
              else p.monthly_budget_usd end,
         coalesce(l.auto_release_allowed, false),
         d.max_attempts, d.audio_retention_days, d.text_retention_days, p.code, p.name,
         coalesce(l.assessments_per_day, p.assessments_per_day) is not null
           and coalesce(l.assessments_per_month, p.assessments_per_month) is not null
           and (coalesce(l.no_budget_cap, false) or l.monthly_budget_usd is not null or p.code is not null),
         d.reserve_usd_per_item
  from public.ai_limit_defaults d
  left join public.center_ai_limits l on l.center_id = p_center
  left join public.ai_plans p on p.code = coalesce(l.plan_code, d.default_plan_code)
  where d.id;
$$;

-- =====================================================================
-- 3. Prices and usage accounting
-- =====================================================================
-- USD per million tokens, entered by platform admins from the provider's
-- official price page. No row means the price is unknown.
create table public.ai_model_prices (
  model                  text not null check (length(model) between 1 and 100),
  effective_from         date not null default current_date,
  input_usd_per_mtok     numeric(12,6) not null check (input_usd_per_mtok >= 0),
  output_usd_per_mtok    numeric(12,6) not null check (output_usd_per_mtok >= 0),
  reasoning_usd_per_mtok numeric(12,6) check (reasoning_usd_per_mtok >= 0),   -- null: same as output
  audio_usd_per_mtok     numeric(12,6) check (audio_usd_per_mtok >= 0),       -- null: unknown for audio
  source                 text check (length(source) <= 300),
  created_at             timestamptz not null default now(),
  created_by             uuid,
  primary key (model, effective_from)
);

alter table public.ai_requests
  add column reasoning_tokens int check (reasoning_tokens >= 0),
  add column audio_tokens     int check (audio_tokens >= 0),
  add column cost_status      text check (cost_status in ('provider', 'computed', 'unknown')),
  add column job_id           uuid,
  add column finished_at      timestamptz;
alter table public.ai_requests drop constraint ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check
  check (kind in ('generate', 'extract', 'audio', 'test', 'feedback', 'speaking', 'assessment'));
create index ai_requests_center_kind_idx on public.ai_requests (center_id, kind, created_at);

-- Price in force for a model on a day; the provider prefix ("google/") is optional.
create function app.ai_price(p_model text, p_at timestamptz)
returns public.ai_model_prices language sql stable security definer set search_path = '' as $$
  select p.* from public.ai_model_prices p
  where p.model in (p_model, split_part(p_model, '/', 2)) and p.effective_from <= (p_at at time zone 'UTC')::date
  order by (p.model = p_model) desc, p.effective_from desc
  limit 1;
$$;

-- Cost in USD, or null when it cannot be known. Prompt tokens include audio
-- tokens; completion tokens include reasoning tokens (both providers).
create function app.ai_cost(p_model text, p_prompt int, p_completion int, p_reasoning int, p_audio int, p_at timestamptz)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare p public.ai_model_prices; v_audio int := greatest(coalesce(p_audio, 0), 0); v_reason int := greatest(coalesce(p_reasoning, 0), 0);
begin
  if coalesce(p_prompt, 0) = 0 and coalesce(p_completion, 0) = 0 then return 0; end if;
  p := app.ai_price(p_model, p_at);
  if p.model is null then return null; end if;
  if v_audio > 0 and p.audio_usd_per_mtok is null then return null; end if;
  return round((greatest(coalesce(p_prompt, 0) - v_audio, 0) * p.input_usd_per_mtok
              + v_audio * coalesce(p.audio_usd_per_mtok, 0)
              + greatest(coalesce(p_completion, 0) - v_reason, 0) * p.output_usd_per_mtok
              + v_reason * coalesce(p.reasoning_usd_per_mtok, p.output_usd_per_mtok)) / 1000000.0, 6);
end $$;

-- Writes the outcome of one AI request (once). Cost: the provider's figure
-- when it reported one, else computed from the price list, else unknown.
create function app.record_ai_usage(p_id bigint, p_model text, p_prompt int, p_completion int, p_reasoning int,
                                    p_audio int, p_provider_cost numeric, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cost numeric; v_status text; v_prompt int := least(greatest(coalesce(p_prompt, 0), 0), 10000000);
        v_completion int := least(greatest(coalesce(p_completion, 0), 0), 10000000);
begin
  if p_provider_cost is not null and p_provider_cost >= 0 then
    v_cost := p_provider_cost; v_status := 'provider';
  else
    v_cost := app.ai_cost(p_model, v_prompt, v_completion, p_reasoning, p_audio, now());
    v_status := case when v_cost is null then 'unknown' else 'computed' end;
  end if;
  update public.ai_requests
     set model = left(coalesce(p_model, ''), 100), prompt_tokens = v_prompt, completion_tokens = v_completion,
         reasoning_tokens = least(greatest(coalesce(p_reasoning, 0), 0), v_completion),
         audio_tokens = least(greatest(coalesce(p_audio, 0), 0), v_prompt),
         cost_usd = v_cost, cost_status = v_status, ok = coalesce(p_ok, false), finished_at = now()
   where id = p_id and finished_at is null and ok is null;
end $$;

-- The old finish_ai_request took the cost from whoever called it, so a
-- mentor could under-report their own usage. It is closed to users; the
-- server records usage through finish_ai_usage with the service role.
revoke execute on function public.finish_ai_request(bigint, text, int, int, numeric, boolean) from authenticated;

create function public.finish_ai_usage(p_id bigint, p_model text, p_prompt int, p_completion int, p_reasoning int,
                                       p_audio int, p_provider_cost numeric, p_ok boolean)
returns void language sql security definer set search_path = '' as $$
  select app.record_ai_usage(p_id, p_model, p_prompt, p_completion, p_reasoning, p_audio, p_provider_cost, p_ok);
$$;
revoke execute on function public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean) from public, anon, authenticated;
grant execute on function public.finish_ai_usage(bigint, text, int, int, int, int, numeric, boolean) to service_role;

-- Mentors' drafting allowance no longer counts automatic assessments.
create or replace function public.claim_ai_request(p_center uuid, p_kind text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not (app.is_staff(p_center) or app.has_role(p_center, '{mentor}')) then perform app.forbid(); end if;
  if p_kind = 'assessment' then perform app.forbid(); end if;
  if (select count(*) from public.ai_requests where user_id = app.current_uid() and kind <> 'assessment'
      and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'AI limit reached: 20 requests per hour. Try again a little later.';
  end if;
  if (select count(*) from public.ai_requests where center_id = p_center and kind <> 'assessment'
      and created_at > now() - interval '1 day') >= 200 then
    raise exception 'AI limit reached for your centre today (200 requests).';
  end if;
  insert into public.ai_requests (center_id, user_id, kind) values (p_center, app.current_uid(), p_kind) returning id into v_id;
  return v_id;
end $$;

-- =====================================================================
-- 4. Scoring: maximum marks per question and optional weights
-- =====================================================================
-- Optional weight of the objective part, 0-100; null = by marks alone.
create table public.assignment_weights (
  assignment_id    uuid primary key,
  center_id        uuid not null,
  objective_weight smallint check (objective_weight between 0 and 100),
  updated_by       uuid,
  updated_at       timestamptz not null default now(),
  foreign key (assignment_id, center_id) references public.assignments(id, center_id) on delete cascade,
  foreign key (updated_by, center_id)    references public.memberships(id, center_id)
);

-- Maximum marks of a written or spoken question: its "marks" (1-100), else 10.
create function app.subjective_marks(q jsonb) returns int
language sql immutable set search_path = '' as $$
  select case when coalesce(q->>'type', 'mc') not in ('open', 'speak') then 0
              when q->>'marks' ~ '^\d{1,3}$' then least(greatest((q->>'marks')::int, 1), 100)
              else 10 end;
$$;

-- Deterministic final percentage. p_percent: {question id: 0-100} for the
-- written and spoken questions (missing = 0).
create function app.assessment_score(p_assignment uuid, p_answers jsonb, p_percent jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_q jsonb; v_k jsonb; x jsonb; v_w smallint;
        oe int := 0; ot int := 0; se numeric := 0; stt int := 0; m int; v_final numeric;
begin
  select a.content->'questions', coalesce(k.answers, '{}'::jsonb), w.objective_weight into v_q, v_k, v_w
  from public.assignments a
  left join public.assignment_keys k on k.assignment_id = a.id
  left join public.assignment_weights w on w.assignment_id = a.id
  where a.id = p_assignment;
  for x in select * from jsonb_array_elements(coalesce(v_q, '[]'::jsonb)) loop
    if coalesce(x->>'type', 'mc') in ('open', 'speak') then
      m := app.subjective_marks(x);
      stt := stt + m;
      se := se + m * least(greatest(coalesce((p_percent->>(x->>'id'))::numeric, 0), 0), 100) / 100.0;
    else
      ot := ot + app.question_marks(x, v_k->(x->>'id'));
      oe := oe + app.grade_one(x, v_k->(x->>'id'), p_answers->(x->>'id'));
    end if;
  end loop;
  if ot + stt = 0 then v_final := null;
  elsif v_w is null or ot = 0 or stt = 0 then v_final := 100.0 * (oe + se) / (ot + stt);
  else v_final := v_w * (100.0 * oe / ot) / 100.0 + (100 - v_w) * (100.0 * se / stt) / 100.0;
  end if;
  return jsonb_build_object('objective_earned', oe, 'objective_total', ot,
                            'subjective_earned', round(se, 2), 'subjective_total', stt,
                            'objective_weight', case when ot > 0 and stt > 0 then v_w end,
                            'final', round(v_final, 2));
end $$;

-- A band (0-9 in halves) as a homework percentage: band / 9.
create function app.band_percent(p_band numeric) returns numeric
language sql immutable set search_path = '' as $$
  select round(least(greatest(p_band, 0), 9) / 9.0 * 100, 2);
$$;

-- =====================================================================
-- 5. Jobs, assessment versions, releases
-- =====================================================================
create table public.assessment_jobs (
  id               uuid primary key default gen_random_uuid(),
  center_id        uuid not null,
  submission_id    uuid not null,
  status           public.assessment_job_status not null default 'pending',
  attempts         smallint not null default 0,
  max_attempts     smallint not null default 3,
  run_after        timestamptz not null default now(),
  lease_token      uuid,
  lease_until      timestamptz,
  input_hash       text not null,
  hold_reason      text check (hold_reason ~ '^[a-z_]{1,40}$'),
  last_error       text check (last_error ~ '^[a-z_]{1,40}$'),   -- a code, never AI or student text
  reserved_usd     numeric(12,6) not null default 0 check (reserved_usd >= 0),       -- budget held while processing
  reserved_item_usd numeric(12,6) not null default 0 check (reserved_item_usd >= 0), -- released per saved item
  requested_by     uuid,                                         -- null: automatic
  created_at       timestamptz not null default now(),
  first_claimed_at timestamptz,
  started_at       timestamptz,
  finished_at      timestamptz,
  unique (id, center_id),
  foreign key (submission_id, center_id) references public.submissions(id, center_id) on delete cascade,
  foreign key (requested_by, center_id)  references public.memberships(id, center_id)
);
-- one live job per submission: the duplicate guard
create unique index assessment_jobs_live_idx on public.assessment_jobs (submission_id) where status in ('pending', 'processing');
create index assessment_jobs_due_idx on public.assessment_jobs (run_after) where status = 'pending';
create index assessment_jobs_lease_idx on public.assessment_jobs (lease_until) where status = 'processing';
create index assessment_jobs_center_idx on public.assessment_jobs (center_id, first_claimed_at);

-- A job holds budget only while it is processing.
create function app.assessment_job_reservation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status <> 'processing' then new.reserved_usd := 0; new.reserved_item_usd := 0; end if;
  return new;
end $$;
create trigger assessment_jobs_reservation before update on public.assessment_jobs
  for each row execute function app.assessment_job_reservation();

-- Each question's result, saved by the worker the moment the AI returns it
-- (assessment_item_save), so a long homework is marked in batches over
-- several attempts and no answer is sent to the AI twice. Nobody but the
-- worker functions reads these: people see a result only once every
-- answered question has one (assessment_complete copies them into a
-- version and deletes them). item is null when a question could not be
-- assessed; flags say why (no_audio, audio_too_long, unassessable).
create table public.assessment_job_items (
  job_id         uuid not null,
  center_id      uuid not null,
  question_id    text not null check (length(question_id) between 1 and 100),
  attempt        smallint not null,
  item           jsonb check (jsonb_typeof(item) = 'object'),
  flags          text[] not null default '{}',
  ai_request_ids bigint[] not null default '{}',
  created_at     timestamptz not null default now(),
  primary key (job_id, question_id),
  foreign key (job_id, center_id) references public.assessment_jobs(id, center_id) on delete cascade
);

-- Every version of an assessment, AI or mentor. Never edited; the only
-- change ever made is the retention redaction of texts (redacted_at).
create table public.submission_assessments (
  id                uuid primary key default gen_random_uuid(),
  center_id         uuid not null,
  submission_id     uuid not null,
  version           int not null check (version >= 1),
  source            text not null check (source in ('ai', 'mentor')),
  job_id            uuid unique,                       -- one AI result per job
  based_on          uuid,                              -- the AI version a mentor changed
  answers_hash      text not null,
  items             jsonb not null default '{}'::jsonb check (jsonb_typeof(items) = 'object'),
  feedback          text check (length(feedback) <= 2000),
  band              numeric(2,1) check (band between 0 and 9 and band * 2 = floor(band * 2)),
  objective_earned  int,
  objective_total   int,
  subjective_earned numeric(7,2),
  subjective_total  int,
  objective_weight  smallint,
  final_score       numeric(5,2) check (final_score between 0 and 100),
  flags             text[] not null default '{}',
  model             text check (length(model) <= 100),
  prompt_version    text check (length(prompt_version) <= 40),
  ai_request_ids    bigint[] not null default '{}',
  created_by        uuid,                              -- membership; null for AI
  created_at        timestamptz not null default now(),
  redacted_at       timestamptz,
  unique (id, center_id),
  unique (submission_id, version),
  foreign key (submission_id, center_id) references public.submissions(id, center_id) on delete cascade,
  foreign key (job_id, center_id)        references public.assessment_jobs(id, center_id),
  foreign key (based_on, center_id)      references public.submission_assessments(id, center_id),
  foreign key (created_by, center_id)    references public.memberships(id, center_id)
);
create index submission_assessments_sub_idx on public.submission_assessments (submission_id, version desc);

-- What students and parents were given, in order. Each release supersedes
-- the one before it; the unique keys keep the history a single line even
-- when two mentors act at once.
create table public.assessment_releases (
  id            uuid primary key default gen_random_uuid(),
  center_id     uuid not null,
  submission_id uuid not null,
  assessment_id uuid not null,
  kind          public.assessment_release_kind not null,
  score         numeric(5,2) not null check (score between 0 and 100),
  band          numeric(2,1) check (band between 0 and 9),
  feedback      text check (length(feedback) <= 2000),
  released_by   uuid,                                  -- membership; null = automatic
  supersedes    uuid unique,
  created_at    timestamptz not null default now(),
  unique (id, center_id),
  foreign key (submission_id, center_id) references public.submissions(id, center_id) on delete cascade,
  foreign key (assessment_id, center_id) references public.submission_assessments(id, center_id),
  foreign key (released_by, center_id)   references public.memberships(id, center_id),
  foreign key (supersedes, center_id)    references public.assessment_releases(id, center_id)
);
create unique index assessment_releases_first_idx on public.assessment_releases (submission_id) where supersedes is null;
create index assessment_releases_sub_idx on public.assessment_releases (submission_id, created_at desc);

-- Speaking recordings removed after the retention period.
create table public.speaking_audio_purges (
  submission_id uuid primary key,
  center_id     uuid not null,
  paths         text[] not null,
  purged_at     timestamptz not null default now(),
  foreign key (submission_id, center_id) references public.submissions(id, center_id) on delete cascade
);

-- History is never edited. Deleting a whole centre (its cascade) or the QA
-- clean-up (`set local app.cleanup = 'on'`) may remove it; a submission's
-- own cascade may too (homework deleted with its centre).
create function app.assessment_history_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 or current_setting('app.cleanup', true) = 'on'
       or not exists (select 1 from public.centers where id = old.center_id) then
      return old;
    end if;
    raise exception 'assessment history is never edited or deleted';
  end if;
  -- the one permitted change: retention redaction of AI texts
  if tg_table_name = 'submission_assessments' and current_setting('app.retention', true) = 'on' then
    if (to_jsonb(old)->>'redacted_at') is null and (to_jsonb(new)->>'redacted_at') is not null
       and (to_jsonb(new) - 'items' - 'feedback' - 'redacted_at') = (to_jsonb(old) - 'items' - 'feedback' - 'redacted_at') then
      return new;
    end if;
  end if;
  raise exception 'assessment history is never edited or deleted';
end $$;
create trigger submission_assessments_guard before update or delete on public.submission_assessments
  for each row execute function app.assessment_history_guard();
create trigger assessment_releases_guard before update or delete on public.assessment_releases
  for each row execute function app.assessment_history_guard();
create trigger assessment_releases_audit after insert on public.assessment_releases
  for each row execute function app.audit();
create trigger center_ai_limits_audit after insert or update or delete on public.center_ai_limits
  for each row execute function app.audit();

-- automatic AI requests belong to no person
alter table public.ai_requests alter column user_id drop not null;

-- =====================================================================
-- 6. Who may see the assessment of a submission
-- =====================================================================
create function app.can_review_submission(p_submission uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.submissions s join public.homework h on h.id = s.homework_id
                 where s.id = p_submission and (app.is_staff(s.center_id) or app.is_mentor_of_group(h.group_id)));
$$;

-- =====================================================================
-- 7. Queue: enqueue on submit
-- =====================================================================
create function app.enqueue_assessment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_assignment uuid; v_max smallint;
begin
  if new.status <> 'submitted' or old.status = 'submitted' or new.score is not null then return null; end if;
  select h.assignment_id into v_assignment from public.homework h where h.id = new.homework_id;
  if not app.needs_review(v_assignment) then return null; end if;
  if not coalesce((select assessment_enabled from public.centers where id = new.center_id), false) then return null; end if;
  select l.max_attempts into v_max from app.ai_limits(new.center_id) l;
  insert into public.assessment_jobs (center_id, submission_id, input_hash, max_attempts)
  values (new.center_id, new.id, md5(new.answers::text), coalesce(v_max, 3))
  on conflict (submission_id) where status in ('pending', 'processing') do nothing;
  return null;
end $$;
create trigger submissions_enqueue_assessment after update of status on public.submissions
  for each row execute function app.enqueue_assessment();

-- The answered written and spoken questions of a submission, in order.
-- audio_ok: a spoken answer is this student's recording for this homework.
create function app.assessment_questions(p_submission uuid)
returns table (ord bigint, id text, type text, prompt text, answer text, audio_ok boolean)
language sql stable security definer set search_path = '' as $$
  select x.ord, x.q->>'id', x.q->>'type', left(x.q->>'prompt', 2000), s.answers->>(x.q->>'id'),
         case when x.q->>'type' = 'speak' then exists (
           select 1 from app.speak_path(s.answers->>(x.q->>'id')) p
           where p.center_id = s.center_id and p.homework_id = h.id and p.student_id = s.student_id
             and p.question_id = x.q->>'id') end
  from public.submissions s
  join public.homework h on h.id = s.homework_id
  join public.assignments a on a.id = h.assignment_id
  cross join lateral jsonb_array_elements(coalesce(a.content->'questions', '[]'::jsonb)) with ordinality as x(q, ord)
  where s.id = p_submission and x.q->>'type' in ('open', 'speak') and x.q->>'id' is not null
    and jsonb_typeof(s.answers->(x.q->>'id')) = 'string' and btrim(s.answers->>(x.q->>'id')) <> '';
$$;

-- Flags a result may carry (from the model, the worker's checks, or SQL).
create function app.assessment_flags() returns text[]
language sql immutable set search_path = '' as $$
  select array['too_short', 'off_topic', 'not_english', 'suspected_injection', 'unverified_quotes',
               'inconsistent', 'outlier', 'unassessable', 'no_audio', 'audio_too_long'];
$$;

-- =====================================================================
-- 8. Queue: claim, renew, input (service role only)
-- =====================================================================
-- Takes up to p_limit due jobs with a lease. First gives back jobs whose
-- lease ran out (or fails them after max_attempts). A job over the centre's
-- limits is held until the limit resets, without using an attempt.
-- p_model is the model the worker will use: with a money cap and no known
-- price (and no provider-reported cost), the job waits rather than spend
-- an unknown amount.
--
-- Batches and budget: items is how many questions the worker may send to
-- the AI in this attempt (at most 6). With a money cap, the claim reserves
-- their estimated cost; the month's spend plus every processing job's
-- reservation must stay within the budget, checked under a per-centre lock
-- so parallel claims cannot both take the last of it. A job whose next
-- question does not fit waits: 15 minutes while other jobs hold
-- reservations, else until the month resets.
create function public.assessment_claim(p_model text, p_cost_reported boolean default false,
                                        p_limit int default 1, p_lease_seconds int default 240)
returns table (job uuid, token uuid, attempt smallint, items int)
language plpgsql security definer set search_path = '' as $$
declare j public.assessment_jobs; v_status public.submission_status; v_enabled boolean; v_tz text;
        lim record; v_day timestamptz; v_month timestamptz; v_hold text; v_until timestamptz;
        v_used int; v_spent numeric; v_other numeric; v_left int; v_batch int; v_reserve numeric;
        v_write_usd numeric; v_speak_usd numeric;
        v_n int := 0; v_max int := least(greatest(coalesce(p_limit, 1), 1), 20);
        v_lease interval := make_interval(secs => least(greatest(coalesce(p_lease_seconds, 240), 60), 900));
        c_batch constant int := 6;
begin
  for j in select * from public.assessment_jobs where status = 'processing' and lease_until < now()
           for update skip locked loop
    if j.attempts >= j.max_attempts then
      update public.assessment_jobs set status = 'failed', last_error = 'lease_expired', lease_token = null,
             lease_until = null, finished_at = now() where id = j.id;
    else
      update public.assessment_jobs set status = 'pending', last_error = 'lease_expired', lease_token = null,
             lease_until = null, run_after = now() where id = j.id;
    end if;
  end loop;

  -- estimated cost of one question: typical tokens for this prompt with the
  -- worker's output caps; the platform's per-item figure when the price is unknown
  v_write_usd := app.ai_cost(p_model, 4000, 3000, 1024, 0, now());
  v_speak_usd := app.ai_cost(p_model, 7500, 4500, 1024, 6000, now());

  for j in select * from public.assessment_jobs where status = 'pending' and run_after <= now()
           order by run_after limit v_max * 5 for update skip locked loop
    exit when v_n >= v_max;
    select s.status into v_status from public.submissions s where s.id = j.submission_id;
    select c.assessment_enabled, coalesce(c.timezone, 'Asia/Tashkent') into v_enabled, v_tz from public.centers c where c.id = j.center_id;
    if v_status = 'reviewed' and j.requested_by is null then
      update public.assessment_jobs set status = 'cancelled', last_error = 'already_reviewed', finished_at = now() where id = j.id;
      continue;
    end if;
    if not v_enabled then
      update public.assessment_jobs set status = 'cancelled', last_error = 'disabled', finished_at = now() where id = j.id;
      continue;
    end if;
    -- one claim at a time per centre (counts and reservations); another
    -- worker holding it means this job is taken on the next run
    continue when not pg_try_advisory_xact_lock(hashtextextended('assessment-limits:' || j.center_id::text, 0));

    select * into lim from app.ai_limits(j.center_id);
    v_day := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
    v_month := date_trunc('month', now() at time zone v_tz) at time zone v_tz;
    v_hold := null;
    if not lim.configured then v_hold := 'no_plan'; v_until := now() + interval '1 hour'; end if;
    if v_hold is null and j.first_claimed_at is null then   -- a retry of a started job is not a new assessment
      select count(*) into v_used from public.assessment_jobs where center_id = j.center_id and first_claimed_at >= v_day;
      if v_used >= lim.per_day then v_hold := 'limit_day'; v_until := v_day + interval '1 day'; end if;
      if v_hold is null then
        select count(*) into v_used from public.assessment_jobs where center_id = j.center_id and first_claimed_at >= v_month;
        if v_used >= lim.per_month then v_hold := 'limit_month'; v_until := (v_month at time zone v_tz + interval '1 month') at time zone v_tz; end if;
      end if;
    end if;

    -- the questions still to mark, and the batch that fits in the budget
    select count(*) into v_left from app.assessment_questions(j.submission_id) q
     where not exists (select 1 from public.assessment_job_items i where i.job_id = j.id and i.question_id = q.id);
    v_batch := least(v_left, c_batch); v_reserve := 0;
    if v_hold is null and lim.budget_usd is not null then
      select coalesce(sum(r.cost_usd), 0) into v_spent from public.ai_requests r where r.center_id = j.center_id and r.created_at >= v_month;
      select coalesce(sum(x.reserved_usd), 0) into v_other from public.assessment_jobs x
       where x.center_id = j.center_id and x.status = 'processing' and x.lease_until > now() and x.id <> j.id;
      if v_spent >= lim.budget_usd then
        v_hold := 'budget'; v_until := (v_month at time zone v_tz + interval '1 month') at time zone v_tz;
      elsif not coalesce(p_cost_reported, false) and (app.ai_price(p_model, now())).model is null then
        v_hold := 'price_unknown'; v_until := now() + interval '1 hour';
      elsif v_left > 0 then
        select count(*), coalesce(max(t.cum), 0) into v_batch, v_reserve from (
          select sum(case when q.type = 'speak' then coalesce(v_speak_usd, lim.reserve_usd_per_item)
                          else coalesce(v_write_usd, lim.reserve_usd_per_item) end) over (order by q.ord) as cum
          from app.assessment_questions(j.submission_id) q
          where not exists (select 1 from public.assessment_job_items i where i.job_id = j.id and i.question_id = q.id)
          order by q.ord limit c_batch) t
         where t.cum <= lim.budget_usd - v_spent - v_other;
        if v_batch = 0 then
          if v_other > 0 then v_hold := 'budget_reserved'; v_until := now() + interval '15 minutes';
          else v_hold := 'budget'; v_until := (v_month at time zone v_tz + interval '1 month') at time zone v_tz; end if;
        end if;
      end if;
    end if;
    if v_hold is not null then
      update public.assessment_jobs set hold_reason = v_hold, run_after = v_until where id = j.id;
      continue;
    end if;

    update public.assessment_jobs
       set status = 'processing', attempts = attempts + 1, lease_token = gen_random_uuid(), lease_until = now() + v_lease,
           hold_reason = null, first_claimed_at = coalesce(first_claimed_at, now()), started_at = now(),
           reserved_usd = v_reserve, reserved_item_usd = case when v_batch > 0 then round(v_reserve / v_batch, 6) else 0 end
     where id = j.id
    returning id, lease_token, attempts into job, token, attempt;
    items := v_batch;
    v_n := v_n + 1;
    return next;
  end loop;
end $$;

-- Extends a lease the caller still holds. False: the job is no longer
-- theirs, so they must stop.
create function public.assessment_renew(p_job uuid, p_token uuid, p_lease_seconds int default 240)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.assessment_jobs set lease_until = now() + make_interval(secs => least(greatest(coalesce(p_lease_seconds, 240), 60), 900))
   where id = p_job and lease_token = p_token and status = 'processing' and lease_until > now();
  return found;
end $$;

-- What the worker needs, and nothing more: the written and spoken
-- questions with the student's answers (never the answer keys), the
-- passage, and the level. Spoken answers are storage paths, checked to be
-- this student's recordings for this homework (audio_path is null when
-- not). done: the questions this job has already marked.
create function public.assessment_input(p_job uuid, p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare j public.assessment_jobs; s public.submissions; a public.assignments; q record; v_items jsonb := '[]'::jsonb;
begin
  select * into j from public.assessment_jobs where id = p_job;
  if j.id is null or j.status <> 'processing' or j.lease_token is distinct from p_token then raise exception 'stale lease'; end if;
  select * into s from public.submissions where id = j.submission_id;
  select a2.* into a from public.homework h join public.assignments a2 on a2.id = h.assignment_id where h.id = s.homework_id;
  for q in select * from app.assessment_questions(s.id) order by ord loop
    if q.type = 'open' then
      v_items := v_items || jsonb_build_object('id', q.id, 'type', 'open', 'prompt', q.prompt, 'answer', left(q.answer, 20000));
    else
      v_items := v_items || jsonb_build_object('id', q.id, 'type', 'speak', 'prompt', q.prompt,
                                               'audio_path', case when q.audio_ok then q.answer end);
    end if;
  end loop;
  return jsonb_build_object('center_id', s.center_id, 'submission_id', s.id, 'level', a.level, 'skill', a.skill,
                            'passage', left(a.content->>'passage', 6000), 'answers_hash', j.input_hash, 'items', v_items,
                            'done', coalesce((select jsonb_agg(i.question_id) from public.assessment_job_items i where i.job_id = j.id), '[]'::jsonb));
end $$;

-- =====================================================================
-- 9. Usage, validation, release
-- =====================================================================
-- Records the AI calls a worker made for a job (at most 6 per call),
-- whatever the outcome, so a stale or failed attempt is still counted.
create function app.assessment_usage(p_job public.assessment_jobs, p_usage jsonb)
returns bigint[] language plpgsql security definer set search_path = '' as $$
declare u jsonb; v_id bigint; v_ids bigint[] := '{}';
begin
  if p_usage is null or jsonb_typeof(p_usage) <> 'array' then return v_ids; end if;
  for u in select * from jsonb_array_elements(p_usage) limit 6 loop
    insert into public.ai_requests (center_id, user_id, kind, job_id)
    values (p_job.center_id, null, 'assessment', p_job.id) returning id into v_id;
    perform app.record_ai_usage(v_id, u->>'model',
      case when u->>'prompt' ~ '^\d{1,8}$' then (u->>'prompt')::int end,
      case when u->>'completion' ~ '^\d{1,8}$' then (u->>'completion')::int end,
      case when u->>'reasoning' ~ '^\d{1,8}$' then (u->>'reasoning')::int end,
      case when u->>'audio' ~ '^\d{1,8}$' then (u->>'audio')::int end,
      case when u->>'cost' ~ '^\d{1,4}(\.\d{1,9})?$' then (u->>'cost')::numeric end,
      coalesce((u->>'ok')::boolean, false));
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end $$;

-- The current release of a submission (the one nothing supersedes).
create function app.current_release(p_submission uuid) returns public.assessment_releases
language sql stable security definer set search_path = '' as $$
  select r.* from public.assessment_releases r
  where r.submission_id = p_submission
    and not exists (select 1 from public.assessment_releases n where n.supersedes = r.id);
$$;

-- Gives a result to the student. The caller holds the submission's row
-- lock. Status, score and feedback are written here only, so the existing
-- triggers (notification, parents' Telegram, coins) run as before: the
-- notice only on the first release, coins idempotently. The academic
-- timeline gets one entry, on the first release.
create function app.release_internal(p_submission uuid, p_assessment uuid, p_kind public.assessment_release_kind,
                                     p_score numeric, p_band numeric, p_feedback text, p_by uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_s public.submissions; v_cur public.assessment_releases; v_id uuid;
begin
  select * into v_s from public.submissions where id = p_submission;
  v_cur := app.current_release(p_submission);
  insert into public.assessment_releases (center_id, submission_id, assessment_id, kind, score, band, feedback, released_by, supersedes)
  values (v_s.center_id, p_submission, p_assessment, p_kind, round(p_score, 2), p_band, nullif(btrim(p_feedback), ''), p_by, v_cur.id)
  returning id into v_id;
  update public.submissions
     set status = 'reviewed', score = round(p_score, 2), feedback = nullif(btrim(p_feedback), ''),
         reviewed_by = p_by, reviewed_at = now(), reviewed_via = p_kind
   where id = p_submission;
  update public.assessment_jobs set status = 'cancelled', last_error = 'released', lease_token = null, lease_until = null, finished_at = now()
   where submission_id = p_submission and status in ('pending', 'processing') and requested_by is null;
  if v_s.status <> 'reviewed' then
    perform app.add_activity(v_s.center_id, v_s.student_id, 'homework', 'Homework reviewed',
      'Score ' || round(p_score)::text, p_by, v_s.homework_id);
  end if;
  return v_id;
end $$;

-- Checks one AI item against its question. Returns the clean item, or null
-- when it does not follow the rules (the whole result is then refused).
create function app.clean_assessment_item(p_type text, it jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare c jsonb; v_names text[] := '{}'; v_bands numeric[] := '{}'; v_band numeric; v_crit jsonb := '[]'; v_corr jsonb := '[]'; x jsonb;
        v_req text[];
begin
  if jsonb_typeof(it) <> 'object' or jsonb_typeof(it->'criteria') <> 'array' or jsonb_typeof(it->'band') <> 'number' then return null; end if;
  for c in select * from jsonb_array_elements(it->'criteria') loop
    if jsonb_typeof(c->'band') <> 'number' or jsonb_typeof(c->'name') <> 'string' then return null; end if;
    v_band := (c->>'band')::numeric;
    if v_band < 0 or v_band > 9 or v_band * 2 <> floor(v_band * 2) then return null; end if;
    v_names := v_names || (c->>'name');
    v_bands := v_bands || v_band;
    v_crit := v_crit || jsonb_build_object('name', c->>'name', 'band', v_band, 'comment', left(coalesce(c->>'comment', ''), 400));
  end loop;
  v_req := case when p_type = 'speak'
                then array['Fluency and Coherence', 'Lexical Resource', 'Grammatical Range and Accuracy', 'Pronunciation']
                else array['Coherence and Cohesion', 'Lexical Resource', 'Grammatical Range and Accuracy'] end;
  if cardinality(v_names) <> 4 or (select count(distinct n) from unnest(v_names) n) <> 4 or not (v_names @> v_req) then return null; end if;
  if p_type = 'open' and not (v_names && array['Task Response', 'Task Achievement']) then return null; end if;
  -- the item band is the criteria's mean rounded down to a half band
  v_band := (it->>'band')::numeric;
  if v_band <> floor((select avg(b) from unnest(v_bands) b) * 2) / 2 then return null; end if;
  if jsonb_typeof(coalesce(it->'corrections', '[]')) <> 'array' then return null; end if;
  for x in select * from jsonb_array_elements(coalesce(it->'corrections', '[]')) limit 6 loop
    continue when jsonb_typeof(x) <> 'object' or coalesce(x->>'original', '') = '';
    v_corr := v_corr || jsonb_build_object('original', left(x->>'original', 300), 'better', left(coalesce(x->>'better', ''), 300),
                                           'why', left(coalesce(x->>'why', ''), 200));
  end loop;
  return jsonb_strip_nulls(jsonb_build_object(
    'type', p_type, 'band', v_band, 'percent', app.band_percent(v_band), 'criteria', v_crit, 'corrections', v_corr,
    'feedback', left(coalesce(it->>'feedback', ''), 1500),
    'words', case when it->>'words' ~ '^\d{1,6}$' then (it->>'words')::int end,
    'transcript', case when p_type = 'speak' then left(it->>'transcript', 6000) end));
end $$;

-- The worker saves one question's result as soon as the AI returns it.
-- Fenced by the lease token (the usage is recorded either way). The item is
-- validated as in assessment_complete; an invalid one is refused
-- ({ok: false, reason: 'invalid_output'}) and nothing is saved. p_item null
-- means the question cannot be assessed, and needs a flag saying why.
-- Saving the same question twice keeps the first.
create function public.assessment_item_save(p_job uuid, p_token uuid, p_question text, p_item jsonb,
                                            p_flags text[] default '{}', p_usage jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.assessment_jobs; q record; v_clean jsonb; v_req bigint[]; v_flags text[] := '{}'; f text; v_saved boolean;
begin
  select * into j from public.assessment_jobs where id = p_job for update;
  if j.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_job'); end if;
  v_req := app.assessment_usage(j, p_usage);
  if j.status <> 'processing' or j.lease_token is distinct from p_token then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  select * into q from app.assessment_questions(j.submission_id) x where x.id = p_question;
  if q.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_question'); end if;
  foreach f in array coalesce(p_flags, '{}') loop
    if f = any(app.assessment_flags()) and not f = any(v_flags) then v_flags := v_flags || f; end if;
  end loop;
  if p_item is null then
    if not (v_flags && array['no_audio', 'audio_too_long', 'unassessable']) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_output');
    end if;
  else
    v_clean := app.clean_assessment_item(q.type, p_item);
    if v_clean is null then return jsonb_build_object('ok', false, 'reason', 'invalid_output'); end if;
  end if;
  insert into public.assessment_job_items (job_id, center_id, question_id, attempt, item, flags, ai_request_ids)
  values (j.id, j.center_id, q.id, j.attempts, v_clean, v_flags, v_req)
  on conflict (job_id, question_id) do nothing;
  v_saved := found;
  if v_saved then
    update public.assessment_jobs set reserved_usd = greatest(reserved_usd - reserved_item_usd, 0) where id = j.id;
  end if;
  return jsonb_build_object('ok', true, 'saved', v_saved);
end $$;

-- The worker stops before the homework is fully marked (its batch or its
-- time is used up). If it saved at least one question in this attempt, the
-- job goes back to the queue at once without using an attempt; otherwise
-- it counts as a failed attempt (worker_timeout), so a job can never loop
-- without progress.
create function public.assessment_yield(p_job uuid, p_token uuid, p_usage jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.assessment_jobs;
begin
  select * into j from public.assessment_jobs where id = p_job for update;
  if j.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_job'); end if;
  if j.status <> 'processing' or j.lease_token is distinct from p_token then
    perform app.assessment_usage(j, p_usage);
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if not exists (select 1 from public.assessment_job_items i where i.job_id = j.id and i.created_at >= j.started_at) then
    return public.assessment_fail(p_job, p_token, 'worker_timeout', true, p_usage);
  end if;
  perform app.assessment_usage(j, p_usage);
  update public.assessment_jobs set status = 'pending', attempts = greatest(attempts - 1, 0), last_error = null, hold_reason = null,
         run_after = now(), lease_token = null, lease_until = null where id = j.id;
  return jsonb_build_object('ok', true, 'state', 'yielded');
end $$;

-- The worker hands in the result once every question is saved. Fenced: a
-- worker whose lease was taken over is refused. If any answered question
-- has no saved result, nothing is created and the attempt fails
-- ('incomplete', retried): a partial assessment is never stored or shown.
-- The DB recomputes the percentages from the bands, adds its own flags
-- and computes the final score; it never takes a score from the model. A
-- question that could not be assessed (no recording) leaves the final
-- score empty and flags the result, so a mentor marks it.
-- p_result: {flags?, feedback?, model?, prompt_version?}; without feedback
-- the overall feedback is composed from the questions' feedback.
-- Returns {ok, reason?, assessment_id?, released?, flags?}.
create function public.assessment_complete(p_job uuid, p_token uuid, p_result jsonb, p_usage jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.assessment_jobs; s public.submissions; v_assignment uuid; q record; r public.assessment_job_items;
        v_items jsonb := '{}'; v_percent jsonb := '{}'; v_flags text[] := '{}'; v_score jsonb; v_req bigint[];
        v_id uuid; v_version int; v_bands numeric[] := '{}'; v_band numeric; v_answered int := 0; v_released boolean := false;
        v_missing int := 0; v_skipped int := 0; v_final numeric; v_fb text[] := '{}'; v_feedback text; v_short text; v_model text;
        v_policy public.assessment_policy; v_allowed boolean; f text;
begin
  select * into j from public.assessment_jobs where id = p_job;
  if j.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_job'); end if;
  -- lock order everywhere: submission, then job
  select * into s from public.submissions where id = j.submission_id for update;
  select * into j from public.assessment_jobs where id = p_job for update;
  v_req := app.assessment_usage(j, p_usage);
  if j.status <> 'processing' or j.lease_token is distinct from p_token then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if md5(s.answers::text) <> j.input_hash then
    update public.assessment_jobs set status = 'cancelled', last_error = 'answers_changed', lease_token = null, lease_until = null, finished_at = now() where id = j.id;
    return jsonb_build_object('ok', false, 'reason', 'answers_changed');
  end if;
  if p_result is not null and jsonb_typeof(p_result) <> 'object' then
    return public.assessment_fail(p_job, p_token, 'invalid_output', true, null);
  end if;

  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;
  for q in select * from app.assessment_questions(s.id) order by ord loop
    v_answered := v_answered + 1;
    select * into r from public.assessment_job_items i where i.job_id = j.id and i.question_id = q.id;
    if r.job_id is null then v_missing := v_missing + 1; continue; end if;
    foreach f in array r.flags loop
      if not f = any(v_flags) then v_flags := v_flags || f; end if;
    end loop;
    v_req := v_req || r.ai_request_ids;
    if r.item is null then v_skipped := v_skipped + 1; continue; end if;
    v_items := v_items || jsonb_build_object(q.id, r.item);
    v_percent := v_percent || jsonb_build_object(q.id, r.item->'percent');
    v_bands := v_bands || (r.item->>'band')::numeric;
    if coalesce(r.item->>'feedback', '') <> '' then
      v_short := btrim(regexp_replace(q.prompt, '\s+', ' ', 'g'));
      v_short := case when length(v_short) > 60 then left(v_short, 57) || '…' else v_short end;
      v_fb := v_fb || (v_short || E'\x1f' || (r.item->>'feedback'));
    end if;
  end loop;
  if v_missing > 0 then
    return public.assessment_fail(p_job, p_token, 'incomplete', true, null);
  end if;
  for f in select jsonb_array_elements_text(case when jsonb_typeof(p_result->'flags') = 'array' then p_result->'flags' else '[]' end) loop
    if f = any(app.assessment_flags()) and not f = any(v_flags) then v_flags := v_flags || f; end if;
  end loop;

  v_score := app.assessment_score(v_assignment, s.answers, v_percent);
  v_final := case when v_skipped = 0 then (v_score->>'final')::numeric end;
  if cardinality(v_bands) > 0 then v_band := floor((select avg(b) from unnest(v_bands) b) * 2) / 2; end if;
  v_feedback := nullif(btrim(p_result->>'feedback'), '');
  if v_feedback is null and cardinality(v_fb) > 0 then
    select string_agg(case when v_answered > 1 then split_part(x, E'\x1f', 1) || ': ' else '' end || split_part(x, E'\x1f', 2),
                      E'\n\n' order by n)
      into v_feedback from unnest(v_fb) with ordinality as t(x, n);
  end if;
  v_model := coalesce(left(p_result->>'model', 100),
                      (select r2.model from public.ai_requests r2 where r2.id = any(v_req) and r2.model <> '' order by r2.id limit 1));
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = s.id;
  insert into public.submission_assessments (center_id, submission_id, version, source, job_id, answers_hash, items, feedback, band,
         objective_earned, objective_total, subjective_earned, subjective_total, objective_weight, final_score, flags,
         model, prompt_version, ai_request_ids)
  values (s.center_id, s.id, v_version, 'ai', j.id, j.input_hash, v_items, left(v_feedback, 2000), v_band,
         (v_score->>'objective_earned')::int, (v_score->>'objective_total')::int,
         case when v_skipped = 0 then (v_score->>'subjective_earned')::numeric end,
         (v_score->>'subjective_total')::int, (v_score->>'objective_weight')::smallint, v_final, v_flags,
         v_model, left(p_result->>'prompt_version', 40), v_req)
  returning id into v_id;
  delete from public.assessment_job_items where job_id = j.id;
  update public.assessment_jobs set status = 'completed', last_error = null, lease_token = null, lease_until = null, finished_at = now()
   where id = j.id;

  select c.assessment_policy into v_policy from public.centers c where c.id = s.center_id;
  select l.auto_release_allowed into v_allowed from app.ai_limits(s.center_id) l;
  if v_policy = 'auto_release' and v_allowed and cardinality(v_flags) = 0 and s.status = 'submitted'
     and v_final is not null and j.requested_by is null then
    perform app.release_internal(s.id, v_id, 'auto', v_final, v_band, left(v_feedback, 2000), null);
    v_released := true;
  end if;
  return jsonb_build_object('ok', true, 'assessment_id', v_id, 'released', v_released, 'flags', to_jsonb(v_flags));
end $$;

-- A failed attempt. Retryable errors wait 1, 5, then 15 minutes, up to
-- max_attempts; then the job fails and a mentor may retry it. A missing AI
-- key or exhausted AI credit holds the job (no attempt used).
create function public.assessment_fail(p_job uuid, p_token uuid, p_code text, p_retryable boolean, p_usage jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.assessment_jobs; v_code text := case when p_code ~ '^[a-z_]{1,40}$' then p_code else 'error' end;
begin
  select * into j from public.assessment_jobs where id = p_job for update;
  if j.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown_job'); end if;
  perform app.assessment_usage(j, p_usage);
  if j.status <> 'processing' or j.lease_token is distinct from p_token then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if v_code in ('ai_unconfigured', 'ai_credits') then
    update public.assessment_jobs set status = 'pending', attempts = greatest(attempts - 1, 0), hold_reason = v_code, last_error = v_code,
           run_after = now() + interval '1 hour', lease_token = null, lease_until = null where id = j.id;
    return jsonb_build_object('ok', true, 'state', 'held');
  elsif coalesce(p_retryable, false) and j.attempts < j.max_attempts then
    update public.assessment_jobs set status = 'pending', last_error = v_code, lease_token = null, lease_until = null,
           run_after = now() + case j.attempts when 1 then interval '1 minute' when 2 then interval '5 minutes' else interval '15 minutes' end
     where id = j.id;
    return jsonb_build_object('ok', true, 'state', 'retry');
  end if;
  update public.assessment_jobs set status = 'failed', last_error = v_code, lease_token = null, lease_until = null, finished_at = now() where id = j.id;
  return jsonb_build_object('ok', true, 'state', 'failed');
end $$;

-- =====================================================================
-- 10. Mentor actions
-- =====================================================================
-- Ask for a fresh AI assessment (after a failure, or for a second opinion).
-- Idempotent: a live job is returned, not duplicated. 5 requests per submission.
create function public.retry_assessment(p_submission uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.submissions; v_assignment uuid; v_id uuid; v_max smallint;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_review_submission(p_submission) then perform app.forbid(); end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'nothing to assess yet'; end if;
  select h.assignment_id into v_assignment from public.homework h where h.id = s.homework_id;
  if not app.needs_review(v_assignment) then raise exception 'This homework has no written or spoken answers.'; end if;
  if not (select assessment_enabled from public.centers where id = s.center_id) then
    raise exception 'Automatic assessment is off for this centre.';
  end if;
  select id into v_id from public.assessment_jobs where submission_id = s.id and status in ('pending', 'processing');
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.assessment_jobs where submission_id = s.id and requested_by is not null) >= 5 then
    raise exception 'AI assessment was asked for 5 times for this work. Mark it yourself.';
  end if;
  select l.max_attempts into v_max from app.ai_limits(s.center_id) l;
  insert into public.assessment_jobs (center_id, submission_id, input_hash, max_attempts, requested_by)
  values (s.center_id, s.id, md5(s.answers::text), coalesce(v_max, 3), app.my_staff_membership(s.center_id))
  returning id into v_id;
  return v_id;
end $$;

-- Release an assessment version to the student: approve it as it is
-- (p_score null, or the same score and feedback), or override the score
-- and/or feedback (a new mentor version based on it). p_expected_release is
-- the release the mentor was looking at; if someone else released since,
-- nothing happens and they are told to reload. Repeating the same approval
-- is a no-op.
create function public.release_assessment(p_submission uuid, p_assessment uuid, p_score numeric default null,
                                          p_feedback text default null, p_expected_release uuid default null,
                                          p_band numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.submissions; a public.submission_assessments; v_cur public.assessment_releases; v_me uuid;
        v_score numeric; v_feedback text; v_new uuid; v_version int; v_band numeric;
begin
  select * into s from public.submissions where id = p_submission for update;
  if s.id is null or not app.can_review_submission(p_submission) then perform app.forbid(); end if;
  if s.status not in ('submitted', 'reviewed') then raise exception 'nothing to review yet'; end if;
  select * into a from public.submission_assessments where id = p_assessment and submission_id = p_submission;
  if a.id is null then perform app.forbid(); end if;
  if p_score is not null and (p_score < 0 or p_score > 100) then raise exception 'Enter a score from 0 to 100.'; end if;
  if length(p_feedback) > 2000 then raise exception 'Keep the note under 2000 characters.'; end if;
  if p_band is not null and (p_band < 0 or p_band > 9 or p_band * 2 <> floor(p_band * 2)) then
    raise exception 'A band is 0 to 9 in steps of 0.5.';
  end if;
  v_band := coalesce(p_band, a.band);
  v_score := coalesce(round(p_score, 2), a.final_score);
  if v_score is null then raise exception 'Enter a score from 0 to 100.'; end if;
  v_feedback := nullif(btrim(coalesce(p_feedback, a.feedback, '')), '');
  v_cur := app.current_release(p_submission);
  -- the same thing again (a double click): nothing to do
  if v_cur.id is not null and v_cur.score = v_score and v_cur.feedback is not distinct from v_feedback
     and v_cur.band is not distinct from v_band
     and (v_cur.assessment_id = a.id or exists (select 1 from public.submission_assessments x where x.id = v_cur.assessment_id and x.based_on = a.id)) then
    return v_cur.id;
  end if;
  if v_cur.id is distinct from p_expected_release then
    raise exception 'This result was changed by someone else. Reload and try again.';
  end if;
  v_me := app.my_staff_membership(s.center_id);
  if v_score = a.final_score and v_band is not distinct from a.band
     and v_feedback is not distinct from nullif(btrim(coalesce(a.feedback, '')), '') then
    return app.release_internal(s.id, a.id, 'approved', v_score, a.band, v_feedback, v_me);
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = s.id;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, items, feedback, band,
         objective_earned, objective_total, subjective_earned, subjective_total, objective_weight, final_score, created_by)
  values (s.center_id, s.id, v_version, 'mentor', a.id, a.answers_hash, a.items, v_feedback, v_band,
          a.objective_earned, a.objective_total, a.subjective_earned, a.subjective_total, a.objective_weight, v_score, v_me)
  returning id into v_new;
  return app.release_internal(s.id, v_new, 'override', v_score, v_band, v_feedback, v_me);
end $$;

-- The existing manual review keeps its signature and meaning, and is now
-- recorded the same way: a mentor version and a release ('manual', or
-- 'override' when an AI version exists). A queued automatic job is closed.
create or replace function public.review_submission(p_submission uuid, p_score numeric, p_feedback text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_s public.submissions; v_h public.homework; a public.submission_assessments; v_me uuid; v_new uuid; v_version int;
begin
  select * into v_s from public.submissions where id = p_submission for update;
  select * into v_h from public.homework where id = v_s.homework_id;
  if v_s.id is null or not (app.is_staff(v_h.center_id) or app.is_mentor_of_group(v_h.group_id)) then
    perform app.forbid();
  end if;
  if v_s.status not in ('submitted','reviewed') then raise exception 'nothing to review yet'; end if;
  if p_score is null or p_score < 0 or p_score > 100 then raise exception 'Enter a score from 0 to 100.'; end if;
  v_me := app.my_staff_membership(v_h.center_id);
  select * into a from public.submission_assessments where submission_id = p_submission and source = 'ai' order by version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_version from public.submission_assessments where submission_id = p_submission;
  insert into public.submission_assessments (center_id, submission_id, version, source, based_on, answers_hash, feedback, final_score, created_by)
  values (v_s.center_id, p_submission, v_version, 'mentor', a.id, md5(v_s.answers::text), left(nullif(btrim(p_feedback), ''), 2000), round(p_score, 2), v_me)
  returning id into v_new;
  perform app.release_internal(p_submission, v_new, case when a.id is null then 'manual' else 'override' end::public.assessment_release_kind,
                               p_score, null, p_feedback, v_me);
end $$;

-- =====================================================================
-- 11. What the student sees
-- =====================================================================
-- As before, plus: while the work waits, 'checking' (an AI assessment is
-- queued or running) or 'teacher' (the teacher marks it; a failed AI job is
-- never shown as a failure to the student). After release, the released
-- version's bands, criteria, corrections and feedback. Unreleased AI
-- output is never returned.
create or replace function public.my_homework_result(p_homework uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_h public.homework; v_s public.submissions; v_q jsonb; v_k jsonb; v_t text; v_r public.assessment_releases;
        v_a public.submission_assessments; v_extra jsonb := '{}'::jsonb;
begin
  select * into v_h from public.homework where id = p_homework;
  if v_h.id is null then perform app.forbid(); end if;
  select sub.* into v_s from public.submissions sub
  join public.students st on st.id = sub.student_id
  join public.memberships m on m.id = st.membership_id
  where sub.homework_id = p_homework and m.user_id = app.current_uid() and m.status = 'active';
  if v_s.id is null or v_s.status not in ('submitted','reviewed') then return null; end if;

  select a.content->'questions', coalesce(k.answers, '{}'::jsonb), k.transcript into v_q, v_k, v_t
  from public.assignments a
  left join public.assignment_keys k on k.assignment_id = a.id
  where a.id = v_h.assignment_id;

  if v_s.status = 'submitted' and app.needs_review(v_h.assignment_id) then
    v_extra := jsonb_build_object('assessment_state',
      case when exists (select 1 from public.assessment_jobs j where j.submission_id = v_s.id and j.status in ('pending', 'processing'))
           then 'checking' else 'teacher' end);
  elsif v_s.status = 'reviewed' then
    v_r := app.current_release(v_s.id);
    if v_r.id is not null then
      select * into v_a from public.submission_assessments where id = v_r.assessment_id;
      v_extra := jsonb_build_object('assessment', jsonb_strip_nulls(jsonb_build_object(
        'band', v_r.band,
        'by_teacher', v_r.kind <> 'auto',
        'items', (select coalesce(jsonb_object_agg(e.key, jsonb_strip_nulls(jsonb_build_object(
                    'type', e.value->'type', 'band', e.value->'band', 'criteria', e.value->'criteria',
                    'corrections', e.value->'corrections', 'feedback', e.value->'feedback', 'transcript', e.value->'transcript'))), '{}'::jsonb)
                  from jsonb_each(coalesce(v_a.items, '{}'::jsonb)) e))));
    end if;
  end if;

  return jsonb_build_object(
    'status', v_s.status, 'score', v_s.score, 'feedback', v_s.feedback, 'answers', v_s.answers,
    'key', v_k, 'marks', app.mark_map(v_q, v_k, v_s.answers))
    || case when v_t is not null then jsonb_build_object('transcript', v_t) else '{}'::jsonb end
    || v_extra;
end $$;

-- =====================================================================
-- 12. Settings
-- =====================================================================
-- Owner or admin: switch automatic assessment on or off and choose the
-- review policy. auto_release needs the platform's go-ahead for the centre
-- (after its results were checked against mentors' marks).
create function public.set_assessment_settings(p_center uuid, p_enabled boolean, p_policy public.assessment_policy)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_admin(p_center) then perform app.forbid(); end if;
  if p_policy = 'auto_release' and not coalesce((select l.auto_release_allowed from app.ai_limits(p_center) l), false) then
    raise exception 'Automatic release is not available for this centre yet: Jamy enables it after checking AI marks against your teachers'' marks.';
  end if;
  update public.centers set assessment_enabled = coalesce(p_enabled, assessment_enabled),
                            assessment_policy = coalesce(p_policy, assessment_policy)
   where id = p_center;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (p_center, app.current_uid(), 'centers', p_center, 'assessment_settings',
          jsonb_build_object('assessment_enabled', p_enabled, 'assessment_policy', p_policy));
end $$;

-- Settings and this month's use, for the centre's staff. Mentors get the
-- switch and the policy only; owner and admin also see the money.
create function public.assessment_settings(p_center uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.centers; lim record; v_tz text; v_day timestamptz; v_month timestamptz; v jsonb;
begin
  if not (app.is_staff(p_center) or app.has_role(p_center, '{mentor}')) then perform app.forbid(); end if;
  select * into c from public.centers where id = p_center;
  v := jsonb_build_object('enabled', c.assessment_enabled, 'policy', c.assessment_policy);
  if not app.is_admin(p_center) then return v; end if;
  select * into lim from app.ai_limits(p_center);
  v_tz := coalesce(c.timezone, 'Asia/Tashkent');
  v_day := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
  v_month := date_trunc('month', now() at time zone v_tz) at time zone v_tz;
  return v || jsonb_build_object(
    'auto_release_allowed', lim.auto_release_allowed, 'plan_code', lim.plan_code, 'plan_name', lim.plan_name,
    'configured', lim.configured,
    'per_day', lim.per_day, 'per_month', lim.per_month, 'budget_usd', lim.budget_usd,
    'reserved_usd', (select coalesce(sum(reserved_usd), 0) from public.assessment_jobs
                     where center_id = p_center and status = 'processing' and lease_until > now()),
    'used_today', (select count(*) from public.assessment_jobs where center_id = p_center and first_claimed_at >= v_day),
    'used_month', (select count(*) from public.assessment_jobs where center_id = p_center and first_claimed_at >= v_month),
    'spent_month_usd', (select coalesce(sum(cost_usd), 0) from public.ai_requests where center_id = p_center and created_at >= v_month),
    'unknown_cost_month', (select count(*) from public.ai_requests where center_id = p_center and created_at >= v_month and cost_status = 'unknown'),
    'held', (select count(*) from public.assessment_jobs where center_id = p_center and status = 'pending' and hold_reason is not null));
end $$;

-- Jamy platform admins: AI plans, a centre's plan and overrides (the
-- subscription module calls set_center_ai_limits too), the defaults, and
-- model prices.
create function public.set_ai_plan(p_code text, p_name text, p_per_day int, p_per_month int,
                                   p_budget_usd numeric, p_no_budget_cap boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if coalesce(p_code, '') !~ '^[a-z0-9_-]{1,40}$' then raise exception 'A plan code is 1-40 lower-case letters, digits, - or _.'; end if;
  if p_per_day is null or p_per_month is null or p_per_day < 0 or p_per_month < 0 then
    raise exception 'Give the assessments a day and a month.';
  end if;
  if coalesce(p_no_budget_cap, false) = (p_budget_usd is not null) then
    raise exception 'Give a monthly budget, or choose no budget cap.';
  end if;
  insert into public.ai_plans (code, name, assessments_per_day, assessments_per_month, monthly_budget_usd, no_budget_cap, updated_by)
  values (p_code, btrim(p_name), p_per_day, p_per_month, p_budget_usd, coalesce(p_no_budget_cap, false), app.current_uid())
  on conflict (code) do update set name = excluded.name, assessments_per_day = excluded.assessments_per_day,
    assessments_per_month = excluded.assessments_per_month, monthly_budget_usd = excluded.monthly_budget_usd,
    no_budget_cap = excluded.no_budget_cap, updated_at = now(), updated_by = excluded.updated_by;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  select null, app.current_uid(), 'ai_plans', null, 'upsert', to_jsonb(p) from public.ai_plans p where p.code = p_code;
end $$;

create function public.set_center_ai_limits(p_center uuid, p_plan text, p_per_day int, p_per_month int,
                                            p_budget_usd numeric, p_no_budget_cap boolean, p_auto_release_allowed boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if not exists (select 1 from public.centers where id = p_center) then perform app.forbid(); end if;
  if nullif(btrim(p_plan), '') is not null and not exists (select 1 from public.ai_plans where code = btrim(p_plan)) then
    raise exception 'There is no AI plan with that code.';
  end if;
  insert into public.center_ai_limits as l (center_id, plan_code, assessments_per_day, assessments_per_month, monthly_budget_usd,
                                            no_budget_cap, auto_release_allowed, updated_at, updated_by)
  values (p_center, nullif(btrim(p_plan), ''), p_per_day, p_per_month, p_budget_usd, coalesce(p_no_budget_cap, false),
          coalesce(p_auto_release_allowed, false), now(), app.current_uid())
  on conflict (center_id) do update set plan_code = excluded.plan_code, assessments_per_day = excluded.assessments_per_day,
    assessments_per_month = excluded.assessments_per_month, monthly_budget_usd = excluded.monthly_budget_usd,
    no_budget_cap = excluded.no_budget_cap, auto_release_allowed = excluded.auto_release_allowed,
    updated_at = now(), updated_by = excluded.updated_by;
  -- taking the go-ahead back puts the centre back on mentor approval
  if not coalesce(p_auto_release_allowed, false) then
    update public.centers set assessment_policy = 'mentor_approval' where id = p_center and assessment_policy = 'auto_release';
  end if;
end $$;

create function public.set_ai_limit_defaults(p_default_plan text, p_reserve_usd_per_item numeric, p_max_attempts smallint,
                                             p_audio_days int, p_text_days int, p_written_minutes numeric, p_spoken_minutes numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  if nullif(btrim(p_default_plan), '') is not null and not exists (select 1 from public.ai_plans where code = btrim(p_default_plan)) then
    raise exception 'There is no AI plan with that code.';
  end if;
  update public.ai_limit_defaults set default_plan_code = nullif(btrim(p_default_plan), ''),
         reserve_usd_per_item = coalesce(p_reserve_usd_per_item, reserve_usd_per_item), max_attempts = p_max_attempts,
         audio_retention_days = p_audio_days, text_retention_days = p_text_days, minutes_per_written_review = p_written_minutes,
         minutes_per_spoken_review = p_spoken_minutes, updated_at = now()
   where id;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  select null, app.current_uid(), 'ai_limit_defaults', null, 'update', to_jsonb(d) from public.ai_limit_defaults d where d.id;
end $$;

create function public.set_ai_model_price(p_model text, p_effective_from date, p_input numeric, p_output numeric,
                                          p_reasoning numeric, p_audio numeric, p_source text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  insert into public.ai_model_prices (model, effective_from, input_usd_per_mtok, output_usd_per_mtok, reasoning_usd_per_mtok,
                                      audio_usd_per_mtok, source, created_by)
  values (btrim(p_model), coalesce(p_effective_from, current_date), p_input, p_output, p_reasoning, p_audio, p_source, app.current_uid())
  on conflict (model, effective_from) do update set input_usd_per_mtok = excluded.input_usd_per_mtok,
    output_usd_per_mtok = excluded.output_usd_per_mtok, reasoning_usd_per_mtok = excluded.reasoning_usd_per_mtok,
    audio_usd_per_mtok = excluded.audio_usd_per_mtok, source = excluded.source, created_by = excluded.created_by;
  insert into public.audit_log (center_id, actor_user_id, table_name, row_id, action, new_data)
  values (null, app.current_uid(), 'ai_model_prices', null, 'upsert',
          jsonb_build_object('model', p_model, 'effective_from', p_effective_from, 'input', p_input, 'output', p_output,
                             'reasoning', p_reasoning, 'audio', p_audio, 'source', p_source));
end $$;

-- Weight of the objective part of an assignment (0-100), or null to weigh
-- by marks. Staff, or the mentor who wrote the assignment.
create function public.set_assignment_weight(p_assignment uuid, p_objective_weight smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.assignments; v_me uuid;
begin
  select * into a from public.assignments where id = p_assignment;
  if a.id is null then perform app.forbid(); end if;
  v_me := app.my_staff_membership(a.center_id);
  if not (app.is_staff(a.center_id) or (v_me is not null and a.created_by = v_me)) then perform app.forbid(); end if;
  if p_objective_weight is not null and (p_objective_weight < 0 or p_objective_weight > 100) then
    raise exception 'The weight is a percentage from 0 to 100.';
  end if;
  if p_objective_weight is null then
    delete from public.assignment_weights where assignment_id = a.id;
  else
    insert into public.assignment_weights (assignment_id, center_id, objective_weight, updated_by)
    values (a.id, a.center_id, p_objective_weight, v_me)
    on conflict (assignment_id) do update set objective_weight = excluded.objective_weight, updated_by = excluded.updated_by, updated_at = now();
  end if;
end $$;

-- =====================================================================
-- 13. KPIs
-- =====================================================================
-- Mentor KPIs (0036): automatic releases are not mentor reviews.
do $$
declare v_def text; v_new text;
begin
  select pg_get_functiondef('public.mentor_kpis(uuid, date, date)'::regprocedure) into v_def;
  v_new := replace(v_def,
    'and (s.status = ''reviewed'' or (s.status = ''submitted'' and s.score is null))) r',
    'and (s.status = ''reviewed'' or (s.status = ''submitted'' and s.score is null))
          and s.reviewed_via is distinct from ''auto'') r');
  if v_new = v_def then raise exception '0078: mentor_kpis did not change; check the text it replaces'; end if;
  execute v_new;
end $$;

-- AI and manual assessment for a centre and period (owner, admin, academic
-- manager; the money only for owner and admin).
create function public.assessment_stats(p_center uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_tz text; v_from timestamptz; v_to timestamptz; v jsonb; d public.ai_limit_defaults;
begin
  if not app.is_staff(p_center) then perform app.forbid(); end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'Choose a period of up to 400 days.'; end if;
  select coalesce(timezone, 'Asia/Tashkent') into v_tz from public.centers where id = p_center;
  v_from := p_from::timestamp at time zone v_tz;
  v_to := (p_to + 1)::timestamp at time zone v_tz;
  select * into d from public.ai_limit_defaults where id;
  with rel as (
    select r.kind, a.items from public.assessment_releases r join public.submission_assessments a on a.id = r.assessment_id
    where r.center_id = p_center and r.created_at >= v_from and r.created_at < v_to
      and r.supersedes is null),           -- first release of each submission
  saved as (
    select sum(case when e.value->>'type' = 'speak' then d.minutes_per_spoken_review else d.minutes_per_written_review end
               * case rel.kind when 'auto' then 1 when 'approved' then 0.5 else 0 end) as minutes
    from rel, jsonb_each(coalesce(rel.items, '{}'::jsonb)) e)
  select jsonb_build_object(
    'ai_assessed', (select count(*) from public.submission_assessments where center_id = p_center and source = 'ai' and created_at >= v_from and created_at < v_to),
    'ai_failed', (select count(*) from public.assessment_jobs where center_id = p_center and status = 'failed' and finished_at >= v_from and finished_at < v_to),
    'ai_flagged', (select count(*) from public.submission_assessments where center_id = p_center and source = 'ai' and cardinality(flags) > 0 and created_at >= v_from and created_at < v_to),
    'released_auto', (select count(*) from rel where kind = 'auto'),
    'released_approved', (select count(*) from rel where kind = 'approved'),
    'released_override', (select count(*) from rel where kind = 'override'),
    'released_manual', (select count(*) from rel where kind = 'manual'),
    'overrides_after_release', (select count(*) from public.assessment_releases where center_id = p_center and supersedes is not null and created_at >= v_from and created_at < v_to),
    'processing_seconds_avg', (select round(avg(extract(epoch from finished_at - created_at))) from public.assessment_jobs
                               where center_id = p_center and status = 'completed' and finished_at >= v_from and finished_at < v_to),
    'processing_seconds_p90', (select round(percentile_cont(0.9) within group (order by extract(epoch from finished_at - created_at))::numeric)
                               from public.assessment_jobs where center_id = p_center and status = 'completed' and finished_at >= v_from and finished_at < v_to),
    'minutes_saved_estimate', (select round(coalesce(minutes, 0)) from saved)) into v;
  if app.is_admin(p_center) then
    v := v || (select jsonb_build_object(
      'ai_requests', count(*),
      'ai_cost_known_usd', coalesce(sum(cost_usd), 0),
      'ai_cost_unknown_requests', count(*) filter (where cost_status = 'unknown'),
      'assessment_cost_known_usd', coalesce(sum(cost_usd) filter (where kind = 'assessment'), 0),
      'tokens_input', coalesce(sum(prompt_tokens), 0), 'tokens_output', coalesce(sum(completion_tokens), 0),
      'tokens_reasoning', coalesce(sum(reasoning_tokens), 0), 'tokens_audio', coalesce(sum(audio_tokens), 0))
      from public.ai_requests where center_id = p_center and created_at >= v_from and created_at < v_to);
  end if;
  return v;
end $$;

-- Every centre's AI use and limits, for Jamy platform admins (the admin
-- screen where limits, the budget and the auto-release go-ahead are set).
create function public.platform_ai_usage(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then perform app.forbid(); end if;
  return coalesce((select jsonb_agg(x order by x.cost desc nulls last, x.name) from (
    select c.id as center_id, c.name, c.slug, c.assessment_enabled as enabled, c.assessment_policy as policy,
           l.plan_code, l.assessments_per_day as per_day, l.assessments_per_month as per_month,
           l.monthly_budget_usd as budget_usd, coalesce(l.no_budget_cap, false) as no_budget_cap,
           coalesce(l.auto_release_allowed, false) as auto_release_allowed,
           e.plan_code as effective_plan, e.configured, e.per_day as effective_per_day, e.per_month as effective_per_month,
           e.budget_usd as effective_budget_usd,
           (select coalesce(sum(j.reserved_usd), 0) from public.assessment_jobs j
             where j.center_id = c.id and j.status = 'processing' and j.lease_until > now()) as reserved_usd,
           (select count(*) from public.ai_requests r where r.center_id = c.id and r.created_at >= p_from and r.created_at < p_to + 1) as requests,
           (select count(*) from public.ai_requests r where r.center_id = c.id and r.kind = 'assessment' and r.created_at >= p_from and r.created_at < p_to + 1) as assessment_requests,
           (select coalesce(sum(r.cost_usd), 0) from public.ai_requests r where r.center_id = c.id and r.created_at >= p_from and r.created_at < p_to + 1) as cost,
           (select count(*) from public.ai_requests r where r.center_id = c.id and r.cost_status = 'unknown' and r.created_at >= p_from and r.created_at < p_to + 1) as unknown_cost_requests
    from public.centers c
    left join public.center_ai_limits l on l.center_id = c.id
    cross join lateral app.ai_limits(c.id) e) x), '[]'::jsonb);
end $$;

-- =====================================================================
-- 14. Retention
-- =====================================================================
-- AI texts (comments, corrections, transcripts, feedback) are removed from
-- assessment versions after text_retention_days; bands, criteria bands,
-- scores and who did what stay. Released feedback stays (it is the
-- teacher's mark, like submissions.feedback).
create function app.assessment_retention_tick() returns int
language plpgsql security definer set search_path = '' as $$
declare v_days int; n int;
begin
  select text_retention_days into v_days from public.ai_limit_defaults where id;
  if v_days is null then return 0; end if;
  perform set_config('app.retention', 'on', true);
  update public.submission_assessments a
     set items = (select coalesce(jsonb_object_agg(e.key, jsonb_build_object(
                    'type', e.value->'type', 'band', e.value->'band', 'percent', e.value->'percent',
                    'criteria', (select coalesce(jsonb_agg(jsonb_build_object('name', c->'name', 'band', c->'band')), '[]'::jsonb)
                                 from jsonb_array_elements(coalesce(e.value->'criteria', '[]'::jsonb)) c))), '{}'::jsonb)
                  from jsonb_each(a.items) e),
         feedback = case when a.source = 'ai' then null else a.feedback end,
         redacted_at = now()
   where a.redacted_at is null and a.created_at < now() - make_interval(days => v_days)
     and a.id in (select id from public.submission_assessments where redacted_at is null
                  and created_at < now() - make_interval(days => v_days) limit 5000);
  get diagnostics n = row_count;
  perform set_config('app.retention', 'off', true);
  -- results of jobs that never completed (failed, cancelled) hold AI text too
  delete from public.assessment_job_items i using public.assessment_jobs j
   where j.id = i.job_id and j.status in ('failed', 'cancelled') and j.finished_at < now() - interval '30 days';
  return n;
end $$;

-- Speaking recordings older than audio_retention_days after the work was
-- marked. The server deletes the files through the Storage API (SQL cannot)
-- and then records them here. With audio_retention_days null (the default)
-- nothing is ever selected: recordings are kept.
create function public.speaking_audio_due(p_limit int default 50)
returns table (submission_id uuid, paths text[])
language sql stable security definer set search_path = '' as $$
  select s.id, array_agg(s.answers->>(q->>'id'))
  from public.submissions s
  join public.homework h on h.id = s.homework_id
  join public.assignments a on a.id = h.assignment_id
  cross join lateral jsonb_array_elements(coalesce(a.content->'questions', '[]'::jsonb)) q
  where s.status = 'reviewed'
    and (select audio_retention_days from public.ai_limit_defaults where id) is not null
    and s.reviewed_at < now() - make_interval(days => (select audio_retention_days from public.ai_limit_defaults where id))
    and q->>'type' = 'speak' and jsonb_typeof(s.answers->(q->>'id')) = 'string'
    and not exists (select 1 from public.speaking_audio_purges p where p.submission_id = s.id)
  group by s.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

create function public.speaking_audio_purged(p_submission uuid, p_paths text[])
returns void language sql security definer set search_path = '' as $$
  insert into public.speaking_audio_purges (submission_id, center_id, paths)
  select s.id, s.center_id, coalesce(p_paths, '{}') from public.submissions s where s.id = p_submission
  on conflict (submission_id) do nothing;
$$;

-- =====================================================================
-- 15. The dispatcher: pg_cron wakes the app once a minute when work is due
-- =====================================================================
-- Runs in Supabase, so jobs are processed whether or not anyone has a page
-- open. Needs pg_net and two Vault secrets (assessment_dispatch_url,
-- assessment_dispatch_secret); without them it does nothing and says why.
--
-- Optional, for a staging deployment behind Vercel Deployment Protection:
-- two more Vault secrets, assessment_dispatch_bypass (Vercel's "Protection
-- Bypass for Automation" secret) and assessment_dispatch_bypass_host (the
-- staging host it is for, e.g. jamy-staging.vercel.app). The bypass secret
-- is sent only as the x-vercel-protection-bypass header, only over https and
-- only when the dispatch URL's host is exactly that host; never in the URL,
-- the body or a return message. If it is set but those conditions fail,
-- nothing is sent ('bypass not usable'), so a mistake cannot leak it to
-- another host. With neither entry the call is exactly as before. The app
-- still requires the Bearer dispatch secret either way.
create function app.assessment_dispatch_tick(p_task text default 'assess') returns text
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text; v_bypass text; v_bypass_host text; v_host text;
        v_headers jsonb;
begin
  if p_task = 'assess' and not exists (
       select 1 from public.assessment_jobs
       where (status = 'pending' and run_after <= now()) or (status = 'processing' and lease_until < now())) then
    return 'idle';
  end if;
  begin
    execute $q$select max(decrypted_secret) filter (where name = 'assessment_dispatch_url'),
                      max(decrypted_secret) filter (where name = 'assessment_dispatch_secret'),
                      max(decrypted_secret) filter (where name = 'assessment_dispatch_bypass'),
                      max(decrypted_secret) filter (where name = 'assessment_dispatch_bypass_host')
               from vault.decrypted_secrets
               where name in ('assessment_dispatch_url', 'assessment_dispatch_secret',
                              'assessment_dispatch_bypass', 'assessment_dispatch_bypass_host')$q$
      into v_url, v_secret, v_bypass, v_bypass_host;
  exception when undefined_table or invalid_schema_name then
    return 'no vault';
  end;
  -- https only; plain http is accepted for a local development stack alone
  if v_url is null or v_secret is null or length(v_secret) < 32
     or not (v_url ~ '^https://' or v_url ~ '^http://(localhost|127\.0\.0\.1|host\.docker\.internal)(:\d+)?/') then
    return 'not configured';
  end if;
  v_headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret);
  if v_bypass is not null or v_bypass_host is not null then
    -- host of an https URL with no user-info part (https://a@b/ is refused)
    v_host := lower(substring(v_url from '^https://([A-Za-z0-9.-]+)(?::\d+)?(?:/|$)'));
    if v_bypass is null or v_bypass_host is null
       or v_bypass !~ '^[A-Za-z0-9_-]{32,128}$'          -- header-safe; Vercel's are 32 characters
       or v_host is null or v_host <> lower(btrim(v_bypass_host)) then
      return 'bypass not usable';
    end if;
    v_headers := v_headers || jsonb_build_object('x-vercel-protection-bypass', v_bypass);
  end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 55000)'
      using v_url, jsonb_build_object('task', p_task), v_headers;
  exception when undefined_function or invalid_schema_name then
    return 'no pg_net';
  end;
  return 'sent';
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('assessment-dispatch', '* * * * *', 'select app.assessment_dispatch_tick(''assess'')');
    perform cron.schedule('assessment-retention', '20 22 * * *',
      'select app.assessment_retention_tick(); select app.assessment_dispatch_tick(''retention'')');
  end if;
end $$;

-- =====================================================================
-- 16. Access: RLS, grants
-- =====================================================================
alter table public.assessment_jobs        enable row level security;
alter table public.submission_assessments enable row level security;
alter table public.assessment_releases    enable row level security;
alter table public.speaking_audio_purges  enable row level security;
alter table public.assignment_weights     enable row level security;
alter table public.ai_model_prices        enable row level security;
alter table public.ai_limit_defaults      enable row level security;
alter table public.center_ai_limits       enable row level security;
alter table public.ai_plans               enable row level security;
alter table public.assessment_job_items   enable row level security;

create policy assessment_jobs_select on public.assessment_jobs for select to authenticated
  using (app.can_review_submission(submission_id));
create policy submission_assessments_select on public.submission_assessments for select to authenticated
  using (app.can_review_submission(submission_id));
create policy assessment_releases_select on public.assessment_releases for select to authenticated
  using (app.can_review_submission(submission_id));
create policy speaking_audio_purges_select on public.speaking_audio_purges for select to authenticated
  using (app.can_review_submission(submission_id) or app.can_see_student((select s.student_id from public.submissions s where s.id = submission_id)));
create policy assignment_weights_select on public.assignment_weights for select to authenticated
  using (app.is_staff(center_id) or app.has_role(center_id, '{mentor}'));
create policy ai_model_prices_select on public.ai_model_prices for select to authenticated
  using (app.is_any_staff() or app.is_platform_admin());
create policy ai_limit_defaults_select on public.ai_limit_defaults for select to authenticated
  using (app.is_any_staff() or app.is_platform_admin());
create policy center_ai_limits_select on public.center_ai_limits for select to authenticated
  using (app.is_admin(center_id) or app.is_platform_admin());
create policy ai_plans_select on public.ai_plans for select to authenticated
  using (app.is_platform_admin());
-- assessment_job_items: no policy for people; only the worker functions use it

-- two-step sign-in rule (0075) on the new tables too
do $$
declare t text;
begin
  foreach t in array array['assessment_jobs', 'submission_assessments', 'assessment_releases', 'speaking_audio_purges',
                           'assignment_weights', 'ai_model_prices', 'ai_limit_defaults', 'center_ai_limits', 'ai_plans',
                           'assessment_job_items'] loop
    execute format('create policy aal_required on public.%I as restrictive for all to authenticated using ((select app.aal_ok())) with check ((select app.aal_ok()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if t <> 'assessment_job_items' then execute format('grant select on public.%I to authenticated', t); end if;
  end loop;
end $$;

revoke execute on function app.ai_limits(uuid), app.ai_price(text, timestamptz),
  app.ai_cost(text, int, int, int, int, timestamptz),
  app.record_ai_usage(bigint, text, int, int, int, int, numeric, boolean),
  app.subjective_marks(jsonb), app.assessment_score(uuid, jsonb, jsonb), app.band_percent(numeric),
  app.assessment_history_guard(), app.can_review_submission(uuid), app.enqueue_assessment(),
  app.assessment_usage(public.assessment_jobs, jsonb), app.current_release(uuid),
  app.release_internal(uuid, uuid, public.assessment_release_kind, numeric, numeric, text, uuid),
  app.clean_assessment_item(text, jsonb), app.assessment_retention_tick(), app.assessment_dispatch_tick(text),
  app.assessment_questions(uuid), app.assessment_flags(), app.assessment_job_reservation()
  from public, anon, authenticated;
-- RLS policies call this one as the signed-in user
grant execute on function app.can_review_submission(uuid) to authenticated;

-- worker functions: the service role only
revoke execute on function public.assessment_claim(text, boolean, int, int), public.assessment_renew(uuid, uuid, int),
  public.assessment_input(uuid, uuid), public.assessment_complete(uuid, uuid, jsonb, jsonb),
  public.assessment_item_save(uuid, uuid, text, jsonb, text[], jsonb), public.assessment_yield(uuid, uuid, jsonb),
  public.assessment_fail(uuid, uuid, text, boolean, jsonb), public.speaking_audio_due(int),
  public.speaking_audio_purged(uuid, text[])
  from public, anon, authenticated;
grant execute on function public.assessment_claim(text, boolean, int, int), public.assessment_renew(uuid, uuid, int),
  public.assessment_input(uuid, uuid), public.assessment_complete(uuid, uuid, jsonb, jsonb),
  public.assessment_item_save(uuid, uuid, text, jsonb, text[], jsonb), public.assessment_yield(uuid, uuid, jsonb),
  public.assessment_fail(uuid, uuid, text, boolean, jsonb), public.speaking_audio_due(int),
  public.speaking_audio_purged(uuid, text[])
  to service_role;

-- user functions (each re-checks the role)
revoke execute on function public.retry_assessment(uuid),
  public.release_assessment(uuid, uuid, numeric, text, uuid, numeric),
  public.set_assessment_settings(uuid, boolean, public.assessment_policy), public.assessment_settings(uuid),
  public.set_center_ai_limits(uuid, text, int, int, numeric, boolean, boolean),
  public.set_ai_limit_defaults(text, numeric, smallint, int, int, numeric, numeric),
  public.set_ai_plan(text, text, int, int, numeric, boolean),
  public.set_ai_model_price(text, date, numeric, numeric, numeric, numeric, text),
  public.set_assignment_weight(uuid, smallint), public.assessment_stats(uuid, date, date), public.platform_ai_usage(date, date)
  from public, anon;
grant execute on function public.retry_assessment(uuid),
  public.release_assessment(uuid, uuid, numeric, text, uuid, numeric),
  public.set_assessment_settings(uuid, boolean, public.assessment_policy), public.assessment_settings(uuid),
  public.set_center_ai_limits(uuid, text, int, int, numeric, boolean, boolean),
  public.set_ai_limit_defaults(text, numeric, smallint, int, int, numeric, numeric),
  public.set_ai_plan(text, text, int, int, numeric, boolean),
  public.set_ai_model_price(text, date, numeric, numeric, numeric, numeric, text),
  public.set_assignment_weight(uuid, smallint), public.assessment_stats(uuid, date, date), public.platform_ai_usage(date, date)
  to authenticated;
