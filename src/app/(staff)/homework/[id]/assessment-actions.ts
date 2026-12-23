"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { ROLE_CANNOT, staffWith } from "@/lib/auth/current";
import { headStart } from "@/lib/assessment/worker";

const UUID = /^[0-9a-f-]{36}$/i;
type Result = { ok?: boolean; error?: string };

function friendly(message: string) {
  if (/forbidden|permission|row-level/i.test(message)) return "You don't have permission to do that.";
  if (/changed by someone else|5 times|switched off|is off for this centre|no written or spoken/i.test(message)) return message.replace(/^ERROR:\s*/, "");
  return "Could not save. Please try again.";
}

/**
 * Releases the AI result to the student as it is. `expectedRelease` is the
 * release the mentor was looking at (none yet: empty); if another mentor
 * released since, the database refuses and asks to reload. A repeated click
 * changes nothing.
 */
export async function approveAssessment(submissionId: string, assessmentId: string, expectedRelease: string | null): Promise<Result> {
  if (!UUID.test(submissionId) || !UUID.test(assessmentId) || (expectedRelease && !UUID.test(expectedRelease))) return { error: "Could not save. Please try again." };
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const { error } = await supabase.rpc("release_assessment", {
    p_submission: submissionId, p_assessment: assessmentId, p_expected_release: expectedRelease ?? undefined,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/homework", "layout");
  revalidatePath("/students", "layout");
  return { ok: true };
}

/** Asks for a fresh AI assessment (after a failure, or for a second opinion). */
export async function retryAssessment(submissionId: string): Promise<Result> {
  if (!UUID.test(submissionId)) return { error: "Could not save. Please try again." };
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const { error } = await supabase.rpc("retry_assessment", { p_submission: submissionId });
  if (error) return { error: friendly(error.message) };
  after(() => headStart());
  revalidatePath("/homework", "layout");
  return { ok: true };
}
