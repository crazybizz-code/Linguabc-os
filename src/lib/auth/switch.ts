"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaces } from "./workspace";
import { actAs } from "./current";
import { langOf, PORTAL_COOKIE, portalCookie, portalOf } from "./portals";
import { ACTIVE_MEMBERSHIP_COOKIE, can, homePath, pickWorkspace, type Role } from "./access";

/** Who came in through a portal signs out to the one of the role they switched to. */
async function followPortal(role: Role) {
  const jar = await cookies(), used = jar.get(PORTAL_COOKIE)?.value;
  if (used) jar.set(PORTAL_COOKIE, portalCookie(portalOf(role), langOf(used.split(".")[1])), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
}

/**
 * Switch to another of the signed-in person's memberships (an owner who also
 * teaches has a separate mentor membership). The id is accepted only if the
 * database lists it among this user's active memberships; anything else is
 * ignored. The choice is remembered in an httpOnly cookie and decides which
 * workspace, menu and landing page the person gets.
 *
 * The database is told too (set_active_membership, migration 0079): it then
 * acts with this membership only, for this signed-in session, and accepts
 * only the person's own active memberships. Every later request re-applies
 * the cookie's choice through getStaffContext / getPortalContext.
 */
export async function switchWorkspace(membershipId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(membershipId)) return;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  const all = await getWorkspaces(supabase, userId);
  const target = all.find((w) => w.membershipId === membershipId);
  if (!target) return;
  await actAs(supabase, all, target.membershipId);
  (await cookies()).set(ACTIVE_MEMBERSHIP_COOKIE, target.membershipId, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
  await followPortal(target.role);
  redirect(homePath(target.role));
}

/**
 * An owner who also teaches (or leads the academic side) gets a separate
 * mentor or academic manager membership in their own centre, then switches to
 * it (founder decision 2). Uses the ordinary invite: the owner invites
 * themselves, and the invite is accepted at once by the same signed-in user.
 * The database still checks both steps (only an owner or admin may invite;
 * one membership per role per person and centre).
 */
export async function addOwnRole(role: "mentor" | "academic_manager"): Promise<{ error?: string }> {
  if (role !== "mentor" && role !== "academic_manager") return { error: "Choose a role." };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  const all = await getWorkspaces(supabase, userId);
  const ownerOf = pickWorkspace(all, (await cookies()).get(ACTIVE_MEMBERSHIP_COOKIE)?.value, ["owner"]);
  if (!ownerOf || !can(ownerOf.role, "teach_self")) return { error: "Only the centre's owner can do this." };
  if (all.some((w) => w.centerId === ownerOf.centerId && w.role === role)) return { error: "You already have this role." };

  const email = typeof data?.claims?.email === "string" ? data.claims.email : undefined;
  const { data: invite, error } = await supabase.rpc("invite_member", {
    p_center: ownerOf.centerId, p_role: role, p_full_name: ownerOf.fullName, p_email: email,
  });
  const code = invite?.[0]?.invite_code;
  if (error || !code) return { error: "Could not add the role. Please try again." };
  const { data: membershipId, error: acceptError } = await supabase.rpc("accept_invite", { p_code: code });
  if (acceptError || !membershipId) return { error: "Could not add the role. Please try again." };
  await actAs(supabase, [...all, { membershipId }], membershipId);
  (await cookies()).set(ACTIVE_MEMBERSHIP_COOKIE, membershipId, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
  await followPortal(role);
  redirect(homePath(role));
}
