"use server";

import { revalidatePath } from "next/cache";
import { getPortalContext } from "@/lib/portal/context";

/** The student marks a material as done, or takes the mark back. The database checks it is theirs to read. */
export async function setDone(materialId: string, done: boolean): Promise<{ error?: string }> {
  const { supabase } = await getPortalContext("student");
  const { error } = await supabase.rpc("set_material_done", { p_material: materialId, p_done: done });
  if (error) return { error: "Could not save. Please try again." };
  revalidatePath("/student/materials", "layout");
  return {};
}
