# Current state

_Last updated: 2026-12-31. Update this file at the end of every working session._

## 2026-12-31: one release for the Library and the mentor's approval (branch `claude/integration-library-approval`)
- 0106-0110 and 0111 together on the approved base `073f224`, which is unchanged. App and migrations: `c07ce8e`. **Not applied, deployed or merged; no paid call.**
- **Order, app and database pairs, backups, checkpoints, way back, fallback and blockers: `docs/RELEASE-INTEGRATED.md`. Read it first for anything after C9.** C0-C9 run from `claude/lucid-dirac-r9vn8j`.
- Rehearsed on staging's and production's shape, there and back; every walk passes. New: `supabase/tests/staging_approval.sql` (proves 0111 on staging, rolled back) and `SETS_EXPORTED=yes` in `scripts/staging-release.sh undo`, without which staging cannot go back once the Library walks have run.
- **Open:** there is no release or backup script for production; the founder's go-ahead for 0111; the choice of fallback.
- **Next:** C0-C9, then S0-S9. Next free migration: 0116 (0113 stays unused); next test file: 49x.

## 2026-12-31: the mentor's approval (branch `claude/intelligent-fermat-28ety8`, from the approved release `073f224`)
- Five faults, all P0 before the pilot, fixed: "Use these marks" raised a Speaking band or score without a change; changed criteria could be stored as "approved"; the student saw the mentor's band beside the AI's; half a form was saved with the AI's criteria; the browser and the database differed by 0.01%. How it works now: `docs/ASSESSMENT-ENGINE.md`, "History, release and KPIs".
- Migration **0111_mentor_approval**, with its rollback. **Not applied, deployed or merged; no paid call.** 0106-0110 are the Library release's; 0111 works directly after 0105 and after 0110. On staging: `scripts/staging-release.sh apply approval`, with its own go-ahead, **then** the app of this branch: the new form can't save marks by criterion before 0111.
- **If 0111 goes in before the Library release**, the `answers` step has to accept that; the integrated script puts 0111 last (`docs/RELEASE-INTEGRATED.md`). The migrations themselves work in both orders.
- No stored result changes. Bands released too high by the old form stay as they are; a mentor can open the work and go back to the AI's marks.
- Tests: `supabase/tests/49t_mentor_approval.sh`, `tests/ts/approval.test.mjs`, `tests/ts/approval.db.e2e.mjs`, `tests/e2e/approval-qa.mjs` (local stack).

## 2026-12-30: importing the first Library packages with their recordings (branch `claude/brave-cori-roxrlj`)
- From `claude/library-general-training` (`d20e903`). **No migration. Not merged or deployed; staging and production untouched; no paid call.**
- New: `scripts/library-import.mjs` (`check`, `plan`, `import`, `verify`): whole packages as drafts, with their MP3s attached. How to use it: `docs/LIBRARY-IMPORT.md`. The packages, keys and recordings stay outside this repository.
- The first four packages (128 files, 75 recordings) went through it on the local stack, with every question marked and homework set from all of them. `podcast-a1-08` stays a draft: it has no recording.
- **23 of the 75 recordings differ from their script** (12 of 16 listening sections, 11 podcasts): stray speech, spelled names cut in two, a missing sentence. They are on a hold list and must be made again; until then no listening test can be published. 112 items are ready for review. The recordings also lack the exam's announcements that the stored script has.
- **Later that day: version 2 of the packages** (outside this repository): accepted answers, answer patterns and recording scripts corrected, checked again on the local stack. 48 podcast recordings stayed; 16 listening sections and 12 podcasts were recorded again (below).
- **The exam's announcements and pauses come from `frameListening()` at import**, never from the JSON file, and the player adds none. Reading time before part 4 is now 45 seconds. The recording announces the last two minutes but does not contain them: the mock player gives them. The importer refuses a section recorded from the plain script. Tests: `script.test.mjs`, `library-packages.test.mjs`.
- **All 28 missing recordings were made on 30 December, outside the app** ($2.04 in all, with the founder's approval) and are in version 3 of the packages: 76 recordings, none missing. Checked word for word by two speech recognisers and imported on the local stack. Nothing published; staging and production untouched.
- **What the app's own recorder does not do yet, and those recordings needed:** a slower voice (`prosody.speed` 0.71–0.88), an announcement at 135–145 words a minute with pauses between sentences, equal loudness between voices, and IELTS as one word. `SAY` in `src/lib/ai/script.ts` still sends "eye-elts", which Fish reads as two words; the phonetic form `<|phoneme_start|>AY1 EH0 L T S<|phoneme_end|>` works. A section recorded again inside Jamy will therefore sound different until this is built.
- **The app's own recorder is planned, not started:** `docs/RECORDER-PLAN.md`. It begins after C0–C9, on its own branch. Keeping versions is mandatory and comes first. Until then nobody uses Record or "Write with AI" on an imported item: after Save the old recording is lost.
- **Next:** a person listens to every recording; then the import on staging after 0106–0110 and the Library app, with its own go-ahead.

## 2026-12-29: Library, General Training and the design for more content (branch `claude/library-general-training`)
- **Apart from the approved release** (0083–0105, app `073f224`), which stays as it is on `claude/lucid-dirac-r9vn8j`.
- Migration **0106_library_general_training**, with its rollback. **Not applied, deployed or merged.** A Reading test says whether it is Academic or General Training; the reviewer confirms it; the band follows. `docs/LIBRARY-IMPORT.md`.
- Two tests failed now and then on a busy machine without anything being wrong (49e: a fixed pause; 49f: a random id with "500" in it). Both are fixed here; the release branch still has the old ones.
- **29 December, later: all five phases are built, 0107–0110.** **Not applied, deployed or merged; no paid call.** What they change, order, conditions, way back, limits: **`docs/LIBRARY-RELEASE.md`**. Authors: `docs/LIBRARY-AUTHORS.md` (schemas and examples: `scripts/library-kit.mjs write`).
- **0108 changes all graded homework:** right answers only after the deadline or when everyone has handed in, and only when the mentor shows them. The approved release does not have this.
- **Accepted by the founder on 29 December; the target is all of 0106–0110 in the 4 January pilot, after the approved release, with its own backup and go-ahead.** If time runs out: the smaller pair, database 0108 with app `7769294`. New features are frozen.
- Students' own practice is closed in 0108 (`src/lib/portal/practice.ts` takes it off the screen). In the approved release it is still open, so publish no article or podcast before 0108.
- **Staging's address is `https://staging.jamy.space` since 29 December.** What has to be set for it, and the open gates: `docs/RELEASE-JANUARY-4.md`, G1–G7. Links are checked by `tests/e2e/domain-qa.mjs`.
- The release script has the steps `answers` (0106–0108) and `sets` (0109–0110); `library-qa.mjs` and `library-sets-qa.mjs` run on staging too.
- **Next:** the approved release first. The 120 General English materials can be written now: authors use the kit and its check. Next free migration: 0111; next test file: 49t.

## 2026-12-29: getting ready for the pilot on 4 January (branch `claude/lucid-dirac-r9vn8j`)
- **The pilot at MyFamily Edu moved to Monday, 4 January 2027.** Order, Telegram settings, AI beta, phones and the go/no-go list: **`docs/RELEASE-JANUARY-4.md`. Read it first.**
- Migrations **0103_visual_and_beta**, **0104_practice_bands**, **0105_storage_cleanup**, with their rollbacks. **Not applied, deployed or merged; no paid call.** Matrix: `docs/HOMEWORK-P0.md`, "Before the release".
- The whole release was rehearsed on staging's and production's shape, there and back. **After every new migration run both rehearsals** (`tests/e2e/rehearse-database.sh`, `supabase/tests/rehearse_production.sh`): the ordinary test database has 0029, 0030 and 0033, staging and production don't.
- **Next:** gates G1, G3 and G5, then checkpoints C0–C9. The founder approved 0083–0105 (without 0093) and app `073f224` for staging on these conditions; the final "go" is still to come.

## 2026-12-28 (homework, batch 5 of 5): General English, A1 to C2 (branch `claude/lucid-dirac-r9vn8j`)
- Migration **0102_homework_levels**, with its rollback. **Not applied, deployed or merged.** On staging: after 0101, with its own go-ahead, `scripts/staging-release.sh apply levels`.
- Whole-sentence questions, ready-made exercises, mixed-skill homework, marks out of 5 for the level (never a band), AI drafts that follow the level. The AI's marks for the level (release `assess-2026-12.3`) are built but switched off.
- Matrix, tests, limits and the switch: `docs/HOMEWORK-P0.md`. **All five batches are built. Next:** the staging release (blocked until the backup is verified and approved), then the CRM audit on staging and the calibration.

## 2026-12-28 (homework, batch 4 of 5): all of IELTS as homework (branch `claude/lucid-dirac-r9vn8j`)
- Migration **0101_homework_ielts**, with its rollback. **Not applied, deployed or merged.** On staging: after 0100, with its own go-ahead, `scripts/staging-release.sh apply ielts`.
- A whole Library Reading (Academic, General Training) or Listening test, or one part of it, is set from Library without a mock. Writing Task 1, the letter and Task 2, and Speaking Parts 1, 2 and 3, can be set alone. Mentors mark each task by its four criteria; a part of Speaking never has a band.
- Matrix, tests and limits: `docs/HOMEWORK-P0.md`.

## 2026-12-28 (homework, batch 3 of 5): pictures, files and own audio (branch `claude/lucid-dirac-r9vn8j`)
- Migration **0100_homework_materials**, with its rollback. **Not applied, deployed or merged.** On staging: after 0099, with its own go-ahead, `scripts/staging-release.sh apply materials`.
- New private bucket `homework-files`; `listening-audio` also takes M4A and WAV. Homework saves itself while the student works.
- Still to do by a person: the same walk on a real iPhone and a real Android phone.

## 2026-12-28 (homework, batch 2 of 5): mentors' daily work (branch `claude/lucid-dirac-r9vn8j`)
- Homework for chosen students, new deadlines, withdrawing, returning for correction with every attempt kept, drafts, editing, copies, archiving. Migration **0099_homework_workflow**, with its rollback. **Not applied, deployed or merged.** On staging: after 0098, with its own go-ahead, `scripts/staging-release.sh apply workflow`.
- Whoever counts homework must ask `app.homework_expected` (in the app: `src/lib/homework/status.ts`), or students are blamed for work that was not theirs.

## 2026-12-28 (homework, batch 1 of 5): right marking (branch `claude/lucid-dirac-r9vn8j`)
- The founder approved five P0 batches for homework. **Plan, living matrix and how to bring it in: `docs/HOMEWORK-P0.md`.**
- Migration **0098_homework_correct**, with its rollback. **Not applied, deployed or merged.** On staging: after 0097, with its own go-ahead, `scripts/staging-release.sh apply homework`, then the app of this branch.
- Answers are read in English, Uzbek and Russian; an empty option no longer moves the key; `assignments.course` keeps General English free of IELTS bands; the Library's answers are closed to centres until Jamy opens the Library for them.

## 2026-12-28 (late night): three login portals (branch `claude/funny-thompson-94v26c`)
- **No migration.** Not deployed or merged. `/signin` (the website's *Log in*) offers Jamy Business (`/business/login`: owner, admin), Jamy Academic (`/academic/login`: academic manager, mentor) and Jamy Learn (`/learn/login`: student, parent), in Uzbek, Russian and English. Table and rules: `src/lib/auth/portals.ts`.
- One account and one sign-in (`signIn`). The roles come from the memberships in the database. Someone at the wrong portal is signed in, told why, and offered their own roles; with several roles the portal opens one of its own, and `switchWorkspace` does the rest. Signing out leads back to the portal used.
- `/login` works as before, for every role and for Jamy administrators (who also get to `/platform` from any portal). Protected pages still send visitors to `/login?next=`.
- Limits: `/login`, joining, registering, the two-step code and choosing the new password are still in English only. Signing out ends the account's sessions on every device (as before; since 0097 at once).
- Tests: `tests/ts/portals.test.mjs`, `tests/e2e/portals-qa.mjs` (23 steps, local stack).

## 2026-12-28 (night): password recovery hardened (branch `claude/funny-thompson-94v26c`)
- Migration **0097_recovery_hardening**, with its rollback. **Not applied, deployed or merged.** On staging: after 0096, with its own go-ahead, `scripts/staging-release.sh apply recovery`, then **the app of this branch right after it**: the older app can't send links. The new app before 0097 says links aren't available. How it works: `docs/SECURITY.md`.
- The administrator starts a reset, the link goes to the Telegram the student connected, and the administrator never sees it. Not connected: no reset. Ended sessions are refused at once, for every role.
- **Needs outside Jamy:** the Telegram bot (free): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` and the webhook (`docs/TELEGRAM-BOT.md`). Without it no phone-only student can recover a password.
- Limits: students have to connect Telegram **before** they forget the password; those who haven't can't be helped by the centre. Parents and staff without an email still have no recovery. The rollback leaves password links switched off on purpose.
- Tests: `supabase/tests/49f_recovery_hardening.sh`, `tests/e2e/recovery-qa.mjs` (17 of 17 locally, with a stand-in for Telegram), `tests/ts/integrity.test.mjs`.

## 2026-12-28 (evening): lessons marked after the payroll was approved are paid (branch `claude/funny-thompson-94v26c`)
- Migration **0096_late_pay**, with its rollback. **Not applied, deployed or merged.** On staging: after 0095, with its own go-ahead, `scripts/staging-release.sh apply payroll`, then the app of this branch. Either app works with or without 0096; the older one shows the reason in English only.
- A lesson of an approved month that is marked, corrected, taken back, moved or given to another teacher: that month's pay for the group is worked out before and after with `app.payroll_compute`, under that month's rules, and the difference becomes a pay adjustment in the first open month (`late_month`, `late_days`, `late_group_id`, `late_cause`). Saving the same again makes no difference, so no second payment. Nobody can remove one by hand; a bonus or deduction can still be added beside it. Approved months and payslips never change.
- `payroll_groups` keeps who led each group when a month was approved, so a correction goes to that teacher and not to whoever took over since.
- Lessons marked late **before** 0096 are not paid by it (they may have been settled by hand): `supabase/queries/late-lessons.sql` (reads only, run after 0096) lists them for the owner.
- Limits: only lessons and attendance do this. Changing a student's dates in a group back into an approved month still changes nothing in pay. Months before a centre's first approved month are never paid through Jamy.
- Tests: `supabase/tests/49e_late_pay.sh` (300 random changes that must add up, several people at once, the way back), `tests/ts/late-pay.test.mjs`, a step in `tests/e2e/crm-audit.mjs` (27 of 27 locally; it now needs 0096).

## 2026-12-28 (later): the four gaps of the CRM audit are closed (branch `claude/funny-thompson-94v26c`)
- Migration **0095_crm_integrity**, with its rollback. **Not applied, deployed or merged.** On staging: after 0094, with its own go-ahead, `scripts/staging-release.sh apply integrity`, then the app of this branch. The older app works with 0095, with one exception: saving attendance for a lesson that a since-departed student was marked in is refused until the new app is out. The new app works before 0095 (the password link then says it isn't available).
- **Payments:** no date in the future, none in a month whose payroll is approved; late money is recorded today and counts in the next payroll. **Attendance:** only between the first and the last day in the group, in the centre's time zone. All three are triggers, so no way in goes round them. **Phone-only students:** *Reset password* on the student's page (`docs/SECURITY.md`).
- Existing rows are not touched. `supabase/queries/crm-integrity.sql` (reads only) lists the ones the rules would refuse: run it on staging before 0095.
- Tests: `supabase/tests/49d_crm_integrity.sh`, `tests/ts/integrity.test.mjs`, `tests/e2e/recovery-qa.mjs`; the audit's three findings are now checks that fail the run (`tests/e2e/crm-audit.mjs`, 26 of 26 locally, so it needs 0095 on staging).
- Known limits: parents and staff without an email have no password link yet. A teacher can't see a student who has left, so only the office can mark them for earlier lessons. Lessons marked after the approval: 0096, above.

## 2026-12-28: tools for the pilot (branch `claude/funny-thompson-94v26c`, on top of `claude/library-importer`)
No migration, nothing applied or deployed, no paid call. App code unchanged.
- **CRM audit: `tests/e2e/crm-audit.mjs`** (25 seconds; local, or staging with a go-ahead). Leads, enrolment, groups, attendance, payments, debts, payroll, 27 actions as 9 kinds of people, two centres. It keeps its own ledger and compares every figure with it. Local result on 0094: **23 passed, 0 failed, 3 findings.** Not run on staging.
- **The three findings.** Only the centre's own administrator calling the database directly can do them, the pages cannot, so they do not stop the pilot. **Closed by 0095, see above:** `record_payment` accepts a date in the future; it accepts a date in a month whose payroll is approved (a teacher's share of it is then paid to nobody); `mark_attendance` accepts a student who has already left the group.
- **Calibration: `scripts/calibrate.mjs`**, marking pages for four mentors, $8 limit over all runs (`docs/CALIBRATION.md`, section 4).
- **Library: `scripts/library-batches.mjs`** (`docs/LIBRARY-IMPORT.md`). Tried on made-up files only: the real files are not in the repository and were not given to the assistant.
- **MyFamily Edu: `docs/MYFAMILY-ONBOARDING.md`** and `supabase/queries/pilot-readiness.sql`.

## 2026-12-27: Jamy library importer (branch `claude/library-importer`)
- From the approved release `4b0feec`. Migration **0094** (0093 stays reserved for assessment activation). **Not applied, deployed or merged**; it waits until the staging release is done. How it works, its rules and how to bring it in: `docs/LIBRARY-IMPORT.md`.
- Also: answer options are no longer cut ("15 minutes" was shown as "minutes"), and homework keeps its text when a library item is hidden.

## 2026-12-26: AI protection and the assessment engine in parts (branch `claude/serene-babbage-4ce5ou`)
- On top of `claude/release-order`. Migrations **0090, 0091, 0092**. **Nothing is applied or deployed, no paid AI call was made.**
- 0090: an overall AI limit ($30 in all), no request paid twice, own keys per feature. 0091: AI marks for speaking off until proven. 0092: follow-up questions and the examiner's recorded voice.
- **27 December, the founder:** all AI features stay P0. First pilot 2 January (MyFamily Edu), monitoring 3–9, second wave 10–15 January. **The plan, dates, budgets and decisions: `docs/P0-LAUNCH-PLAN.md`. Read it first.** Added that day: recordings become WAV for the speech models, two more candidates (Opus 5.5, Muse Spark Open), a rehearsed way to switch a calibrated release on.
- **Until a gate is passed mentors mark** that kind of work. The old marking model has no strict zero-retention host; the new ones are candidates until calibration (`docs/CALIBRATION.md`) chooses one.
- **27 December: the founder approved the staging release (part A), once the backup is restored and verified.** Tools for it: `scripts/staging-backup.sh`, `scripts/staging-release.sh`, `tests/e2e/staging-qa.mjs`, `supabase/tests/staging_budget.sql`. The walk passes locally with app B on 0087, 0089 and 0092 and with app C on 0092.
- **Next: `docs/STAGING-RELEASE-PLAN.md`** (27 December): the CTO confirms the staging backup, then part A with `scripts/staging-release.sh`. Staging was read that day: 0082, all 79 migrations with exactly our text. In parallel: collect 80 written answers and 50 recordings with consent, and two mentors to mark them.
- **Production's shape** (0077 with made-up rows): 0078–0092 applied, backed up and restored, all 15 rolled back, no row lost (`supabase/tests/rehearse_production.sh`, 27 December). Production itself was not read.
- Tested 26 December: 302 unit and fake-provider tests (27 December), both SQL suites, the release rehearsal and its way back (883 checks), all without a real provider.
- Open: `AI_STUDENT_PRIVACY` not confirmed; the examiner's voice is not chosen; drafting models not yet tried for real.

## 2026-11-25: final V1 pilot scope (supersedes the older plan below)
- The founder set the final V1 scope: a 14-day pilot for one centre, 25 Nov → **9 Dec 2026**. Parents use a **Telegram bot** instead of the web portal (the portal stays in the repo). No Click/Payme/Uzum, no new TTS engines, PR #34 not merged, content targets deferred. Audit, readiness matrix, bot design and day-by-day plan: **`docs/V1-PILOT-PLAN.md`** (Uzbek).
- `main` is at `19e8475` (#33). Production has migrations **0001–0028**; `0029_audio_segments` and `0030_audio_jobs` are merged but **not applied**. Production (read-only, 2026-11-25): 1 centre (`convora-5hqe`), 1 membership, 1 auth user, DB 19 MB, Storage 25.5 MB, extensions include `pg_cron`, not `pg_net`.
- Branch `claude/linguabc-v1-audit-g5yk1c` (PR: Telegram DB foundation): `0031_telegram_parents` (hashed one-time link tokens, one live link per parent, private chats only, two-step webhook update claim, outbox fed by the 0022 notification triggers with leases, claim ids, 429/403 handling and re-checks before sending) and `0032_telegram_views` (one read RPC per bot menu, centre phone/address columns). **Neither is applied.** Rollback scripts in `supabase/rollback/`; deploy plan in `docs/DEPLOY-TELEGRAM-MIGRATIONS.md` (awaiting approval). Local: SQL suite §1–36 pass in both the full and `PROD_SHAPE=1` (no 0029/0030) runs.
- Next: webhook, menus and dispatch (stacked branch), admin linking UI, then expenses (approved 2026-11-25).
- Founder decisions 2026-11-25: bot approved (secrets server-side only; no production webhook before tests pass); 0029/0030 stay unapplied; pg_cron + pg_net dispatch approved in principle (extension, jobs and config need separate approval); expenses approved (owner only, void instead of edit, "net cash-based operating result").


## Code
- `main`: the last feature merge is **`8826a16`**, "IELTS question types, server marking and vocabulary cue cards (#17)". It's followed by docs-only commits: `4f02d1c` (#18, project memory) and this state update (#19).
- Latest merged PRs:
  - #19 docs: current state after QA cleanup
  - #18 docs: project memory (`CLAUDE.md`, `docs/`)
  - #17 IELTS engine and cue cards
  - #16 Settings marked "Soon"
  - #15 Frankfurt region, loading states, owner menu
- **Merged 2026-11-20:** #21, AI drafts always carry their answers (the owner had to type gap-fill answers by hand: Gemini drops optional fields). #20, Fish Audio / AI listening (migration 0017, `src/lib/ai/fish.ts`, `src/lib/audio.ts`, listening editor and playback).
- Old feature branches are still on the remote: `feat/*`, `fix/*`, `docs/*`, `backend/v1-schema`, `frontend/auth`, `chore/env-defaults`. They're all merged.

## Production
- **Vercel:** the production deployment of `8826a16` succeeded on 2026-11-19. URL: `https://linguabc-os.vercel.app`.
- **Supabase** `qycffcuuavtlojkxrkiz` holds **one centre**: `convora-5hqe` ("Convora"), with 1 member and no academic data. There's 1 auth user, Convora's.
- 277 published library items.
- **No QA centres or QA users are left.** `qa-q-centre` and its users `qa.q.owner`, `qa.q.mentor` and `qa.q.student` (`@linguabc.test`) were deleted on 2026-11-19, after the cue-card check.
  - Convora's data fingerprint was the same before and after.
  - The append-only `audit_log` keeps 15 rows for the deleted QA centre, plus 68 from earlier QA centres. They point to centre ids that no longer exist. That's expected and harmless.

**Production check on 2026-11-20 (read-only):** project `ACTIVE_HEALTHY`, Postgres 17. Still one centre (Convora), 1 membership, 1 auth user, no QA centres or users. Library: 277 published, 18 hidden. `audit_log` 84 rows. No storage buckets yet.
- Security advisor: `security definer` RPCs callable by `authenticated` (by design: each re-checks the role), `invite_preview` callable by `anon` (by design, for the join page), and **leaked-password protection is off** (Auth setting in the dashboard).
- Performance advisor: 47 foreign keys without an index, 6 RLS policies that call `auth.uid()` per row, and 10 tables with two permissive SELECT policies. None matter at today's size. Worth one clean-up migration before launch.
- Note: `finish_ai_request` takes token counts and cost from the caller. A mentor calling the RPC directly could under-report their own usage. The hourly and daily request limits still hold, so only the cost report is affected.

## Migrations applied to production
**2026-11-21:** `0026_payment_reminders` (pg_cron job `payment-reminders`, `0 4 * * *` = 09:00 Tashkent, active), `0027_center_report`, `0028_practice`. Checked as roles in a rolled-back transaction: a stranger is refused `center_report`, `remind_payment`, `practice_library_item` ("students only") and cannot run `app.send_payment_reminders`; the Convora owner gets the full report (8 sections, 6 months); the daily job runs and sent 0 (no invoices yet). Nothing left behind.

**2026-11-20 (later), with the owner's go-ahead:** `0023_invite_expiry`, `0024_answer_key_scope`, `0025_library_podcasts`. Checked as roles in one rolled-back transaction: a stranger is not a platform admin, sees no answer keys or drafts, and is refused `save_library_podcast` and `reissue_invite`; the Convora owner (platform admin) can save a draft podcast and sees it; nothing was left behind (295 library items, 277 published, as before). The `library-podcasts` bucket is public.

`0017_listening_audio` applied on 2026-11-20. The `listening-audio` bucket and its 3 storage policies exist.

**Listening SQL check on production (2026-11-20):** one transaction with throwaway QA users and a `qa-listening` centre, rolled back at the end, so nothing was left behind (verified by counts afterwards). All checks passed: the mentor can upload and outsiders and students can't; a student hears the audio only once it's set as homework, can't read the transcript or key before submitting, and gets the transcript and a 100% score after; an outsider can't hear it. Direct `DELETE` on `storage.objects` is blocked by Supabase (`storage.protect_delete`), so the delete policy is tested only in the local suite and through the Storage API.

`0001`–`0015`, and `0016` applied as three parts: `0016_ielts_questions_part1`, `_part2` and `_part3`. The repo has a single `0016_ielts_questions.sql`, and the parts were applied from it.

## Tests known to pass
**`8826a16`, checked on 2026-11-19:**
- `npx next typegen && npx tsc --noEmit`: clean
- `npx eslint src`: clean
- `npm run build`: clean
- The Vercel preview and production builds succeeded.

**SQL suite**
- `supabase/tests/run.sh` has 17 sections, the last being "17. IELTS question types". All passed on the machine where #17 was written.
- They weren't re-run on 2026-11-19: the current Windows machine has no local Postgres.

**Cue cards on live: passed (2026-11-19).**
- In a QA centre, acting as the mentor and then the student under RLS, a library article was assigned and submitted. The student could read its 8 vocabulary words, and `my_homework_result` returned the result.
- The owner then checked the deck visually in the browser.

## Not yet verified
Checked 2026-11-20. None of these can be seen from the agent's environment: the Supabase token can't read auth settings, and Vercel and `app.linguabc.xyz` are blocked by its network. The owner has to check them in the dashboards.
- ~~AI keys in Vercel~~: **confirmed 2026-11-20.** OpenRouter is set: `ai_requests` shows a live `google/gemini-3.7-flash` call from the owner. Fish Audio is set too (a live `fish/s1` call). **Fish retires `s1` on 31 Dec 2026** (owner's screenshot of the Fish dashboard, 2026-11-20: later `s1` requests are served by S2.1 Pro at the same price); the code now defaults to `s2.1-pro`. If `FISH_AUDIO_MODEL=s1` is set in Vercel, remove it or change it to `s2.1-pro`. Fish API spend so far: $0.57 over 30 days.
- ~~Phone sign-in key~~: **confirmed 2026-11-20** from the owner's screenshot of Vercel: `SUPABASE_SECRET_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are set for Production (marked sensitive). Values not seen. `/join` now asks for a phone (required) and an email (optional, owner's choice 2026-11-20); phone-only accounts are created confirmed on the server under `p<digits>@phone.linguabc.xyz` (never mailed) and sign in by phone. They can't reset a password by email yet: the centre has to help.
- **Domain:** whether `app.linguabc.xyz` is attached to the Vercel project as the production domain. The auth email config says it's the Site URL.
- **Custom SMTP** in the Supabase dashboard.

## Blockers and open items
**Pre-launch security blockers:** both fixed (0023, 0024), merged in PR #31 and applied to production on 2026-11-20. Original notes:
- Unused invite codes never expire.
- Every mentor in a centre can read and write answer keys, not only the mentor of the group.

**Launch gate (owner, 2026-11-20):** V1 goes to no centre until all Base44 prototype sections exist, the library has at least 5 full reading and 5 full listening mocks plus enough homework content, and all 3 ways of creating homework work. See `V1-ROADMAP.md` → Launch gate.

**Owner, 2026-11-20 (later):** no online payment in V1, only payment reminders for parents. Podcasts: as many as articles, the new ones made with Fish Audio from A1 to C2. Listening mock parts must open with the exam's spoken instructions. Roles to be set up in order, with a review of how each role signs in.

**Fish Audio credits (owner, 2026-11-20):** parked. Balance $0.43; no top-up for now. Library audio (podcasts, the 4 missing listening mocks) waits for a decision: Fish (~$25-30 in total) or a free model (Kokoro was tried: free but flat and blurry; Chatterbox on a free Colab GPU not tried yet).

**PR #32 (merged 2026-11-21, owner's go-ahead):** 0026 payment reminders (pg_cron), 0027 centre report, 0028 practice; per-role menus and every Base44 section (see `V1-ROADMAP.md`); two-step sign-in. SQL suite: 28 sections pass locally. tsc, eslint and build clean. No page was clicked through in a browser: the agent can't sign in to production.

**Open decisions:** target counts for library podcasts, articles, sections and passages at launch.

**Settled on 2026-11-20:** listening audio lives in a private Supabase Storage bucket and plays through signed URLs (`ARCHITECTURE.md` → Storage). The owner set `FISH_AUDIO_API_KEY` in Vercel and chose six voices (now the defaults in `src/lib/ai/fish.ts`).

**Settled on 2026-11-19:**
- Click is the first payment provider.
- V1 notifications are in-app.
- The V1 build order is in `V1-ROADMAP.md`.

**Environment:** there was no staging when this was written, so that QA happened on production. Since 2026-12-20 there is one: see "Staging" under the A2 step 2 notes.

**Documentation debt:** `README.md` is out of date. It lists migrations only up to 0008 and an `app/(workspace)/` folder that is now `app/(portal)/`. It hasn't been edited yet.

**Listening UI check passed (2026-11-20):** the owner created a B2 gap-fill listening (6 questions) with AI in Convora, and Fish Audio recorded the conversation. This was the first live Fish call.

**Mock engine part A merged and live (2026-11-20):** #22. 0018 applied; the Convora owner's auth user is the only row in `platform_admins` (checked: `am_platform_admin()` returns true as that user). Library drafts on 2026-11-20:
- **Listening Test 1:** Part 1 was written with AI and recorded by the owner. Parts 2–4 were written by Claude, are not recorded yet, and the owner records them in the editor.
- **Reading Test 1:** written by Claude, 40 questions; all-correct answers score 40/40 in the database.

Both are drafts waiting for the owner's review before publishing.

**Known marking bug:** `app.norm_answer` strips the dot from decimals, so "1.5" becomes "1 5" (two words). A gap answer with a decimal can then break its word limit. Fix it in part B.

 Live checks: section drafting works (one early failed attempt, cause unknown), and after #23 the owner confirmed voices stay steady across lines.

## AI Audio Engine V2 (branch `claude/affectionate-gates-o40z82`, 2026-11-21, not merged)
- **Segment cache for Fish (Phase 1):** migration `0029_audio_segments` (**not applied**), `src/lib/ai/segment-cache.ts` (hash, claim, checkpoint, retry), `segment-store.ts` (Supabase), `fish.ts` uses it. Re-recording speaks only changed turns; failures keep finished turns; parallel requests don't pay twice.
- **Provider switch:** `src/lib/ai/voice.ts`, `AUDIO_PROVIDER` = fish (default) | qwen | kokoro (stub). All three record actions and four pages go through it.
- **Qwen3-TTS worker (Phase 2-4):** `workers/tts` (Python). Tested only with a fake engine and fake ASR: no GPU here and huggingface.co is blocked, so **no real Qwen inference has run**. Modal config written, **not deployed**.
- Production usage before the change (read-only, 2026-11-21): 9 Fish recordings, 26,870 bytes (~$0.40), 7 files kept (2 were re-takes). Fish dashboard said $0.57.
- Tests: SQL suite 29 sections pass (new: 29. audio segment cache); `npm run test:ts` 17 pass; `workers/tts` pytest 40 pass; tsc, eslint, build clean.
- **Before production:** owner approves applying 0029; the cache works without it (speaks as before) but saves nothing.
- **Real Qwen runs (2026-11-22, free 4-vCPU container, no GPU):** CustomVoice pilot (3 recordings), VoiceDesign vs Base-clone lab (4 designed voices), and a full Part 1 section with cloned voices (400 s, 62 segments, WER 0.67%, all 10 answers heard, ~87 min of compute). Every Qwen voice, designed as British or Australian or not, was scored American by the CommonAccent check; the owner's blind listening decides. Audio is in `workers/tts/pilot/out/` (not committed); blind review kit in `workers/tts/pilot/out/blind-review/` (Fish samples to be added by the owner).
- The environment's network allowlist now includes Hugging Face hosts and `download.pytorch.org` (added with the owner's approval, 2026-11-22).
- **Engine bench (2026-11-22, CPU):** Chatterbox (MIT, retired upstream), Zonos v0.1 transformer (Apache-2.0) and Qwen3-TTS run on the same cases (`workers/tts/pilot/bench/`). With numbers/money/codes rewritten to words before synthesis (`linguabc_tts/spoken.py`; both Qwen cloning and Chatterbox fail on raw digits), Chatterbox passed every IELTS case and rendered the full Part 1 section first time (413 s, WER 0.45%, 10/10 answers, 69 calls for 62 segments, ~43 min on 4 vCPU vs ~87 min for Qwen). Zonos mispronounced IELTS details ("Malksh" for March) and is ~3x slower. Results and the blind review kit: `workers/tts/pilot/out/bench/` (not committed).
- **Chatterbox Turbo and integration prep (2026-11-22):** Turbo passed every IELTS case and the podcast at ~2x the 0.5B speed (RTF 2.5 on CPU); its tokenizer has 19 official tags: 8 non-verbal ones work (laugh, chuckle, cough, sigh, gasp, sniff, shush, clear throat), whispering/dramatic/narration/advertisement/sarcastic garble the words and are never sent. "Jamy" is respelled per engine in the worker only (`linguabc_tts/lexicon.py`; Fish untouched). Audit of the 0.5B section: no loops, no speaker drift. Ready but not built or deployed: voice registry with consent checks (`VOICES.md`), Chatterbox and Qwen GPU images (`workers/tts/docker/`), Modal configs. Plan: `workers/tts/INTEGRATION-PLAN.md`.
- **Audio jobs (2026-11-22, not merged):** migration `0030_audio_jobs` (**not applied**), Audio Studio engine choice for platform admins (Fish / Chatterbox Turbo / Chatterbox 0.5B / Qwen; `AUDIO_ENGINES`, default Fish only), async jobs with signed dispatch, signed upload URLs, signed webhook, Realtime progress, QA review and retry. Centres' homework, players and the Fish path are unchanged. Jobs are recovered when the editor is reopened (draft slot per job, attached at most once, no re-recording), and test recordings carry the section's answer key to the worker's ASR check (ids only come back; a recording with an unheard or unchecked answer cannot complete without review). Deployment and rollback: `docs/AUDIO-ENGINES.md`; before production: `docs/STAGING-CHECKLIST-AUDIO.md`; local isolated QA results: `docs/STAGING-QA-AUDIO.md`. No worker is deployed.

## Sprint 1 + A1: automatic AI assessment (branch `claude/stoic-curie-fiw0cm`, 2026-12-15, not merged)
- Migration `0078_assessment_engine` (**not applied**) and its rollback; worker, dispatch route, mentor, student, settings and Jamy-admin screens; uz and ru texts. Design: `docs/ASSESSMENT-ENGINE.md`.
- Closes the AI cost hole: staff could call `finish_ai_request` with any cost. It is now server-side `finish_ai_usage`, and unknown costs are recorded as unknown.
- **A1:**
  - homework of any size is marked in batches of 6 answers, and there are no partial finals;
  - AI plans replace the universal $25 default; budget is reserved per claim under a per-centre lock;
  - the student page updates by itself;
  - prompt-injection check widened;
  - calibration kit: `docs/CALIBRATION.md`;
  - staging plan: `docs/ASSESSMENT-STAGING.md`;
  - signed-in E2E: `docs/ASSESSMENT-E2E.md`.
- **Local tests pass:**
  - SQL suite with §76, both full and `PROD_SHAPE=1`;
  - concurrency, budget race and rollback (76b–f);
  - DB e2e with a fake AI (9);
  - `test:ts` (119), tsc, eslint, build;
  - signed-in E2E 32/32 on a local Supabase stack, with dispatch through pg_cron and pg_net.
- **Not verified:**
  - assessment accuracy: no real mentor-marked data yet. The materials have been requested from the founder (`docs/CALIBRATION.md`);
  - real model latency and cost;
  - dispatch from the production project to Vercel, which needs `pg_net`, Vault secrets and the Vercel secret (founder actions in `docs/ASSESSMENT-STAGING.md`).
- 0078 switches existing centres **off**. New centres start on, in mentor approval, but **nothing is marked until Jamy assigns an AI plan**.

## P2: active role and academic permissions (branch `claude/modest-wozniak-m2ng55`, on top of `stoic-curie`, 2026-12-16, not merged)
- Migration `0079_active_role_and_academic_permissions` (**not applied**) and its rollback. The design and the full role table are in `docs/ROLE-SEPARATION.md` (P2).
  - The database enforces **one active role per signed-in session** (`set_active_membership`, keyed on the JWT's `session_id`), never the union of memberships.
  - Academic writes belong to the academic manager and the group's mentor. Owners and admins read them only.
  - Admins invigilate mocks (attendance and `mock_incidents`). Manual coins are for the academic manager only.
  - Direct writes to assignments, keys, mock sessions and mock results are closed.
- Assessment engines compared read-only: `docs/ASSESSMENT-ENGINE-COMPARISON.md`. A1 stays the only pipeline; port `happy-hawking`'s Jamy rubrics into it later.
- **Local tests pass:**
  - SQL suite with §77, both full and `PROD_SHAPE=1`;
  - racing role switches and the rollback (77b, 77c);
  - DB e2e (9); `test:ts` (133); tsc and eslint;
  - on a local Supabase stack: real-JWT session check `tests/e2e/active-role.mjs`, signed-in assessment E2E 36/36, roles E2E 20/20.
- **Before applying:** the read-only production check in `docs/ROLE-SEPARATION.md` (owners who mark, centres without an academic manager, multi-membership users). Founder approval is needed.

## P2 completed on `claude/tender-wright-k23eg6` (2026-12-17, not merged, not applied)
Built on `modest-wozniak` (P2 draft) → `stoic-curie` (A1 baseline). Founder decisions of 17 December: coins automatic, manual only by **authorized** academic managers with a documented reason and audit; admins supervise mocks and attendance but never grade; database-level active role is mandatory.
- 0079 gains section C (still one migration, one reserved number):
  - **C1** `coin_adjusters` + `set_coin_adjuster` (owner only, reason, audited); `can_adjust_coins` needs the role *and* the authorization; manual reasons ≥ 10 characters.
  - **C2** `accept_invite` stops an admin taking a mentor or academic manager role from an admin's invite (privilege escalation found in review).
  - **C3** `set_assessment_settings` (AI auto-release) moves from owner/admin to owner/academic manager.
- App: owner control on the Staff page, coins page checks the authorization, AI settings switch for owner/AM only, messages in uz/ru.
- Tests: SQL §77d (views, self-promotion, multi-centre isolation, coin authorization and withdrawal), 77e/77f races, rollback still equals 0078; `tests/e2e/p2-qa.mjs` (21 browser + API steps).
- Sprint A2 plan: `docs/A2-RUBRIC-PLAN.md`. Report and blockers: `docs/P2-REPORT.md`.

## Sprint A2 step 1: Jamy rubrics in the A1 engine (branch `claude/optimistic-bardeen-qwe4ae`, 2026-12-23, not merged)
Built on `fix/signout-cross-tab` plus `main`. TypeScript only: no migration, nothing applied or deployed.
- Checked 2026-12-23: `test:ts` 191, tsc, eslint, build, SQL suite in both shapes, signed-in assessment E2E 36/36 (fake AI, local stack).
- Jamy-authored rubrics (bands 0–9) for Academic and General Task 1, Task 2, writing practice and Speaking Parts 1–3; task type in the question editor; checks per task; immutable version stamp. Details: `docs/ASSESSMENT-ENGINE.md`.
- Every AI band is labelled an uncalibrated estimate for staff and students (uz/ru). **Accuracy is not measured** (`docs/CALIBRATION.md`).

## Sprint A2 step 2: one assessment engine (same branch, 2026-12-23, not merged)
- "Draft with AI" is gone; a mentor's request goes through the A1 queue (`request_assessment`). Making assignments with AI is unchanged.
- **Migration 0080 is applied to STAGING only (2026-12-23), not to production.** It pins each job to an engine release, adds `request_assessment`, and fixes the lost homework fields (`docs/HOMEWORK-FIELDS-BUG.md`). Order: 0080 first, then the app. Rollback file included.
- **Staging (2026-12-23):** Supabase `linguabc-staging` (`lgpxwpbaygwlaakajofb`, migrations 0001–0080 without 0029, 0030, 0033) and the app at `https://linguabc-os-staging.vercel.app`, which uses that database.
  - 0080: stored SQL and function bodies match the repo; no earlier result, release or hand-in changed; the one waiting job (`limit_month`) is pinned to `assess-2026-12.2`. 54 of 54 smoke checks passed in a rolled-back transaction (hand-in, requests, duplicates, budgets, marks, recording limits, task types, approval, no plan = no AI call).
  - The staging app is its own Vercel project, `linguabc-os-staging` (not linked to a branch: deploy to it on purpose, target "production" of that project only). It runs `1c77d3b` since 2026-12-23 19:10 UTC. Production (`linguabc-os`) was not touched.
  - **Browser and real-AI check passed** (synthetic data, `google/gemini-3.7-flash`, not a calibration): 5 answers marked in 3 jobs, 4.5 to 7.8 s per answer, 10,394 tokens in and 1,964 out, $0.015162. All results valid, right rubric stamp, marks weighted correctly. No plan: held, no call. Fourth request of the day: held (`limit_day`), no call.
  - Open points found there (drafting without a plan, 80.29 saved as 80): fixed in step 2.1 below, on staging.
  - One dispatch call failed with `Error in the HTTP2 framing layer`; the next minute's call worked.
  - QA centres `qa-app80-a` and `qa-app80-b` are still there, AI off and no plan. **Keep them** for the regression checks of 0081 (founder, 2026-12-23).
- Behaviour change: a mentor's AI request now needs the centre's automatic assessment to be on and an AI plan, because it uses the plan's budget. The old button worked without either.
- The unexplained SQL suite failure: tests gave the worker a 1 ms time budget, so when the clock ticked before the first look at the queue it rightly claimed nothing. The tests now use a real budget, `run.sh` prints the details of a failure, and the concurrency scripts use private temp folders. No product bug.
- Checked: `test:ts` 197, tsc, eslint, build, SQL suite in both shapes (telegram 5, assessment 12), the DB test 40 times in a row without a failure (2 of 24 failed before the fix), signed-in E2E 39/39 (fake AI, local stack).

## Sprint A2 step 2.1: AI cost protection and exact scores (same branch, 2026-12-23, not merged)
- **Migration 0081 and app `62e5d3d` are on staging since 2026-12-23, not on production.** Tested there with the real AI for $0.047359 (results in `docs/ASSESSMENT-STAGING.md`). Real audio was not tested: staging has no Fish key.
- **Before production:** the AI cost blockers in `docs/SECURITY.md` (next section).
- Every paid AI call of a centre needs an active plan with that feature, and reserves its largest cost from one monthly budget before the provider is called (`docs/ASSESSMENT-ENGINE.md`). Only Jamy admins set plans, features and end dates.
- Approving without a change keeps the exact score and is `approved`; `override` only when the score or band changed.
- New: "Write it yourself" (`/homework/new/write`), because the assignment editor used to open only after an AI draft.
- For the founder: which plans include drafting, uploads and audio; the Fish price; whether Jamy's own AI (`/platform`) needs a money cap.
- Two old SQL tests failed between 19:00 and 24:00 UTC (Tashkent is already on the next day). Tests only, fixed.
- Checked: `test:ts` 204, tsc, eslint, build, SQL suite in both shapes (section 79; races, rollback and re-apply in `25_ai_cost_protection.sh`; telegram 5, assessment 12), signed-in E2E 45/45 (fake AI, local stack).

## AI cost blockers (same branch, 2026-12-23, not merged)
- **Migration 0082 is on no server.** Next: the founder's approval to put 0082 and its app on staging, with one written and one spoken answer marked by the real AI (`docs/ASSESSMENT-STAGING.md`).
- Fixed: Jamy's own AI budget ($20 a month at first), at most one repeat of a lost marking call, a price ceiling on every OpenRouter request, hourly cost alerts with OpenRouter's figure beside ours, raised budgets wake waiting marking.
- **Open:** real audio (staging needs a Fish key), spending limits at OpenRouter and Fish, the Telegram secrets for alerts.
- Checked: `test:ts` 207, tsc, eslint, build, SQL suite in both shapes (section 80; races, rollback and re-apply in `26_ai_cost_blockers.sh`; telegram 5, assessment 14), signed-in E2E 46/46 (fake AI, local stack). The real AI and the real OpenRouter figure have not been tried with 0082.
- Next in this sprint, after approval: step 3, Full Writing (Task 1 with its chart, Task 2 counted twice).

## Exact next task
1. **V1 step 4, in-app notifications:** built on the branch (0022 triggers; a bell in the student and parent portals; translated text). With the owner's go-ahead: apply 0022, then merge.
2. Then V1 step 5: Click payments (with a provider interface so Payme and Uzum can follow). This needs Click merchant credentials and a sandbox.
