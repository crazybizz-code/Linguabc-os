# Assessment dispatch: staging plan (pg_net, pg_cron, Vault, dispatch, recovery)

_Sprint A1, 2026-12-15. A plan for the founder to approve. **Nothing here has been done to production**, and nothing in it may be done there without the founder's go-ahead at each step._

## What is proven, and where
| Proven | Where | Evidence |
|---|---|---|
| Migrations 0001–0078 apply in order on a real Supabase image (Postgres 17, pg_cron, pg_net, Vault, GoTrue, PostgREST, Storage) | local Supabase CLI stack (`tests/e2e/local-stack.sh`) | `db reset` clean |
| pg_cron → `app.assessment_dispatch_tick` → pg_net POST → `/api/assessments/dispatch` → worker → completed job, with **no head start** (`ASSESSMENT_HEAD_START=off`) | same stack, `next dev`, fake AI | signed-in E2E 32/32: job completed 29 s after submit; the mentor's "Ask AI again" ran by cron 55 s later; 2 calls answered 200; `cron.job_run_details` succeeded |
| Wrong secret → 401, right secret → summary JSON | same stack, curl from the db container | manual check |
| Lease expiry, fencing, retries, yield, budget reservation, concurrent claims | local Postgres 16 | `supabase/tests/10_access_and_flows.sql` §76, `22_assessment_engine.sh` 76b–76f |
| Rollback restores the 0077 schema exactly | local Postgres 16 | 76e (`pg_dump -s` diff empty) |

**Not proven anywhere yet:** that the deployed Vercel function is reachable from the Supabase project's pg_net (TLS, region, cold starts, the 300 s limit), and real AI latency and cost. That is what staging is for.

### A local-stack quirk worth knowing
On the local stack, pg_cron is created inside the migration run while its scheduler is already up, and the scheduler kept the job list it had loaded part-way through: `assessment-dispatch` existed in `cron.job` but never ran. Touching the jobs (`cron.alter_job(jobid, active := true)`) made it reload. Production has had pg_cron (and working jobs such as `telegram-dispatch`) for months, so this is not expected there, but **step 6 below checks it** rather than assuming.

## Infrastructure prerequisites
| # | Prerequisite | Production state (last read-only check, 2026-11-25) | Who |
|---|---|---|---|
| P1 | `pg_cron` | installed | — |
| P2 | `pg_net` | available, **not installed** | founder approves `create extension pg_net` |
| P3 | `supabase_vault` | installed | — |
| P4 | Vault secret `assessment_dispatch_url` = `https://<app host>/api/assessments/dispatch` (https only; http is refused except for localhost) | absent | founder (or agent with approval) |
| P5 | Vault secret `assessment_dispatch_secret`, 32+ random characters | absent | founder |
| P6 | Vercel env `ASSESSMENT_DISPATCH_SECRET` (same value as P5), Production and Preview | absent | founder |
| P7 | Vercel env `SUPABASE_SECRET_KEY` (server only; already used by Telegram) | present | — |
| P8 | AI keys (`.env.example`: one per feature, or the shared `OPENROUTER_API_KEY`) and `AI_STUDENT_PRIVACY`, and the model's price in `/platform/ai` unless the provider reports cost (OpenRouter does) | key present for drafts; price not entered | founder |
| P9 | At least one AI plan (`/platform/ai` → AI plans) and the plan assigned to the pilot centre, or a default plan. **No plan = no assessment** (`no_plan` hold) | none | founder decides the tiers |
| P10 | Function limit 300 s on the dispatch route (`maxDuration = 300`) — needs a Vercel plan that allows it | check the plan | founder |
| P11 | Migration 0078 applied (by the same MCP `apply_migration` route as 0001–0077, never `db push`; see `docs/DEPLOY-TELEGRAM-MIGRATIONS.md`) | not applied | founder approves |

## Staging environment (founder action S0)
There is no staging today. The cheapest faithful option:

1. **A second Supabase project** `jamy-staging`, eu-central-1, free or Pro tier. Founder creates it (billing) and shares its URL and keys through Vercel only.
2. **A Vercel Preview deployment** of this branch with the staging project's env (Preview scope only), plus `ASSESSMENT_DISPATCH_SECRET`, an AI key with a small hard cap at the provider, and `ASSESSMENT_HEAD_START=off`.
3. No real data ever goes in. Users are `qa.*@linguabc.test`; centres `qa-*`.

If a second project is not wanted, the fallback is production with a throwaway `qa-*` centre (the method `docs/SECURITY.md` already prescribes). It cannot test the extension and migration steps safely, because those *are* production changes, so staging is recommended.

## Staging steps
1. Apply migrations 0001–0078 in order to `jamy-staging` (MCP `apply_migration`, one by one, as production was built).
2. `create extension if not exists pg_net;` (P2). Check: `select extname from pg_extension where extname in ('pg_cron','pg_net','supabase_vault');` → 3 rows.
3. Vault (P4, P5):
   ```sql
   select vault.create_secret('https://<preview host>/api/assessments/dispatch', 'assessment_dispatch_url');
   select vault.create_secret('<32+ random characters>', 'assessment_dispatch_secret');
   ```
   If the jobs were created before pg_cron existed (they are only scheduled when it is), schedule them by re-running the `do $$ … cron.schedule …` block at the end of §15 of 0078.
4. Set the staging Vercel env (P6, P8) and deploy. To keep staging behind Vercel Deployment Protection, the scheduler can send Vercel's **Protection Bypass for Automation** secret (optional, staging only; 0078 §15):
   ```sql
   select vault.create_secret('<the bypass secret Vercel shows>', 'assessment_dispatch_bypass');
   select vault.create_secret('<staging host, e.g. jamy-staging.vercel.app>', 'assessment_dispatch_bypass_host');
   ```
   It is sent only as the `x-vercel-protection-bypass` header, only over https and only when the dispatch URL's host equals `assessment_dispatch_bypass_host`; otherwise the tick sends nothing and returns `bypass not usable`. With neither entry the call is exactly as before. The route still requires `Authorization: Bearer <ASSESSMENT_DISPATCH_SECRET>`; the bypass header never replaces it. Never set these two entries on production.
5. `/platform/ai`: create a plan (e.g. `pilot`, 50 a day, 500 a month, $5) and assign it to the QA centre.
6. **Dispatch check.** Submit an essay as the QA student, then:
   ```sql
   select jobname, schedule, active from cron.job where jobname like 'assessment-%';
   select status, return_message, start_time from cron.job_run_details d join cron.job j using (jobid)
    where j.jobname = 'assessment-dispatch' order by start_time desc limit 5;   -- a run every minute while work is due
   select id, status_code, left(content, 200), error_msg, created from net._http_response order by created desc limit 5;  -- 200 + summary JSON
   select status, attempts, hold_reason, last_error from assessment_jobs order by created_at desc limit 5;
   ```
   Expected within 2 minutes: `succeeded` cron runs, a 200 with `{"claimed":1,"completed":1,…}`, the job `completed`. If `assessment-dispatch` never appears in `job_run_details`, run `select cron.alter_job(jobid, active := true) from cron.job where jobname like 'assessment-%';` and record that it was needed.
7. Run the signed-in flow by hand on the preview (the steps of `tests/e2e/assessment-qa.mjs`, with a real AI key): mentor sees bands, overrides, student page updates by itself, parent notified once, owner sees spend. Record real latency (`ai_requests.created_at → finished_at`) and cost (`ai_requests.cost_usd`) per call.
8. Large homework: an assignment with 8 essays. Expect 2 dispatch rounds (6 + 2 items), one final result, `attempts = 1`.

## Recovery drills (staging only)
| Drill | How | Expected |
|---|---|---|
| Worker killed mid-job | redeploy the preview while a job is `processing` | lease expires (≤ 240 s); the next tick claims it again; saved items are not re-asked; `attempts` +1 |
| App down | set the Vault URL to a wrong host for 5 minutes, submit two essays | `net._http_response` shows errors; jobs stay `pending`; after restoring the URL they complete. Nothing is lost |
| Wrong secret | change the Vault secret only | 401s; jobs wait; fix → they complete |
| Secret rotation | set the new value in Vercel → redeploy → update the Vault secret straight after | 401s only in the gap between the two; jobs wait and then complete |
| AI provider down / no credit | invalid AI key | jobs held 1 h without using an attempt (`last_error` = provider reason); restore → they run |
| Budget reached | plan budget = $0.01 | job held `budget` until month end; owner Settings show "Waiting for a limit" |
| Concurrent hand-ins over budget | budget for ~1 item, 3 students submit at once | one job runs, others `budget_reserved` (15 min) — never two over budget (see `22_assessment_engine.sh` 76f) |
| pg_net disabled | `drop extension pg_net` (staging only) | tick returns `'no pg_net'`; jobs wait; head start off means nothing runs — this is why P2 is required |

## Monitoring (production, read-only, once live)
```sql
-- backlog: should be ~0 except during class hand-ins
select status, hold_reason, count(*) from assessment_jobs group by 1, 2;
-- stuck: pending and due for > 10 min, or leases long expired
select count(*) from assessment_jobs where status = 'pending' and run_after < now() - interval '10 minutes' and hold_reason is null;
-- dispatch failures in the last hour
select status_code, count(*) from net._http_response where created > now() - interval '1 hour' group by 1;
-- cron health
select status, count(*) from cron.job_run_details d join cron.job j using (jobid)
 where j.jobname = 'assessment-dispatch' and start_time > now() - interval '1 hour' group by 1;
```
`net._http_response` keeps 6 hours of rows by default; that is enough for these checks.

## Production rollout (after staging passes; each step needs the founder)
> **For the 4 January release use the order in `docs/RELEASE-JANUARY-4.md`.** The steps below were written for 0078 on its own (app first), and "the app before 0081" further down means the staging app, not the one live on production.

1. Founder approves the PR and merges it (squash).
2. P6: set `ASSESSMENT_DISPATCH_SECRET` in Vercel Production. Deploy. The new pages tolerate the old schema only until step 3, so do 3 straight after 2 (or deploy with 3 in a quiet hour).
3. P11: apply 0078. It turns AI checking **off for all existing centres**; nothing changes for them yet.
4. P2: `create extension pg_net`. P4/P5: the two Vault secrets with the production URL.
5. Step 6 of staging, against production, with a throwaway `qa-*` centre; then delete the centre (`docs/SECURITY.md`).
6. P9: create the plans; assign the pilot centre; the centre owner switches AI checking on (mentor approval).
7. Auto-release stays off for every centre until the calibration gate passes (`docs/CALIBRATION.md`).

## Migration 0081 (AI cost protection): on staging since 2026-12-23
**Staging** (`lgpxwpbaygwlaakajofb`): migration `20261223200134 0081_ai_cost_protection`, text identical to the file; the 28 functions it creates or relies on match the tested local database. App `62e5d3d` (`dpl_E28iLRddx4auVo2hGuGP1sVYapP4`), deployed after it. App rollback target: `dpl_14LYRysAqADNYCnviQkv1a19oAca` (`1c77d3b`). **Production has neither.**

Results with the real provider (OpenRouter, `google/gemini-3.7-flash`) in `qa-app80-a`, under a temporary plan with a $1 budget; `qa-app80-b` had no plan:
| Check | Result |
|---|---|
| Real cost | **$0.047359** for 19 requests: 12 drafts $0.030376, 2 extractions (text, PDF) $0.002514, 5 marking calls $0.014469. No unknown costs, none above its reservation ($0.05; extraction $0.20) |
| No plan, ended plan, feature not in plan, used-up budget, unpriced voice models | refused in the browser and by direct database calls; no `ai_requests` row and no charge recorded (the app calls a provider only after a claim; the provider's own log was not checked). Centre B: 0 requests ever; its marking job waited as `no_plan` |
| Owner or mentor gives themselves a plan, raises the budget, uses or reads the other centre | refused |
| Room for one draft, five at once (then two at once) | exactly one ran each time |
| Outcomes in a rolled-back test: real cost, timeout, refused by provider, no answer for 16 minutes | counted as the real cost, the reservation, 0, the reservation |
| Exact scores | 80.29 released as 80.29, `approved` (one click); 76.7 typed = `approved`; 76.71 = `override`; earlier versions kept |
| pg_cron, pg_net, dispatch | worked; no runtime errors |

Notes:
- One draft (3 grammar questions) ran past its answer limit: billed $0.011443, recorded at that cost, and the mentor was asked to make it smaller. The 11 other drafts worked, similar ones included.
- **Raising a budget or a limit does not wake marking that is already held until the month ends** (`budget`, `limit_month`). On staging the job was released by hand. The mentor can still mark by hand. (Fixed in 0082.)
- **Real audio was not tested:** staging has no `FISH_AUDIO_API_KEY`. Without it, "Generate audio" stops before the claim. The gate and the price were tested in the database (2,000 bytes = $0.03).
- Afterwards the temporary plan was removed, AI marking turned off in both QA centres, and waiting jobs there cancelled. Both centres stay. The `qa_test` plan was not changed.

For production, when approved:
Order: **0081 first, then the app.** The app before 0081 keeps working on it (its two-argument claim reserves for the largest request). The new app does not work without 0081.
1. Before: note `ai_plans`, `center_ai_limits`, and the count and cost sum of `ai_requests`.
2. Apply `0081_ai_cost_protection.sql` in one transaction.
3. **Centres lose AI drafting at once** until a plan includes it. In `/platform/ai`, add the features to the plans that should have them, before or right after deploying the app.
4. Check the Fish Audio price it adds ($15 per million bytes, `fish/s2.1-pro`) against the invoice. Fish's official pricing page lists $15 per million UTF-8 bytes for `s2.1-pro` (read through search results on 2026-12-23, https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits); it does not say whether failed requests are billed. If `FISH_AUDIO_MODEL` or `FISH_AUDIO_PODCAST_MODEL` is set to another model in Vercel (such as `s1`), homework audio is refused under a budget until that model has a price. Another Fish model or the Qwen worker needs its own price row.
5. Check in `qa-app80-a` and `qa-app80-b`: no plan, ended plan, plan without the feature, small budget, full plan; then approve 80.29-style scores untouched.

Rollback: the app first, then `supabase/rollback/0081_ai_cost_protection.down.sql` (tested: restores the 0080 schema exactly). It loses plan features and end dates, and centres without a plan can spend on drafting again.

## Migration 0082 (AI cost blockers): not applied anywhere yet
What it fixes is in `docs/SECURITY.md`. Order: **0082 first, then the app** (it needs 0081). The app of 0081 keeps working on 0082: tested in SQL for its claims, and its marking calls are counted the old way. The new app cannot mark or draft tests without 0082.
1. Apply `0082_ai_cost_blockers.sql` in one transaction, then deploy the app.
2. On `/platform/ai`: check Jamy's own budget ($20 at first), press "Check now", and compare the two figures.
3. Mark one written and one spoken answer with the real AI. Look at `reserved_usd` beside `cost_usd`, and that the price ceiling does not refuse the model.
4. Check that cron job `ai-cost-alerts` ran (`17 * * * *`), and that the operations Telegram secrets of 0074 exist if alerts should arrive there.

OpenRouter counts by key: if staging and production share one key, or it is used elsewhere, its figure will differ from ours and the alert will say so. Use one key per environment.

Rollback: the app first, then `supabase/rollback/0082_ai_cost_blockers.down.sql` (tested: restores the 0081 schema exactly). It loses Jamy's own budget and the alerts; costs stay.

## Rollback
- App: redeploy the previous Vercel deployment.
- Database: `supabase/rollback/0078_assessment_engine.down.sql` (tested to restore the 0077 schema exactly; it unschedules the cron jobs and **drops AI assessment history**, so export first if needed).
- `pg_net` and the Vault secrets can stay; with the jobs unscheduled they do nothing.

## Founder actions (summary)
1. Approve this plan; create `jamy-staging` (S0) or choose the QA-centre fallback.
2. Staging stays behind Vercel Deployment Protection; the scheduler uses the optional bypass entries (step 4).
3. Provide the AI key, model id and price for staging and production (P8); set a hard spend cap at the provider.
4. Decide the AI plan tiers (P9) together with the subscription work.
5. Confirm the Vercel plan allows a 300 s function (P10).
6. Approve, at the time, each production step: merge, Vercel env, 0078, pg_net, Vault secrets.
