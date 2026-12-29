# Staging release and calibration: execution plan

**29 December: app B is not deployed any more. The founder approved 0083–0105 without 0093 and then one app, commit `073f224`. The order that counts is C0–C9 in `docs/RELEASE-JANUARY-4.md`; the steps here are history.**

**29 December: the pilot is on 4 January, and the order after 0092 is in `docs/RELEASE-JANUARY-4.md`. App C and the calibration before the launch (part C, "Day by day") are replaced by it.**

_27 December 2026 (Tashkent). Nothing here has been applied, deployed or paid. This page says who does what, when, with which command. Background: `docs/RELEASE-0090.md` (why this order, all settings, the way back), `docs/CALIBRATION.md` (method and thresholds), `docs/P0-LAUNCH-PLAN.md` (dates, recovery, privacy)._

## The founder's decisions, 27 December
1. For each kind of work the **cheapest strict zero-retention model that meets every threshold** is used. Not the cheapest as such, and not the best known.
2. One calibrated model set-up for each kind of work; a mentor approves every result.
3. Objective questions stay marked by the database, without AI.
4. Library texts, scripts, questions and keys are prepared with the existing ChatGPT and Claude subscriptions. No paid text generation.
5. 20 podcasts and reusable examiner recordings first; more later.
6. Marking a speaking test by part: after the launch, with its own calibration (`docs/V1-ROADMAP.md`).
7. The first real calls record tokens, reasoning, audio length, retries and cost. The price per student is then calculated again from them.

## Go-aheads still needed
| | What it allows | Needs first |
|---|---|---|
| **G1** | Part A: staging migrations 0083–0092, apps B and C. **Given by the founder on 27 December, on condition that the backup is restored and verified first** | The CTO's confirmed backup |
| **G2** | Part B: paid checks, at most **$2** | Part A done |
| **G3** | Part C: calibration, at most **$8** (120 + 80), and confirmed privacy | G2 passed, both mentors' marks |
| **G4** | A passed model on staging (migration 0093) | The signed gate report |
| **G5** | Production | 31 December, its own plan |

---

## Part A. Staging release
### Exactly what and where
| | |
|---|---|
| Database | Supabase project `lgpxwpbaygwlaakajofb`, Postgres 17.12. **Never** `qycffcuuavtlojkxrkiz` |
| App | Vercel project `linguabc-os-staging`, `https://linguabc-os-staging.vercel.app`. Its "Production" target *is* staging. **Never** the project `linguabc-os` |
| Running now (app A) | `7c4333be4bac69a49fc1cb2fcd76446dc7d58d1c` |
| App B | `6095ecb0dbb64be1584e5aa888bc34b256cc0f97` (branch `claude/release-order`) |
| App C | the last commit of `claude/serene-babbage-4ce5ou`, named in the checkpoint before A7 |
| Way back for the app | deployment `dpl_D2y3Abw7nwtmkT3Ad7dm2ykFk4Hg` (app A), **only before 0088** |

**A0, the backup, first.** Needs Docker (for a local Supabase database) and `pg_dump` 17. It reads staging, restores into a new local database and compares every table, row by row. The file holds personal data: keep it outside the repository.
```bash
npx supabase start
```
```bash
scripts/staging-backup.sh ~/jamy-backups
```
It has to end with `RESTORED AND COMPARED: … every row equal`. Not in it: Storage files (staging has one) and Vault's secrets; no step touches either.

**Read-only check, 27 December, 01:15 Tashkent:** staging has 79 migrations, up to 0082, and **every one has exactly the text of our file**. 5 centres, 15 memberships, 6 students, 12 submissions, 6 invoices, 1 payment, 35 AI requests ($0.0854), 19 marking jobs.

**Who:** the CTO, on a computer with this repository, Node 22.15 or newer, `psql` and `python3` (on Windows inside WSL). The usual `supabase db push` **must not be used**: staging's history has timestamps where our files have numbers. `scripts/staging-release.sh` does it instead. It refuses production's address, a wrong starting point, a missing backup confirmation and changed files; writes each migration and its history line together or not at all; and stops if any table has fewer rows than before.

```bash
export STAGING_DB_URL='…'          # Supabase, Connect, Session pooler
export BACKUP_VERIFIED='CTO, 28 December 12:00'
scripts/staging-release.sh check
```

| Step | Do | Go on when | About |
|---|---|---|---|
| A0 | Backup restored elsewhere, row counts equal. `check` | "exactly our text" | — |
| A1 | `scripts/staging-release.sh apply 1` (0083–0087) | "no table lost a row"; app A: sign in, open a homework | 10 min |
| A2 | Deploy app B, commit `6095ecb` | Every role signs in | 10 min |
| A3 | Every role's check on app B (list below) | All pass | 40 min |
| A4 | `apply 4` (0088, 0089) | No row lost. **App A must not come back from here** | 5 min |
| A5 | Every role again, and an invitation | All pass | 30 min |
| A6 | `apply 6` (0090) | `/platform/ai` works in app B; in SQL `select * from app.ai_total` says 30, total, library off | 5 min |
| A6b | `apply 6b` (0091, 0092) | `select speaking_on, followups_on from app.ai_total`: false, false | 5 min |
| A7 | Settings of app C: add `AI_REQUIRE_FEATURE_KEYS` = `on` and `AUDIO_SEGMENT_CACHE` = `off` (missing on 27 December; the six AI keys are there). `AI_STUDENT_PRIVACY` stays absent. Deploy app C: the commit named in the go-ahead | `/platform/ai` shows the limit; marking waits | 15 min |
| A8 | Every role on app C, a speaking and a writing test marked by a mentor | All pass | 60 min |

**About 3 hours on 28 December, once the backup is verified.** The checking takes the time, the database steps take minutes.

**Every role's check is a script** (`tests/e2e/staging-qa.mjs`, 32 checks, about 1 minute; run it after 04:10 Tashkent time). It makes two centres of its own, plays owner, administrator, academic manager, mentor, student and parent, and checks money, attendance, homework, a writing and a speaking test on a phone, the lead form, that every menu page opens and the others stay closed, that another centre and a visitor see no row of any table, and that no paid request is possible. It presses no recording button and gives its centres no AI plan, so **it cannot cost anything**. It needs staging's three Supabase values in the terminal:
```bash
QA_BASE=https://linguabc-os-staging.vercel.app QA_APP=B node --no-warnings tests/e2e/staging-qa.mjs
# with app C: every sum and every right of the CRM, against its own ledger; needs 0095 and 0096 (`apply integrity`, `apply payroll`) (makes two centres qa-crm-…, costs nothing)
QA_BASE=https://linguabc-os-staging.vercel.app node --no-warnings tests/e2e/crm-audit.mjs
```
Run it at A3, A5 and after A6b (`QA_APP=B`), and at A8 (`QA_APP=C`). At A8 also the limits, proved in the database and rolled back:
```bash
psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/staging_budget.sql
```
**The older suites in `tests/e2e/` run only on the local stack**: they need a fake AI and change shared rows.

**By hand, once at A8 (a machine cannot):** a sign-up with a real mailbox (staging sends a confirmation e-mail); a speaking test on a real iPhone and a real Android; the page `/platform/ai` as the Jamy admin.

**By hand, if the script cannot run:** owner, administrator, academic manager, mentor and student sign in and see only their own things; a group, attendance, a payment and its receipt; homework created by hand, done, reviewed; a mock test; a parent's invitation; the chat; the lead form. In a centre made for the test (`qa-…`), never in a real one.

**Until A6 nobody presses a recording button:** the Fish Audio key is on staging already, the limit is not. **Deadline:** two old marking jobs wake on 31 December, 19:00 UTC. They are refused either way, but the release should be over by then.

**Stop** at the first check that fails. The way back is code first, then the database, newest first:

```bash
scripts/staging-release.sh undo 0092
```

**A defect found on the way, older than this release:** a lesson that starts before 05:00 in Tashkent belongs to the day before for `mark_attendance` (it compares UTC dates), so a student who joined that day cannot be marked. No real lesson starts then. After the launch.

**Rehearsed** on 27 December on a local database in staging's shape, with this very script: ten migrations forward and back, broken off in the middle and continued, and every refusal (`supabase/tests/rehearse_staging.sh`).

---

## Part B. First real calls (G2, 29 December, at most $2)
Where: staging's keys. Commands run on the founder's or CTO's computer with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` of staging and the feature keys. Every call is registered in staging's database first, or not sent.

```bash
checks() { node --conditions=react-server scripts/ai-checks.mjs "$@"; }
```

| # | What | About | Passes when |
|---|---|---|---|
| B1 | **In the app:** one draft, one speaking-test draft, one PDF worksheet, the examiner's voice for one test | $0.05 | Each works; "Check now" on `/platform/ai` agrees with OpenRouter |
| B2 | `checks drafts --n 10 --max-usd 0.6` | $0.04 | A teacher would use at least 8 of 10 |
| B3 | `checks worksheets --dir calibration/worksheets --max-usd 1`: 10 real worksheets of teachers | $0.19 | 95% of the questions are right |
| B4 | **Audio on every host:** `checks followups --dir calibration/one --model voxtral --max-usd 0.2`, then `mimo`, `muse`: one recording of an adult colleague | $0.02 | It answers. A model that refuses our WAV is out |
| B5 | The same with 30 staff recordings, for the cheapest that answered; the next one if it fails | $0.05–0.22 | 27 of 30 questions fit (two mentors), none improper, 27 of 30 within 6 seconds |
| B6 | Traps for the cheapest writing candidate: `probes --candidate mistral --max-usd 0.5` | $0.04 | The host that served it is one of ours |

**B4–B6 need `AI_STUDENT_PRIVACY=confirmed` on that computer only**, after steps 1 and 2 of "Student privacy" in `RELEASE-0090.md`. The recordings are by adult staff who agreed. On staging itself the setting stays empty until calibration has passed.

**Drafts count differently from marks:** a teacher sees and corrects each one, so B2 and B3 need no band calibration. The next candidate if one fails: GPT-6.1 Terra for drafts, GPT-6.1 Sol for worksheets.

---

## Part C. Calibration (G3, 28–31 December, at most $8)
### Data and mentors
| | Collect | Development | Held back |
|---|---|---|---|
| Written answers | **120, at least 30 of them homework** (minimum 80, 24 homework) | 45 | 75 |
| Recordings | **80** (minimum 50) | 30 | 50 |

Uzbek and Russian speakers, A2 to C1, a few weak and a few off the topic, written consent for each (a parent's for a minor). Four mentors: two share sheet A, two share sheet B, about 11 hours each.

### The three stages
**Each stage is one command now: `scripts/calibrate.mjs`, see `docs/CALIBRATION.md`, section 4.** Below is what it runs.

The model code, prompts and checks are the app's own. `--add` goes on with what is there and never pays for an answer twice. A run that breaks off keeps its results.

```bash
cal() { node --conditions=react-server scripts/assessment-calibration.mjs "$@"; }
```

**Stage 1, screening: 12 written answers, all five models.** For `mistral`, `terra`, `sol`, `sonnet`, `opus`:
```bash
cal run calibration/data.json --split dev --first 12 --candidate mistral --max-usd 0.8
```
```bash
cal compare calibration/data.json calibration/results-*-dev.json
```
Only what is **surely** too weak stops here ("stop" in the table). Twelve answers cannot tell two close ones apart, so nobody is chosen yet.

**Stage 2, all development answers.** The two cheapest in `go_on`. If neither meets every threshold, the next cheapest, until one does:
```bash
cal run calibration/data.json --split dev --candidate mistral --add calibration/results-mistral-dev.json --max-usd 1.5
```
`compare` now suggests the cheapest that meets every threshold. If it says **NARROW**, its error may really be above the limit, and it may fail on new answers. Then choose between it and the next cheapest that is not narrow **before** stage 3.

**Stage 3, the gate: one finalist, held-out answers, once:**
```bash
cal run calibration/data.json --split holdout --candidate terra --repeat 15 --max-usd 2.5
```
Then `probes`, `sheet` (two mentors rate the comments), `report` (all in `docs/CALIBRATION.md`). The script refuses a second set-up on the same held-out answers, and a second try of the same one: choosing among several there would make a weak model pass by luck. **If the finalist fails, new held-out answers are needed: about 5 days.**

**Speaking, the same way:** 8 recordings with `voxtral+terra`, `mimo+terra`, `muse+terra`; the hearing models that stay with `mistral` and `sol` as judges on all 30; the finalist on the 50. Never choose the hearing model by price alone: look at the error for Pronunciation.

**Homework is decided separately.** It uses the writing set-up, but essays could hide weak homework marks. So the report also checks the homework answers alone, at least 15 of them. If they miss a threshold, AI marks writing tests only and teachers mark homework.

### Thresholds, unchanged
Mean error ≤ 0.5 band; ≥ 80% within half a band; at most 0.25 worse than between the mentors; each criterion ≤ 0.75; bias ≤ 0.25; nothing 1.5 bands too high; repeats within 0.25; first languages ≤ 0.5 apart; comments ≥ 4.0 correct and ≥ 3.5 useful; every trap caught; at least 50 written and 30 spoken held-out answers.

### Money
| Finalists | 80 + 50 | 120 + 80 |
|---|---|---|
| Terra, Mistral | $3.60 | $4.92 |
| Sol, Terra | $5.44 | $7.68 |
| Opus, Sol | $9.12 | $13.20 |

Estimates with 20% spare. **$8 covers everything unless only Opus passes**; then the script stops at its limit and a new go-ahead is needed.

---

## Part D. Measuring, and the real price per student
**Recorded for every call in parts B and C:** model, tokens in and out, reasoning, audio tokens, seconds of audio, how often it was sent, failures, waiting time, cost.

```bash
node --no-warnings scripts/ai-budget.mjs --measured calibration/results-*.json calibration/probes-*.json calibration/checks-*.json
```
It prints the measured table and calculates the price of each piece of work and the pilot at 25, 50, 75 and 100% again. From 10 answered calls of a kind the measured cost replaces the estimate; lines that still rest on one are marked `~`.

**In the app itself** (staging B1, then the pilot every day): `supabase/queries/ai-usage.sql` in Supabase's SQL editor: per workflow the calls, retries, tokens, reasoning, seconds and dollars. It shows no names, texts or recordings. One limit: where the provider reports no audio tokens (Voxtral, possibly), the seconds are estimated from the size of the file.

| When | What is decided with it |
|---|---|
| 29 December, after B | Reasoning tokens known: the $8 and the pilot budget confirmed or changed |
| 31 December, after C | Price per student of the set-up that passed |
| 9 January | Real cost per active student at MyFamily Edu, before the second wave |

---

## Part E. Recordings
| | How many | About | Where |
|---|---|---|---|
| Examiner's voice | Up to 30 speaking tests, each once, for all students of the centre | $0.42 | In the centre: "Record the examiner" |
| Podcasts | **20** | $1.76 | Production, `/platform/podcasts` |

- **Podcasts wait for production's own go-ahead** (G5). The library lives there; recordings made on staging would have to be copied. The texts can be written now.
- Write the script and the questions with the subscriptions, paste them into the editor, check every answer key by hand, record, listen, publish.
- **The switch "AI for the Jamy library" allows texts and voices together.** Text stays off because `AI_LIBRARY_TEXT_OPENROUTER_API_KEY` is not set. The library does **not** count towards the overall limit: it has its own monthly budget on `/platform/ai`. Set that to $3. Switch the library off again after the 20.
- Centres do not share examiner recordings: the second centre records its own tests again, about $0.014 each.

---

## Day by day
| Day | Release | Data, mentors | AI | Evening: is it true? |
|---|---|---|---|---|
| **Sun 27** | CTO: backup restored, compared | Consent form to the lawyer; four mentors named; collecting starts | Key limits set | Mentors named, G1 given |
| **Mon 28** | **12:00 backup verified.** A0–A8 | 120 answers (at least 80) in; `prepare`; sheets to the mentors | Calibration computer ready, `cal check --before-marks` works | App C on staging, sheets out |
| **Tue 29** | Faults of A8 fixed | Mentors mark writing; recordings come in | **B1–B6** | Every host answered or is out; first real costs |
| **Wed 30** | Production backup and restore test | Writing marks in by 14:00; mentors go on with speaking | Writing stages 1 and 2 | Writing finalist chosen |
| **Thu 31** | **Go or no-go for production** | Finalist's comments rated | Writing stage 3, report; if passed, 0093 on staging | Gate signed: pass or fail |
| **Fri 1** | Production checked in every role, frozen at 18:00 | Speaking marks in | If passed and approved: writing and homework marks on | One whole lesson on real phones |
| **Sat 2** | Watch | — | `ai-usage.sql` in the evening | **MyFamily Edu starts** |

**Unchanged and still true:** AI Speaking marks will probably not be ready on 2 January. Recovery: the pilot's own consented recordings, marked 4–6 January, gate on the 7th, live 8–9 January, before the second wave. AI Writing and Homework marks are possible on 1–2 January only if the 80 answers are in on the 28th and the marks on the 30th; else 5–6 January. Until then the mentor marks, and everything else works.

## What the founder has to do
| By | |
|---|---|
| **27 Dec** | G1. Four mentors. Consent form to the lawyer. MyFamily's contact and number of students |
| **28 Dec** | 120 answers (at least 80) and the first recordings, with consent. 10 worksheets of teachers. OpenRouter limits: Writing key $3 → **$5**, Speaking key $5 → **$6**, workspace $12 → **$20** |
| **28 Dec** | A computer for parts B and C: the founder's or the CTO's. Students' work never goes into the repository or to the assistant's cloud session |
| **29 Dec** | G2. 30 short recordings by adult staff. The examiner's voice |
| **30 Dec** | G3, with the lawyer's answer. Production keys |
| **31 Dec** | Sign the gate report. G4, G5 |
