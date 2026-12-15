"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaces } from "./workspace";
import { ACTIVE_MEMBERSHIP_COOKIE, homePath } from "./access";

/**
 * Switch to another of the signed-in person's memberships (an owner who also
 * teaches has a separate mentor membership). The id is accepted only if the
 * database lists it among this user's active memberships; anything else is
 * ignored. The choice is remembered in an httpOnly cookie and decides which
 * workspace, menu and landing page the person gets.
 *
 * Note: this changes what the app shows, not what the database allows. Until
 * the P2 migration enforces the active role server-side, RLS still grants the
 * union of the person's memberships (docs/ROLE-SEPARATION.md).
 */
export async function switchWorkspace(membershipId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(membershipId)) return;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  const target = (await getWorkspaces(supabase, userId)).find((w) => w.membershipId === membershipId);
  if (!target) return;
  (await cookies()).set(ACTIVE_MEMBERSHIP_COOKIE, target.membershipId, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
  redirect(homePath(target.role));
}
