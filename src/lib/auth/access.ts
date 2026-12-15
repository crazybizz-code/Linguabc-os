/**
 * Who may open which staff page, and who may do which academic action in the
 * UI (founder decision, role separation P1).
 *
 * This is a convenience layer: it decides what each role is shown and which
 * pages redirect. It is NOT the security boundary — RLS and the checked RPCs
 * are (docs/SECURITY.md, and the P2 plan in docs/ROLE-SEPARATION.md).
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
/** Authors of academic work. Admins read academic results but do not author or grade them. */
const AUTHORS: StaffRole[] = ["owner", "academic_manager", "mentor"];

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
  "/academic": OWNER,
  "/ai-usage": OWNER,
  "/finance": OWNER,

  // money and personal data: owner and admin
  "/leads": MONEY,
  "/parents": MONEY,
  "/payments": MONEY,
  "/reports": MONEY,
  "/students/import": MONEY,
  "/groups/import": MONEY,

  // centre management
  "/analytics": MANAGERS,
  "/branches": MANAGERS,
  "/mentors": MANAGERS,
  "/settings": MANAGERS,
  "/staff": MANAGERS,

  // authoring academic work (admins: read-only)
  "/homework/new": AUTHORS,

  // everyone on the staff side; RLS narrows mentors to their own groups
  "/announcements": STAFF,
  "/attendance": STAFF,
  "/coins": STAFF,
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
  // Jamy platform pages: open to the platform admin whatever their centre role
  // (getPlatformContext checks am_platform_admin in the database)
  "/admin": STAFF,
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
 * Owners keep both for now: a centre without an academic manager has nobody
 * else to approve drafts (see the P2 plan, "Owner academic writes").
 */
export const CAPABILITY = {
  author: AUTHORS,
  approve: ["owner", "academic_manager"],
  grade: ["owner", "academic_manager", "mentor"],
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
