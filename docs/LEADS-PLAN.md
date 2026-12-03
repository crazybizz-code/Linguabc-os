# Leads pipeline: design for sign-off

_Draft, 2 Dec 2026. Phase 1, item 1 of `docs/CRM-PLAN.md`._

_Signed off by Firdavs on 3 Dec 2026, with the proposed answers to the questions below. Built on `claude/leads`: migration 0044 and the pages (`/leads` board and list, `/leads/[id]` lead card, `/leads/report`). Not yet built: overdue follow-ups in Notifications. Yodgor still has to approve 0044 before it goes to production._

## What exists today

A lead is a row in `students` with `status = 'lead'`. The Add student dialog creates one when no group is chosen, and `enroll_student` turns it into `active` when the student joins a group. Nothing records where the lead came from, what stage it is at, when to call back, or why it was lost. The Students list mixes leads with real students.

## Proposal

A separate `leads` table. A lead is often a parent asking about a child who may never enrol, and a conversion report by channel needs one row per enquiry, not per student.

| Column | Notes |
|---|---|
| `id`, `center_id`, `branch_id` | composite FKs as everywhere else |
| `full_name`, `phone`, `contact_name` | `contact_name` is the parent when the learner is a child |
| `source` | enum: instagram, telegram, referral, walk_in, website, other; plus `source_note` text |
| `stage` | enum: new, contacted, trial_booked, trial_attended, enrolled, lost |
| `lost_reason` | required when stage is lost: price, schedule, chose_competitor, no_answer, not_ready, other; plus a note |
| `course_id`, `level` | what they asked for |
| `next_follow_up_on` | date; the list sorts by it, and overdue follow-ups show in Notifications |
| `assigned_to` | membership of the admin who follows up |
| `trial_lesson_id` | the group lesson booked as a trial |
| `student_id` | set when the lead becomes a student |
| `created_at`, `updated_at` | |

`lead_events` keeps an append-only history: stage changes, calls with a note, trial booked or attended. The conversion report counts stage changes from it, so a later edit cannot rewrite history.

RPCs, all `security definer` with owner or admin checks:
- `create_lead`
- `move_lead(id, stage, note, lost_reason)`
- `book_trial(id, lesson_id)`
- `convert_lead(id, group_id, fee, discount, due_day, start)`: calls the same `create_student` and `enroll_student` rules, so billing is unchanged.

Phone numbers are checked for duplicates within the centre, and a duplicate shows the existing lead instead of creating a second one.

Pages:
- Leads: a board with one column per stage, plus a list view sorted by follow-up date.
- Lead card: history, a call note box, Book trial, Convert, Mark lost.
- Report: leads and conversions by source and by month, and the share lost per reason.

Existing `status = 'lead'` students: the migration creates a `leads` row for each, with stage `new`, source `other` and `student_id` set, so nothing disappears. The Add student dialog keeps working.

Mentors and academic managers do not see leads in this version. Phone numbers of people who never enrolled are personal data with no teaching use.

## Questions to decide

1. Separate `leads` table (proposed) or new columns on `students`? The table is cleaner for parents and siblings. Columns are less work, but every student query then has to filter out leads.
2. Are the stages and loss reasons right for the centres we visit? The owner survey answers should settle this.
3. Should academic managers see leads?
4. Does a trial lesson create an attendance record for the lead? That needs a lead in `attendance_records`, which today only holds students. The proposal says no: the admin marks "trial attended" on the lead card.
5. Is one number per centre enough for duplicate checks, or should a parent with two children be two leads with the same phone? The proposal allows the second lead after a warning.

Estimated size: one migration (0044), about four RPCs with tests, three pages. Roughly two working days after sign-off.
