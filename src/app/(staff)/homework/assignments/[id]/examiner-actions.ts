"use server";

import { revalidatePath } from "next/cache";
import { ROLE_CANNOT, staffWith } from "@/lib/auth/current";
import { examOf } from "@/lib/exams";
import { content } from "@/lib/questions";
import { recordExaminer } from "@/lib/speaking-exam/examiner";

/** Records what has no recording yet. A test nobody approved is not worth paying for. */
export async function recordVoice(assignmentId: string, attempt?: string): Promise<{ made?: number; error?: string }> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  if (!/^[0-9a-f-]{36}$/.test(assignmentId)) return { error: "Something went wrong. Try again." };
  const { data: a } = await ctx.supabase.from("assignments").select("content, status").eq("id", assignmentId).eq("center_id", ctx.workspace.centerId).maybeSingle();
  const body = content(a?.content);
  if (a?.status !== "approved" || examOf(body.exam) !== "speaking") return { error: "Only an approved speaking test can be recorded." };
  const r = await recordExaminer(ctx.supabase, ctx.workspace.centerId, body.questions ?? [], attempt);
  revalidatePath(`/homework/assignments/${assignmentId}`);
  return r;
}
