"use server";

import { getStaffContext } from "@/lib/auth/current";
import { aiConfigured, AiUnavailable } from "@/lib/ai/gemini";
import { assessSpeaking, assessWriting, type Meter } from "@/lib/assessment/engine";
import { assessmentAsText, type Assessment } from "@/lib/assessment/core";
import { inferTask, isSpeakingPart, isWritingTask, type SpeakingPart, type WritingTask } from "@/lib/assessment/rubrics";
import { wordCount } from "@/lib/assessment/scoring";
import { content as parseContent, type Answers } from "@/lib/questions";
import { SPEAKING_BUCKET } from "@/lib/speaking";

export type FeedbackDraft = { draft?: { assessment: Assessment; text: string }; error?: string };

class LimitReached extends Error {}

/**
 * Each model call is one row in ai_requests, claimed under the teacher's own
 * session, so the database's role check and AI limits apply as before.
 */
function meterFor(supabase: Awaited<ReturnType<typeof getStaffContext>>["supabase"], center: string, kind: "feedback" | "speaking"): Meter {
  let id: number | null = null;
  return {
    async start() {
      const { data, error } = await supabase.rpc("claim_ai_request", { p_center: center, p_kind: kind });
      if (error || data == null) throw new LimitReached(error && /AI limit/.test(error.message) ? error.message : "You don't have permission to do that.");
      id = Number(data);
    },
    async finish(usage, ok) {
      if (id == null) return;
      await supabase.rpc("finish_ai_request", {
        p_id: id, p_model: usage?.model ?? "", p_prompt: usage?.prompt ?? 0, p_completion: usage?.completion ?? 0, p_cost: usage?.cost ?? 0, p_ok: ok,
      });
      id = null;
    },
  };
}

function failed(e: unknown): FeedbackDraft {
  if (e instanceof LimitReached || e instanceof AiUnavailable) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong. Try again." };
}

async function loadSubmission(submissionId: string) {
  const { supabase, workspace } = await getStaffContext();
  const { data: sub } = await supabase.from("submissions")
    .select("id, answers, homework(assignments(level, content))").eq("id", submissionId).maybeSingle();
  return { supabase, workspace, sub };
}

/**
 * Ask the assessment engine for a draft on a submission's written answers
 * (manual workflow). Returns a draft only: the teacher edits it and saves the
 * review. The submission is loaded under the teacher's own access rules.
 */
export async function draftFeedback(submissionId: string): Promise<FeedbackDraft> {
  if (!/^[0-9a-f-]{36}$/i.test(submissionId)) return { error: "Could not save. Please try again." };
  if (!aiConfigured()) return { error: "AI is not configured yet. Add an AI key in the hosting settings." };
  const { supabase, workspace, sub } = await loadSubmission(submissionId);
  if (!sub) return { error: "You don't have permission to do that." };
  const body = parseContent(sub.homework?.assignments?.content);
  const answers = (sub.answers ?? {}) as Answers;
  const tasks = (body.questions ?? [])
    .filter((q) => q.type === "open" && typeof answers[q.id] === "string" && wordCount(answers[q.id] as string) > 0)
    .slice(0, 3)
    .map((q) => {
      const known = q.task && isWritingTask(q.task) ? { task: q.task, guessed: false } : inferTask(q.prompt, "open");
      return { task: known.task as WritingTask, guessed: known.guessed, prompt: q.prompt, answer: answers[q.id] as string };
    });
  if (tasks.length === 0) return { error: "There is no written answer to check." };
  if (tasks.reduce((n, t) => n + wordCount(t.answer), 0) < 20) return { error: "The written answer is too short for useful feedback." };
  try {
    const assessment = await assessWriting(
      { level: sub.homework?.assignments?.level, visual: body.passage ? { text: body.passage } : null, tasks },
      { mode: "manual", meter: meterFor(supabase, workspace.centerId, "feedback") },
    );
    return { draft: { assessment, text: assessmentAsText(assessment) } };
  } catch (e) {
    return failed(e);
  }
}

const MIME: Record<string, string> = { m4a: "audio/mp4", mp4: "audio/mp4", ogg: "audio/ogg", webm: "audio/webm", mp3: "audio/mpeg", wav: "audio/wav" };
const MAX_BYTES = 15 * 1024 * 1024;

/**
 * The same for spoken answers: the recordings are downloaded under the
 * teacher's own storage access (0060) and sent to the engine, which
 * transcribes them and judges pronunciation from the audio.
 */
export async function draftSpeakingFeedbackFor(submissionId: string): Promise<FeedbackDraft> {
  if (!/^[0-9a-f-]{36}$/i.test(submissionId)) return { error: "Could not save. Please try again." };
  if (!aiConfigured()) return { error: "AI is not configured yet. Add an AI key in the hosting settings." };
  const { supabase, workspace, sub } = await loadSubmission(submissionId);
  if (!sub) return { error: "You don't have permission to do that." };
  const body = parseContent(sub.homework?.assignments?.content);
  const answers = (sub.answers ?? {}) as Answers;
  const spoken = (body.questions ?? [])
    .filter((q) => q.type === "speak" && typeof answers[q.id] === "string" && answers[q.id] !== "")
    .slice(0, 4);
  if (spoken.length === 0) return { error: "There is no recording to check." };

  const parts = [];
  let bytes = 0;
  for (const q of spoken) {
    const path = answers[q.id] as string;
    const { data: file } = await supabase.storage.from(SPEAKING_BUCKET).download(path);
    if (!file) return { error: "A recording could not be opened. Play it here first; if it does not play, ask the student to record again." };
    bytes += file.size;
    if (bytes > MAX_BYTES) return { error: "The recordings are too long for AI feedback. Listen and mark them yourself." };
    const ext = path.split(".").pop() ?? "";
    const known = q.task && isSpeakingPart(q.task) ? { task: q.task, guessed: false } : inferTask(q.prompt, "speak");
    parts.push({
      task: known.task as SpeakingPart, guessed: known.guessed, prompt: q.prompt,
      audio: { mimeType: MIME[ext] ?? "audio/webm", data: Buffer.from(await file.arrayBuffer()).toString("base64") },
    });
  }
  try {
    const assessment = await assessSpeaking({ level: sub.homework?.assignments?.level, parts }, { mode: "manual", meter: meterFor(supabase, workspace.centerId, "speaking") });
    return { draft: { assessment, text: assessmentAsText(assessment) } };
  } catch (e) {
    return failed(e);
  }
}
