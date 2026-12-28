"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { headStart } from "@/lib/assessment/worker";
import { getPortalContext } from "@/lib/portal/context";
import { askFollowup, clipLinks, followupsReady } from "@/lib/speaking-exam/examiner";
import type { TestKind } from "@/lib/exams";
import { audioUrl, LIBRARY_AUDIO } from "@/lib/audio";
import type { Answers, Question, QuestionGroup, TestSection } from "@/lib/questions";

/** What start_exam and save_exam return (0083). The questions come only while the test runs. */
export type TestState = {
  status: "in_progress" | "submitted" | "reviewed"; exam: TestKind; title: string; started_at: string; deadline_at: string; server_now: string;
  answers: Answers; questions?: Question[]; late?: boolean;
  /** A whole Reading or Listening test (0101); `audio` only from startTest: links by section. */
  groups?: QuestionGroup[]; sections?: TestSection[]; audio?: Record<string, string>;
  /** Only from startTest: links to the examiner's recordings by question, and whether the AI may be asked for follow-ups. */
  clips?: Record<string, string>; followups?: boolean;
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
  const { supabase, workspace } = await getPortalContext("student");
  const { data, error } = await supabase.rpc("start_exam", { p_homework: homeworkId });
  if (error || !data) return { error: friendly(error?.message ?? "") };
  const test = data as unknown as TestState;
  done(test);
  if (test.exam === "speaking" && test.questions?.length) {
    // (started, so the student may hear the questions)
    const [clips, followups] = await Promise.all([clipLinks(workspace.centerId, test.questions), test.questions.some((q) => q.followup) && followupsReady()]);
    return { test: { ...test, clips, followups } };
  }
  if (test.exam === "listening" && test.sections) {
    const links = await Promise.all(test.sections.map(async (s) => [s.id, await audioUrl(supabase, s.audio_path, LIBRARY_AUDIO)] as const));
    if (links.some(([, url]) => !url)) return { error: "The recording could not be loaded. Check your connection." };
    return { test: { ...test, audio: Object.fromEntries(links) as Record<string, string> } };
  }
  return { test };
}

/** The AI gets this long; then the author's own question is asked and a late one no longer counts. */
const FOLLOWUP_MS = 6000;

/**
 * The follow-up to ask at this place: the AI's, or none ("spare": the
 * author's own question). Whatever goes wrong, the answer is the spare.
 */
export async function nextFollowup(homeworkId: string, questionId: string): Promise<{ prompt?: string }> {
  if (!UUID.test(homeworkId) || !/^[\w-]{1,40}$/.test(questionId)) return {};
  try {
    const { supabase, children } = await getPortalContext("student");
    const { data: sub } = await supabase.from("submissions").select("id").eq("homework_id", homeworkId).eq("student_id", children[0]?.id ?? "").eq("status", "in_progress").maybeSingle();
    if (!sub) return {};
    const work = askFollowup(sub.id, questionId).catch(() => null);
    after(() => work.then(() => undefined));   // a slow call is still finished and its cost recorded
    const prompt = await Promise.race([work, new Promise<null>((r) => setTimeout(r, FOLLOWUP_MS, null))]);
    return prompt ? { prompt } : {};
  } catch { return {}; }
}

/** Saves answers; `submit` hands the test in; `spare` is a follow-up at which the author's question was asked although the AI had been tried. The database refuses anything after the deadline. */
export async function saveTest(homeworkId: string, answers: Answers, submit: boolean, spare?: string): Promise<TestResult> {
  if (!UUID.test(homeworkId)) return { error: "Test not found." };
  const clean = Object.fromEntries(Object.entries(answers).filter(([k, v]) => /^[\w-]{1,40}$/.test(k) && (typeof v === "string" ? v.length <= 20000 : Array.isArray(v) ? v.length <= 20 && v.every(Number.isInteger) : Number.isInteger(v))));
  const { supabase } = await getPortalContext("student");
  if (spare && /^[\w-]{1,40}$/.test(spare)) {
    // before the answer: what it answers is final with it
    const { error } = await supabase.rpc("use_spare_question", { p_homework: homeworkId, p_question: spare });
    if (error && error.code !== "PGRST202") return { error: friendly(error.message) };   // (no such function: a database before 0092 has only the author's questions)
  }
  const { data, error } = await supabase.rpc("save_exam", { p_homework: homeworkId, p_answers: clean, p_submit: submit });
  if (error || !data) return { error: friendly(error?.message ?? "") };
  const test = data as unknown as TestState;
  done(test);
  return { test };
}
