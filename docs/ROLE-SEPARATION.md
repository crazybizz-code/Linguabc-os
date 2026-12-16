# Role separation: P1 (app) and P2 (database, migration 0079)

Founder decisions (December 2026):
1. **The Academic Manager stays** as the head of the academic department.
2. **An owner who also teaches gets a separate Mentor membership** and moves between roles with the Role Switcher. The same goes for an owner who leads the academic side: they get a separate Academic manager membership.
3. **Admins can read academic performance but cannot change it.** They keep their administrative work: leads, students, groups, timetable, attendance, payments and invitations.

P1 is the application layer: dashboards, menus, page guards, checks in server actions, the switcher, and a separate platform area. **P2 (migration 0079, below) is the database:** the active role, and RLS and RPC rules that match the P1 table. The API can no longer be used to get around the app.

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

## P2: database enforcement (migration 0079, this branch; not applied to production)

Founder decisions (16 December 2026):
1. Coins come automatically. Only the academic manager adjusts them by hand, always with a reason; history is immutable.
2. Admins invigilate mocks, manage attendance and record incidents. They never enter or change academic scores or subjective assessments.
3. The database enforces the active role before the V1 launch.

### The active role (trusted, server-side)
- **`public.active_roles`** keeps one chosen membership per signed-in session. The key is `(user_id, session_id)`, and `session_id` comes from the JWT that Supabase Auth signs. A switch in one browser does not change another device. A token refresh keeps the choice (checked against a real local Supabase in `tests/e2e/active-role.mjs`).
- **`set_active_membership(p_membership)`** is the only writer. It accepts only one of the caller's own *active* memberships. A real change goes to `audit_log` (`action = 'switch'`); calling it again with the same id writes nothing. The table has no grants: clients cannot read or write it.
- **`app.acting_membership()`** returns the session's choice, if it is still the caller's and still active. Otherwise it returns the caller's most senior active membership (owner → admin → academic manager → mentor → student → parent). **It never returns the union.** People with one membership see no change.
- Every helper that used to match "any membership with my user id" now uses the acting membership. That covers `has_role` (so also `is_staff` and `is_admin`), `is_member`, `my_membership`, `is_mentor_of_group`, `is_mentor_of_student`, `my_student_ids`, `my_student_row`, `my_staff_membership`, `is_my_membership`, `is_any_staff`, `my_mock_student`, the audio and speaking checks, `can_read_assignment_key`, `my_homework_result`, `my_online_mocks`, `payroll_month`, `request_prize`, `save_submission`, `students_at_risk` and the `payroll_months` policy. RLS uses these helpers, so it follows.
  - This also fixes **attribution**: a mark made as a mentor is recorded under the mentor membership, not the owner's.
  - It fixes the **portal leak**: a parent who is also staff sees only their own children in the parent portal.
- **Left as the union on purpose**, because they ask "is this me?" and never "may I?": `accept_invite`, the own-pay checks in payroll, `set_member_status` (you cannot change your own status), your own notifications, per-user AI rate limits, and the platform admin. A SQL guard test (§77) fails if any other function matches memberships by user id.
- **The app** calls `actAs()` (`src/lib/auth/current.ts`) in `getStaffContext`, `getPortalContext`, `switchWorkspace` and `addOwnRole`, before any role-dependent query. The `jamy_membership` cookie is only a preference: the database decides. Error `PGRST202` (function not deployed yet) is tolerated, so the order of the app deploy and the migration does not matter.
- The service role, cron jobs and the Telegram bot have no `auth.uid()`. They are unaffected.

### Who may do what (database = app)
| Action | Owner | Admin | Academic manager | Mentor |
|---|---|---|---|---|
| Read academic results, marks, answer keys | yes | yes | yes | own groups |
| Write homework (`create_custom_assignment`) | – | – | yes, approved at once | yes, waits for approval |
| Approve (`approve_assignment`) | – | – | yes | – |
| Set homework for a group (`assign_homework`, `assign_library_item`) | – | – | any group | own groups |
| Mark (`review_submission`, `release_assessment`, `retry_assessment`, `set_assignment_weight`) | – | – | any group | own groups, never their own work |
| Book mocks (`create_mock_session`, `set_mock_exam`) | – | yes | yes | own groups (0037), then they are the examiner |
| Mock scores, online tests, release (`save_mock_results`, `set_mock_tests`, `release_mock_results`) | – | – | yes | as the session's examiner |
| Invigilate (`set_mock_attendance`, `record_mock_incident`, `close_expired_attempts`) | – | yes | yes | as examiner or the group's mentor |
| Manual coins (`give_coins`, `reverse_coins`) | – | – | yes, with a reason | – |
| Attendance, timetable, students, leads, payments, payroll, KPIs | unchanged | unchanged | unchanged | unchanged |

- **Direct table writes are closed.** The policies `assignments_insert`, `assignments_update`, `assignment_keys_write`, `mock_sessions_write` and `mock_results_write` were dropped, and insert, update and delete were revoked. The app never used them; everything goes through the RPCs above.
- **`submission_marks`** was open to every mentor in the centre. Now it is open to readers of the centre's results and to the people who mark that work.
- **Mentors lose manual coins**, which used to have a weekly cap. Coins stay automatic for attendance, homework and mocks.
- **New: `mock_incidents`.** It holds the session, an optional student, a kind (`late_arrival`, `left_early`, `technical`, `misconduct`, `other`), a note and the recorder. It is append-only (trigger) and audited. It is readable by owner, admin and academic manager, and by the session's invigilators.
- **New: `set_mock_attendance`.** It marks absent or present only. It is refused once a student has scores or an online attempt, or once results are sent.

### Screens changed
- `/mocks/[id]`: the results sheet is editable only for the academic manager, or for the mentor who is the examiner. Owners and admins read it. A new **Invigilation** card offers attendance and incidents (`docs/p2-screens/admin-invigilation.png`).
- `/coins`: the Give and Reverse buttons appear for the academic manager only. The explanatory text is updated.
- Server actions: mock scores, tests and release need `grade`; coins need `adjust_coins`; invigilation needs `invigilate` (`src/lib/auth/access.ts`).
- Uzbek and Russian are provided for every new string.

### Migration details
- `supabase/migrations/0079_active_role_and_academic_permissions.sql`. It is one transaction.
  - Function bodies are changed by exact text replacement (the same technique as 0075). The migration **fails rather than skipping** if a function differs from what it expects. The count of rewritten functions is asserted.
- Rollback: `supabase/rollback/0079_active_role_and_academic_permissions.down.sql`.
  - It restores the exact 0078 bodies, policies and grants. `supabase/tests/23_active_role.sh` checks that the schema dump diff is empty, and that 0079 applies again afterwards.
  - It deletes role choices and incidents.
- Number coordination: **0079 is reserved by this branch.** No other remote branch has a 0079 (checked on 16 December). The co-founder should take 0080 or later for parallel work. Shared files touched: `src/lib/auth/{access,current,switch}.ts`, `src/lib/portal/context.ts`, `src/app/(staff)/actions.ts`, `src/i18n/{uz,ru}.ts`, `src/lib/supabase/database.types.ts`, `supabase/tests/{10_access_and_flows.sql,22_assessment_engine.sh,run.sh}`.
- **Existing tests changed, with the same intent:**
  - fixtures that wrote academic tables directly as owner, admin or mentor now insert as superuser, and the same write as a user now expects `permission denied`;
  - steps where the admin or owner marked, authored, set weights or gave coins now run as the academic manager, and the old role is asserted to be refused;
  - `22_assessment_engine.sh` builds its pre-0078 reference only up to 0077.

### Before applying to production (founder's approval at each step)
1. **Read-only check of production:**
   - centres with no academic manager;
   - owners or admins who authored, approved, marked, entered mock results or gave coins in the last 90 days;
   - mentors who gave coins by hand;
   - people with more than one active membership.

   Owners who teach need their own Mentor or Academic manager membership first (Staff page, "I teach classes too"). Otherwise approvals and marking stop in their centre.
2. Apply in a quiet hour. Then verify as roles in SQL, in a `qa-*` centre (`docs/SECURITY.md`).
3. Watch for "forbidden" errors in the first week. The rollback is ready.

### Open decisions
1. **Answer keys for owners and admins.** They can still read `assignment_keys` (kept so the homework results page works). Should that narrow to the academic manager and the work's mentor?
2. **Teacher comments to parents** (`add_student_comment`) are still allowed for owners and admins (`is_staff`). They are sent as "Comment from the teacher". Should that be academic manager and mentor only?
3. **Owners and mocks.** The owner role neither books nor invigilates mocks (as in P1). An owner who runs mocks does so from an Admin or Academic manager membership.
4. **"Authorized" academic managers.** Today every academic manager may adjust coins. If only some should, a per-membership flag is a small follow-up.
