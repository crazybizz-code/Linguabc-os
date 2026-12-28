/**
 * The three front doors of Jamy. A portal is only a login page with its own
 * words: there is one account, one sign-in and one set of permissions. Which
 * roles somebody has comes from their memberships in the database, never from
 * the portal (docs/SECURITY.md). /login stays the neutral door for everybody,
 * Jamy's own administrators included.
 *
 * Pure module, so tests/ts/portals.test.mjs reads the same table.
 */
import { homePath, pickWorkspace, type Role } from "./access.ts";

export type PortalKey = "business" | "academic" | "learn";

export const PORTALS: Record<PortalKey, { name: string; roles: readonly Role[] }> = {
  business: { name: "Jamy Business", roles: ["owner", "admin"] },
  academic: { name: "Jamy Academic", roles: ["academic_manager", "mentor"] },
  learn: { name: "Jamy Learn", roles: ["student", "parent"] },
};
export const PORTAL_KEYS = Object.keys(PORTALS) as PortalKey[];

export const isPortal = (v: unknown): v is PortalKey => typeof v === "string" && Object.hasOwn(PORTALS, v);
export const portalOf = (role: Role): PortalKey => PORTAL_KEYS.find((k) => PORTALS[k].roles.includes(role))!;

/** Language of the login pages before anybody is known: the landing page's default. */
export type Lang = "uz" | "ru" | "en";
export const langOf = (v: unknown, fallback: Lang = "uz"): Lang => (v === "uz" || v === "ru" || v === "en" ? v : fallback);

/** An address with its language and the page to open afterwards, leaving out the defaults. */
export function withParams(path: string, lang: Lang, next = "/", fallback: Lang = "uz"): string {
  const q = new URLSearchParams();
  if (lang !== fallback) q.set("lang", lang);
  if (next !== "/") q.set("next", next);
  return q.size ? `${path}?${q}` : path;
}
export const portalLogin = (portal: PortalKey, lang: Lang = "uz", next = "/") => withParams(`/${portal}/login`, lang, next);

/** Every page with a login form or the choice of one (no session is needed there). */
export const LOGIN_PATHS = ["/login", "/signin", ...PORTAL_KEYS.map((k) => `/${k}/login`)];

/** Remembers which door was used, so that signing out leads back to it. Never read for access. */
export const PORTAL_COOKIE = "jamy_portal";
export const portalCookie = (portal: PortalKey, lang: Lang) => `${portal}.${lang}`;
export function loginFromCookie(value: string | undefined): string {
  const [portal, lang] = (value ?? "").split(".");
  return isPortal(portal) ? portalLogin(portal, langOf(lang)) : "/login";
}

/** Pages that decide for themselves who may open them, whatever the portal: an invitation, Jamy's own area. */
const ANY_PORTAL = /^\/(join|platform)(?=[/?#]|$)/;

type W = { membershipId: string; role: Role };
/**
 * Where somebody goes who just signed in through a portal. `workspaces` are
 * their active memberships as the database lists them.
 * - activate: the membership to work in, when the portal has one of theirs
 *   (the one used last if it belongs here, else the most privileged here);
 * - none of theirs belongs here: back to the portal page, which explains it.
 */
export function afterPortalLogin(workspaces: W[], preferredId: string | null | undefined, portal: PortalKey, lang: Lang, next: string): { to: string; activate?: string } {
  if (ANY_PORTAL.test(next)) return { to: next };
  if (!workspaces.length) return { to: "/" };   // no centre yet, or a Jamy administrator: "/" knows
  const here = pickWorkspace(workspaces, preferredId, PORTALS[portal].roles);
  if (!here) return { to: portalLogin(portal, lang) };
  return { to: next === "/" ? homePath(here.role) : next, activate: here.membershipId };
}
