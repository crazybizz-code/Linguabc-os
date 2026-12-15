# Automatic AI assessment engine (Sprint 1)

_Branch `claude/stoic-curie-fiw0cm`, migration `0078_assessment_engine`. Not merged, not applied, not deployed._

When a student submits homework that has written (`open`) or spoken (`speak`) answers, the database queues an assessment job. A server worker marks those answers with IELTS-style bands, criteria and corrections. Postgres validates the result and computes the score. Then either a mentor approves or changes it (the default), or, if Jamy has allowed it for the centre, a clean result is released to the student automatically. Multiple-choice and other keyed questions are still marked by the answer key in Postgres, exactly as before.

## How it works

```
student submits ──► submissions.status = submitted
                      │ trigger app.enqueue_assessment (one live job per submission)
                      ▼
                 assessment_jobs (pending)
                      │  pg_cron every minute → app.assessment_dispatch_tick → pg_net POST
                      │  (+ an after() head start from the submit action)
                      ▼
      /api/assessments/dispatch  (Bearer ASSESSMENT_DISPATCH_SECRET)
                      │  runAssessments: claim → input → AI → complete / fail
                      ▼
 submission_assessments (immutable version, flags, deterministic score)
                      │
      ┌───────────────┴────────────────┐
 mentor_approval (default)        auto_release (only if allowed by Jamy,
 mentor: approve / override        no flags, still unreviewed, not a mentor retry)
      └───────────────┬────────────────┘
                      ▼
 assessment_releases (append-only) → submissions reviewed → existing notice,
 parent Telegram message and coins (once), academic timeline (once)
```

### Queue reliability
- **Durable and asynchronous.** Jobs are rows, and pg_cron wakes the app every minute while work is due. Closing the browser changes nothing. The `after()` call on submit only saves up to a minute; nothing depends on it.
- **Leases.** `assessment_claim` gives a job a random lease token for 240 s. The worker renews it every 60 s. An expired lease is taken back by the next claim: pending again, or `failed` (`lease_expired`) once `max_attempts` is reached.
- **Fencing.** `assessment_input`, `assessment_renew`, `assessment_complete` and `assessment_fail` all require the current token. A stale worker's result is refused (`reason: stale`). Its AI usage is still recorded, because it was paid for.
- **Idempotency.**
  - A partial unique index allows one pending or processing job per submission.
  - `job_id` is unique on versions, so one result per attempt.
  - The first release is unique per submission, and `supersedes` is unique.
  - A double click on approve is a no-op.
  - A mentor acting on a stale view is told to reload.
  - Notifications, Telegram messages, coins and the timeline entry fire once (tested).
- **Retries.** A retryable error waits 1, 5, then 15 minutes, up to `max_attempts` (default 3). Missing AI keys or exhausted credit hold the job for an hour without using an attempt.
- **Bounded processing.** The dispatch route starts no new job after 50 s, and the function limit is 300 s. A job killed mid-way is recovered when its lease expires.
- **Answers changed.** If the answers' hash differs at completion, the job is cancelled (`answers_changed`).
- **Off switch.** When the centre switches assessment off, nothing is queued and queued work is cancelled at the next claim.

### Scoring (deterministic, in Postgres: `app.assessment_score`)
- A written or spoken question is worth its `marks` (1–100, default 10; set in the question editor). It earns band / 9 of those marks.
- **No weight, or only one kind of question:** final score = earned marks / total marks.
- **With a weight W** (assignment page: "Fixed share for auto-marked questions"): W% comes from the keyed part and (100 − W)% from the written and spoken part.
- The model's numbers are never trusted:
  - criteria must be the four named IELTS criteria;
  - bands must be halves from 0 to 9;
  - the item band must be the criteria mean rounded down to a half;
  - the overall band is recomputed from the item bands.
- IELTS bands are stored separately from the homework percentage: `band` on versions and releases, and `score` on submissions.

### Flags that always send work to a mentor
The flags come from three places: model output (`off_topic`, `not_english`, `unassessable`), server checks (`suspected_injection`, `too_short`, `outlier`, `inconsistent`, `unverified_quotes`, `no_audio`, `audio_too_long`) and the database (`partial`, `no_result`). A flagged result is never auto-released, and neither is a result from a mentor's "Ask AI again". The model's self-reported confidence is not used at all.

### Prompt injection
- Student text is fenced in `<student_answer_NONCE>` tags with a random nonce per request. Look-alike tags and the nonce are removed from the text.
- The system prompt says the fenced text is never an instruction.
- A heuristic (`src/lib/assessment/prompt.ts`) flags attempts to steer the marker. A flagged result waits for a mentor.

## Service-role use (least privilege)
The worker uses the service-role key **only on the server**: `src/lib/assessment/worker.ts`, reached from `/api/assessments/dispatch` (shared secret) and from the submit and retry actions through `after()`. It touches:

| What | Why |
|---|---|
| `assessment_claim`, `assessment_renew` | take and keep jobs (limits, budget and retries are decided in SQL) |
| `assessment_input` | the leased job's written answers and recording paths, never answer keys (tested) |
| `assessment_complete`, `assessment_fail` | hand in a result or failure, fenced by the lease token; SQL validates, scores and releases |
| `speaking_audio_due`, `speaking_audio_purged` | recording retention |
| Storage `speaking-answers` | download a recording at a path the database checked belongs to the student and homework; delete recordings past retention |
| `finish_ai_usage` (`src/lib/ai/usage.ts`) | record tokens and cost of every AI call, server-side |

All of these functions are granted to `service_role` only (`revoke … from public, anon, authenticated`). The key is never sent to a browser (`server-only`).

**The cost-accounting hole is closed.** Before 0078, any staff user could call `finish_ai_request` with any cost. It is now revoked from `authenticated`. Usage is written by the server through `finish_ai_usage`. An unknown cost is stored as `NULL` with `cost_status = 'unknown'`, never as 0.

## Limits, money and the future plans
- `ai_limit_defaults` (one row, platform admins): 200 assessments a day, 3,000 a month, a $25 monthly budget, 3 attempts, recordings kept 365 days, AI texts 730 days, and 6 or 8 minutes per manual review for the time-saved estimate.
- `center_ai_limits`: per-centre overrides (`plan_code` for the coming subscription tiers), `no_budget_cap`, and `auto_release_allowed`. Set by Jamy admins at **Jamy → Jamy AI** (`/admin/ai`).
- Limits are counted from a job's first claim (a retry is not a new assessment), in the centre's time zone. A held job waits with `hold_reason` (`limit_day`, `limit_month`, `budget`, `price_unknown`).
- **Unknown prices are explicit.** With a budget set, a model whose price isn't in `ai_model_prices` and whose provider doesn't report cost is held (`price_unknown`) rather than spending blind. OpenRouter reports cost per call.
- Tokens tracked per call: input, output, reasoning and audio.

## History, release and KPIs
- `submission_assessments` are immutable versions: AI versions, and mentor versions for overrides and manual marks. `assessment_releases` is append-only; each new release `supersedes` the previous one. The submission's `reviewed_at` changes on each release, while the release records keep the history.
- `review_submission` keeps its signature; it now records a `manual` release, or an `override` when an AI version exists.
- **KPIs.** `mentor_kpis` excludes `reviewed_via = 'auto'`, so automatic releases don't inflate mentors' reviews (tested). A mentor's approval or override still counts as their review.
- `assessment_stats` gives the separate counts: AI-assessed, flagged, failed, released automatically, approved, overridden, manual, overrides after release, processing time (average and p90), and estimated minutes saved. Admins also see tokens and known or unknown cost.

## Retention and access
- **Who sees what.** Students and parents see nothing until release, then only the released version, through `my_homework_result`. Mentors see their groups' jobs, versions and releases. Owners, admins and academic managers see their centre's. Other centres see nothing (tested). The `aal_required` (MFA) policy applies to every new table.
- **AI texts.** Comments, corrections, transcripts and AI feedback are redacted after `text_retention_days` by a daily cron. Bands, scores and who did what are kept. Released feedback stays, as the teacher's mark.
- **Recordings.** Recordings past `audio_retention_days` after marking are deleted through the Storage API by the daily `retention` task, then recorded in `speaking_audio_purges`.
- **Audit log.** Assessment versions are deliberately not copied to `audit_log`, which keeps rows forever, so student text would never expire. Releases, limit changes, settings and prices are audited.

## Assessment quality: not yet verified
The unit tests, the SQL suite and the DB end-to-end test use a **fake AI**. They prove the plumbing, not the bands. Before any centre gets `auto_release_allowed`:

1. Collect at least 30 written and 30 spoken answers that mentors have marked (ideally two mentors who agree), anonymised. Keep them out of git.
2. Run:
   ```bash
   OPENROUTER_API_KEY=... node --conditions=react-server scripts/assessment-calibration.mjs refs.json report.json
   ```
3. **Gate:** mean absolute error ≤ 0.5 band, at least 80% within half a band, and no AI band 1.5 or more above the mentor's. Also review the flags by hand. Repeat after any model or prompt change (`PROMPT_VERSION`).

## Estimated AI cost
The formula is per call, as `app.ai_cost` computes it: tokens × the price per million. Rough sizes per call:
- **Essay** (250–350 words): about 2–3k input tokens, and up to about 2k output tokens (reasoning capped at 1,024).
- **Spoken answer** (2 minutes): about 4k audio tokens (about 32 tokens a second on Gemini) plus 1k text, and up to about 2.5k output tokens.

Worked example. The prices are **illustrative, not confirmed**: they are a Gemini Flash-class list price ($0.30/M text in, $1.00/M audio in, $2.50/M out). Enter the real current price in `/admin/ai` before trusting any figure.

| | per answer | 200 a day for a month |
|---|---|---|
| Essay | about $0.003–0.006 | about $18–36 |
| 2-minute spoken answer | about $0.008–0.011 | about $48–66 |

A retry can repeat the cost, up to 3 attempts. With the default $25 budget, the centre's jobs wait once the month's spend reaches it, and owners see this in Settings. A claim checks the spend so far, so jobs already running can go slightly over.

## Deploying (needs the founder's approval at each step)
**Production has no `pg_net`** (as of 2026-11-25). Without it and the two Vault secrets, the dispatcher does nothing (`'no pg_net'` or `'not configured'`), and only the `after()` head start runs, which is **not durable**. Steps:

1. Merge after approval.
2. Apply `0078` to a QA copy first if one exists. There is no staging, so see "Verification" below. 0078 switches **all existing centres off** (`assessment_enabled = false`); new centres start on, in mentor approval.
3. Set `ASSESSMENT_DISPATCH_SECRET` in Vercel (32 or more random characters). Deploy.
4. Enable `pg_net`. Add the Vault secrets `assessment_dispatch_url` (`https://<app>/api/assessments/dispatch`) and `assessment_dispatch_secret`. The cron jobs `assessment-dispatch` (every minute) and `assessment-retention` (22:20 UTC) are created by 0078 when pg_cron exists.
5. Add the model's price in `/admin/ai`, or rely on OpenRouter's reported cost.
6. Switch a centre on in Settings (mentor approval). Auto-release only after the calibration gate.

### Verification (no staging: throwaway QA centre, as `docs/SECURITY.md` requires)
- Create centre `qa-assess-*` and users `qa.*@linguabc.test`.
- **As the student:** submit an essay. Check that a job appears (`select status from assessment_jobs …` as the mentor), and that within about 2 minutes a version exists and the student still sees "Being checked".
- **As the mentor:** approve. The student sees the score, band and corrections; one notification; coins once.
- **Override after release:** the student sees the new mark; no second notification.
- **Stale view:** override from two sessions at once, and the second is told to reload.
- **Daily limit:** set the centre's daily limit to 0 in `/admin/ai` and submit again. The job is held (`limit_day`), and the Settings page shows "Waiting for a limit".
- **No cost hole:** `select finish_ai_request(…)` as a mentor is refused.
- **Clean up:** delete the QA centre (procedure in `docs/SECURITY.md`) and fingerprint the other centres before and after.

### Rollback
`supabase/rollback/0078_assessment_engine.down.sql`:
- restores `review_submission`, `my_homework_result`, `claim_ai_request`, `mentor_kpis` and the `finish_ai_request` grant exactly (tested: the pg_dump diff against a clean 0077 database is empty);
- drops the new tables, unschedules the cron jobs, and deletes `assessment`-kind `ai_requests` rows. **AI assessment history is lost**; export it first if it is needed.

Submissions keep their scores and feedback. Revert the app to the previous deploy before or with the rollback, because the new pages read the new tables.

## Files
- **Database:** `supabase/migrations/0078_assessment_engine.sql`, `supabase/rollback/0078_assessment_engine.down.sql`.
- **Engine:** `src/lib/assessment/` (`prompt.ts`, `validate.ts`, `score.ts`, `engine.ts`, `worker.ts`, `view.ts`), `src/lib/ai/usage.ts`, `src/app/api/assessments/dispatch/route.ts`.
- **Screens:**
  - `src/app/(staff)/homework/[id]/` (review dialog, `assessment-actions.ts`)
  - `src/components/assessment/homework-result.tsx` (student)
  - `src/app/(staff)/settings/ai-*.ts*`
  - `src/app/(staff)/admin/ai/`
  - `src/app/(staff)/homework/assignments/[id]/weight*`
- **Tests:**
  - `supabase/tests/10_access_and_flows.sql` §76
  - `supabase/tests/22_assessment_engine.sh` (concurrency and rollback)
  - `tests/ts/assessment.test.mjs`
  - `tests/ts/assessment.db.e2e.mjs`
  - `scripts/assessment-calibration.mjs`
- **Screenshots:** `docs/sprint1-screens/`. These are the real components rendered with synthetic data in a local harness, not the signed-in app. `6-student.png` was taken before the fix that stops the same feedback showing twice.
