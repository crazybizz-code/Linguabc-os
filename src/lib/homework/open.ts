import type { createClient } from "@/lib/supabase/server";
import { content, type AnswerKey } from "@/lib/questions";
import { COURSES, LEVELS, SKILLS, type Draft } from "@/lib/ai/draft";
import { toDraftQuestion } from "@/lib/ai/draft-store";
import { examDraftOf, examOf, figureDraftOf, type ExamDraft } from "@/lib/exams";

/** What the editor was opened on: an assignment to change, or an unfinished draft. A copy has neither. */
export type Opened<D> = { draft: D; source: "upload" | "ai"; edit?: { id: string; revision: number }; draftId?: string };
type Params = Record<string, string | string[] | undefined>;
const UUID = /^[0-9a-f-]{36}$/;
const id = (v: string | string[] | undefined) => (typeof v === "string" && UUID.test(v) ? v : null);

/**
 * ?draft=, ?edit= or ?copy= of the "write it yourself" and test pages.
 * undefined: none of them, a new one. null: it is not there, or not theirs
 * (RLS: drafts are their author's; keys the author's, the group's mentor's
 * and the academic manager's).
 */
export async function openInEditor(supabase: Awaited<ReturnType<typeof createClient>>, center: string, params: Params): Promise<Opened<Draft | ExamDraft> | null | undefined> {
  const draftId = id(params.draft), edit = id(params.edit), from = edit ?? id(params.copy);
  if (draftId) {
    const { data } = await supabase.from("assignment_drafts").select("id, source, body").eq("id", draftId).eq("center_id", center).maybeSingle();
    return data ? { draft: data.body as unknown as Draft | ExamDraft, source: data.source === "ai" ? "ai" : "upload", draftId } : null;
  }
  if (!from) return undefined;
  const [{ data: a }, { data: key }] = await Promise.all([
    supabase.from("assignments").select("title, skill, level, course, mixed, source, content, revision").eq("id", from).eq("center_id", center).in("source", ["upload", "ai"]).maybeSingle(),
    supabase.from("assignment_keys").select("answers, transcript").eq("assignment_id", from).maybeSingle(),
  ]);
  if (!a || !key) return null;
  const body = content(a.content), answers = (key.answers ?? {}) as AnswerKey, questions = body.questions ?? [];
  const level = LEVELS.find((l) => l === a.level) ?? "B1";
  const exam = examOf(body.exam);
  const draft: Draft | ExamDraft = exam ? examDraftOf(exam, a.title, level, questions, a.course) : {
    title: a.title, skill: SKILLS.find((s) => s === a.skill) ?? "reading", level, course: COURSES.find((c) => c === a.course) ?? "general",
    passage: body.passage ?? (a.mixed ? "" : key.transcript) ?? "", ...(a.mixed ? { mixed: true, script: key.transcript ?? "" } : {}), groups: (body.groups ?? []).map((g) => ({ id: g.id, instructions: g.instructions ?? "", options: g.options ?? [], ...(g.image ? { image: g.image } : {}), ...(g.data ? { figure: figureDraftOf(g.data) } : {}) })),
    questions: questions.map((q) => toDraftQuestion(q, answers[q.id])), ...(body.audio_path ? { audio_path: body.audio_path } : {}), ...(body.files ? { files: body.files } : {}),
  };
  return { draft, source: a.source === "ai" ? "ai" : "upload", ...(edit ? { edit: { id: edit, revision: a.revision } } : {}) };
}
