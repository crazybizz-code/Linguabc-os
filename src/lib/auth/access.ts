/**
 * Who may open which staff page, and who may do which academic action in the
 * UI (founder decision, role separation P1).
 *
 * This is a convenience layer: it decides what each role is shown and which
 * pages redirect. It is NOT the security boundary — RLS and the checked RPCs
 * are, for the active membership only (migration 0079, docs/ROLE-SEPARATION.md).
 *
 * Pure module (no server-only imports) so the sidebar, page guards and the
 * tests in tests/ts/access.test.mjs all read the same table.
 */

export type Role = "owner" | "admin" | "academic_manager" | "mentor" | "student" | "parent";
export type StaffRole = "owner" | "admin" | "academic_manager" | "mentor";

export const STAFF: StaffRole[] = ["owner", "admin", "academic_manager", "mentor"];
const OWNER: StaffRole[] = ["owner"];
const MONEY: StaffRole[] = ["owner", "admin"];
const MANAGERS: StaffRole[] = ["owner", "admin", "academic_manager"];
/**
 * Authors of academic work: the academic department (founder decisions, 2026-12-15).
 * Owners and admins read academic results but do not author, approve or grade
 * them in those roles. An owner who teaches does so from a separate mentor
 * membership (or an academic manager membership) and the role switcher.
 */
const AUTHORS: StaffRole[] = ["academic_manager", "mentor"];
/** Read-only academic performance: owner, admin (founder decision 3) and the academic manager. */
const ACADEMIC_READERS: StaffRole[] = ["owner", "admin", "academic_manager"];

/**
 * Route prefix → roles that may open it. The longest matching prefix wins,
 * so "/homework/new" can be narrower than "/homework". Dynamic segments match
 * anything ("/students/[id]" is covered by "/students").
 * Every page under src/app/(staff) must call requireAccess with its own route
 * (checked by tests/ts/access.test.mjs).
 */
export const ROUTE_ACCESS: Record<string, StaffRole[]> = {
  // landing pages: the centre overview for managers, Today for mentors
  "/dashboard": MANAGERS,
  "/today": ["mentor"],

  // owner: business, centre-wide analytics, finance, plan and AI budget
  "/academic": ACADEMIC_READERS,
  "/ai-usage": OWNER,
  "/finance": OWNER,
  "/subscription": OWNER,

  // money and personal data: owner and admin
  "/leads": MONEY,
  "/parents": MONEY,
  "/payments": MONEY,
  "/reports": MONEY,
  "/students/import": MONEY,
  "/students/logins": MONEY,
  "/groups/import": MONEY,

  // centre management
  "/analytics": MANAGERS,
  "/branches": MANAGERS,
  "/mentors": MANAGERS,
  "/settings": MANAGERS,
  "/staff": MANAGERS,

  // authoring academic work (admins: read-only)
  "/homework/new": AUTHORS,
  "/homework/new/exam": AUTHORS,

  // everyone on the staff side; RLS narrows mentors to their own groups
  "/announcements": STAFF,
  "/attendance": STAFF,
  "/coins": STAFF,
  // chat (0086): not the owner, who is in no conversation
  "/chat": ["admin", "academic_manager", "mentor"],
  "/groups": STAFF,
  "/help": STAFF,
  "/homework": STAFF,
  "/mocks": STAFF,
  "/notifications": STAFF,
  "/payroll": STAFF,
  "/profile": STAFF,
  "/progress": STAFF,
  "/schedule": STAFF,
  "/students": STAFF,
};

/** The ROUTE_ACCESS entry that governs a path (longest matching prefix), or null. */
export function routeRule(pathname: string): string | null {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  let best: string | null = null;
  for (const prefix of Object.keys(ROUTE_ACCESS)) {
    if ((path === prefix || path.startsWith(prefix + "/")) && (!best || prefix.length > best.length)) best = prefix;
  }
  return best;
}

/** Whether a staff role may open a page. Unknown pages are closed. */
export function canOpen(role: Role, pathname: string): boolean {
  const rule = routeRule(pathname);
  return !!rule && (ROUTE_ACCESS[rule] as Role[]).includes(role);
}

/** Where each role lands after signing in, or after switching to it. */
export function homePath(role: Role): string {
  if (role === "student") return "/student";
  if (role === "parent") return "/parent";
  if (role === "mentor") return "/today";
  return "/dashboard";
}

/**
 * Academic actions shown in the UI, by role. The database re-checks every one
 * of them; this only decides which buttons appear.
 * - author: create homework and set it for a group.
 * - approve: approve a mentor's AI or uploaded assignment.
 * - grade: review a submission, run a mock and enter its results (a mentor
 *   only for their own groups or as the session's examiner — the database
 *   decides).
 * - schedule_mocks: book mock sessions for any group and choose the examiner
 *   (operations: admin and academic manager; a mentor books for their own groups).
 * - invigilate: attendance at a mock and incidents, never scores (admin and
 *   academic manager for any session; a mentor as the session's examiner or
 *   the group's mentor — the database decides). Founder decision, P2.
 * - adjust_coins: give or take back coins by hand, with a reason of at least
 *   10 characters (an academic manager the owner has authorized; coins
 *   otherwise come automatically). The role is necessary, not sufficient: the
 *   coins page also checks the owner's authorization (coin_adjusters), and
 *   the database checks both. Founder decision, P2.
 * - assessment_settings: switch AI marking on or off and choose who releases
 *   results (owner or academic manager, not the admin; 0079 C3).
 * - live_links: set the meeting link of a group or lesson (admin and academic
 *   manager for any group, a mentor for their own; the database decides, 0085).
 * - teach_self: add one's own mentor or academic manager membership (an owner
 *   who teaches or leads the academic side; founder decision 2).
 * A centre without an academic manager: the owner adds an academic manager
 * membership for themselves and approves from it (role switcher).
 * Since migration 0079 the database enforces the same table for the active
 * role (set_active_membership), so these are no longer only cosmetic.
 */
export const CAPABILITY = {
  author: AUTHORS,
  approve: ["academic_manager"],
  grade: AUTHORS,
  schedule_mocks: ["admin", "academic_manager"],
  invigilate: ["admin", "academic_manager", "mentor"],
  adjust_coins: ["academic_manager"],
  assessment_settings: ["owner", "academic_manager"],
  live_links: ["admin", "academic_manager", "mentor"],
  teach_self: ["owner"],
} satisfies Record<string, StaffRole[]>;
export type Capability = keyof typeof CAPABILITY;

export function can(role: Role, capability: Capability): boolean {
  return (CAPABILITY[capability] as Role[]).includes(role);
}

const ROLE_ORDER: Role[] = ["owner", "admin", "academic_manager", "mentor", "student", "parent"];

/**
 * The workspace to use: the one the person switched to (a membership id kept
 * in a cookie) if it is still one of their active memberships, else the most
 * privileged. `allowed` narrows the choice (staff pages take staff roles only).
 * The cookie is only a preference: the id is looked up among memberships the
 * database returned for this user, so a forged id selects nothing.
 */
export function pickWorkspace<W extends { membershipId: string; role: Role }>(
  workspaces: W[], preferredId: string | null | undefined, allowed?: readonly Role[],
): W | undefined {
  const pool = allowed ? workspaces.filter((w) => allowed.includes(w.role)) : workspaces;
  const sorted = [...pool].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  return (preferredId ? sorted.find((w) => w.membershipId === preferredId) : undefined) ?? sorted[0];
}

/** Name of the cookie that remembers the chosen membership. */
export const ACTIVE_MEMBERSHIP_COOKIE = "jamy_membership";


/** Keep the selected role when navigating between staff and family pages. */
export function pickActiveWorkspace<W extends { membershipId: string; role: Role }>(
  workspaces: W[], preferredId: string | null | undefined, allowed: readonly Role[],
): W | undefined {
  const active = pickWorkspace(workspaces, preferredId);
  return active && allowed.includes(active.role) ? active : undefined;
}
