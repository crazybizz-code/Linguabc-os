# CRM plan

_Written 2026-12-01. Owner of this plan: Firdavs (CRM side). Sources: code audit of `main` and PRs #36–#43, competitor research (ModMe, AlfaCRM, Moyklass, Hollihop, EduTizim, Darslinker), and research on payments, fiscal receipts, SMS and data law in Uzbekistan._

## Position

ModMe is the local leader (since 2020, 330+ centres by 2023, six billing modes, seven payroll formulas, leads, SMS, telephony). We will not win by copying its feature list. We win on four things it does badly or not at all:

1. **Money that collects itself.** Parents pay from a link in Telegram (Click/Payme), the payment lands on the invoice automatically, and debts are chased without a cashier. ModMe mostly records payments typed in by a cashier.
2. **Telegram first.** Attendance, debts, schedule changes and results reach parents free through the bot. SMS only as a fallback. ModMe's bot only reports to the owner.
3. **Billing you can check.** Every charge, discount, refund and teacher's pay shows how it was calculated. Our ledger is append-only. (The 8 Dec research found no review text backing an earlier claim here that balance errors are competitors' worst complaint, so it was removed.)
4. **Results next to money.** The owner sees bands, attendance, debts and churn per group and teacher on one page. No local CRM links billing to learning results.

Not now: IP telephony, call recording, a 9-role permission system, an AI chat assistant. (Gamification moved in after the 8 Dec market research: `research/reports/Uzbek learning centre software.md` in the main checkout.)

## Where the CRM stands (1 Dec 2026)

Done on `main`: branches, courses, groups with weekly timetable and clash checks, student wizard, attendance, monthly invoices (manual button), payments desk with receipts, in-app payment reminders (daily cron), staff invites, reports, parents page.

In open PRs, waiting for review and migration approval: Telegram bot for parents (#36), expenses and cash result (#37), edit and transfer students, timetable changes (#38), mentor KPIs (#39), owner settings (#42).

Missing for a real centre: lessons stop after 12 weeks, no refund or void screen, no automatic monthly billing, no way to put an existing student or lead into a group, no debtor list across months, no teacher payroll, discounts fixed at enrolment, no leads pipeline, no Excel import, no online payments, no SMS.

## Phase 0: pilot-ready (now to 9 Dec)

| # | Task | Status |
|---|---|---|
| 0.1 | Lessons keep coming after 12 weeks (daily job, migration 0040) | Built on `claude/rolling-lessons`, tests pass |
| 0.2 | Refund and void screen for the owner, with a reason (0041) | Built on `claude/refund-void` |
| 0.3 | Automatic monthly invoices on the 1st (daily job), with a setting to turn it off (0042) | Built on `claude/auto-billing` |
| 0.4 | Add an existing student or lead to a group from Student 360 | Built on `claude/enroll-existing` |
| 0.5 | Debtor list across months, filter by group, export | Built on `claude/debtor-list` |
| 0.6 | Payments page cut off at 1,000 rows | Built on `claude/payments-fixes` (2 Dec), checked on the local stack with 1,200 students and PostgREST capped at 1,000. The "Pending" vs "Partial" label is already fixed in PR #38 |
| 0.7 | Other staff pages cut off at 1,000 rows (Students, Parents, Dashboard, Branches, Groups, Attendance); staff error page | Built on `claude/row-cap-pages` (2 Dec), on top of `claude/payments-fixes` |

Review (2 Dec). An independent agent reviewed 0.1–0.6 and found no tenant or role hole. It found money and data problems, all now fixed on the same branches:
- auto-billing was on by default for existing centres. It is now off for them and on for new ones.
- auto-billing could double-bill a transferred student in a race. This was reproduced with two sessions and is now fixed with a row lock.
- A hand-added lesson could stop lesson generation.
- Skipped lessons were silent. Owners and admins now get a notice.
- The one-argument `void_invoice` skipped the reason. It now refuses.
- Returning students kept the `left` status (new migration 0043).
- The fee preview differed from the charge.
- The debtors page showed "no debtors" when a query failed.
- The month total used UTC instead of Tashkent.

Second review (2 Dec). A second independent agent re-checked the fixes. Its findings, all fixed the same day:
- The 0040 backfill mishandled groups whose lessons had run out. This was reproduced, then fixed and checked on the pre-0040 schema.
- `generate_lessons` with a range months ahead moved the watermark.
- The skipped-lessons notice was in English only.
- The "Bill <month>" button had the same double-billing race as the job. It now takes the same lock, and both loops run in id order.
- The fee preview could be 1 UZS off the charge. It now uses exact integer rounding, checked against Postgres on 10,001 cases.
- Last-payment dates were shown in UTC.

A third agent reviewed `row-cap-pages`. It found no blockers; its fixes are in that branch.

Merge order:
1. payments-fixes, then row-cap-pages.
2. debtor-list (switch its paging to `paging.ts`).
3. refund-void (add `receipt_no, refund_of` to the chunked payments select).
4. auto-billing.
5. After #38: enroll-existing and rolling-lessons. Also change #38's test to `void_invoice(id, reason)`.

Every branch conflicts in `uz.ts`, `ru.ts` and the end of `10_access_and_flows.sql`; renumber the test sections when merging. Migrations to apply to production, in order: 0040, 0041, 0042, 0043.

Merge rehearsal (2 Dec): `claude/merge-rehearsal` (worktree `~/Developer/Linguabc-os-merge`) merges all seven branches in this order. The only conflicts were in the i18n files and the test file, where both sides are kept, plus `payments/page.tsx`, `actions.ts` and `students/[id]/page.tsx`, resolved by hand. The auto-billing test needs `void_invoice(id, reason)` once refund-void is in. The full SQL suite, type check and lint pass on the combined code. Use its conflict resolutions when merging for real.

Pushed (2 Dec): all `claude/*` branches are on GitHub; `main` is unchanged, so Yodgorbek's version stays for comparison. No PRs yet.

Leads (2 Dec): the database part of the pipeline is on `claude/leads` (migration 0044, worktree `~/Developer/Linguabc-os-leads`). It follows the recommendations in `docs/LEADS-PLAN.md`.

Leads pages (3 Dec): Firdavs signed off the design. `claude/leads` now has the board and list (`/leads`), the lead card (`/leads/[id]`: notes, stage, trial booking, mark lost, enrol) and the report (`/leads/report`). Owners and admins only.

Preview (3 Dec): `claude/merge-rehearsal` now also merges `claude/discounts` and `claude/leads`. The full SQL suite, type check and lint pass. Two test fixes came out of it: the lessons test failed when run on a Thursday (fixed on `claude/rolling-lessons`), and the leads test now uses its own group. Migrations to apply to production, in order: 0040 to 0045.

Still open:
- Owners must switch automatic billing on after 0042. Decide with each pilot centre.

Groups attendance (5 Dec): the Groups page now reads one row per group from a new view, `group_attendance` (migration 0047, branch `claude/group-attendance`, on top of `claude/merge-rehearsal`, which now includes it). The full SQL suite, type check and lint pass; rollback and re-apply checked. Migrations to apply to production, in order: 0040 to 0047.

Credits (6 Dec): one-off credits on an invoice are built on `claude/credits` (migration 0048), on top of `claude/group-attendance`; `claude/merge-rehearsal` now includes both. A credit lowers what is owed without cash and is undone with a reversal row. Balances, the debtor list, reminders and the parent bot count credits; cash reports do not. SQL section 48 passes, the rollback restores the schema exactly, and the Student 360 flow was clicked through on the local stack. Migrations to apply to production, in order: 0040 to 0048.

Payroll (7 Dec): built on `claude/payroll` (migration 0049), on top of `claude/merge-rehearsal` with PR #37 (expenses, 0034) merged in, since approving a month posts salary expenses. Full SQL suite, type check, lint and build pass. Migrations to apply to production, in order: 0034, 0040 to 0056.

Needs Yodgor and production approvals: merge order in `docs/INTEGRATION-PLAN.md` (PR #41) for #38, #37 and the Telegram stack (#36).

## Phase 1: features centres pay for (December to January)

1. **Leads pipeline.** Source (Instagram, Telegram, referral, walk-in), stages (new, contacted, trial booked, trial attended, enrolled, lost with reason), next follow-up date, trial lesson booking, conversion report by source.
2. **Teacher payroll.** Built 7 Dec on `claude/payroll` (0049), stacked on merge-rehearsal plus PR #37; decisions and details in `docs/PAYROLL-PLAN.md`. Formulas: fixed monthly, per lesson held, per student, % of fees actually paid in the teacher's groups. Monthly payslip from attendance and payments, posted as an expense.
3. **Discounts.** Change a discount after enrolment, sibling and family discounts, one-off credits as ledger rows (never edits). Changing a fee or discount after enrolment, with a reason and history, is built on `claude/discounts` (migration 0045, 2 Dec). One-off credits are built on `claude/credits` (0048, 6 Dec). Sibling and family discounts beyond a fee change are still to do.
4. **More billing modes.** Built 7 Dec on `claude/billing-plans` (migration 0050), stacked on `claude/payroll`. Every enrolment still starts monthly; Student 360 → "Change billing plan" moves it to:
   - **Lesson package:** N lessons for a price. Package 1 is invoiced when the plan starts; the next one automatically when the student has 2 lessons left (centre setting, 0–10). Which lessons count is a centre setting: every held lesson, held except excused absences (default), or only attended. Student 360 shows lessons left.
   - **Whole course:** one price, as one invoice or 2–12 monthly instalments, all issued at the start.
   - **Back to monthly.**
   Switching voids unpaid invoices from the start month on, with the reason; invoices with money are kept and the owner is told to refund or credit them. Monthly billing, auto-billing and "Bill <month>" skip students on other plans; a fee change on them is refused. Labels ("Package 2 · 12 lessons", "Course · payment 1 of 3") on Payments, Debtors, Student 360 and the parent portal. SQL section 50, rollback checked, clicked through on the local stack. Lead call-back reminders: built 7 Dec on `claude/lead-reminders` (0051), stacked on billing-plans; daily 09:00 in-app notice per staff member. Not yet: the Telegram bot's invoice text still says the month; plan choice in the enrolment wizard (today it's set right after).
5. **Excel import** of students, parents and groups, through the existing RPCs so every rule still applies. Students and parents are built on `claude/excel-import` (migration 0046, 3 Dec), on top of `claude/merge-rehearsal` because it needs 0041–0045. Groups are still created by hand.

## Gamification (8 Dec)

Coins v1 built on `claude/gamification` (migration 0052), stacked on `claude/lead-reminders`. Off until the owner switches it on. Automatic coins for attendance (present), homework on time and scored at the bar, released mocks, and a personal best of +0.5 band per skill (first mock is the baseline; the same mock version again earns nothing). Teacher awards capped per week with a reason; staff deductions and corrections as ledger rows. Prize shop run by the centre; students request, staff hand over or reject (coins and stock back). Monthly ranking inside each group; classmates see first names only; no bottom list. Pages: `/coins` for staff and teachers, `/student/coins`. SQL section 52; rollback checked; clicked through as owner, teacher and student. Next: study-week streaks with freezes, the weekly parent report in Telegram, coin expiry and fee-discount prizes.

The auto-billing test (section 42) assumed the due day is never before the start date; it failed from the 8th of each month. Fixed on `claude/gamification`; the older branches still carry the old line.

## Built 8 Dec (each branch stacked on the one before)

| Branch | Migration | What |
|---|---|---|
| `claude/discount-rules` | 0053 | Owner-defined discounts ("Sibling 10%") picked in Change fee; brothers and sisters shown on Student 360 (shared parent login or phone) |
| `claude/group-import` | 0054 | Import groups with their weekly timetable from Excel/CSV; days as "Du/Chor/Ju", "Пн-Ср-Пт", "toq kunlar"; missing courses created; CSV title-line bug fixed |
| `claude/multilevel` | 0055 | Multilevel (0–75, CEFR) mock sessions: teachers enter scaled scores, overall and level computed (B1 38, B2 51, C1 65); own table on progress pages; personal-best coins at +4 |
| `claude/weekly-report` | 0056 | Saturday 10:00 report per child to parents (lessons, homework, coins, mock); Telegram kind added; owner switch in Settings; new pg_cron job `weekly-reports` |
| `claude/enrol-plan` | none | Add student: choose monthly, package or whole course in the form |
| `claude/streaks` | 0057 | Study-week streaks: a week counts when the student attended a lesson and handed in all homework due on time; weeks without lessons are skipped; 2 free misses a month; +15 coins at week 4, +30 at week 8 and every 4 after; shown to students and in staff rankings; pg_cron `study-weeks` |
| `claude/coin-prizes` | 0058 | Unspent coins expire after 6 months (oldest spent first; owner sets 0 to 24); students see what expires next. Fee-discount prizes: handing one over credits that percent of the newest unpaid invoice; at most 10% a month per student (owner sets up to 50); pg_cron `coin-expiry` |
| `claude/ai-feedback` | 0059 | In homework review, the teacher asks the AI for a band per IELTS criterion and a feedback draft, edits it and saves. Nothing from the AI reaches the student unless a teacher saves it. Counts under the existing AI limits |

Not yet: AI scoring for speaking (needs audio recording in homework first), online Multilevel tests (needs official conversion tables).

## Phase 2: collect money online (January to March)

Needs our LLC and a lawyer first (see Business tasks).

1. **Each centre connects its own Click and Payme account.** We never hold centres' money: that needs a Central Bank licence. Keys stored encrypted, server-side only.
2. **Pay link** in the Telegram bot and in reminders; the provider's webhook writes the payment through `record_payment`.
3. **Fiscal receipts.** Each payment carries the centre's ИКПУ code and VAT setting; we keep the provider's receipt link. A centre without fiscal setup cannot switch online payments on.
4. ~~SMS fallback through Eskiz.~~ Dropped 9 Dec 2026 (Firdavs): parents are reached through the Telegram bot only.
5. **Debt ladder.** Telegram reminders with the pay link, on a schedule the owner sets.

Payme has a sandbox (test.paycom.uz); start there. Click and Uzum list none.

Payme built 9 Dec 2026 on `claude/payme` (0066): each centre's own cashier, key encrypted with `PAYMENT_KEYS_SECRET`, endpoint `/api/payme/<centre id>`, Pay button in the parent and student portals. Tested with SQL tests and imitated Payme calls on the local stack; still to do: one run through Payme's sandbox tests with a real test cashier, a pay link in the Telegram bot, Click.

## Phase 3: owner intelligence (from March, once real data exists)

Churn alerts (absences, unpaid invoices and falling scores together), retention and lifetime value per group and teacher, results next to revenue on the owner dashboard.

## Business tasks (not code)

- Register the company (LLC). Needed for Payme, Eskiz and contracts.
- Register our database at pd.gov.uz. Get a lawyer's view on hosting in Frankfurt under the March 2026 amendment to the personal data law. Keep a plan to move to UzCloud. Store no biometric data.
- Ask an accountant for the ИКПУ code and VAT treatment of language courses.
- Pricing to test: per active student, monthly, no 3-month minimum, free under 30 students. ModMe's Start plan works out at about 5,000 UZS per student per month.

## Rules for this work

- One branch and PR per task. Each schema change is a new numbered migration with a rollback script and a test section.
- A migration is applied to production before its PR merges, because merging deploys at once.
- Nothing touches production without a founder's explicit go-ahead.

## Measures

Per pilot centre, weekly: share of invoices paid by the due date, debt older than 30 days, leads converted to paying students, minutes the admin spends on billing, parents reached in Telegram.
