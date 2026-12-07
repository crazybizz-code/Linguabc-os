# Teacher payroll: plan for sign-off

CRM plan, phase 1, item 2. **Built 7 Dec 2026** on `claude/payroll` (migration 0049, worktree `~/Developer/Linguabc-os-payroll`), stacked on `claude/merge-rehearsal` plus PR #37 (expenses, 0034). Firdavs's decisions on the open questions are at the end.

## What the owner gets

At the end of each month the owner opens Payroll, sees one line per teacher with the amount and how it was worked out, fixes anything that looks wrong, and approves. Approving locks the month and posts one salary expense per teacher, so the cash result in PR #37 includes salaries without anyone typing them twice. Each teacher can see their own payslip and nobody else's.

## Pay rules

Each teacher has one active rule at a time. A rule change starts on a date and keeps the old rule for earlier months, like fee changes (0045).

| Rule | Worked out from | Example |
|---|---|---|
| Fixed monthly | nothing; same amount each month | 4,000,000 UZS |
| Per lesson held | lessons with status `held` where `lessons.mentor_id` is this teacher | 60,000 UZS × 26 lessons |
| Per student | active students in the teacher's groups on the 1st of the month | 150,000 UZS × 24 students |
| Share of fees paid | cash actually paid (net of refunds) that month on invoices for the teacher's groups | 40% of 9,600,000 UZS |

A rule can also add a fixed base to any of the other three (for example 1,500,000 UZS plus 30% of fees paid). Other mixes can wait until a centre asks for one.

A lesson becomes `held` when attendance is marked (`mark_attendance`, 0003). Each lesson stores its own teacher, so a cover teacher who marks attendance is paid for that lesson and the usual teacher is not. A lesson nobody marked does not count, which gives teachers a reason to mark attendance on time.

For "share of fees paid", credits (0048) do not count, because no cash came in. If a payment is refunded in a later month, the refund lowers that later month's base, so an approved month never changes.

## Adjustments

The owner can add a bonus or a deduction to a teacher's month, with a reason, before approving. Each adjustment is its own row and is never edited, following the rule for payments and credits.

## Approving a month

Draft: numbers are worked out live and can change as attendance and payments come in.

Approved: the owner approves. The amounts, the counts behind them and the rule used are copied into a payslip row that never changes. One expense per teacher is posted in the `salaries` category with the payslip linked.

Reopening: a mistake found after approval is fixed with an adjustment in the next month. This keeps the expenses ledger in PR #37 append-only.

## Who sees what

| Role | Sees |
|---|---|
| Owner | every teacher, every month; sets rules; approves |
| Admin | open question 3 |
| Mentor (teacher) | their own payslips, approved months only |
| Student, parent | nothing |

## Tables (draft)

- `pay_rules`: teacher, kind, amounts, base, `starts_on`, who set it. Never edited; a new row replaces the old one from its start date.
- `pay_adjustments`: teacher, month, amount (plus or minus), reason, who added it.
- `payslips`: teacher, month, rule used, counts (lessons, students, fee base), adjustments total, amount, approved by and when, linked expense. Written only by `approve_payroll(center, month)`.

All three carry `center_id` with composite foreign keys, like every other table.

## Depends on

PR #37 (expenses, migration 0034) has to be merged first, because approving a month posts expenses. Payroll can be built and tested on a branch stacked on it before that.

## Decisions (Firdavs, 7 Dec 2026)

1. All four rules, each with an optional fixed base, plus "not paid". Still to check with pilot centres.
2. A payslip belongs to the calendar month the work was done, in the centre's time zone. Approving the current month before it ends is allowed, with a warning.
3. Owner and admins both see payroll and prepare it (rules, bonuses, deductions). Only the owner approves. An admin cannot change their own pay.
4. How "per student" counts is chosen per rule by the owner or admin: students in the group on the 1st, by days in the group, or by share of the month's held lessons attended.
5. Teachers see their live draft as well as approved payslips.

## What was built

- `pay_rules`, `pay_adjustments`, `payroll_months`, `payslips` (0049). Rules, approvals and payslips are never edited; adjustments can only be voided before approval.
- `payroll_month(center, month)`: every line for owner and admins, the caller's own line for anyone else on the staff.
- `approve_payroll(center, month)`: owner only; one payslip per line, one `salaries` expense per positive payslip (spent on the last day of the month, or today if earlier), an in-app notice to each teacher. Later months cannot be approved out of order.
- Pages: `/payroll` (owner and admins: month view, set or change a rule, bonus or deduction, approve; staff not yet on the list are added with "Add a staff member"). Teachers get "My pay" on the same URL.
- Per-lesson pay uses the lesson's own teacher (`lessons.mentor_id`, falling back to the group's mentor). Per-student and fee-share use the group's current mentor.
- SQL section 49 covers every rule and counting mode, roles, locking and immutability; the rollback restores the schema exactly. Clicked through on the local stack as owner, admin and teacher (phone width too), including approval and the Finance totals.

Added later on 7 Dec (same migration, still unapplied):
- **A rule per group.** A teacher's general rule covers all their groups; a group can have its own rule that wins for that group (for example 40% in an IELTS group, a fixed 500,000 for a kids' group). The general base is paid once; a group rule's base once for that group. Payslips keep a per-group breakdown.
- **Owner switch,** `centers.payroll_enabled`, off by default. While off, admins and teachers don't see Payroll or My pay and every payroll RPC refuses; the owner sees what it does and a button to switch it on. Switching off deletes nothing.

Still open for centres to tell us: percentage of fees billed (not only paid), pay by lesson length, tiered percentages.

Known gap: `expenses` (PR #37) refuses every DELETE, so a QA centre with expenses (including payroll ones) cannot be deleted. Its guard should allow centre deletion the way 0045/0048/0049 do.
