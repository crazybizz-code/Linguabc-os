"use server";

import { revalidatePath } from "next/cache";
import { ROLE_CANNOT, staffWith } from "@/lib/auth/current";
import { explain, httpsUrl } from "@/lib/learning";
import type { ActionState } from "../../actions";

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const NOT_HTTPS = "Enter a full link that starts with https://";

/** The group's usual meeting link; empty takes it away. */
export async function setGroupLink(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("live_links");
  if (!ctx) return { error: ROLE_CANNOT };
  const raw = str(form.get("url")), url = httpsUrl(raw);
  if (raw && !url) return { error: NOT_HTTPS };
  const { error } = await ctx.supabase.rpc("set_group_live_link", { p_group: str(form.get("group_id")), p_url: url });
  if (error) return { error: explain(error.message) };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** One lesson: the group's usual link, its own link, or in the classroom. */
export async function setLessonLink(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("live_links");
  if (!ctx) return { error: ROLE_CANNOT };
  const mode = str(form.get("mode")), url = mode === "link" ? httpsUrl(str(form.get("url"))) : null;
  if (mode === "link" && !url) return { error: NOT_HTTPS };
  const { error } = await ctx.supabase.rpc("set_lesson_live_link", { p_lesson: str(form.get("lesson_id")), p_mode: mode, p_url: url });
  if (error) return { error: explain(error.message) };
  revalidatePath("/", "layout");
  return { ok: true };
}
