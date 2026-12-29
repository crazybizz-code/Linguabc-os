"use server";

import { revalidatePath } from "next/cache";
import { ROLE_CANNOT, staffWith } from "@/lib/auth/current";
import { dueAt, homeworkError } from "@/lib/homework/due";
import type { ActionState } from "../../actions";

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

export async function changeHomework(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const due = dueAt(form);
  if (!due) return { error: "Choose a due date." };
  const { error } = await ctx.supabase.rpc("change_homework", { p_homework: str(form.get("homework_id")), p_due_at: due, p_note: str(form.get("note")) });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true };
}

export async function withdrawHomework(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const { error } = await ctx.supabase.rpc("withdraw_homework", { p_homework: str(form.get("homework_id")), p_reason: str(form.get("reason")) });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true };
}

/** The right answers, or the model answers, of a closed homework: shown to its students or hidden again (0108). */
export async function releaseAnswers(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { error } = await ctx.supabase.rpc("release_homework_answers", { p_homework: str(form.get("homework_id")), p_what: str(form.get("what")), p_show: form.get("show") === "yes" });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true };
}

export async function returnSubmission(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { error } = await ctx.supabase.rpc("return_submission", { p_submission: str(form.get("submission_id")), p_note: str(form.get("note")) });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true };
}
