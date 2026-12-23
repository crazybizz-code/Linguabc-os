import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { translator } from "@/i18n";
import { actAs, localeFor, preferredMembership, requireSecondStep } from "@/lib/auth/current";
import { getWorkspaces, homePath, type Role } from "@/lib/auth/workspace";
import { pickWorkspace, pickActiveWorkspace } from "@/lib/auth/access";

export type PortalKind = "parent" | "student";

/**
 * The signed-in parent's or student's portal: their membership, the
 * children (or self) they may see — Row Level Security decides that —
 * and their language. Parents default to Uzbek, students use English.
 */
export const getPortalContext = cache(async (kind: PortalKind) => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  await requireSecondStep(supabase);

  const [workspaces, profile, preferred] = await Promise.all([
    getWorkspaces(supabase, userId),
    supabase.from("profiles").select("locale, full_name, phone").eq("id", userId).maybeSingle(),
    preferredMembership(),
  ]);
  const workspace = pickActiveWorkspace(workspaces, preferred, [kind as Role]);
  if (!workspace) redirect(workspaces[0] ? homePath(pickWorkspace(workspaces, preferred)!.role) : "/");
  // act as this parent or student membership (0079): a parent who is also
  // staff sees only their own children here, never the whole centre
  await actAs(supabase, workspaces, workspace.membershipId);

  const { data: children } = await supabase
    .from("students")
    .select("id, full_name")
    .eq("center_id", workspace.centerId)
    .order("full_name");

  const locale = localeFor(workspace.role, profile.data?.locale);
  return {
    supabase,
    userId,
    workspace,
    workspaces,
    children: children ?? [],
    locale,
    t: translator(locale),
    profile: profile.data,
  };
});

export type PortalContext = Awaited<ReturnType<typeof getPortalContext>>;

/** The child to show: ?child=… if it is one of theirs, else the first. */
export function pickChild(ctx: PortalContext, requested: unknown) {
  const id = typeof requested === "string" ? requested : "";
  return ctx.children.find((c) => c.id === id) ?? ctx.children[0] ?? null;
}
