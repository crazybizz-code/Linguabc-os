# Release for the MyFamily Edu pilot: Monday, 4 January 2027

_29 December 2026. Nothing here has been applied to staging or production, deployed or paid. This page is the current order, settings and go/no-go list. Older pages (`STAGING-RELEASE-PLAN.md`, `RELEASE-GATES.md`, `P0-LAUNCH-PLAN.md`) keep the background; where they differ, this page is right._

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

## Staging: the order
Needs first: a fresh backup that ends with `== VERIFIED`, the new `STAGING_DB_URL` and the founder's go-ahead. On the CTO's computer, this branch at the commit named in the go-ahead, nothing uncommitted.
```bash
scripts/staging-release.sh check
```
| | Do | Go on when |
|---|---|---|
| S1 | `apply 1` (0083–0087), then deploy app B (`6095ecb`) | "no table lost a row"; `staging-qa.mjs` with `QA_APP=B` passes |
| S2 | `apply 4`, `apply 6`, `apply 6b` (0088–0092) | The same. **From 0088 on the oldest app must not come back** |
| S3 | `supabase/queries/crm-integrity.sql` (reads only) | The rows it lists are understood |
| S4 | `apply library`, `integrity`, `payroll`, `recovery`, `homework`, `workflow`, `materials`, `ielts`, `levels`, `beta`, `bands`, `storage`, one after the other | Each says "no table lost a row" |
| S5 | **Right after it**, deploy the app of this branch. Between S4 and S5 app B is only partly usable | Every role signs in |
| S6 | `staging-qa.mjs` with `QA_APP=C`, `crm-audit.mjs`, `staging_budget.sql` | All pass |
| S7 | Telegram, below | A real phone gets a message |
| S8 | Real iPhone and Android, below | Signed by the person who did it |
| S9 | The paid AI check, below: **its own go-ahead** | Accepted at `/platform/ai` |

**The mentor's approval (0111)** is not in the approved commit `073f224`. It comes from the branch `claude/intelligent-fermat-28ety8`, after `storage` (or after the Library release) and with its own go-ahead: `apply approval`, then the app of that branch. In between, the older app works. Back: the older app first, then `undo 0111`; no result changes either way.

Stop at the first failure. The way back: the app first, then `scripts/staging-release.sh undo NNNN`, newest first.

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
  -d url=https://linguabc-os-staging.vercel.app/api/telegram/webhook \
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
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://linguabc-os-staging.vercel.app/api/telegram/webhook
```
7. In a `qa-` centre: *Parents → Telegram link* on a phone → Start → connected; mark an absence → the message comes. A student: *Profile → If you forget your password* → connect; the administrator starts a reset → the link comes in Telegram.
8. Close the terminal. To switch it off: the same address with `deleteWebhook`.

The address answered from outside on 29 December (405 to a GET, as it should), so Vercel's protection does not block Telegram. **On a timer:** retries and scheduled messages need 0033, `pg_net` and two Vault entries, `telegram_dispatch_url` and `telegram_dispatch_secret` (the same as `TELEGRAM_DISPATCH_SECRET`). That is its own go-ahead; without it messages go out right after the event.

## AI marking: the supervised beta
The large calibration set is collected in the pilot. Until it passes (`docs/CALIBRATION.md`), marks are **suggestions to the mentor, not official and of unmeasured accuracy**. How it works: `docs/ASSESSMENT-ENGINE.md`, "Beta".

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

A mentor approves every result. Automatic release is refused for a beta result by the database.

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
| 4 | Go-ahead for staging | **OPEN** (founder) |
| 5 | S1–S6 on staging | **BLOCKED** by 3 and 4 |
| 6 | CRM audit on staging, every sum right | **BLOCKED** (27 of 27 locally) |
| 7 | Telegram on staging with a real phone | **BLOCKED** by the variables and 5 |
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
| Wed 30 | S1–S6 done? |
| Thu 31 | Telegram and phones passed? **Go or no-go for production** |
| Fri 1 | Production released and checked; MyFamily's data entered |
| Sat 2 | Rehearsal with 3 staff, 3 students, 1 parent |
| Sun 3 | Nothing is changed any more. Last go or no-go at 18:00 |
| **Mon 4** | **Pilot** |

If staging has not passed by the evening of 31 December, the date is in danger: tell MyFamily the same evening.
