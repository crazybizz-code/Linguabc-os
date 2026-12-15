# Role separation: P1 (done on this branch) and the P2 plan

Founder decisions (December 2026):
1. **The Academic Manager stays** as the head of the academic department.
2. **An owner who also teaches gets a separate Mentor membership** and moves between roles with the Role Switcher. The same goes for an owner who leads the academic side: they get a separate Academic manager membership.
3. **Admins can read academic performance but cannot change it.** They keep their administrative work: leads, students, groups, timetable, attendance, payments and invitations.

P1 is the application layer: dashboards, menus, page guards, checks in server actions, the switcher, and a separate platform area. P2 is the database: RLS policies and RPCs. **Until P2 ships, the database still lets owners and admins do academic writes**, because `app.is_staff` covers owner, admin and academic manager. P1 hides and refuses those actions in the app, but a person calling the API directly is still only limited by the old rules.

## P1: what changed

### Who does what (`src/lib/auth/access.ts`)
| | Owner | Admin | Academic manager | Mentor |
|---|---|---|---|---|
| Lands on | `/dashboard` (business) | `/dashboard` (operations) | `/dashboard` (academic department) | `/today` |
| Money (`/finance`, `/payments`, `/payroll`, `/reports`) | yes | payments only | no | own payroll only |
| Leads, parents, staff | yes | yes | no | no |
| `/academic` overview | read | read | read | no |
| `/ai-usage` (AI plan, limits, spend) | yes | no | no | no |
| Write homework (`author`) | **no** | no | yes | yes |
| Approve assignments (`approve`) | **no** | **no** | yes | no |
| Mark work (`grade`) | **no** | **no** | yes | own groups |
| Book mocks (`schedule_mocks`) | no | yes | yes | own groups (0037) |
| Add an own Mentor or Academic manager role (`teach_self`) | yes | no | no | no |

- **Page guards.** Every staff page calls `requireAccess("<route>")`. A role that may not open the page is sent to its own home page. `tests/ts/access.test.mjs` fails if a page skips the guard, if a menu link leads to a page that role cannot open, or if a menu lists the same destination twice.
- **Server actions** (`staffWith(...)` in `src/lib/auth/current.ts`): `assignAssignment`, `assignLibraryItem`, `approveAssignment`, `reviewSubmission`, mock create, tests, results and release, every homework drafting action (AI, upload, audio, save), AI feedback drafts, assessment approve and retry, and the assignment weight. Each checks the **active** role's capability before calling the database, and otherwise returns "Your current role can't do this…".
- **Role Switcher.** The `jamy_membership` cookie is httpOnly. It is checked against the person's own active memberships on every request, so a cookie naming someone else's membership is ignored (tested). The switcher appears whenever a person has more than one staff membership.
- **Owner adds their own role.** The Staff page offers "I teach classes too" and "I lead the academic side too". The owner invites themselves through the existing `invite_member` and accepts with `accept_invite`. **No new database path is used.** The new membership is a normal row (`memberships_one_role_per_user` allows one row per role), so mentor pay, groups and marking all work as for any mentor.
- **Dashboards** (`src/app/(staff)/dashboard/`):
  - `owner.tsx`: the business overview, plus a read-only *Academic summary* and an *AI this month* card.
  - `admin.tsx`: today's lessons and attendance still to mark, leads to call, money owed and open invitations.
  - `academic.tsx`: assignments to approve, the marking queue by mentor, mocks in the next two weeks, and the average band.
- **Jamy platform area.** The old `/admin/*` pages now live at `/platform/*` in their own route group `(platform)`, with their own shell. It needs no centre membership; `getPlatformContext` returns 404 to anyone who is not a platform admin. Old `/admin/...` links redirect (`next.config.ts`). A Jamy admin with no centre lands on `/platform`. Inside a centre, a Jamy admin sees one "Jamy platform" link.
- **Student and Parent portals** are unchanged and separate. Staff pages refuse them, and they have their own layouts.
- Uzbek and Russian are provided for every new string.

### Preserved
CRM and leads, KPIs and reports, payroll, finance and payments, the assessment engine (A1) and the AI plans all work as before for the roles that own them. The full regression below covers them.

### Verification (local only; production not touched)
| Check | Result |
|---|---|
| `npx tsc --noEmit`, `npx eslint src` | clean (0 errors, 0 warnings) |
| `npm run test:ts` | 128/128 |
| SQL suite `supabase/tests/run.sh` (also with `PROD_SHAPE=1`) | ALL TESTS PASSED |
| `tests/e2e/assessment-qa.mjs`: signed in, local stack, pg_cron dispatch | 36/36. Now also checks that the owner and the admin get no Approve button and that the academic manager approves |
| `tests/e2e/roles-qa.mjs`: signed in, every role | 20/20 |

Screenshots are in `docs/p1-screens/`:
- `01` owner overview; `02` owner academic (read-only); `03` owner AI usage;
- `04` Staff page with "I teach classes too"; `05` the owner as Mentor on Today; `06` the role switcher;
- `07` admin operations; `08` admin academic (read-only);
- `09` academic manager;
- `10` mentor Today;
- `11` student and `12` parent (phone);
- `13`–`15` the platform area; `16` a Jamy admin with no centre.

Note: in development, a redirect from a page that has already started streaming finishes in the browser, so the HTTP status is 200 and the browser then moves to the role's home page. The page itself is not rendered, because `redirect()` throws before any page data is returned. `roles-qa.mjs` waits for the final URL.

### Coordination
- A second session in this account (branch `claude/happy-hawking-bl37xq`) had built a first version of P1. This branch takes its role-separation commit (`44a50db`, cherry-picked with `-x`) and adjusts it to the three decisions.
- That branch also has its own assessment engine (`04fb182`), which replaces `src/lib/ai/writing-feedback.ts` and `speaking-feedback.ts`. It conflicts with this branch's A1 engine and was **not** taken. Pick one engine before merging; see the report.
- Shared administrative files that the co-founder should review before merging:
  - `src/components/workspace/sidebar.tsx`
  - `src/lib/auth/{access,nav,current,switch,platform}.ts`
  - `src/app/(staff)/layout.tsx`
  - `src/app/(staff)/dashboard/*`
  - `src/app/page.tsx`
  - `next.config.ts` (the redirect)
  - the move from `/admin` to `/platform`
  - `src/i18n/{uz,ru}.ts`

## P2: database and backend permission corrections (plan, not started)

Goal: the database enforces the same separation as P1, so the API cannot be used to get around the app. Each step below is a numbered migration with a section in `supabase/tests/10_access_and_flows.sql`, run against the local stack first. **Production is applied only with the founder's approval.**

### Step 0: read-only check of production (before writing anything)
Run these as SELECTs only:
- How many centres have no academic manager (`memberships` grouped by centre)?
- How many owners or admins have authored or approved anything in the last 90 days (`assignments.created_by` / `approved_by`, `submissions.reviewed_by`, `mock_results` writers, `homework.created_by`) joined to their role?

Owners in those centres will need their own Mentor or Academic manager membership before P2 goes live. Otherwise approvals stop there. The P1 Staff page already offers that.

### Step 1: new helpers, next to `app.is_staff` (do not change it in place)
```
app.can_author(center)      -- academic_manager or mentor
app.can_approve(center)     -- academic_manager
app.can_grade(center, ...)  -- academic_manager, or the group's mentor (existing is_mentor_of_group)
app.can_schedule_mocks(c)   -- admin or academic_manager (+ mentor for own groups, as 0037)
app.can_read_academic(c)    -- owner, admin, academic_manager (+ mentor for own groups)
```
- `app.is_staff` stays as it is for non-academic tables: groups, students, timetable, leads.
- `app.is_admin` stays for money and settings.

### Step 2: academic RPCs (security definer) re-check with the new helpers
These currently pass for any `is_staff`, as found on the local stack:
- `approve_assignment`, `assign_homework`, `assign_library_item`, `create_custom_assignment`, `review_submission`, `submission_marks`, `set_assignment_weight`;
- `create_mock_session`, `set_mock_exam`;
- the assessment ones: `approve`/`release`/`retry` through `can_review_submission`.

Switch each one to the matching capability.

Owners keep:
- `assessment_settings` and `assessment_stats` (read);
- `set_assessment_settings` (owner or admin; this is a business setting).

`mark_attendance`, `generate_lessons`, `cancel_lesson` and `move_lesson` stay with admin. Attendance and the timetable are operations, not marking.

`give_coins` and `reverse_coins`: decide whether admins keep them. Recommendation: academic manager and mentor give coins; the owner and admin can only reverse them, for abuse.

### Step 3: RLS on academic tables
Policies that now use `is_staff` or `is_admin` for writes:
- `assignments` insert and update;
- `assignment_keys` (all);
- `mock_sessions` and `mock_results` (all);
- `lessons` (all; keep for admin).

Change them as follows:
- writes need `can_author`, `can_grade` or `can_schedule_mocks` as above;
- SELECT stays open to `can_read_academic`, which gives the owner and admin their read-only view;
- `assignment_keys` must stay unreadable from the client, as it is today.

### Step 4: active-role enforcement (optional, recommended)
Today the database sees every membership a user has. So an owner who also holds a Mentor membership can still write as a mentor while the app shows them as Owner. That is acceptable, because it is the same person with the same rights.

If the founder wants strict separation:
- the app passes the active membership in a request header;
- PostgREST exposes it through `request.headers`;
- `app.active_membership()` checks it belongs to `auth.uid()`;
- the helpers in step 1 use only that membership.

Cost: every RPC call must send the header, and the dispatcher and cron paths need an exception. The recommendation is to do steps 1–3 first and decide on step 4 after a pilot.

### Step 5: tests and rollout
- **SQL tests.** For each role, every academic RPC and table write either succeeds or fails as the P1 table says. The owner with a separate Mentor membership can mark only in that mentor's groups. The admin can read results but cannot change them.
- **Rollback file.** Restore the old functions and policies (same pattern as `0078` and its rollback test).
- **Release order.** First, the founder approves. Then apply to production in a quiet hour. Then rerun the read-only checks from step 0. Watch for "You don't have permission" errors in the first week.

### Open decisions for the founder
1. Coins: should admins keep giving them, or only reverse them?
2. Mock invigilation: should an admin who is a session's examiner keep entering mock results (P1 allows it, as the database does today), or should only the academic manager and mentors?
3. Strict active-role enforcement in the database (step 4): now, or after the pilot?
