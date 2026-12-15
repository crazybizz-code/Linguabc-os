# Role separation

Founder decision, 15 Dec 2026. Six centre roles plus the Jamy platform admin:

| Role | Owns |
|---|---|
| Owner | Business: centre-wide analytics, finance, subscription, AI budget |
| Admin | Operations: leads, enrolment, groups, schedule, attendance, authorised payments. Academic results read-only |
| Academic Manager | Academic quality: mentor supervision, assignment approval, academic analytics and assessments, grade review |
| Mentor | Teaching: homework, assessments and grading for their own groups and students |
| Student | Their own learning, homework, Writing, Speaking, mocks, progress |
| Parent | Read-only view of their linked children |
| Jamy platform admin | Platform content (`/admin`), independent of any centre membership |

An owner who teaches gets a **separate mentor membership** and switches role.

---

## P1: UI and routing (done on this branch)

**This is not a security boundary.** It decides what each role is shown. The database still decides what each person can read and write (see P2).

- **One access table:** `src/lib/auth/access.ts`.
  - `ROUTE_ACCESS` maps route prefixes to roles; the longest prefix wins.
  - `CAPABILITY` lists the UI actions each role gets: `author`, `approve`, `grade`.
  - `homePath(role)` gives each role's landing page; mentors land on `/today`.
- **Route guards:** every page in `src/app/(staff)` calls `requireAccess("<its route>")`. A role that may not open a page goes to its own home. The ad-hoc `isStaff` / `isAdmin` redirects are gone. `/admin/*` keeps `getPlatformContext` (the database's `am_platform_admin`).
- **Menus:** `src/lib/auth/nav.ts`, one per role.
  - Owner: Business, Centre and Academic sections. Duplicates removed: "Staff & mentors" vs "Mentors", and "Progress" (now reached from the Academic overview).
  - Admin: adds a read-only "Academic results" section (Progress, Analytics).
- **Role switcher:** appears in the staff and portal headers for anyone with more than one active membership.
  - `switchWorkspace` (`src/lib/auth/switch.ts`) accepts only a membership id that the database lists for this user. It stores the id in the httpOnly cookie `jamy_membership`.
  - `getStaffContext`, `getPortalContext` and `/` honour the cookie through `pickWorkspace`; a forged or stale id is ignored.
  - Sign-out clears the cookie.
- **New pages:**
  - `/today` (mentor): today's lessons with attendance status, the assessment queue (submitted work with written or spoken answers that has no score yet, oldest first), homework due this week, own drafts, mocks they examine or that are for their groups, their groups, and students under 85% attendance or 60% homework.
    - Every query is narrowed to the mentor's membership id, not left to RLS. RLS would show an owner-mentor the whole centre.
  - `/academic` (owner, read-only): average band and trend, attendance, homework, mocks, approvals and reviews waiting, a skill profile, and tables by mentor and by group.
  - `/ai-usage` (owner): AI cost this month and over 30 days, today's use against the 200-a-day centre limit, and use by feature, person and model. Also the plan: the subscription is not modelled in the database yet, and the page says so.
- **Admins are read-only on academics** in the UI:
  - no Create assignment, Assign, Approve, Review or mock Run/Enter results controls;
  - `/homework/new/*` is closed to them.
  - Attendance and all operational pages are unchanged.
- **Tests:** `tests/ts/access.test.mjs`.
  - Every staff page is guarded with its own route.
  - Every menu link opens for its role, and no menu repeats a destination.
  - Per-role allow and deny lists.
  - Family roles open no staff page.
  - The switcher ignores forged ids.

**Kept on purpose (no functionality removed):**
- Owners can still open the academic pages by URL, and still approve and grade. A centre without an academic manager would otherwise have nobody to approve mentors' drafts. See open decision D3.
- Every existing route still exists. Only who sees it in the menu changed, plus the guard on a few pages that a role couldn't usefully use before:
  - `/branches/[id]`: mentors;
  - `/payments/receipt/[id]`: mentors and academic managers, who already got a 404 from RLS;
  - `/homework/new`: admins.

---

## P2: permission architecture (plan for review, nothing applied)

### What is wrong today

Each finding was checked in `supabase/migrations/`.

1. **Rights are the union of all of a person's memberships.**
   - Every helper matches any active membership of the caller (`m.user_id = app.current_uid() and m.status = 'active'`): `has_role`, `is_staff`, `is_admin`, `is_mentor_of_group`, `is_mentor_of_student`, `my_student_ids`, `can_see_*`, `my_membership` (0002).
   - So an owner switched to "mentor" can still read and write everything an owner can, through the API or any page that relies on RLS: `/groups`, `/students`, `/homework`, `/attendance`.
   - The switcher cookie changes nothing in the database.
2. **Writes are attributed to the most privileged membership.**
   - `app.my_staff_membership` (0003) orders owner → admin → academic manager → mentor. It is used in 48 places: reviews (`reviewed_by`), attendance (`marked_by`), assignments (`created_by`), payments (`received_by`), activity actors, payroll and coins.
   - An owner teaching as a mentor is recorded as the owner.
3. **Approval bypass.** `create_custom_assignment` (0014) approves immediately when `app.is_staff(center)`. An owner-mentor's AI or uploaded drafts skip academic approval.
4. **Admins can write academics in the database.**
   - `is_staff` includes admin, so admins pass `review_submission`, `save_mock_results`, `create_custom_assignment` (auto-approved), approvals, `assignment_keys` writes, and so on.
   - The P1 UI hides the buttons; the API still accepts the calls.
5. **Portal leak for mixed roles.**
   - `getPortalContext` lists children with `select ... from students where center_id = …` under RLS.
   - A parent who is also staff in the same centre sees every student as "their child" in the parent portal.
6. **Platform admin is tied to a centre membership.** `getPlatformContext` goes through `getStaffContext`, so a Jamy admin without a centre staff membership cannot open `/admin`. The database side (`platform_admins`, `am_platform_admin`) is already independent.
7. **Pages and routes:**
   - Server actions under `src/app/(staff)` call RPCs and rely on the database. Item 1 makes them as broad as the union.
   - `/api/export/[dataset]` checks the active role in the app (fine) and reads under RLS (union).
   - `/api/telegram`, `/api/support` and `/api/audio-jobs/callback` use the service role with their own secrets; they are unaffected.

### Proposed design: the active membership is server-side state

**Recommended: option A.**

**A. `profiles.active_membership_id`**, set only through an RPC.
- `set_active_membership(p_membership uuid)` (security definer):
  - `forbid()` unless the id is one of the caller's active memberships;
  - writes the profile, audits the switch, and returns the role.
- The app's `switchWorkspace` calls it instead of only setting the cookie. The cookie stays as a hint that the server re-checks.
- A new helper `app.acting_memberships()` returns:
  - **all** of the caller's active memberships when they hold exactly one, or when `active_membership_id` is null (backward compatible: single-role users see no change);
  - otherwise **only** the chosen membership.
- Every helper and inline check that today reads `memberships … where user_id = app.current_uid()` reads `app.acting_memberships()` instead.
  - Same technique as 0075: one migration that rewrites the function bodies.
  - A test fails if any function still reads `user_id = app.current_uid()` directly.
  - The inventory is about 34 inline sites in 22 migrations, plus the helpers.
- `my_staff_membership` returns the acting staff membership, which fixes the attribution problem (item 2).

**B. A JWT claim from a Supabase custom access-token hook.**
- Per session rather than per user, so two tabs can hold two roles.
- It needs an Auth hook configured in the dashboard, and a token refresh after each switch. Stale tokens keep the old role until they refresh.
- More moving parts on a production project with no staging. Not recommended for V1.

**Choosing A means a switch applies to all of the person's devices and tabs at once.** That is the simpler and stricter behaviour; the founder should confirm it (D1).

### Further changes in the same migration set
| # | Change | Fixes |
|---|---|---|
| 1 | `app.is_academic(center)`: owner and academic manager. `is_staff` stays for read paths. | 4 |
| 2 | Academic write RPCs (`review_submission`, `save_mock_results`, `release_mock_results`, `approve_assignment`, `create_custom_assignment`, direct `assignment_keys` writes, `set_mock_tests`) require `is_academic` or the group's mentor or examiner, not `is_staff`. Admins keep attendance (`mark_attendance` unchanged), scheduling and mock *scheduling*. | 4 |
| 3 | `create_custom_assignment` auto-approves only when the **acting** membership is owner or academic manager. | 3 |
| 4 | `getPortalContext` lists children from `my_student_ids()` (an RPC), not from `students` under RLS. App-only change. Ships with P2 because it is a privacy fix. | 5 |
| 5 | `getPlatformContext` stops requiring a centre staff membership: a platform-only layout for `/admin`. App-only change. | 6 |
| 6 | Answer keys: whether admins should read `assignment_keys` (0024 grants staff). Proposed: owner, academic manager and the group's mentor only. | 4 |

### Migration risks and dependencies
- **Production has no staging.** Rewriting function bodies (as 0075 did) touches every RPC. Plan:
  - a full local SQL suite run in both `PROD_SHAPE` modes;
  - a rollback script (`supabase/rollback/00xx.down.sql`) that restores the previous bodies, generated from the live definitions before applying;
  - apply in a quiet hour; run read-only role checks as QA users in a `qa-*` centre (`docs/SECURITY.md`).
- **Backward compatibility:**
  - single-membership users see no change, because `acting_memberships()` returns all of a single-role user's memberships;
  - the last recorded production check (25 Nov, before the pilot) showed one membership. Count multi-membership users read-only before applying;
  - users with several memberships and no choice yet (`active_membership_id` null) keep today's union until they switch once. Proposed: the app sets the choice on first load of a workspace, so this window is short.
- **Existing data:**
  - `groups.mentor_id` must already be a `mentor` membership (0007, 0035), so owners who teach already need a mentor membership. No group rows move.
  - Past `reviewed_by` and `marked_by` rows written by an owner stay attributed to the owner; history is not rewritten.
- **Payroll and KPIs:**
  - Payroll counts lessons by `lessons.mentor_id`, which is unchanged.
  - Mentor KPIs (`/mentors`) will start to show an owner-teacher's reviews under their mentor membership after the change. That is correct, but numbers move.
- **Realtime notifications:** RLS on `notifications` is by recipient membership. After the change, the bell shows only the acting membership's notifications. Proposed: badge the role switcher when another membership has unread notifications. UI only.
- **Telegram bot and cron jobs** run as the service role, with no `auth.uid()`. They are unaffected.
- **Co-founder coordination:**
  - the migration rewrites shared functions used by CRM, leads, finance and payroll;
  - their behaviour for single-role users must not change, and the existing SQL suite sections cover them;
  - review the diff together before applying.

### Tests to add with P2 (in `supabase/tests/10_access_and_flows.sql`)
- An owner with a mentor membership, switched to mentor:
  - cannot read another mentor's group, payments, `invoice_balances` or leads;
  - an AI draft lands as `pending_approval`;
  - a review is attributed to the mentor membership.
- The same person switched back to owner sees everything again.
- `set_active_membership` refuses another user's membership and a suspended one.
- An admin cannot `review_submission`, `save_mock_results` or approve; an admin can still mark attendance and take payments.
- A parent who is also staff: the portal child list holds only linked children.
- A single-membership user's results are identical before and after (fingerprint over each role's visible row counts).
- Guard test: no function body reads `user_id = app.current_uid()` directly except `acting_memberships`.

### Decisions needed
- **D1.** Option A (one active role per person, across their devices) or B (per session).
- **D2.** May admins still *schedule* mocks (operational) while losing result entry? Proposed: yes.
- **D3.** Owners keep approve and grade rights for centres without an academic manager? Proposed: yes, but only while acting as owner, and the owner's academic overview shows a "no academic manager" notice.
- **D4.** Admin access to answer keys (change 6).
