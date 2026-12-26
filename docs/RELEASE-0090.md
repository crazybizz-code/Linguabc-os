# Release of 0083–0090 and the AI protection app

_26 December 2026. **Nothing here has been applied or deployed.** Every step needs the founder's explicit go-ahead, and step 1 also needs the CTO's confirmation that the staging backup was restored and checked._

| | |
|---|---|
| App A | `7c4333b`: on staging today (0001–0082 without 0029, 0030, 0033) |
| App B | `6095ecb`, `claude/release-order`: the base release |
| App C | this branch, `claude/serene-babbage-4ce5ou`: the AI protection app. **Needs 0090** |

## Rehearsal results
Run on 26 December 2026 on a local Supabase stack (Postgres 17, its real sign-in, storage, `pg_cron` and `pg_net`) that started in staging's shape and kept its data from step to step; built apps, a real browser, a fake AI. One uninterrupted run of `tests/e2e/rehearse-release.sh`, 36 minutes. "Suites" are signed-in walks through the marking flow, the roles, the pilot flow and so on.

| Database | App | Result | Rows lost |
|---|---|---|---|
| 0082, staging today | A | 71 of 71 | |
| 0083–0087 applied under it | A | 45 of 45 | none |
| 0087 | B | 91 of 91 | |
| 0088, 0089 applied | B | 91 of 91 | none |
| **0090 applied** | B | 91 of 91 | none |
| 0090 | **C** | 121 of 121 | none |
| Back: app only | B | 66 of 66 | none |
| Back: 0090 rolled back | B | 71 of 71 | none |
| Wrong order: 0089 | C | draft refused, nothing sent | |
| Back: 0089 and 0088 rolled back | A | 71 of 71 | only the lead form's own tables |
| Forward again: 0088–0090 | C | 75 of 75 | none |

**What it found.** 0090 as written before could not be applied on Supabase: it needed a superuser, and `postgres` there (checked on staging) is not one. The SQL tests run as a superuser and had not seen it. Fixed, tested, and the whole rehearsal repeated from an empty database.

**The limit under concurrency.** Through the real API: 40 requests of three kinds (staff drafts, protected drafts, calibration) at once for the last $0.52: exactly the 10 that fit passed. In SQL: 12 connections racing for $0.22, 4 fit; 10 identical requests, 1 ran.

**Never paid twice**, in the browser: after a reload; when the page is closed while the draft is made; when the answer is lost on the way; in two tabs at once. Each time one call.

**Not covered:** real AI and its real bills, Vercel itself, email, an iPhone or Safari, staging's own data. That is why steps 3, 5 and 8 exist.

## The steps on staging
Stop at the first check that fails, and use the way back below.

| # | Do | Check before going on |
|---|---|---|
| 0 | The backup is restored elsewhere and verified (CTO). Write down the row counts of `centers`, `memberships`, `students`, `submissions`, `invoices`, `payments`, `ai_requests`, `assessment_jobs` | Counts equal in the restored copy |
| 0b | **Stop paid AI for steps 1–7.** On the staging project delete `OPENROUTER_API_KEY`, `GEMINI_API_KEY` and `FISH_AUDIO_API_KEY`, and disable the old staging key at OpenRouter | Why: app B has no privacy gate and no overall limit. Two marking jobs are waiting on staging now (`limit_month`, `budget`) and wake **by themselves on 31 December, 19:00 UTC (1 January in Tashkent)**, also if the release has not begun by then. An old Vercel deployment keeps the settings it was built with, so a rollback would bring the old key back unless it is disabled at OpenRouter |
| 1 | Apply 0083, 0084, 0085, 0086, 0087, one by one, each in one transaction | App A still works: sign in, open a homework. Go on to step 2 at once: with 0083, a *new* speaking or writing test needs app B |
| 2 | Deploy app B | Sign-in as every role; AI pages say AI is not configured |
| 3 | Browser tests of every role on app B | All pass |
| 4 | Apply 0088, 0089 | — |
| 5 | Browser tests again, and an invitation (0088 changes who sees codes) | All pass. **From here app A must not be put back** |
| 6 | Apply 0090. Then as a Jamy admin, or in SQL: `select * from app.ai_total` | `cap_usd` 30, `period` total, `library_on` false; `select app.ai_total_spent()` is $0.0854 plus anything new |
| 7 | Set the staging variables of app C (below), leaving `AI_STUDENT_PRIVACY` empty. Deploy app C | `/platform/ai` shows the limit and "AI for the Jamy library is off"; marking waits |
| 8a | Regression: all browser suites on app C | All pass |
| 8b | Controlled real AI, only after its own go-ahead, in the order of "First paid calls" below | Each cost appears on `/platform/ai` and equals OpenRouter's figure |

## The way back
**Code first, then the database.** Data written meanwhile stays, except what is named.

| Situation | Do | Lost |
|---|---|---|
| App C misbehaves (step 7, 8) | Put app B back. Leave 0090: app B works on it and its AI stays under the limit | Nothing. AI is off in app B, because the shared keys are gone |
| 0090 itself is at fault | App B first, then `0090_ai_total_and_once.down.sql` | The overall limit, stored repeats, provider references. Every request and its cost stays. **Then nothing limits AI as a whole: leave the AI keys off** |
| App B misbehaves after step 4 | Rollbacks of 0090 (if applied), 0089, 0088, in that order, then app A | Lead links and their entries. 0088's holes are open again: prefer a fix forward |
| App B misbehaves after step 2 | App A. Leave 0083–0087 | Nothing |
| Data is damaged | Restore the verified backup | Everything since the backup |

**Never:** app C without 0090 (drafting and recording are refused and nothing is sent for them, but marking is held back only by each centre's budget), or app A on 0088 and later (students cannot be invited).

## Staging variables
Vercel project `linguabc-os-staging`, Production scope (that project's "production" *is* staging). A change needs a new deployment.

**Steps 2–6 (app B).** Already there and unchanged; check by name with `vercel env ls production`:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_APP_STAGE` | `staging` |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | project `lgpxwpbaygwlaakajofb`, never production's |
| `NEXT_PUBLIC_SITE_URL` | `https://linguabc-os-staging.vercel.app` |
| `ASSESSMENT_DISPATCH_SECRET` | the same as Vault's `assessment_dispatch_secret` |
| `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `FISH_AUDIO_API_KEY` | **absent** |

**Step 7 (app C).** Add. The key limits are a proposal: they must not reset, and together fit the OpenRouter workspace "Jamy Staging", which has $12 for its lifetime.

| Variable | Value on staging | Limit at the provider |
|---|---|---|
| `AI_REQUIRE_FEATURE_KEYS` | `on` | |
| `AI_SPEAKING_EXAM_OPENROUTER_API_KEY` | its own staging key (also used by speaking calibration) | $3 |
| `AI_WRITING_EXAM_OPENROUTER_API_KEY` | its own staging key (also used by writing calibration) | $4 |
| `AI_HOMEWORK_MARKING_OPENROUTER_API_KEY` | its own staging key | $2 |
| `AI_HOMEWORK_GENERATION_OPENROUTER_API_KEY` | its own staging key | $1.50 |
| `AI_EXTRACTION_OPENROUTER_API_KEY` | its own staging key | $1.50 |
| `CENTRE_TTS_FISH_API_KEY` | its own staging key | $4: prepaid, no automatic top-up |
| `AUDIO_SEGMENT_CACHE` | `off` (0029 is not applied) | |
| `AI_LIBRARY_TEXT_OPENROUTER_API_KEY`, `LIBRARY_TTS_FISH_API_KEY` | **absent** during launch testing | |
| `AI_STUDENT_PRIVACY` | **empty** until "Student privacy" below is done | |
| `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `FISH_AUDIO_API_KEY` | still **absent** | |
| `AI_GENERATION_MODEL`, `AI_EXTRACTION_MODEL`, `AI_LIBRARY_MODEL`, `OPENROUTER_MODEL`, `GEMINI_MODEL` | unset: `google/gemini-3.7-flash` | |
| `AUDIO_PROVIDER`, `AUDIO_ENGINES`, `AUDIO_JOBS_CALLBACK_URL`, `QWEN_TTS_URL`, `QWEN_TTS_SECRET`, `QWEN_TTS_VOICES` | unset: Fish Audio only | |
| `ASSESSMENT_HEAD_START` | unset | |

## Production variables
Not now: this is for the production go-ahead. Vercel project of `linguabc-os`, Production scope. **Every key is a different one from staging's.**

| Variable | Value | Must |
|---|---|---|
| `NEXT_PUBLIC_APP_STAGE` | `production` | yes |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | production project | yes |
| `NEXT_PUBLIC_SITE_URL` | the public address | yes |
| `ASSESSMENT_DISPATCH_SECRET` | new, 32+ random characters, the same in Vault | yes |
| `AI_REQUIRE_FEATURE_KEYS` | `on` | yes |
| `AI_SPEAKING_EXAM_OPENROUTER_API_KEY`, `AI_WRITING_EXAM_OPENROUTER_API_KEY`, `AI_HOMEWORK_MARKING_OPENROUTER_API_KEY`, `AI_HOMEWORK_GENERATION_OPENROUTER_API_KEY`, `AI_EXTRACTION_OPENROUTER_API_KEY` | five production keys, each with a monthly limit | yes |
| `CENTRE_TTS_FISH_API_KEY` | production key, prepaid, no automatic top-up | yes |
| `AI_STUDENT_PRIVACY` | `confirmed`, only after the check below for the **production** keys | yes, else marking waits |
| `AUDIO_SEGMENT_CACHE` | `off` | yes |
| `FISH_AUDIO_MODEL` | unset or `s2.1-pro` | yes |
| `AI_LIBRARY_TEXT_OPENROUTER_API_KEY`, `LIBRARY_TTS_FISH_API_KEY` | absent until library work is allowed again | — |
| `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `FISH_AUDIO_API_KEY` | **removed** when app C is live | yes |
| `FISH_AUDIO_VOICES`, `FISH_AUDIO_PODCAST_MODEL`, `FISH_AUDIO_TEMPERATURE` | as today | — |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_DISPATCH_SECRET` | if the parents' bot launches | — |
| `SUPPORT_BOT_TOKEN`, `SUPPORT_CHAT_ID`, `SUPPORT_WEBHOOK_SECRET`, `SUPPORT_TELEGRAM`, `ALERT_CHAT_ID` | support bot and alerts | — |

Then on `/platform/ai`: **set the overall limit for production** (it starts at $30 in all; choose an amount and "each month"), leave the library off, and give every live centre its plan.

Set by Vercel or for local tests only, never by hand on a deployment: `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `NEXT_PUBLIC_VERCEL_ENV`, `NODE_ENV`, `OPENROUTER_BASE_URL`, `GEMINI_BASE_URL`, `FISH_AUDIO_BASE_URL`, `TELEGRAM_API_BASE`. Old names still read: `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

## Student privacy
**State: NOT CONFIRMED, and step 3 below has failed (26 December 2026).** The marking model has no strict zero-retention provider, and it retires on 28 January 2027. Options and the proposed new engine: `docs/AI-PRIVACY-OPTIONS.md`. Until then marking waits, and so do drafting and extraction if zero retention is on for the whole workspace. Marking waits while `AI_STUDENT_PRIVACY` is not `confirmed`. Do this for the staging keys, and again for production's.

1. OpenRouter, Settings, Privacy: switch **off** every permission for providers that train on or publish prompts, and **off** input and output logging.
2. Make a guardrail "student work" and attach it to the four private keys (speaking exam, writing exam, homework marking, extraction). In it: zero data retention required for Google models; `allow_safety_retention_google` **false**, set by hand (the documentation gives different defaults for creating and for changing a guardrail); allowed models: only `google/gemini-3.7-flash`.
3. `node scripts/zdr-check.mjs <model>` (free, no key): the model must have a strict provider. A listing with Safety Retention does not count. **Result for `google/gemini-3.7-flash`: none.**
4. **If it lists none, stop.** Marking will wait with "No AI service meets the privacy and price rules". The choices are then the founder's: accept Google's safety retention (flagged prompts kept up to 90 days) and say so in the privacy policy; or our own Google Cloud agreement through OpenRouter. Another model means a new calibration.
5. With a go-ahead for paid calls: one invented essay and one recording of an adult colleague, never a student's. In OpenRouter's Activity, open both and write down the provider that served them. It must be on the list of step 3.
6. Save screenshots of steps 1, 2 and 5 with the date and the name of who checked. Only then set `AI_STUDENT_PRIVACY=confirmed` and deploy.

Repeat after any change of the model, the guardrail or the account.

## First paid calls (step 8b)
Order, each checked on `/platform/ai` before the next: one draft (about $0.003), one uploaded page, one short recording, one essay, one spoken answer (about $0.004). After them, "Check now" beside OpenRouter's bill: the two figures must agree. In all well under $0.10. Then calibration, with `--max-usd`.

## The $30
- Every paid call asks `app.ai_total` first, in the transaction that registers it: drafts, uploads, recordings, marking, second attempts.
- **Calibration too.** `scripts/assessment-calibration.mjs` registers each call in the staging database (`claim_calibration_ai`) and sends nothing if it is refused, if there is no database, if 0090 is missing, or if the settings point at production.
- What the database cannot see is somebody using a key outside this code. The limits on the keys are for that: they do not reset, and together they are below what is left of the $30.
- A call that timed out may have been charged, and pressing the button again is then a second call. The first stays counted at its reservation, so the limit holds.
