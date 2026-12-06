# Teacher payroll: plan for sign-off

CRM plan, phase 1, item 2. Nothing here is built yet. Firdavs decides the open questions at the end, then the database part goes on a branch with tests, the same way leads went (`docs/LEADS-PLAN.md`).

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

## Open questions for Firdavs

1. Which rules do the pilot centres actually use? The four above are my guess and have not been checked with any centre. Ask on visits or add a question to the owner survey.
2. Do centres pay teachers on the last day of the month, or in the first days of the next month? This sets the month a payslip belongs to.
3. Should admins see and prepare payroll, or only the owner? Salaries are sensitive; my default is owner only, with admins seeing nothing.
4. For "per student", should a student who joined or left mid-month count in full, by days, or by lessons attended? My default is the count on the 1st, because it is simple and teachers can check it.
5. Should teachers see their draft for the current month, or only approved payslips? My default is approved only, so a teacher never sees a number that later drops.
