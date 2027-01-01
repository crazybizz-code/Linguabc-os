# A day is the centre's day

The database runs on UTC. Tashkent is five hours ahead, so **from 00:00 to 05:00 the database's "today" is still yesterday**, and on the 1st it is still last month. A date must always come from the centre's time zone.

## Use this
| Where | Today | The day of a stored moment |
|---|---|---|
| Postgres | `app.center_today_of(center_id)` | `(x at time zone c.timezone)::date` |
| The app | `todayISO()`, `monthStartISO()` | `localDateISO(x)` |
| Browser suites | `centreDay()` | `centreDay(0, Date.parse(x))` |
| SQL tests | `tests.today()` | |

Never `current_date`, `now()::date`, `x.slice(0, 10)` of a timestamp, or `toLocaleDateString` without `timeZone`. A month's start as a moment is `date_trunc('month', d::timestamp) at time zone tz`; without `::timestamp` a `date` is moved twice. `49u_centre_dates.sh` fails when a function, view or column default uses `current_date` again. Two may: a birthday's upper limit, and the AI price list, which is kept in UTC throughout.

## What 0112 corrects
| Was wrong from 00:00 to 05:00 | Effect |
|---|---|
| First invoice of a new student, or of a lead, on the 1st | Last month was billed as well as this one |
| Enrolment or transfer dated yesterday on purpose | Moved to today without a word |
| `students.joined_on`; a group made without a start date | A day early |
| Overdue invoices | Became overdue at 05:00, not at midnight |
| Coin ranking (until 10:00 on the 1st) | Coins of that morning counted in the month before |

In the app: homework set in those hours was left out of Progress on the day a student joined, and counted for one who had left the day before; refunds, bot links, invitations and two platform lists showed the day before.

## Find invoices made wrongly (read-only)
An invoice for a month before the student's first month, made between 00:00 and 05:00 on the 1st:
```sql
select c.slug, i.id, i.period, e.start_date, i.amount, i.status, i.created_at at time zone c.timezone as made
from public.invoices i
join public.enrollments e on e.id = i.enrollment_id
join public.centers c on c.id = i.center_id
where i.kind = 'monthly' and i.period < date_trunc('month', e.start_date)
order by made;
```
0112 changes no row. If the query finds one that is still open and unpaid, the owner voids it on the student's page with a reason. If money was paid on it, decide case by case (refund, or credit on the right month). Never delete an invoice.

## Applying 0112 (needs approval; staging first)
1. The query above, and a count of invoices and enrolments: note both.
2. Apply `supabase/migrations/0112_centre_dates.sql` in one transaction. It takes short locks on `students` and `enrollments` and rewrites no table. It doesn't need 0106 to 0111, and they don't touch what it changes. The app can be released before or after it.
3. Check: the counts are the same; `select app.center_today_of(id) from centers` gives today; the Payments and Students pages open for the owner.
4. **Way back:** `supabase/rollback/0112_centre_dates.down.sql`, also in one transaction. It restores the functions, defaults, trigger and view exactly and changes no row; the defects are then back.

## Tests
`supabase/tests/49u_centre_dates.sh` (in `run.sh`), `supabase/tests/centre_clock.sh` (a real clock at 14 moments; `WITHOUT=0112` shows the defect), `tests/ts/centre-dates.test.mjs`, `tests/e2e/centre-dates-qa.mjs`.
