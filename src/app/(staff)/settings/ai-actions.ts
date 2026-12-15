"use server";

import { revalidatePath } from "next/cache";
import { getStaffContext } from "@/lib/auth/current";

/** Owner or administrator: automatic assessment on or off, and who releases results. */
export async function setAssessmentSettings(enabled: boolean, policy: "mentor_approval" | "auto_release"): Promise<{ ok?: boolean; error?: string }> {
  if (policy !== "mentor_approval" && policy !== "auto_release") return { error: "Could not save. Please try again." };
  const { supabase, workspace } = await getStaffContext();
  const { error } = await supabase.rpc("set_assessment_settings", { p_center: workspace.centerId, p_enabled: !!enabled, p_policy: policy });
  if (error) {
    if (/forbidden|permission/i.test(error.message)) return { error: "You don't have permission to do that." };
    if (/automatic release|auto.?release/i.test(error.message)) return { error: "Automatic release is not available for this centre yet. Results must first be checked against your mentors' marks." };
    return { error: "Could not save. Please try again." };
  }
  revalidatePath("/settings");
  return { ok: true };
}
