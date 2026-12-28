"use server";

import { revalidatePath } from "next/cache";
import { getPlatformContext } from "@/lib/auth/platform";
import type { ActionState } from "@/app/(staff)/actions";

/** Jamy admin: unused uploads are deleted (on) or only listed (off); 0105. */
export async function saveStorageCleanup(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getPlatformContext();
  const { error } = await supabase.rpc("set_storage_cleanup", { p_on: form.get("on") === "true" });
  if (error) return { error: /forbidden|permission/i.test(error.message) ? "You don't have permission to do that." : "Could not save. Please try again." };
  revalidatePath("/platform");
  return { ok: true };
}
