"use server";

import { revalidatePath } from "next/cache";
import { getStaffContext } from "@/lib/auth/current";

/** Hides the checklist for the owner and every admin (dismiss_onboarding checks the role). */
export async function dismissOnboarding() {
  const { supabase, workspace } = await getStaffContext();
  await supabase.rpc("dismiss_onboarding", { p_center: workspace.centerId });
  revalidatePath("/dashboard");
}
