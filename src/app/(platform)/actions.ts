"use server";

import { revalidatePath } from "next/cache";
import { getPlatformContext } from "@/lib/auth/platform";

/** Interface language for a Jamy admin in the platform area (stored on their profile). */
export async function setPlatformLocale(locale: string) {
  const { supabase, userId } = await getPlatformContext();
  if (!["en", "uz", "ru"].includes(locale)) return;
  await supabase.from("profiles").update({ locale }).eq("id", userId);
  revalidatePath("/platform", "layout");
}
