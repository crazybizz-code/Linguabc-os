# Security

The database is the security boundary. The Next.js app reads and writes with the signed-in user's session. `src/proxy.ts` only refreshes the session and redirects signed-out visitors, and the UI hides things only for convenience.

## Pre-launch blockers
Confirmed by the owner on 2026-11-19. Both must be fixed before V1 goes live.

1. ~~**Unused invite codes never expire.**~~ **Fixed in 0023** (applied to production on 2026-11-20): codes last 14 days, `accept_invite` and `invite_preview` refuse expired codes, and `reissue_invite` gives a fresh code and cancels the old one.
2. **Fixed in 0024** (applied to production on 2026-11-20): a mentor reads a key only for work they wrote or work set for a group they teach, and only owner, admin and academic manager may write the table directly (the homework functions write keys as definer). SQL section 24. ~~**Answer keys are visible too widely.**~~ `assignment_keys` can be read and written by staff and by **every mentor in the centre** (`app.has_role(center_id, '{mentor}')`), not only the mentor of the group the work is set for. Fix: limit mentor access to assignments they created, or that are set for groups they teach. Add a test where a mentor from a different group gets nothing.

### AI cost: production release blockers (2026-12-23)
Four of the five are fixed in the code (migration 0082, **on no server yet**). Production needs 0081, 0082 and the app together, and blocker 4 closed or accepted in writing by the founder.
1. **Jamy's own AI has a money cap: fixed.** Tests, podcasts and recordings under `/platform` share one monthly budget, $20 until a Jamy admin changes it on `/platform/ai`. It cannot be empty, 0 stops them, and each request reserves its largest cost first (`claim_admin_ai_request`). A stolen Jamy admin account can still raise it, so keep a spending limit at the providers.
2. **A crash is billed at most twice, never three times: reduced.** Each marking call is registered before it is sent (`assessment_call_start`). If its answer is lost (crash, timeout), that call stays counted at its reservation. The question is asked once more in that job, then the job stops for the mentor (`calls_lost`). The providers have no idempotency key, so a second bill for one lost call cannot be ruled out. A mentor who asks for the work again starts a new job.
3. **Real cost cannot pass the reservation for text: fixed.** Every OpenRouter request carries a price ceiling (`max_price`, $2 in and $7 out per million tokens), and the reservation is that ceiling for the request's size. OpenRouter documents that a dearer request is refused before it runs. The size is estimated from the text and the limit is set for the answer. **Not proven for spoken answers:** the documents do not say how the ceiling treats audio tokens, and the ceiling has not been tried against the real service yet. A cost above its reservation raises an alert.
4. **Real audio is untested, and its cost is computed, not reported: open.** Staging needs a Fish key for one short recording, compared with Fish's usage page. Whether Fish bills failed requests is not documented.
5. **Alarm: fixed.** Every hour the database looks for a budget (centre or Jamy) at 80% or 95%, 3 or more unknown costs in a day, a cost above its reservation, and OpenRouter's monthly figure more than $1 and 10% away from ours. Alerts show on `/platform/ai` and go to the operations Telegram chat of 0074. **Until its two vault secrets are set they show only on the page.** OpenRouter's figure is read once a day by the retention task, and by "Check now". Fish has to be compared by hand.

Also fixed in 0082: a raised budget or limit, a changed plan or a new price wakes the marking that waited for it.

Before launch: set a spending limit on the OpenRouter key and at Fish (the last line of defence if our own count is wrong), and remember that centres without a plan lose AI drafting the moment 0081 is applied.

## Tenant isolation
- Every business row has `center_id`.
- Child tables reference parents with composite `(id, center_id)` foreign keys, so a row can't point into another centre even by mistake.
- RLS hides other centres completely. The SQL suite checks two centres against each other: section 5, "who sees what".
- Only the Jamy library is shared across centres:
  - published `library_items` can be read by any signed-in user;
  - Homework for chosen students is visible to them, their parents, the group's mentor and staff, not to the rest of the group; `submission_attempts` follow the submission; `assignment_drafts` (with answers) are read by their author only (0099).
  - `library_answer_keys` is read by Jamy's administrators only (0098). An academic manager or mentor gets one item's answers through `library_item_key`, if Jamy opened the Library for their centre (`center_library_access`, `platform_set_library_access`). Other centres can set 10 different items as homework and see the answers of those in `assignment_keys`.
- New tables must include `center_id`, composite foreign keys and RLS. Revoke `anon`.

## RLS
- RLS is on for every table. Helpers live in the private `app` schema as `security definer` functions with `search_path = ''`.
- Views use `security_invoker = true`, so they run under the caller's RLS.
- Tables without a write policy can't be written by API users. Writes go through RPCs, which re-check the role.
- PR #9 found a NULL-comparison hole in a permission check: a user from another centre would have passed it. When writing `security definer` functions:
  - compare against a value you know isn't NULL;
  - `forbid()` when lookups find nothing;
  - add a cross-centre test.

## Role authorisation
| Check | Who |
|---|---|
| `is_admin` | Owner, admin. Money and personal data. |
| `is_staff` | Owner, admin, academic manager. Reading academic results, and centre operations. |
| `is_academic_manager`, `can_author`, `can_teach_group`, `can_mark_submission`, `can_run_mock` | Academic writes: the academic manager, or the group's mentor (0079). Never owner or admin. |
| `can_schedule_mocks`, `can_invigilate` | Booking and invigilating mocks: admin, academic manager, the session's examiner or the group's mentor (0079). |
| `can_adjust_coins` | Manual coins: an academic manager the owner has authorized (`coin_adjusters`, `set_coin_adjuster`; 0079 C1). A reason of 10+ characters; granting, withdrawing and every adjustment are audited. |
| `set_assessment_settings` | AI marking on/off and auto-release: owner or academic manager, not the admin (0079 C3). |
| Mentor | Own groups and their active students only (`is_mentor_of_group`, `is_mentor_of_student`) |
| Owner only | Invite or change owners and admins (`invite_member`, `set_member_status`); refunds |

**One active role (0079).** Every check above uses the caller's *acting* membership (`app.acting_membership()`), never the union of all their memberships. The choice is stored per signed-in session (the JWT's `session_id`) by `set_active_membership`, which accepts only the caller's own active memberships. With no choice, the most senior membership acts. The cookie in the app is only a preference. Details and the full table: `docs/ROLE-SEPARATION.md`.

**No self-promotion (0079 C2).** An admin can invite mentors and academic managers, but `accept_invite` refuses a mentor or academic manager invite for a person who holds an admin membership in that centre unless the owner created the invite. Otherwise an admin could invite themselves, switch roles and mark work.

A few specific rules:
- **Mentor drafts:** AI and upload drafts from a mentor need approval by a manager.
- **Mocks:** results are entered and released by the academic manager or the session's mentor examiner. Admins book and invigilate (attendance and `mock_incidents`), and never enter scores. The examiner must be a manager or the group's own mentor.
- **Answer keys** (`assignment_keys`) can be read and written by staff and by **any mentor in the centre**, not only the group's mentor. This is a pre-launch blocker (see above). Students never get the key until they submit, and then only through `my_homework_result`.
- **Marking** happens in Postgres. The browser never sees the key while the student is working, and it never computes marks.

## Student 360 privacy
- `student_overview` is a `security_invoker` view:
  - staff see every student in their centre;
  - mentors see only their own students;
  - students and parents see only their own record.
- The Payments tab and every money figure need `can_see_finance`: owner, admin, the student, or their parent. Academic managers and mentors never see money.
- Personal data writes (`guardians`, and so on) are limited to owner and admin.

## Parent–child access
- A parent's access comes only from `guardians.membership_id` → their membership (`app.my_student_ids()`). They see exactly their linked children: attendance, homework, results, invoices, receipts.
- Families see the mentor's name through `group_mentor_name()`, which is gated by `can_see_group`. They don't read staff memberships.
- Verified on live (PR #8): parent B opening parent A's receipt gets a 404.

## Two-step sign-in (MFA)
- Optional TOTP (authenticator app) through Supabase Auth MFA, turned on per person on the staff Profile page.
- Once on, `requireSecondStep` (staff and portal contexts) sends an `aal1` session to `/mfa` until the code is entered.
- Limit: the database does not yet require `aal2` (RLS reads no `aal` claim), so a stolen password plus a hand-made API call could still read data under RLS. Adding `(auth.jwt()->>'aal') = 'aal2'` checks for people with a verified factor is a follow-up.

## Invite security
- **Codes:** 6 random bytes as 12 hex characters (`gen_random_bytes`), single-use. Redeeming one sets `invite_code = null` and binds the membership to the signed-in user.
- **Expiry (0023):** a code is good for 14 days (`invite_expires_at`). Expired codes are not shown on `/join` and can't be redeemed. Whoever may issue the invite can reissue it (`reissue_invite`: owner or admin, and only the owner for owners and admins); the old code stops working at once.
- **Issuing:** only owner or admin can issue invites, and only the owner can invite owners or admins.
  - A student invite must point to an existing student without a login.
  - A parent invite must point to an existing guardian without a login.
- `/join` shows only the centre name and role (`invite_preview`).

## Password recovery for students without an email (0095, hardened in 0097)
For a student who joined with a phone number and no email. Everybody else resets by email.
- **The proof is the student's own Telegram.** The student connects it from their profile while signed in, and has to type their password. The centre can't do it for them, see which one it is, or change it. A parent's Telegram or portal is no substitute: the centre hands out those links. Student and parents with an account are told when it is connected.
- **Who starts a reset:** the owner or an administrator of the student's own centre, saying how they made sure who it is. They get no link and no code: `start_password_reset` returns only an id, and `send_password_reset` (server key only) makes the code once and gives it to the bot. A phone number proves nothing by itself.
- **No way round:** no Telegram connected, bot not set up, or Telegram refuses the message: there is no link, and the page says so.
- **For whom:** only a login that is a student of this centre and nothing else. With any other membership (also a former one), another centre or Jamy admin rights it is refused at every step.
- **The link:** 128 random bits after the `#`, so it reaches no server log. Once, 15 minutes, and only together with the phone number of the login; dead after five wrong numbers. A new reset or another Telegram cancels it. Only the hash is stored. At most 5 a day for a login and 50 for a centre.
- **Sessions:** using the link deletes every session of the login, before and after the password is set. Refresh tokens go with them.
- **Access tokens of an ended session are refused at once,** for everybody, not only after a reset: `app.aal_ok()` (asked by every table's `aal_required` policy, storage and `app.current_uid()`) checks that the token's `session_id` is still in `auth.sessions`. Signing out ends this device's session only; "Sign out on all devices" (profile) and a recovery end all of them, at once. New tables need `aal_required`, and new functions `app.current_uid()`, never `auth.uid()`; the SQL suite checks both.
- **A login stays with its student:** once a student has a login, nobody signed in can take it off the record and invite somebody else instead (trigger `students_login_kept`).
- **Records:** audit log `password_resets` (issue, send, not_delivered, wrong_phone, claim, release, use) and `recovery_channels` (connect_start, connect), without codes, tokens or chat ids. Student and parents are told when the password changes.
- **What it cannot stop:** somebody who already knows the student's password (for example staff who typed it when the account was made) can connect their own Telegram; the family is told. Whoever holds the student's unlocked Telegram gets the link. Links to files already opened (signed addresses) work until they run out by themselves.

## Logins made by Jamy (0113)
- A student with a temporary password can read and do nothing until they choose their own: `app.aal_ok()` says no, in the database, so it also holds for direct Supabase calls. `my_login_state()` is the one answer they get.
- Passwords are never stored or logged by us: made in the app's server, kept as a hash by Supabase Auth, shown once.
- Only the owner can issue another one, only when Telegram can't help. It ends all sessions, tells the student and the parents, and is in `audit_log`.
- Details and limits: `docs/STUDENT-LOGINS.md`.

## Payments
- Whole UZS in `bigint`. Payme's tiyin conversion belongs at the integration boundary.
- Append-only ledger: payments can't be updated or deleted, even by the owner. Refunds are new rows, and only the owner can make them.
- A payment or refund can't be dated in the future, or in a month whose payroll is approved (0095, a trigger, so it holds for the API, Payme and the server's key too). Late money is recorded with today's date: it settles the old invoice and the teacher's share goes into the next payroll. Approved payslips never change.
- A lesson marked or corrected after its month was approved makes a pay adjustment in the next open month by itself (0096, triggers). It can't be removed by anyone, is in the audit log with who caused it, and is seen only by the owner, admins and the teacher it belongs to, like every adjustment.
- Receipt numbers are sequential per centre, advanced only inside `record_payment`. Overpaying is refused.
- `(method, provider_txn_id)` is unique, so provider retries are idempotent.
- No card data is stored. Click and Payme are still refused by the server, a leftover of the earlier V2 decision.
- Owner, admin, the student and their parents can read payments. Nobody else can.

**Online parent payments (V1, through Click; not built yet).** The flow is Parent app → Pay now → Click → payment verified → records updated. These rules apply to Click and to any provider added later:
- A payment counts only after the **server verifies it with the provider**, through the provider's signature or callback check. A browser redirect or any value sent by the client is never proof of payment.
- Verified payments are written through `record_payment`, with the provider's transaction id in `provider_txn_id`. Retries then don't create duplicates, and the append-only ledger and receipt numbering still apply.
- The parent pays only invoices of their own linked children. The amount comes from the invoice on the server, never from the client.
- Card details are entered on the provider's page and never reach Jamy.
- Provider keys and secrets are server-only environment variables.

## File uploads
- Worksheet uploads are a server action, open to staff and mentors (the role is checked in the database by `claim_ai_request`):
  - 4 MB limit;
  - allowed types are PDF (`%PDF-` magic bytes checked; pages counted by parsing the file, 12 or fewer; a file whose pages cannot be counted is refused), `.docx` (text extracted with mammoth), `.txt`, and PNG/JPEG/WEBP (extension and MIME both checked).
- Files are sent inline to the AI provider and **not stored**.
- The prompt tells the model to ignore instructions inside the file. The mentor edits every draft before saving, and `check_questions` validates the structure in the database.
- **No plan, no paid AI (0081).** Every paid call of a centre needs an active AI plan with that feature and room in the monthly budget, checked and reserved in the database before the provider is called. Only Jamy admins set plans. See `docs/ASSESSMENT-ENGINE.md`, "One gate for every paid AI call".
- AI limits are enforced in the database: 20 requests per user per hour and 200 per centre per day. Every request is logged in `ai_requests`.
- Library HTML is sanitised with `sanitize-html`: links get `rel="noopener noreferrer"` and iframes are sandboxed.
- **Library import** (0094): platform admins only, checked in the page, the action and the database. Imports are always drafts; publishing needs a review of exactly what is stored. Reports and errors carry no questions or answers. The repository is public: library files never go into it (`docs/LIBRARY-IMPORT.md`).
- **Platform admins** (`platform_admins`) can be added only from SQL, as the database owner. They write the Jamy library tests. Test keys and transcripts are readable by them alone, not by centre staff: anyone can register a centre, so staff-readable keys would leak mock answers.
- **Homework files** (0100) are in the private `homework-files` bucket: written by the centre's mentors and academic managers, read by its staff and mentors, and by a student or parent only through homework asked of them (a test's files only once it is open). A path of another centre is refused when an assignment is saved.
- **Library tests as homework** (0101): the page staff open never has the key; it stays in `library_test_keys` and in the centre's `assignment_keys`. A test chosen for an unfinished mock can't be set as homework, and a mock can't use a test its students had as homework. A student hears a Library recording only once the test is open.
- **Levels and mixed homework** (0102): accepted sentences and the script of a mixed homework are in `assignment_keys` only; students get them after handing in. A level release of the AI can only save marks for the level, a band release only bands.
- **Unused uploads** (0105): only the server's key can list or remove files; a Jamy admin only switches deleting on or off (audit log) and sees counts, never file contents. `app.file_in_use` reads every column that can hold a path as text, so a doubt keeps the file. While a file waits to be deleted, saving homework or an answer with it takes it off the list, and one that is being deleted can't be used any more.
- **Storage:** listening audio is in the private `listening-audio` bucket, one folder per centre (`{center_id}/…`). Storage policies (0017) keep each centre's files apart: staff and mentors of that centre can upload and listen; students and parents can listen only to audio set as homework for their group. Playback uses 2-hour signed URLs. Transcripts sit with the answer key.

## Secrets
- Server only: `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY`, the AI and voice keys (`.env.example`; `src/lib/ai/features.ts`).
  - Never prefix them with `NEXT_PUBLIC_`.
  - Never commit them. `.env*` is gitignored, and only `.env.example` is committed.
- The service-role client (`src/lib/supabase/admin.ts`) bypasses RLS. Its uses are listed here; don't add one without a reason written next to it:
  - `app/(auth)/actions.ts`: phone → email at sign-in and the phone check at registration.
  - Existing before 0078: the Telegram bot, support bot, audio-job callback and health check (see each route for its own checks).
  - **Assessment worker** (`src/lib/assessment/worker.ts`, branch with 0078): only the worker functions granted to `service_role` alone (`assessment_claim`, `_renew`, `_input`, `_complete`, `_fail`, `speaking_audio_due`, `_purged`) and the `speaking-answers` bucket. `assessment_input` never returns answer keys. Details: `docs/ASSESSMENT-ENGINE.md`.
  - **Speaking examiner** (`src/lib/speaking-exam/examiner.ts`, 0092): `claim_followup` and `save_followup` (service role alone; the page's action first finds the submission through the student's own session), one recording from `speaking-answers` for a claimed follow-up, and the private `examiner-voice` bucket with `examiner_clips`. Links to clips are made only after `start_exam` accepted the student.
  - **AI usage** (`src/lib/ai/usage.ts`): `finish_ai_usage`, so cost and tokens are written by the server. Users can no longer report their own AI cost (`finish_ai_request` is revoked from `authenticated` in 0078); an unknown cost is `NULL` with `cost_status = 'unknown'`, never 0.
- `ASSESSMENT_DISPATCH_SECRET` (Vercel) and the Vault secret `assessment_dispatch_secret` must match; `/api/assessments/dispatch` refuses anything else.
- The Supabase URL and publishable key are public by design, but they are **not** defaults: each deployment must set its own, and only `NEXT_PUBLIC_APP_STAGE=production` (never a Vercel Preview) may point at the production project. The check runs at build time and on every request (`src/lib/supabase/config-check.ts`); the server secret key must belong to the same project.

## AI providers
Which key, model and privacy rule each AI feature uses is decided in one file, `src/lib/ai/features.ts`.

- **Every OpenRouter request** carries `data_collection: "deny"` (no provider that trains on prompts) and a highest price. There is no second model. Each model may run only on the hosts named in `src/lib/ai/routes.ts` (`provider.only`).
- **Students' writing and voices, and uploaded worksheets**, also carry `zdr: true` (zero data retention). They never go through the Gemini API key, where a request cannot ask for that. If no provider qualifies, OpenRouter answers 404: nothing is sent elsewhere, and marking goes on hold.
- **Checked before every private request.** The app reads OpenRouter's public list of zero-retention hosts (`src/lib/ai/zdr.ts`, kept for an hour). A named host must be on it, without Safety Retention, at our price or below. Otherwise, or if the list cannot be read, nothing is sent.
- **What a request cannot guarantee.** OpenRouter has a class it calls Safety Retention: endpoints that keep prompts flagged for abuse (for Google models on Vertex, up to 90 days by Google's rules). Whether `zdr: true` includes them is decided by the *account's* privacy settings or a guardrail (`allow_safety_retention_google`), and self-serve accounts allow them unless told otherwise. So:
  1. open the OpenRouter privacy settings, or the guardrail on the three marking keys and the extraction key;
  2. choose: ZDR only, or accept Safety Retention for Google models (then say so in the privacy policy);
  3. send one paid test on staging. With ZDR only, no Gemini endpoint may be left, and marking stays on hold;
  4. set `AI_STUDENT_PRIVACY=confirmed`. Without it no student's work is sent.
- **Voice** (Fish Audio) gets listening scripts and the examiner's questions only, never students' work.
- **AI marks for speaking are off in the database** (0091), and so are AI follow-up questions (0092). Both are switched by a Jamy admin with a reason, in the audit log.
- **Azure Speech** can be reached only by the calibration script, never by the app (tested).

## Production QA rules
- The Supabase project is production and there's no staging.
- QA only in throwaway centres with a `qa-*` slug and users `qa.*@linguabc.test`.
  - Create them for the check and delete the centre and its auth users afterwards.
  - Never touch real centres; today that's `convora-5hqe`.
- **Check flows as a role in SQL**, the same way the test suite does. RLS and RPC checks apply exactly as in the app:
  ```sql
  select set_config('request.jwt.claims', '{"sub":"<auth user id>","role":"authenticated"}', true);
  set local role authenticated;
  ```
- AI agents don't type passwords into the production site. The owner signs in for visual checks.
- Before deleting, list exactly what will be removed. Delete only the agreed QA centre, and only after the owner confirms.
- **How to delete a QA centre:** deleting the `centers` row alone fails, because cascades run into `NO ACTION` membership foreign keys.
  - In one transaction, run `set local app.cleanup = 'on'` (fee history refuses deletes otherwise), then delete the centre's rows children-first: submissions → homework → keys → assignments → mock_incidents → … → memberships (`active_roles` rows go with their memberships). Leads (`lead_events`, then `leads`) go before students, since an enrolled lead points at its student. Then delete the centre, then its auth users (profiles cascade).
  - Fingerprint the other centres before and after, and roll back if anything changed.
  - `audit_log` is append-only and keeps its rows. That's by design.
- Don't apply migrations, deploy, or change live data unless asked.
