# MyFamily Edu: opening on Monday, 4 January

Tick from top to bottom. Every fact about importing and billing below was tried on a local copy on 28 December. Dates and stop points: `docs/P0-LAUNCH-PLAN.md`. **No names, phone numbers or student files in this repository: it is public.**

## Still unknown: ask today
- [ ] Contact person at MyFamily, and who will be its owner and administrator in Jamy
- [ ] How many students, groups, teachers, rooms
- [ ] **Has January been paid already, by whom?** (decides one choice in the import)
- [ ] First lesson on 4 January: time, group, teacher. Is the centre open on 1 January?
- [ ] Agreement signed; consent forms (`docs/P0-LAUNCH-PLAN.md`, section 8)

## 28–30 December: prepare, nothing is entered yet
**MyFamily gives two Excel files (.xlsx)**, with the templates from *Groups → Import* and *Students → Import*.

- [ ] **Groups:** name, course, branch, teacher, room, capacity, start date, days, time.
  - [ ] **Start date: the group's first lesson in January**, not the day it once began. Otherwise Jamy makes the old lessons too and Reports counts them as held.
  - [ ] No teacher and no room twice at the same time: Jamy refuses it.
- [ ] **Students:** full name, phone, birthday, parent's name and phone, group, monthly fee, discount %, due day.
  - [ ] **Phone is the student's own.** Brothers and sisters with one family number: leave Phone empty, write the number under *Parent phone* for each. With the same number under Phone the second child is refused.
  - [ ] Group names exactly as in the groups file.
  - [ ] Every student has a parent's phone.
- [ ] Staff list with roles: administrator, academic manager, teachers.
- [ ] How each teacher is paid: fixed, per lesson, per student, share of fees.
- [ ] Phones and computers, and the internet in each room, tried with a sound recording.
- [ ] 30 December: 60 minutes with the staff on the staging demo: attendance, a payment and its receipt, homework, a mark.

## 31 December: go or no-go
- [ ] Production has its migrations and the approved app, checked in every role (`docs/RELEASE-GATES.md`). **Without this nothing below can start.**
- [ ] Production settings: `SUPABASE_SECRET_KEY` is set. Without it nobody can join with only a phone number.
- [ ] Email sender works, or everybody joins **without** an email. Accounts by phone need no email at all.
- [ ] The Telegram bot is on, or parents are told it comes later.

If it is a no, tell MyFamily the same hour.

## 1 January: enter everything, in this order
**Import the students on 1 January.** Joined on the 1st, they get January's invoice at once, and a teacher paid per student has them counted for January.

| | Step | Where | Who |
|---|---|---|---|
| ☐ | Owner signs up, opens the centre; Jamy gives it a plan, and an AI plan if AI drafts are on | Sign-up; `/platform` | Founder |
| ☐ | Centre's phone and address | Settings | Owner |
| ☐ | Branch, rooms, courses with their fee | Branches; Groups → Courses | Owner |
| ☐ | Invite staff; **everyone opens their link** (14 days) | Staff | Owner |
| ☐ | Import groups, look at the week | Groups → Import; Schedule | Administrator |
| ☐ | Import **two** students, open them, look at fee and invoice | Students → Import | Administrator |
| ☐ | Import the rest. *This month*: **owed**, or **already paid** if January was paid before Jamy | Students → Import | Administrator |
| ☐ | Those who paid only a part: record the payment on their invoice | Payments | Administrator |
| ☐ | *Automatic monthly invoices* is On (it is by default) | Payments | Owner |
| ☐ | Payroll on, a rule for each teacher | Payroll | Owner |
| ☐ | **Run `supabase/queries/pilot-readiness.sql`: no line with STOP** | Supabase, SQL editor | CTO |

- **Payments: three totals agree** with MyFamily's own list: number of students, January's fees, what is still owed.
- **If the import has to be on 31 December:** choose **already paid**. Otherwise every student gets an invoice for December. January's invoices then come by themselves on the 1st at 05:00. Per-student pay still counts them.
- **If it slips to the 2nd or 3rd:** invoices are right, but a teacher paid per student *on the 1st* gets 0 students for January. Use another rule for January, or add it as an adjustment.

**Rehearsal on 2 January, on real phones: 3 staff, 3 students, one parent**
- [ ] Student opens the invitation, joins **with phone number and password**, without email
- [ ] Student connects their own Telegram (*Profile → If you forget your password*). Without it a forgotten password can't be reset
- [ ] Teacher marks attendance, gives homework; student hands it in; teacher marks it; student sees it
- [ ] Administrator takes a payment, shows the receipt; the parent sees attendance and balance
- [ ] Student records a speaking answer on their own phone
- [ ] Remove what the rehearsal left: payments are never deleted, so refund it (owner), and note it

## 4 January
**Before the first lesson**
- [ ] Readiness query again: no STOP
- [ ] Student logins: *Invite student* on each student's page. **One at a time, about a minute each**: start with the first group of the day, not with everybody
- [ ] **Each login needs a phone number nobody else signs in with**, also when an email is given. Brothers and sisters, or a parent and a child, cannot use one number: write down who needs another one before the day
- [ ] One person from Jamy in the centre, one at the computer; the phone number for problems is on the wall

**During the day**
- [ ] Attendance marked in every lesson
- [ ] Every student has handed in one piece of work
- [ ] Teachers mark by hand. AI marks only where the gate has passed and been signed

**Evening**
- [ ] Cash in the drawer = *Payments, today*. A difference is found the same evening
- [ ] `supabase/queries/ai-usage.sql`; errors; list of what people asked

## When something goes wrong
| | |
|---|---|
| A student joined by phone forgot the password | Owner or administrator: the student's page → *Reset password*, say how you made sure it is them. The link goes to the Telegram the student connected; you never see it. It works once, for 15 minutes. **Not connected: nobody at the centre can reset it.** Needs 0097 and the Telegram bot |
| "This phone number already has an account" | They log in with it first, then open the invitation again |
| Invitation expired or lost | New link on the same page |
| Wrong fee | *Change fee or discount* on the student's page, with a reason. Never a second enrolment |
| Wrong payment | Refund by the owner, then enter it again |
| Imported with the wrong month | Cancel the invoice with a reason, before any payment is on it |
| Jamy cannot be reached | Attendance and payments on paper, entered the same evening. A payment gets the time it is entered: enter them before midnight. If the month is already approved in payroll, it counts in the next one, and so does a lesson marked late |
