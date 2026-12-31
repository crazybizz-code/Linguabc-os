# Release for the MyFamily Edu pilot: Monday, 4 January 2027

_29 December 2026. Nothing here has been applied to staging or production, deployed or paid. This page is the current order, settings and go/no-go list. Older pages (`STAGING-RELEASE-PLAN.md`, `RELEASE-GATES.md`, `P0-LAUNCH-PLAN.md`) keep the background; where they differ, this page is right._

> **After C9:** the Library (0106–0110) and the mentor's approval (0111) follow `RELEASE-INTEGRATED.md`, with a new backup and their own go-ahead. C0–C9 are run from `claude/lucid-dirac-r9vn8j`, not from this branch.

## What is in the release
One branch, `claude/lucid-dirac-r9vn8j`. `main` is an ancestor of it, so nothing on `main` is lost.

| Work | Migrations |
|---|---|
| Speaking and writing tests, materials, live classes, chat, onboarding | 0083–0087 |
| Hardening, lead form, AI limits, speaking examiner | 0088–0092 |
| Library import | 0094 |
| CRM integrity, late payroll | 0095, 0096 |
| Password recovery through Telegram | 0097 |
| The three login portals | none |
| Homework, five batches | 0098–0102 |
| Visual Writing Task 1, supervised AI beta (off) | 0103 |
| Practice bands: right answers first, never called official | 0104 |
| Unused uploads: found and listed, deleting off | 0105 |

**0093 is left out on purpose** (reserved for a calibrated AI release). 0029, 0030 and 0033 are not on staging or production and are not part of this release; everything above works without them. Without 0033 a Telegram message that failed is sent again only when the next one is sent, see below.

Branches looked at and **not** taken: older drafts of 0046–0052 (`main` has the corrected ones), copies already squash-merged, replaced staging scripts, the voice pilot (PR 34).

## Rehearsed locally on 29 December
| | Result |
|---|---|
| Staging's shape (79 migrations, 0082) with 55 students, 38 answers, 23 payments, using `scripts/staging-release.sh` itself: forward to 0105, back to 0082, forward again | **PASS.** The schema is exactly the earlier one after each step back, no row of before is missing (`tests/e2e/rehearse-database.sh`) |
| Production's shape (0077) with 217,786 rows: 27 migrations, backup, restore into an empty database, 27 rollbacks | **PASS** (`supabase/tests/rehearse_production.sh`). Each migration took under half a second |
| Refusals of the release script (production's address, no backup, wrong order, changed files) | **PASS** (`supabase/tests/rehearse_staging.sh`) |

- One difference on purpose: after 0097 is undone, the older password links stay switched off until 0095 is undone too (they showed the administrator a student's link).
- The rehearsal found one real fault: 0105 did not apply on staging or production, which have no `audio_jobs` and `audio_segments` tables. Fixed.
- The rollbacks of 0099–0103 **stop** while homework, files or AI records exist that the older version could not keep. After real use the way forward is a fix, not a rollback.

## Staging: the checkpoints
**Approved by the founder on 29 December, on conditions:** migrations 0083–0105 without 0093, and the app at commit `073f224`. Nothing starts before all gates are closed and the founder says "go" once more.

App B, the step in between of the older plan, is dropped: it was not part of this approval. All migrations run first, then the approved app. Staging is therefore **closed for about an hour**; nobody works in it.

### Gates before the first migration
| | Gate | Closed when | State, 29 December, evening |
|---|---|---|---|
| G1 | Credentials rotated | The app works with the new key; the old key **and** the old database password are refused | **Old secret key: closed** on 29 December, 22:31 Tashkent, without anyone typing it. The deployment of 26 December still carries it (the key was changed on 28 December, 13:39): same commit, same address, its `/api/health` answers 503 twice, while the deployments built after the change answer 200. **Old database password: the CTO's second command below, at C0** |
| G2 | Vercel and Vault hold the same dispatch secret | The database's own call is answered 200 by the current deployment | **Closed** |
| G3 | Fresh complete backup | `== VERIFIED` on the CTO's Mac **and** on the founder's Windows computer, for the same archive (same SHA-256), made with the new password | **Closed** on 29 December, reported by the founder: 112 tables, 1 file, 13 scheduled jobs, 3 Vault values; SHA-256 `34beebc9…2a5430`. Good for a start before the jobs of 03:20 Tashkent; after that, a new one |
| G4 | Exact target and history | Project `lgpxwpbaygwlaakajofb`, 79 migrations, the last 0082, all with our text | **Closed**, looked at again right before the start |
| G5 | The new address | N1–N3 below are done | **Closed** on 29 December: the variable, Supabase's Site URL and Redirect URLs (a foreign address is not followed) and the old address without a redirect, all looked at from outside |
| G6 | No AI call by itself | The parked job of the test centre `qa-p2` is cancelled | **Closed** on 29 December, 20:18 Tashkent, approved by the founder: job `03e67598-5797-409a-99ca-4ae889d3296d`, never started, no AI request. No job is waiting on staging |
| G7 | The founder's final "go" | Written, after G1–G6 | **Open** |

**The backup's time.** Jobs change rows at 03:20, 05:00, 06:00 and 09:00 Tashkent. Make the backup after 09:05 and start the same day; everything has to be over before 03:20. After the backup nobody signs in or works on staging.

**The Telegram variables** are in Vercel since 29 December. They work from the release's own deployment (C6) on.

**G1, the proof.** On the CTO's Mac, the **old** values typed in, never written into a command. The first has to answer `401`, the second `password authentication failed`:
```bash
read -rs OLD_KEY; curl -s -o /dev/null -w '%{http_code}\n' -H "apikey: $OLD_KEY" 'https://lgpxwpbaygwlaakajofb.supabase.co/rest/v1/centers?select=id&limit=1'; unset OLD_KEY
```
```bash
read -rs OLD_DB_URL; psql "$OLD_DB_URL" -c 'select 1'; unset OLD_DB_URL
```
Then the same two with the **new** values: `200` and `1`. Without that, a typing mistake looks like a refusal.

**G5, the new address `https://staging.jamy.space`.** Invitations, password links and emails carry the address they were built with. By hand, before the backup:

| | Where | What |
|---|---|---|
| N1 | Vercel, `linguabc-os-staging`, Environment Variables | `NEXT_PUBLIC_SITE_URL` = `https://staging.jamy.space`, no slash at the end. It was last changed on 21 December. It works from the next build on, so C6 brings it |
| N2 | Supabase **staging**, Authentication, URL Configuration | Site URL = `https://staging.jamy.space`. Redirect URLs: add `https://staging.jamy.space/**`, keep the old one until after the pilot |
| N3 | Vercel, Domains | `linguabc-os-staging.vercel.app` stays, **without a redirect** to the new address: the database calls the marking queue there and does not follow redirects |

Everybody signs in again on the new address, and the phone asks for the microphone again. The Library release changes nothing about this.

### The run
CTO's Mac: `psql` 17, `python3`, Node 22, this branch. The release script was rehearsed with the Mac's bash 3.2 too. The first command must print nothing: app and migrations are those of `073f224`.
```bash
git diff --stat 073f224 HEAD -- src supabase/migrations supabase/rollback package.json
```
```bash
read -rs STAGING_DB_URL; export STAGING_DB_URL; export BACKUP_VERIFIED='CTO and founder, 29 December, both VERIFIED'
```
```bash
scripts/staging-release.sh check
```
It has to say `staging stands at 0082` and `exactly our text`. Each `apply` asks for the word STAGING.

| | CTO runs | Then Claude reads staging (no changes) and says "go on" or "stop" |
|---|---|---|
| **C0** | `check` | Still 0082; no row changed since the backup, except sign-ins; no job running; the queue is asleep |
| **C1** | `scripts/staging-release.sh apply 1` | 0087; no table lost a row; jobs succeed |
| **C2** | `apply 4`, `apply 6`, `apply 6b` | 0092; AI limit $30 in all; library, speaking and follow-ups off |
| **C3** | `apply library`, `apply integrity`, `apply payroll`, `apply recovery` | 0097; the same rows |
| **C4** | `apply homework`, `apply workflow`, `apply materials`, `apply ielts`, `apply levels` | 0102; the same rows |
| **C5** | `apply beta`, `apply bands`, `apply storage` | 0105, 101 migrations, 0093 absent; beta releases off; no centre with automatic release; deleting uploads off |
| **C6** | — | Claude deploys commit `073f224` to `linguabc-os-staging`. Ready; the site answers; no errors |
| **C7** | `domain-qa.mjs`; `staging-qa.mjs` with `QA_APP=C`; `crm-audit.mjs`; `staging_budget.sql` | 10 of 10; ALL PASSED, invitations lead to `staging.jamy.space`; 27 of 27; "BUDGET PROTECTION PASSED"; no AI request was added |
| **C8** | Telegram, below, with a real phone. Then a real email: *Forgot password* with your own mailbox, and the link opened on the phone | One message sent, none failed. The recovery links in Telegram **and** in the email open `https://staging.jamy.space/…`, work once, and the new password signs in |
| **C9** | A real iPhone and a real Android phone, below | Signed by the person who did it |

The commands of C7, with staging's three Supabase values in the terminal. The walks make `qa-` centres and accounts of their own, without an AI plan, so they can't cause a paid call. The first one follows every kind of link on the new address and sends no email:
```bash
QA_BASE=https://staging.jamy.space node --no-warnings tests/e2e/domain-qa.mjs
```
```bash
QA_BASE=https://staging.jamy.space QA_APP=C node --no-warnings tests/e2e/staging-qa.mjs
```
```bash
QA_BASE=https://staging.jamy.space node --no-warnings tests/e2e/crm-audit.mjs
```
```bash
psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/staging_budget.sql
```

### If something fails
Stop. Nobody tries the same step again before the reason is known.

| Where | State | What then |
|---|---|---|
| Inside a migration, C1–C5 | That file changed nothing; the ones before it stay | Read the reason. Fix, or go back |
| Going back before C6 | The older app never left | `scripts/staging-release.sh undo 0105`, then 0104, and so on down to 0083. Rehearsed |
| The build in C6 | The older app is on the newer database: not usable | Fix the build, or go back as above |
| C7 or later | The new app is on | A small fault: fix forward. Otherwise the older deployment first (`dpl_E3qZQJAkeM2W7LzSNYWC3z4f71j8`, the only one with today's secrets), then `undo`. 0099–0103 stop if test work depends on them: then the backup is restored |

**Production** is 0077 and needs its own go-ahead and backup. The rehearsed migrations take seconds in all, so the simplest way is an evening with the site closed for about 30 minutes: backup, 0078–0105 without 0093, the new app, every role checked. If a check fails before anybody has worked with it: 27 rollbacks and the old app.

## Telegram on staging
**Variables** in Vercel, project `linguabc-os-staging`, Production, marked Sensitive. Values never go into the chat, Git or a message.

| Name | What |
|---|---|
| `TELEGRAM_BOT_TOKEN` | The token of the **staging** bot. Production has another bot: one bot has only one webhook |
| `TELEGRAM_BOT_USERNAME` | Its name, without @. Not secret |
| `TELEGRAM_WEBHOOK_SECRET` | 32 or more characters from `A-Z a-z 0-9 _ -`, made by yourself |
| `TELEGRAM_DISPATCH_SECRET` | Another one like it. Needed only for sending on a timer (0033) |
| `ALERT_CHAT_ID` | Optional: the chat that gets error alerts |
| `SUPPORT_BOT_TOKEN`, `SUPPORT_CHAT_ID`, `SUPPORT_WEBHOOK_SECRET`, `SUPPORT_TELEGRAM` | Optional: the separate support bot |

Never set `TELEGRAM_API_BASE`: it is for local tests. Password recovery and the parents' bot need the first three, `SUPABASE_SECRET_KEY` and `NEXT_PUBLIC_SITE_URL`.

1. BotFather, for the staging bot: `/setjoingroups` → Disable, `/setprivacy` → Enable.
2. Make a secret, twice, straight into the password manager:
```bash
openssl rand -base64 36 | tr '+/' '-_' | tr -d '='
```
3. Put the variables into Vercel and deploy again (they work only after a new deployment).
4. On the CTO's computer, with the two values typed in, not written into the command:
```bash
read -rs TELEGRAM_BOT_TOKEN; read -rs TELEGRAM_WEBHOOK_SECRET
```
```bash
curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d url=https://staging.jamy.space/api/telegram/webhook \
  -d secret_token="$TELEGRAM_WEBHOOK_SECRET" \
  -d 'allowed_updates=["message","callback_query","my_chat_member"]' \
  -d drop_pending_updates=true
```
5. Look: the address is right, `pending_update_count` is 0, there is no `last_error_message`:
```bash
curl -s "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo"
```
6. Without the secret it has to answer 401:
```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://staging.jamy.space/api/telegram/webhook
```
7. In a `qa-` centre: *Parents → Telegram link* on a phone → Start → connected; mark an absence → the message comes. A student: *Profile → If you forget your password* → connect; the administrator starts a reset → the link comes in Telegram.
8. Close the terminal. To switch it off: the same address with `deleteWebhook`.

The address answered from outside on 29 December (405 to a GET, as it should), so Vercel's protection does not block Telegram. **On a timer:** retries and scheduled messages need 0033, `pg_net` and two Vault entries, `telegram_dispatch_url` and `telegram_dispatch_secret` (the same as `TELEGRAM_DISPATCH_SECRET`). That is its own go-ahead; without it messages go out right after the event.

## AI marking: the supervised beta
**Goal: on at MyFamily on 4 January** for Writing, Speaking, homework and CEFR levels, each as soon as its own check has passed. The large calibration set is collected in the pilot. Until it passes (`docs/CALIBRATION.md`), marks are **suggestions to the mentor, not official and of unmeasured accuracy**. How it works: `docs/ASSESSMENT-ENGINE.md`, "Beta".

To switch it on, all of these, in this order. The database refuses otherwise, except for step 1, which rests on the people who sign:
1. **Privacy:** the lawyer's answer; written consent, a parent's for a minor; the four steps of `docs/SECURITY.md`, "AI providers"; then `AI_STUDENT_PRIVACY=confirmed`.
2. A teacher confirms the ranges in `scripts/prelaunch/samples.json` (`ranges_confirmed`: name and date).
3. **Paid, own go-ahead:** the check with test samples, never students' work. Every call is registered under the AI limit and stops at the amount given:
```bash
node --conditions=react-server scripts/ai-prelaunch.mjs run --scope ielts_writing --max-usd 2 --record
```
   Then `level_writing`. For `ielts_speaking` and `level_speaking`, recordings of adult colleagues who agreed. Passed means: at least 10 (level: 12, speaking: 6) samples, 7 of 10 inside the teacher's range, none more than 1 off, every trap caught, every chart read.
4. A person reads the results and accepts them at `/platform/ai`.
5. There, for MyFamily: which kinds of work, how and when the centre and the families agreed; then the release on. Speaking also needs its own switch (0091).

6. **The pilot's database needs its own record.** After the production release, the passed results are copied there. This is free and calls no AI:
```bash
node --conditions=react-server scripts/ai-prelaunch.mjs copy calibration/prelaunch-ielts_writing.json --to production --approved "name, date"
```
   Then steps 4 and 5 on production's `/platform/ai`.

A mentor approves every result. Automatic release is refused for a beta result by the database.

**Both models had a strict zero-retention host on 29 December** (free check, `scripts/zdr-check.mjs`): GPT-6.1 Terra on Azure, for text and pictures; Voxtral Small at Mistral, for recordings. That they answer our requests is shown only by the paid check.

| By (evening) | Who | What |
|---|---|---|
| Tue 29 | Founder | The lawyer's answer asked for; consent forms to MyFamily |
| Wed 30 | Academic lead | The 22 written samples read, ranges confirmed. 6 IELTS and 6 level recordings and 3 traps for each, by adult colleagues |
| Wed 30 | Founder | OpenRouter's privacy settings (`SECURITY.md`, "AI providers"); the go-ahead for the paid check: four runs, at most $2 each, $8 in all |
| Thu 31 | CTO, Claude | The four checks on staging. Whatever fails has until 3 January |
| Fri 1 – Sat 2 | Founder | Production: results copied and accepted, MyFamily's agreement written down, beta on; one real answer of an adult for each kind |
| Mon 4 | Mentors | Work with AI suggestions, for students whose consent is there. Everybody else is marked by hand |

### Measuring accuracy in the pilot
Mentors who correct an AI mark have seen it, so their agreement with it proves little. Therefore, beside the daily work:
- **Which work:** only with written consent, chosen **before** anybody looks at the AI's mark: every third piece, spread over tasks and levels, weak ones included. Goal: 80 written answers (24 of them homework) and 50 recordings.
- **Who:** two mentors who have not marked that student's piece and don't see the AI's or each other's marks. Each gets a sheet of their own (`scripts/calibrate.mjs`, section 4 of `CALIBRATION.md`), without names.
- **Where:** on the founder's or CTO's computer, never in this repository or a cloud session.
- **When:** a first look after 20 pieces, about 9 January: a warning sign only. The gate itself needs the full number and its thresholds don't change.
- **Until then** no page or person says that the AI's bands are accurate. A type of work with a bias of a whole band or more at the first look is switched off.

## Real phones: a gate, not a formality
Tested here: MP3, M4A and WAV in Chromium on a desktop and at phone size. **Not tested: Safari, a real iPhone, a real Android phone.** On each of the two, on staging:

- [ ] Listening homework: the teacher's MP3, M4A and WAV each play to the end, with the screen locked once in between
- [ ] Speaking: record, hear it, hand it in; the mentor hears it
- [ ] Speaking: turn the internet off while recording; it is kept and sent later
- [ ] A Voice Memo (iPhone) and a file of the Android recorder, uploaded as an answer
- [ ] A mock: the sound starts, plays once, the clock is right, it is handed in at the end
- [ ] A picture with a chart can be enlarged and read
- [ ] The same from the link in Telegram's own browser

## Go or no-go for 4 January
**Must be yes.** One "no" is a no-go for the pilot on that date.

| # | | State on 29 December |
|---|---|---|
| 1 | All tests on the release commit | See "Evidence" in `HOMEWORK-P0.md` |
| 2 | Rehearsal on staging's and production's shape | **PASS** |
| 3 | Fresh staging backup, `== VERIFIED` | **OPEN** (CTO) |
| 4 | Go-ahead for staging | Given on conditions; the final "go" is **OPEN** (G7) |
| 5 | C0–C7 on staging | **BLOCKED** by 3 and 4 |
| 6 | CRM audit on staging, every sum right | **BLOCKED** (27 of 27 locally) |
| 7 | Telegram and email links on staging with a real phone | **BLOCKED** by 5. The variables are in |
| 8 | Real iPhone and Android | **BLOCKED** by 5 |
| 9 | Production backup, restored elsewhere | **OPEN** |
| 10 | Production go-ahead, settings, spending limits at OpenRouter and Fish Audio | **OPEN** (`RELEASE-GATES.md`, 17–25) |
| 11 | Every role checked on production | **BLOCKED** by 10 |
| 12 | `pilot-readiness.sql`: no STOP; students, fees and debts agree with MyFamily's list | **OPEN** (`MYFAMILY-ONBOARDING.md`) |
| 13 | Privacy policy, terms and consent read by a lawyer | **OPEN** |
| 14 | Teachers know: marks by hand unless they see an AI suggestion, and that is a suggestion | **OPEN** |

**Not needed for the date.** A "no" switches the feature off; the pilot goes ahead with mentors marking by hand:
- the AI beta for writing, and for speaking;
- AI follow-up questions;
- Telegram for parents on a timer;
- deleting unused uploads (leave it off for the first month; look at the list first).

**Last days**

| Day | Decide in the evening |
|---|---|
| Wed 30 | C0–C7 done? |
| Thu 31 | Telegram and phones passed? **Go or no-go for production** |
| Fri 1 | Production released and checked; MyFamily's data entered |
| Sat 2 | Rehearsal with 3 staff, 3 students, 1 parent |
| Sun 3 | Nothing is changed any more. Last go or no-go at 18:00 |
| **Mon 4** | **Pilot** |

If staging has not passed by the evening of 31 December, the date is in danger: tell MyFamily the same evening.
