import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isLocale, translator, type Locale } from "@/i18n";
import { getWorkspaces, homePath, type Role, type Workspace } from "./workspace";
import { ACTIVE_MEMBERSHIP_COOKIE, canOpen, can, pickWorkspace, pickActiveWorkspace, type Capability } from "./access";

export const STAFF_ROLES: Role[] = ["owner", "admin", "academic_manager", "mentor"];

/** The membership id the person last switched to (a preference, re-checked against their memberships). */
export async function preferredMembership(): Promise<string | null> {
  return (await cookies()).get(ACTIVE_MEMBERSHIP_COOKIE)?.value ?? null;
}

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * Tells the database which membership acts in this signed-in session
 * (migration 0079). The database accepts only one of the person's own active
 * memberships and keeps the choice per session, so the cookie stays a mere
 * preference. With a single membership there is nothing to choose. Call it
 * before reading or writing anything that depends on the role.
 */
export async function actAs(supabase: Client, workspaces: readonly { membershipId: string }[], membershipId: string): Promise<void> {
  if (workspaces.length < 2) return;
  const { error } = await supabase.rpc("set_active_membership", { p_membership: membershipId });
  // PGRST202: the function is not deployed yet (app released before 0079); the database then still uses the old rules
  if (error && error.code !== "PGRST202") throw new Error(`Could not switch role: ${error.message}`);
}

/**
 * Someone who turned on two-step sign-in must enter their code before any
 * workspace opens. (The claims say which level this session reached.)
 */
export async function requireSecondStep(supabase: Awaited<ReturnType<typeof createClient>>, back?: string) {
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data?.currentLevel === "aal1" && data?.nextLevel === "aal2") redirect(back ? `/mfa?next=${encodeURIComponent(back)}` : "/mfa");
}

/**
 * Interface language. Staff (owner, admin, academic manager, mentor) and
 * parents choose uz / ru / en, default Uzbek; the choice is stored on their
 * profile. Students use English (they are learning it).
 */
export function localeFor(role: Role, saved: string | null | undefined): Locale {
  if (role === "student") return "en";
  return isLocale(saved) ? saved : "uz";
}

/**
 * The signed-in staff member's workspace, resolved once per request.
 * Redirects anyone who is not staff to their own home.
 */
export const getStaffContext = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  await requireSecondStep(supabase);

  const [workspaces, profile, preferred] = await Promise.all([
    getWorkspaces(supabase, userId),
    supabase.from("profiles").select("locale").eq("id", userId).maybeSingle(),
    preferredMembership(),
  ]);
  // Never silently change the selected role when opening a staff page.
  const workspace = pickActiveWorkspace(workspaces, preferred, STAFF_ROLES);
  if (!workspace) redirect(workspaces[0] ? homePath(pickWorkspace(workspaces, preferred)!.role) : "/");
  // the database acts with this membership only, for every query below (0079)
  await actAs(supabase, workspaces, workspace.membershipId);

  const isAdmin = workspace.role === "owner" || workspace.role === "admin";
  const isStaff = isAdmin || workspace.role === "academic_manager";
  const locale = localeFor(workspace.role, profile.data?.locale);
  return {
    supabase, userId, workspace: workspace as Workspace, isAdmin, isStaff, locale, t: translator(locale),
    /** Every active membership of this person, for the role switcher. */
    workspaces,
    /** Whether the active role may take an academic action in the UI (the database re-checks). */
    can: (capability: Capability) => can(workspace.role, capability),
  };
});

/**
 * The staff context for a page, after checking that the active role may open
 * it (ROUTE_ACCESS in ./access). Anyone else goes to their own home page.
 * Pass the page's route as written in the app folder, e.g. "/students/[id]".
 */
export async function requireAccess(route: string) {
  const ctx = await getStaffContext();
  if (!canOpen(ctx.workspace.role, route)) redirect(homePath(ctx.workspace.role));
  return ctx;
}

export type StaffContext = Awaited<ReturnType<typeof getStaffContext>>;

/** Shown when the active role may not do an action (switch roles at the top of the page). */
export const ROLE_CANNOT = "Your current role can't do this. Switch role at the top of the page if you have another one.";

/**
 * Server actions call this before academic writes: the staff context, or null
 * when the active workspace's role has none of the given capabilities. The
 * database enforces the same rules for the active membership (0079); this
 * gives the person a clear message instead of a database error.
 */
export async function staffWith(...anyOf: Capability[]): Promise<StaffContext | null> {
  const ctx = await getStaffContext();
  return anyOf.some((c) => ctx.can(c)) ? ctx : null;
}
