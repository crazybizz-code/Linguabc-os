# Release of 0083–0092 and the AI protection app

**29 December: app B is not deployed any more. The founder approved 0083–0105 without 0093 and then one app, commit `073f224`. The order that counts is C0–C9 in `docs/RELEASE-JANUARY-4.md`; the steps here are history.**

_26 December 2026. **Nothing here has been applied or deployed.** Every step needs the founder's explicit go-ahead, and step 1 also needs the CTO's confirmation that the staging backup was restored and checked._

| | |
|---|---|
| App A | `7c4333b`: on staging today (0001–0082 without 0029, 0030, 0033) |
| App B | `6095ecb`, `claude/release-order`: the base release |
| App C | this branch, `claude/serene-babbage-4ce5ou`: the AI protection app. **Needs 0092** |

**How to do it, step by step: `docs/STAGING-RELEASE-PLAN.md`** and `scripts/staging-release.sh`.

_The pilot is now on 4 January 2027: `docs/RELEASE-JANUARY-4.md`._

## The fallback scope for 2 January 2027
_**Not the goal.** The founder decided on 27 December that every AI feature stays P0: `docs/P0-LAUNCH-PLAN.md` has the plan and the dates. This table is what still works for each item whose check has not passed by then._

One pilot centre, then the second after its presentation.

| In | Out, switched off, and ready for later |
|---|---|
| The base release (0083–0089): roles, groups, attendance, payments, homework, mock tests, materials, chat, lead form | AI marks for writing and homework: until a candidate passes calibration |
| Speaking and writing tests; **every written and spoken answer is marked by the mentor**, by the criteria | AI marks for speaking: the same |
| The author's follow-up questions; the recorded examiner's voice, or the device's voice if none was recorded | AI follow-up questions |
| AI drafts of homework and tests, and worksheet upload, **if** the first paid calls go well. Otherwise teachers write by hand, as now | Jamy Library generation |
| The $30 limit, no request paid twice | Automatic release of AI results |

**Settings for it:** the centre's AI plan has drafting, uploads and recordings, **not marking**: then no work waits for an AI that is not coming. `AI_STUDENT_PRIVACY` may stay empty for all of this, because no student's work is sent anywhere. Uploads are the teacher's worksheets: tell teachers not to upload students' work.

**Has to happen by 30 December:** the backup verified, steps 1 to 8a on staging, the first paid drafting calls, the examiner's voice chosen. If drafting is not proven by then, launch with the AI keys absent: everything else works.

## Rehearsal results
Run on 26 December 2026 on a local Supabase stack (Postgres 17, its real sign-in, storage, `pg_cron` and `pg_net`) that started in staging's shape and kept its data from step to step; built apps, a real browser, a fake AI and a fake voice. One uninterrupted run of `tests/e2e/rehearse-release.sh`, about 40 minutes: 32 signed-in walks, 883 checks, none failed.

| Database | App | Result | Rows lost |
|---|---|---|---|
| 0082, staging today | A | 71 of 71 | |
| 0083–0087 applied under it | A | 45 of 45 | none |
| 0087 | B | 91 of 91 | |
| 0088, 0089 applied | B | 91 of 91 | none |
| 0090 applied | B | 91 of 91 | none |
| **0091, 0092 applied** | B | 71 of 71 | none |
| 0092 | **C** | 130 of 130 | none |
| Back: app only | B | 66 of 66 | none |
| Back: 0092, 0091, 0090 rolled back | B | 71 of 71 | only the tables of 0090 and 0092 |
| Wrong order: 0089 | C | draft refused, nothing sent | |
| Back: 0089 and 0088 rolled back | A | 71 of 71 | only the lead form's own tables |
| Forward again: 0088–0092 | C | 84 of 84 | none |

After it, app C once more **with the launch settings** (`AI_STUDENT_PRIVACY` empty): a speaking test and a writing test taken, marked by the mentor, seen by the student. 9 of 9, no AI call.

**What it found.** 0090 as written before could not be applied on Supabase: it needed a superuser, and `postgres` there (checked on staging) is not one. The SQL tests run as a superuser and had not seen it. Fixed and tested.

**The limit under concurrency.** Through the real API: 40 requests of three kinds (staff drafts, protected drafts, calibration) at once for the last $0.52: exactly the 10 that fit passed. In SQL: 12 connections racing for $0.22, 4 fit; 10 identical requests, 1 ran.

**Never paid twice**, in the browser: after a reload; when the page is closed while the draft is made; when the answer is lost on the way; in two tabs at once. Each time one call.

**Not covered:** real AI and its real bills, Vercel itself, email, an iPhone or Safari, staging's own data. That is why steps 3, 5 and 8 exist.

## The steps on staging
Stop at the first check that fails, and use the way back below.

| # | Do | Check before going on |
|---|---|---|
| 0 | The backup is restored elsewhere and verified (CTO). Write down the row counts of `centers`, `memberships`, `students`, `submissions`, `invoices`, `payments`, `ai_requests`, `assessment_jobs` | Counts equal in the restored copy |
| 0b | **Stop paid AI for steps 1–7.** The founder has disabled the old OpenRouter key, removed `OPENROUTER_API_KEY` and added the five new keys. Checked by name on 27 December: `GEMINI_API_KEY`, `FISH_AUDIO_API_KEY` and `OPENROUTER_MODEL` are absent. `CENTRE_TTS_FISH_API_KEY` is there: until 0090 nobody presses a recording button | Why: app B has no privacy gate and no overall limit. Two marking jobs are waiting on staging now (`limit_month`, `budget`) and wake **by themselves on 31 December, 19:00 UTC (1 January in Tashkent)**, also if the release has not begun by then. An old Vercel deployment keeps the settings it was built with, so a rollback would bring the old key back unless it is disabled at OpenRouter |
| 1 | Apply 0083, 0084, 0085, 0086, 0087, one by one, each in one transaction | App A still works: sign in, open a homework. Go on to step 2 at once: with 0083, a *new* speaking or writing test needs app B |
| 2 | Deploy app B | Sign-in as every role; AI pages say AI is not configured |
| 3 | Browser tests of every role on app B | All pass |
| 4 | Apply 0088, 0089 | — |
| 5 | Browser tests again, and an invitation (0088 changes who sees codes) | All pass. **From here app A must not be put back** |
| 6 | Apply 0090. Then as a Jamy admin, or in SQL: `select * from app.ai_total` | `cap_usd` 30, `period` total, `library_on` false; `select app.ai_total_spent()` is $0.0854 plus anything new |
| 6b | Apply 0091, then 0092 (why: below) | App B still works. `select speaking_on, followups_on from app.ai_total` is false, false |
| 7 | Set the staging variables of app C (below), leaving `AI_STUDENT_PRIVACY` empty. Deploy app C | `/platform/ai` shows the limit and "AI for the Jamy library is off"; marking waits |
| 8a | Regression: all browser suites on app C | All pass |
| 8b | Controlled real AI, only after its own go-ahead, in the order of "First paid calls" below | Each cost appears on `/platform/ai` and equals OpenRouter's figure |

## The way back
**Code first, then the database.** Data written meanwhile stays, except what is named.

| Situation | Do | Lost |
|---|---|---|
| App C misbehaves (step 7, 8) | Put app B back. Leave 0090–0092: app B works on them and its AI stays under the limit | Nothing. AI is off in app B, because the shared keys are gone |
| 0091 or 0092 is at fault | App B first, then `0092_…down.sql`, then `0091_…down.sql`. If a student has answered an AI follow-up, 0092's rollback stops and says so: export `submission_followups` first | The examiner's recordings; AI follow-up questions. No answer and no mark |
| 0090 itself is at fault | App B first, 0092 and 0091 back, then `0090_ai_total_and_once.down.sql` | The overall limit, stored repeats, provider references. Every request and its cost stays. **Then nothing limits AI as a whole: leave the AI keys off** |
| App B misbehaves after step 4 | Rollbacks of 0092, 0091, 0090 (those applied), 0089, 0088, in that order, then app A | Lead links and their entries. 0088's holes are open again: prefer a fix forward |
| App B misbehaves after step 2 | App A. Leave 0083–0087 | Nothing |
| Data is damaged | Restore the verified backup | Everything since the backup |

**Never:** app C without 0090 (drafting and recording are refused and nothing is sent for them, but marking is held back only by each centre's budget), or app A on 0088 and later (students cannot be invited).

## Why 0091 and 0092 exist
0083–0090 and their order are unchanged. Both come after 0090 and before app C, and each has a rollback that restores the schema before it exactly (tested).

- **0091:** a switch over AI marking of spoken answers, **off**. An app setting could not do it: jobs are queued by the database, and an older app or a second worker would not know the setting. It also adds the price list of the new models and Azure, so that the $30 limit reserves the right amounts.
- **0092:** follow-up questions with the author's spare, and the examiner's recordings. The question a student was really asked has to be stored with the submission, once and final, or a mark could belong to another question.

## Staging today (read only, 26 December 2026)
The deployment that was redeployed from `claude/tender-ptolemy-jdd2en` at 17:13 UTC is exactly commit `7c4333b` (app A), the same as the one before it, and staging's database ends at 0082: **they fit**. It was built before the shared key was removed, so it still holds the old key; that key is disabled, so every request is refused and costs nothing. It does not know the five new keys. Its two waiting marking jobs wake on 31 December, 19:00 UTC, and will be refused; the work stays with the mentors.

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

**Step 7 (app C).** The five OpenRouter keys are set already, by the founder, in the workspace "Jamy Staging" ($12 for its lifetime; the five together $11). They must not reset. The rest is to add.

| Variable | Value on staging | Limit at the provider |
|---|---|---|
| `AI_REQUIRE_FEATURE_KEYS` | `on` | |
| `AI_SPEAKING_EXAM_OPENROUTER_API_KEY` | its own staging key (also used by speaking calibration and follow-ups) | $5, set |
| `AI_WRITING_EXAM_OPENROUTER_API_KEY` | its own staging key (also used by writing calibration) | $3, set |
| `AI_HOMEWORK_MARKING_OPENROUTER_API_KEY` | its own staging key | $1, set |
| `AI_HOMEWORK_GENERATION_OPENROUTER_API_KEY` | its own staging key | $1, set |
| `AI_EXTRACTION_OPENROUTER_API_KEY` | its own staging key | $1, set |
| `CENTRE_TTS_FISH_API_KEY` | its own staging key | $4: prepaid, no automatic top-up |
| `AUDIO_SEGMENT_CACHE` | `off` (0029 is not applied) | |
| `AI_LIBRARY_TEXT_OPENROUTER_API_KEY`, `LIBRARY_TTS_FISH_API_KEY` | **absent** during launch testing | |
| `AI_STUDENT_PRIVACY` | **empty** until "Student privacy" below is done | |
| `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `FISH_AUDIO_API_KEY` | still **absent** | |
| `AI_GENERATION_MODEL` | `mistralai/mistral-large-4-0` (also the default) | |
| `AI_EXTRACTION_MODEL` | `openai/gpt-6.1-terra` (also the default) | |
| `OPENROUTER_MODEL` | **remove if it is there**: it is the fallback for drafting models, and an old value would be refused by the strict privacy rules | |
| `AI_LIBRARY_MODEL`, `GEMINI_MODEL` | unset | |
| `AI_FOLLOWUP_MODEL` | unset: the author's follow-up questions are asked | |
| `FISH_EXAMINER_VOICE` | the voice chosen for the examiner; unset: the first of the six | |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `AZURE_SPEECH_PRIVACY` | absent: only the calibration script uses them, never the app | Azure has no hard limit: use the free or a prepaid tier, and a budget alert |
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
| `AI_GENERATION_MODEL`, `AI_EXTRACTION_MODEL`, `FISH_EXAMINER_VOICE` | as on staging, once checked there; `OPENROUTER_MODEL` removed, `AI_FOLLOWUP_MODEL` unset | yes |
| `AI_STUDENT_PRIVACY` | `confirmed`, only after the check below for the **production** keys | yes, else marking waits |
| `AUDIO_SEGMENT_CACHE` | `off` | yes |
| `FISH_AUDIO_MODEL` | unset or `s2.1-pro` | yes |
| `AI_LIBRARY_TEXT_OPENROUTER_API_KEY`, `LIBRARY_TTS_FISH_API_KEY` | absent until library work is allowed again | — |
| `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `FISH_AUDIO_API_KEY` | **removed** when app C is live | yes |
| `FISH_AUDIO_VOICES`, `FISH_AUDIO_PODCAST_MODEL`, `FISH_AUDIO_TEMPERATURE` | as today | — |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_DISPATCH_SECRET` | if the parents' bot launches | — |
| `SUPPORT_BOT_TOKEN`, `SUPPORT_CHAT_ID`, `SUPPORT_WEBHOOK_SECRET`, `SUPPORT_TELEGRAM`, `ALERT_CHAT_ID` | support bot and alerts | — |

Then on `/platform/ai`: **set the overall limit for production** (it starts at $30 in all; choose an amount and "each month"), leave the library off, and give every live centre its plan.

Set by Vercel or for local tests only, never by hand on a deployment: `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, `NEXT_PUBLIC_VERCEL_ENV`, `NODE_ENV`, `OPENROUTER_BASE_URL`, `AZURE_SPEECH_BASE_URL`, `GEMINI_BASE_URL`, `FISH_AUDIO_BASE_URL`, `TELEGRAM_API_BASE`. Old names still read: `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

## Student privacy
**State: NOT CONFIRMED.** `AI_STUDENT_PRIVACY` stays empty, and while it is not `confirmed` no student's work is sent anywhere.

| | |
|---|---|
| Done by the founder | A separate workspace, zero data retention for all models, Safety Retention exceptions off, a key for each feature |
| Done in the code | Each model may run only on named hosts. Before every request with personal work the app reads OpenRouter's public list; if none of them is on it as strict, or the list cannot be read, **nothing is sent** |
| Checked, free | Strict hosts exist for GPT-6.1 Sol and Terra, Claude Sonnet 5.6, Mistral Large 4, Voxtral and MiMo (`node scripts/zdr-check.mjs <model>`). For today's marking model, Gemini 3.7 Flash: **none** |

Before it is confirmed, for the staging keys and again for production's:
1. OpenRouter, Settings, Privacy: input and output logging **off**; training and publishing **off**. Save a screenshot with the date.
2. A guardrail on the four private keys (speaking, writing, homework marking, extraction): only the models in use.
3. With a go-ahead for paid calls: one invented essay and one recording of an adult colleague, never a student's. In OpenRouter's Activity read which provider served them: it must be one named in `src/lib/ai/routes.ts`.
4. The privacy policy says: recordings and texts go to AI providers that do not keep them; the one exception everywhere is content flagged as child sexual abuse, which may be kept and reported.
5. For Azure Speech, if it is used for calibration: read Microsoft's own page on data retention, note who read it and when, then `AZURE_SPEECH_PRIVACY=confirmed`.

Repeat after any change of a model, the guardrail or the account.

## First paid calls (step 8b)
Order, each checked on `/platform/ai` before the next:

| # | What | About | Shows |
|---|---|---|---|
| 1 | One homework draft and one speaking-test draft | $0.01 | Mistral Large 4 accepts our pinned host and answer format, and writes well enough |
| 2 | One uploaded worksheet, one PDF | $0.02 | the same for GPT-6.1 Terra |
| 3 | One test's examiner voice | $0.02 | the voice, on an iPhone and an Android phone |
| 4 | After privacy step 3: the calibration script's `probes` for one writing candidate | $0.10 | which provider served it |

After them, "Check now" beside OpenRouter's bill: the two figures must agree. Then calibration (`docs/CALIBRATION.md`).

## The $30
**Everything counts in one place:** OpenRouter, Fish Audio, Azure Speech, calibration, the pilot and mistakes.

| | At most | Held by |
|---|---|---|
| OpenRouter, staging workspace | $12 | the workspace itself |
| Fish Audio | $4 | prepaid, no automatic top-up |
| Azure Speech, calibration only | $4 | the database (`claim_calibration_ai`), before each request |
| Pilot centre, first month | $5 | its AI plan's monthly budget |
| Reserve | $5 | |

- Every paid call asks `app.ai_total` first, in the transaction that registers it: drafts, uploads, recordings, marking, second attempts.
- **Calibration too.** `scripts/assessment-calibration.mjs` registers each call in the staging database (`claim_calibration_ai`) and sends nothing if it is refused, if there is no database, if 0090 is missing, or if the settings point at production.
- What the database cannot see is somebody using a key outside this code. The limits on the keys are for that: they do not reset, and together they are below what is left of the $30.
- A call that timed out may have been charged, and pressing the button again is then a second call. The first stays counted at its reservation, so the limit holds.
