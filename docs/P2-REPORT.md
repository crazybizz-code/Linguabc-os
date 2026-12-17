# P2 implementation report (17 December 2026)

Branch `claude/tender-wright-k23eg6`. It builds on `claude/modest-wozniak-m2ng55` (the P2 draft, 0079), which builds on `claude/stoic-curie-fiw0cm` (A1 baseline, 0078), which sits on `main` `d4505d2`. **Not merged, not applied, nothing in production touched.**

## Founder decisions → where they are enforced
| Decision | Database | App |
|---|---|---|
| 1. Coins automatic; manual only by **authorized** academic managers, with reason and audit | `coin_adjusters` + `set_coin_adjuster` (owner only, reason, audited grant and withdrawal); `can_adjust_coins` = academic manager role **and** authorization for the acting membership; reason ≥ 10 characters; ledger append-only and audited (0052) | Staff page: Allow / Stop manual coins (owner). Coins page buttons need both. |
| 2. Admins supervise mocks and attendance; never grades | Mock scores, release and tests: academic manager or mentor examiner. Admins: `set_mock_attendance`, `record_mock_incident`, `mark_attendance`. Direct writes to academic tables revoked. **New:** no self-promotion through invites (C2); admins can no longer set AI auto-release (C3). | Invigilation card; read-only results sheet; read-only AI switch for admins |
| 3. Database-level active role, mandatory | `active_roles` per JWT `session_id`, `set_active_membership`, `app.acting_membership()` in every role helper (never the union) | `actAs()` on every request; the cookie is only a preference |

## Gaps found and closed in this pass (on top of the draft)
1. **Privilege escalation (C2):** an admin could invite a mentor or academic manager, accept the invite with their own account, switch roles and mark work. `accept_invite` now refuses this unless the owner created the invite.
2. **Coin authorization (C1):** the draft let every academic manager adjust coins.
3. **AI auto-release (C3):** admins could switch marking to automatic release.
4. A test fixture in the draft depended on the date, and §77 failed on 17 December. It now builds its own data.

Checked and found closed, with tests added: `security_invoker` views can't be used to write, a mentor can't take over a group, one person in two centres stays isolated, and the `app` schema isn't exposed through the API.

## Verification (all local; production untouched)
| Check | Result |
|---|---|
| SQL suite `supabase/tests/run.sh` (§1–77d) | ALL TESTS PASSED |
| Same with `PROD_SHAPE=1` | ALL TESTS PASSED |
| Concurrency: 76b–76f, 77b (role switches), 77e (coin grants), 77f (one invite code, two people), 20/21 (Telegram, transfers) | pass |
| Rollback 0079 → schema identical to 0078; re-apply | pass (77c) |
| DB e2e (assessment 9, Telegram 5) | 14/14 |
| `npm run test:ts` | 135/135 |
| `tsc --noEmit`, `eslint src`, `npm run build` | clean |
| Signed-in E2E on a fresh local Supabase stack: `assessment-qa.mjs` | 36/36 |
| `roles-qa.mjs` (every role, switcher, route guards) | 20/20 |
| `active-role.mjs` (real JWT session_id, refresh, forged ids) | pass |
| `p2-qa.mjs` (new: browser plus direct PostgREST calls for each decision) | 21/21; screenshots in `docs/p2-screens/p2-0*.png` |

Local stack note: this environment can't pull Supabase images from ghcr.io or ECR, because their layer hosts are blocked. The same images were pulled from Docker Hub and tagged with the names the CLI expects. Nothing else changed.

## Coordination with the co-founder
- **Migration numbers:** 0078 (A1) and 0079 (P2) are reserved by this line of branches. No open PR or remote branch uses 0078–0080 (checked 17 December). Sprint A2 proposes 0080; please confirm or take 0081+.
- **Shared files touched in this pass:** `src/app/(staff)/actions.ts`, `src/app/(staff)/{coins,settings,staff}/*`, `src/app/(auth)/actions.ts`, `src/lib/auth/{access,workspace}.ts`, `src/lib/supabase/database.types.ts`, `src/i18n/{uz,ru}.ts`, `supabase/tests/{10_access_and_flows.sql,23_active_role.sh}`.
- **Merge order:** `stoic-curie` (0078) → `modest-wozniak` (0079 draft) → this branch. Or merge this branch alone, since it contains both.

## Remaining blockers (before applying or merging)
1. **Founder approval** to merge and to apply 0078 and 0079 to production. Order: 0078, then 0079. pg_net is a prerequisite of 0078 (`docs/ASSESSMENT-STAGING.md`).
2. **Read-only production check** before 0079 (`docs/ROLE-SEPARATION.md`):
   - centres without an academic manager;
   - owners or admins who mark;
   - admins who already hold academic memberships;
   - auto-release last set by an admin;
   - multi-membership users.
3. **Owners must act after 0079:** add their own Mentor or Academic manager role if they teach, and allow academic managers to adjust coins. Until then manual coins are off everywhere.
4. **UI check by the owner** in a `qa-*` centre, only on a deployment that is isolated from production data (see 6). Agents don't sign in to production.
5. **Proposed defaults for review** (founder, 17 December; not built yet, need a go-ahead and a follow-up migration):
   1. *Answer keys:* owner and admin roles do not see them by default. Academic managers see them for their centre; mentors only for their assigned groups or assessments. An owner who teaches switches into an authorized academic role.
   2. *Teacher comments to parents:* only authorized academic roles send them (`add_student_comment`). Existing administrative messages (announcements, payment reminders) stay separate.
   3. *Academic manager appointments:* owner-only to grant or revoke (`invite_member`, `set_member_status`, `reissue_invite` for that role). Admins cannot grant it to themselves or to others.
6. **Preview deployments: the production fallback is removed (17 December).** The app used to fall back to the production Supabase project whenever `NEXT_PUBLIC_SUPABASE_URL` was missing. It no longer has defaults: a missing or mismatched URL and key stops the build and every request, and only `NEXT_PUBLIC_APP_STAGE=production` (never a Vercel Preview) may use the production project (`src/lib/supabase/config-check.ts`, `tests/ts/supabase-config.test.mjs`). So a preview of this branch now either fails to build or uses the project it was given. Previews still need their own Supabase project before they are useful for QA.
   - **Before merging:** the production Vercel project needs `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_APP_STAGE=production` in its **Production scope only**. Without them the production build fails and Vercel keeps serving the previous deployment (no outage, but no release).
7. **A1 engine is not finished:** calibration study, staging against the live AI provider, and the second AI path (A2.6). See `docs/A2-RUBRIC-PLAN.md`.

## Calibration gate for automatic release (checked 17 December)
A centre cannot switch on automatic release without Jamy:
- `set_assessment_settings` refuses `auto_release` unless `center_ai_limits.auto_release_allowed` is true. Only a platform admin sets that flag (`set_center_ai_limits`); clients have no grant on `center_ai_limits`, `platform_admins` or `centers` updates.
- The worker checks the flag again at release time (`assessment_save`). A policy left on after the flag is withdrawn releases nothing automatically.
- Withdrawing the flag puts the centre back on mentor approval.
- Tested in SQL §77d: owner, admin and academic manager are refused by the RPC and by direct writes; withdrawal resets the policy.
