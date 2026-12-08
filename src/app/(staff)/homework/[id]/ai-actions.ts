"use server";

import { getStaffContext } from "@/lib/auth/current";
import { aiConfigured, AiUnavailable } from "@/lib/ai/gemini";
import { draftAsText, draftWritingFeedback, wordCount, type WritingDraft } from "@/lib/ai/writing-feedback";
import { content as parseContent, type Answers } from "@/lib/questions";

export type FeedbackDraft = { draft?: WritingDraft & { text: string }; error?: string };

/**
 * Ask the AI for a band estimate and feedback on a submission's written
 * answers. Returns a draft only: the teacher edits it and saves the review.
 * The submission is loaded under the teacher's own access rules.
 */
export async function draftFeedback(submissionId: string): Promise<FeedbackDraft> {
  if (!/^[0-9a-f-]{36}$/i.test(submissionId)) return { error: "Could not save. Please try again." };
  if (!aiConfigured()) return { error: "AI is not configured yet. Add an AI key in the hosting settings." };
  const { supabase, workspace } = await getStaffContext();
  const { data: sub } = await supabase.from("submissions")
    .select("id, answers, homework(assignments(level, content))").eq("id", submissionId).maybeSingle();
  if (!sub) return { error: "You don't have permission to do that." };
  const body = parseContent(sub.homework?.assignments?.content);
  const answers = (sub.answers ?? {}) as Answers;
  const items = (body.questions ?? [])
    .filter((q) => q.type === "open" && typeof answers[q.id] === "string" && wordCount(answers[q.id] as string) > 0)
    .map((q) => ({ prompt: q.prompt, answer: answers[q.id] as string }));
  if (items.length === 0) return { error: "There is no written answer to check." };
  if (items.reduce((n, i) => n + wordCount(i.answer), 0) < 20) return { error: "The written answer is too short for useful feedback." };

  const { data: id, error } = await supabase.rpc("claim_ai_request", { p_center: workspace.centerId, p_kind: "feedback" });
  if (error || id == null) return { error: error && /AI limit/.test(error.message) ? error.message : "You don't have permission to do that." };
  try {
    const { draft, usage } = await draftWritingFeedback({ level: sub.homework?.assignments?.level, passage: body.passage, items });
    await supabase.rpc("finish_ai_request", { p_id: id, p_model: usage.model, p_prompt: usage.prompt, p_completion: usage.completion, p_cost: usage.cost ?? 0, p_ok: true });
    return { draft: { ...draft, text: draftAsText(draft) } };
  } catch (e) {
    await supabase.rpc("finish_ai_request", { p_id: id, p_model: "", p_prompt: 0, p_completion: 0, p_cost: 0, p_ok: false });
    if (e instanceof AiUnavailable) return { error: e.message };
    console.error(e);
    return { error: "Something went wrong. Try again." };
  }
}
