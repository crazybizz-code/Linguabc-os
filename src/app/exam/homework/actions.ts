"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { headStart } from "@/lib/assessment/worker";
import { getPortalContext } from "@/lib/portal/context";
import type { ExamKind } from "@/lib/exams";
import type { Question } from "@/lib/questions";

/** What start_exam and save_exam return (0083). The questions come only while the test runs. */
export type TestState = {
  status: "in_progress" | "submitted" | "reviewed"; exam: ExamKind; title: string; deadline_at: string; server_now: string;
  answers: Record<string, string>; questions?: Question[]; late?: boolean;
};
export type TestResult = { test?: TestState; error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KNOWN = /^(Start the test first|This answer is already saved|Answer the questions in order|A recording is missing|Your answers are too long)/;
const friendly = (m: string) => (/forbidden|permission/i.test(m) ? "You can't take this test." : KNOWN.test(m) ? m : "Could not save. Please try again.");

function done(test: TestState) {
  if (test.status === "in_progress") return;
  revalidatePath("/student", "layout");
  after(() => headStart({ jobBudgetMs: 60_000 }));   // pg_cron is the guarantee; this only saves up to a minute
}

/** Starts the test or carries on with it. The database keeps the deadline. */
export async function startTest(homeworkId: string): Promise<TestResult> {
  if (!UUID.test(homeworkId)) return { error: "Test not found." };
  const { supabase } = await getPortalContext("student");
  const { data, error } = await supabase.rpc("start_exam", { p_homework: homeworkId });
  if (error || !data) return { error: friendly(error?.message ?? "") };
  const test = data as unknown as TestState;
  done(test);
  return { test };
}

/** Saves answers; `submit` hands the test in. The database refuses anything after the deadline. */
export async function saveTest(homeworkId: string, answers: Record<string, string>, submit: boolean): Promise<TestResult> {
  if (!UUID.test(homeworkId)) return { error: "Test not found." };
  const clean = Object.fromEntries(Object.entries(answers).filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && typeof v === "string" && v.length <= 20000));
  const { supabase } = await getPortalContext("student");
  const { data, error } = await supabase.rpc("save_exam", { p_homework: homeworkId, p_answers: clean, p_submit: submit });
  if (error || !data) return { error: friendly(error?.message ?? "") };
  const test = data as unknown as TestState;
  done(test);
  return { test };
}
