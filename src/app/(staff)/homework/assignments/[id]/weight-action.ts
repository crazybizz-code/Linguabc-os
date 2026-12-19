"use server";

import { revalidatePath } from "next/cache";
import { ROLE_CANNOT, staffWith } from "@/lib/auth/current";

/** Staff or the assignment's author (checked in set_assignment_weight). null: weigh by marks. */
export async function setAssignmentWeight(assignmentId: string, weight: number | null): Promise<{ ok?: boolean; error?: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(assignmentId)) return { error: "Could not save. Please try again." };
  if (weight != null && !(Number.isInteger(weight) && weight >= 0 && weight <= 100)) return { error: "The weight is a percentage from 0 to 100." };
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase } = ctx;
  const { error } = await supabase.rpc("set_assignment_weight", { p_assignment: assignmentId, p_objective_weight: weight });
  if (error) return { error: /forbidden|permission/i.test(error.message) ? "You don't have permission to do that." : "Could not save. Please try again." };
  revalidatePath(`/homework/assignments/${assignmentId}`);
  return { ok: true };
}
