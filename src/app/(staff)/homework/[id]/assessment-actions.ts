"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { ROLE_CANNOT, staffWith } from "@/lib/auth/current";
import { jobsFingerprint } from "@/lib/assessment/view";
import { headStart } from "@/lib/assessment/worker";

const UUID = /^[0-9a-f-]{36}$/i;
type Result = { ok?: boolean; error?: string };

function friendly(message: string) {
  if (/forbidden|permission|row-level/i.test(message)) return "You don't have permission to do that.";
  if (/changed by someone else|5 times|switched off|is off for this centre|no written or spoken|does not mark speaking yet|is not on for this kind of work/i.test(message)) return message.replace(/^ERROR:\s*/, "");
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

/**
 * Asks the assessment queue for an AI result. `seen` is the latest AI result
 * on the mentor's screen: if a job is already running, or a newer result
 * arrived meanwhile, the database starts (and charges) nothing new.
 */
export async function requestAssessment(submissionId: string, seen: string | null): Promise<Result & { state?: "queued" | "running" | "ready" }> {
  if (!UUID.test(submissionId) || (seen && !UUID.test(seen))) return { error: "Could not save. Please try again." };
  const ctx = await staffWith("grade");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const { data, error } = await supabase.rpc("request_assessment", { p_submission: submissionId, p_seen: seen ?? undefined });
  if (error) return { error: friendly(error.message) };
  const state = (data as { state: "queued" | "running" | "ready" }).state;
  if (state !== "ready") after(() => headStart());
  revalidatePath("/homework", "layout");
  return { ok: true, state };
}

/** Where the AI checks of a homework stand, for the open page to compare (RLS decides what is seen). */
export async function assessmentStates(homeworkId: string): Promise<string | null> {
  if (!UUID.test(homeworkId)) return null;
  const ctx = await staffWith("grade");
  if (!ctx) return null;
  const { data: subs } = await ctx.supabase.from("submissions").select("id").eq("homework_id", homeworkId);
  if (!subs?.length) return null;
  const { data: jobs } = await ctx.supabase.from("assessment_jobs").select("submission_id, status, hold_reason, last_error, created_at").in("submission_id", subs.map((s) => s.id));
  return jobs ? jobsFingerprint(jobs) : null;
}
