"use server";

import mammoth from "mammoth";
import { runOnce } from "@/lib/ai/once";
import { revalidatePath } from "next/cache";
import { ROLE_CANNOT, staffWith } from "@/lib/auth/current";
import { aiConfigured } from "@/lib/ai/features";
import { AiFailed, type Part, type Usage } from "@/lib/ai/gemini";
import { COURSES, FOCUSES, LEVELS, SKILLS, type Course, type Focus, type Draft, type Level, type Skill, type AiLimit } from "@/lib/ai/assignment-draft";
import { fileExtractor, homeworkGenerator } from "@/lib/ai/drafters";
import { examOf, examProblem, examQuestions, type ExamDraft } from "@/lib/exams";
import { MAX_SCRIPT_CHARS } from "@/lib/ai/fish";
import { audioConfigured, notConfiguredMessage, speak, speechLimit } from "@/lib/ai/voice";
import { AUDIO_BUCKET, audioUrl } from "@/lib/audio";
import type { Cast } from "@/lib/ai/script";
import { storedAnswers, storedGroups, storedQuestions } from "@/lib/ai/draft-store";
import { PdfUnreadable, pdfPages } from "@/lib/ai/pdf";
import { homeworkError } from "@/lib/homework/due";
import type { HomeworkFile } from "@/lib/homework/files";
import type { Json } from "@/lib/supabase/database.types";

/** replayed: made earlier today for the same request, and given again free. */
export type DraftResult = { draft?: Draft; replayed?: boolean; error?: string };
const MAX_FILE = 4 * 1024 * 1024;
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const pick = <T extends string>(v: string, list: readonly T[], fallback: T): T => ((list as readonly string[]).includes(v) ? (v as T) : fallback);

const MAX_PDF_PAGES = 12;
const MAX_TEXT_CHARS = 30000;

/** Runs one paid drafting request for the caller's centre (src/lib/ai/once.ts). */
async function withAi<D = Draft>(kind: "generate" | "extract", what: unknown[], ask: { attempt: unknown; fresh: boolean }, limit: AiLimit, run: () => Promise<{ draft: D; usage: Usage }>): Promise<{ draft?: D; replayed?: boolean; error?: string }> {
  if (!aiConfigured(kind === "extract" ? "extraction" : "homework_generation")) return { error: "AI is not configured yet. Add an AI key in the hosting settings." };
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  if (!(await (kind === "extract" ? fileExtractor : homeworkGenerator).ready())) return { error: "No AI service meets the privacy and price rules for this work. Tell Jamy." };
  const r = await runOnce<D>(ctx.supabase, { center: ctx.workspace.centerId, kind, what, ...ask, limit }, async () => {
    const { draft, usage } = await run();
    return { value: draft, usage };
  });
  return { draft: r.value, replayed: r.replayed, error: r.error };
}

const askOf = (form: FormData) => ({ attempt: form.get("attempt"), fresh: form.get("fresh") === "1" });

export async function draftWithAI(form: FormData): Promise<DraftResult> {
  const skill = pick<Focus>(str(form.get("skill")), FOCUSES, "reading");
  const level = pick<Level>(str(form.get("level")), LEVELS, "B1");
  const course = pick<Course>(str(form.get("course")), COURSES, "general");
  const count = Math.min(15, Math.max(1, Number(str(form.get("count"))) || 6));
  const focus = str(form.get("focus")).slice(0, 300);
  const topic = str(form.get("topic")).slice(0, 200);
  return withAi("generate", ["homework", course, skill, level, focus, topic, count], askOf(form), homeworkGenerator.homeworkLimit({ skill, level, count }), async () => { const r = await homeworkGenerator.homework({ skill, level, course, focus, topic, count }); return { ...r, draft: { ...r.draft, course } }; });
}

export async function draftFromUpload(form: FormData): Promise<DraftResult> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file to upload." };
  if (file.size > MAX_FILE) return { error: "The file is larger than 4 MB. Split it or save a smaller PDF." };
  const skill = pick<Focus>(str(form.get("skill")), FOCUSES, "reading");
  const level = pick<Level>(str(form.get("level")), LEVELS, "B1");
  const course = pick<Course>(str(form.get("course")), COURSES, "general");
  const name = file.name.toLowerCase();
  const bytes = Buffer.from(await file.arrayBuffer());

  let part: Part;
  if (name.endsWith(".pdf") && bytes.subarray(0, 5).toString() === "%PDF-") {
    // Every PDF page is billed as input: a file whose pages cannot be counted is not sent.
    let pages: number;
    try { pages = await pdfPages(bytes, MAX_PDF_PAGES); }
    catch (e) {
      if (!(e instanceof PdfUnreadable)) console.error(e);
      return { error: "The pages of this PDF could not be counted. It may be damaged or protected with a password. Print it to a new PDF and upload that." };
    }
    if (pages > MAX_PDF_PAGES) return { error: "The PDF is longer than 12 pages. Upload only the pages with the exercise." };
    part = { inlineData: { mimeType: "application/pdf", data: bytes.toString("base64") } };
  } else if (/\.(png|jpe?g|webp)$/.test(name) && ["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    part = { inlineData: { mimeType: file.type, data: bytes.toString("base64") } };
  } else if (name.endsWith(".docx")) {
    try {
      const { value } = await mammoth.extractRawText({ buffer: bytes });
      if (!value.trim()) return { error: "That document has no text we can read." };
      part = { text: `WORKSHEET (from a Word document):\n\n${value.slice(0, MAX_TEXT_CHARS)}` };
    } catch { return { error: "That Word file could not be read. Save it again as .docx or PDF." }; }
  } else if (name.endsWith(".txt")) {
    const text = bytes.toString("utf8");
    if (!text.trim()) return { error: "That file is empty." };
    part = { text: `WORKSHEET (plain text):\n\n${text.slice(0, MAX_TEXT_CHARS)}` };
  } else {
    return { error: "Upload a PDF, Word (.docx), text file or a photo (PNG/JPG)." };
  }

  if (!fileExtractor.takes(part)) return { error: "The AI in use cannot read this kind of file. Upload a photo or a text file." };
  return withAi("extract", [course, skill, level, bytes], askOf(form), fileExtractor.limit(part), async () => { const r = await fileExtractor.extract({ file: part, skill, level, course }); return { ...r, draft: { ...r.draft, course } }; });
}

export type AudioResult = { path?: string; url?: string; error?: string };
const AUDIO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp3|m4a|wav)$/;

/**
 * Speaks a listening script with the active voice provider (Fish by
 * default, see src/lib/ai/voice.ts) and keeps the MP3 in the
 * centre's private folder. Returns the storage path (saved with the
 * assignment) and a short-lived link for the preview player. A previous
 * preview the mentor is replacing is removed if no assignment uses it.
 */
export async function generateAudio(script: string, previous?: string, cast?: Cast, attempt?: string, fresh?: boolean): Promise<AudioResult> {
  if (!audioConfigured("centre")) return { error: notConfiguredMessage() };
  const text = String(script ?? "").trim();
  if (text.length < 20) return { error: "Write the script first." };
  if (text.length > MAX_SCRIPT_CHARS) return { error: "The script is too long for one recording (12,000 characters at most)." };

  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const { supabase, workspace } = ctx;
  const voices = cast && typeof cast === "object" ? cast : {};
  const make = (ask: { attempt?: string; fresh: boolean }) => runOnce<{ path: string }>(supabase, { center: workspace.centerId, kind: "audio", what: ["homework", text, voices], ...ask, limit: speechLimit(text) }, async () => {
    const speech = await speak(text, voices, { supabase, centerId: workspace.centerId, purpose: "homework" });
    // Billed UTF-8 bytes (turns reused from the segment cache excluded) go in the prompt column.
    const usage: Usage = { model: speech.model, prompt: speech.bytes, completion: 0, reasoning: 0, audio: 0, cost: null, unknown: speech.unknown };
    const path = `${workspace.centerId}/${crypto.randomUUID()}.mp3`;
    const { error } = await supabase.storage.from(AUDIO_BUCKET).upload(path, speech.audio, { contentType: "audio/mpeg", upsert: false });
    if (error) {
      console.error("Audio upload failed", error.message);
      throw new AiFailed("The audio could not be saved. Try again.", "ai_error", usage);   // spoken but not saved is still paid for
    }
    return { value: { path }, usage };
  });
  let r = await make({ attempt, fresh: fresh === true });
  let url = await audioUrl(supabase, r.value?.path);
  // an earlier recording whose file is gone (it was replaced) has to be made again
  if (r.replayed && !url) { r = await make({ fresh: true }); url = await audioUrl(supabase, r.value?.path); }
  const path = r.value?.path;
  if (!path) return { error: r.error };
  if (previous && previous !== path && AUDIO_PATH.test(previous) && previous.startsWith(`${workspace.centerId}/`)) {
    await supabase.storage.from(AUDIO_BUCKET).remove([previous]);
  }
  return { path, url: url ?? undefined };
}

/** A speaking or writing test, drafted under the same plan, limits and budget as any other draft. */
export async function draftExam(input: { exam: string; kind: string; level: string; topic: string }, attempt?: string, fresh?: boolean): Promise<{ draft?: ExamDraft; replayed?: boolean; error?: string }> {
  const exam = examOf(input.exam);
  if (!exam) return { error: "Something went wrong. Try again." };
  const ask = { exam, kind: input.kind === "general" ? "general" as const : "academic" as const, level: pick<Level>(String(input.level), LEVELS, "B2"), topic: String(input.topic ?? "").trim().slice(0, 200) };
  return withAi("generate", ["exam", ask], { attempt, fresh: fresh === true }, homeworkGenerator.examLimit(), () => homeworkGenerator.exam(ask));
}

/** What the editor has open: an assignment being changed, and the draft to clear once it is saved. */
export type Saving = { edit?: { id: string; revision: number }; draftId?: string };
type Saved = { id?: string; error?: string };

async function store(content: { title: string; skill: Skill; level: Level; passage: string; questions: ReturnType<typeof examQuestions> | ReturnType<typeof storedQuestions>; answers: Json; groups: ReturnType<typeof storedGroups>;
  audio?: string; mixed?: { script: string }; exam?: string; course?: Course; files?: HomeworkFile[] }, source: "upload" | "ai", to: Saving): Promise<Saved> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  if (!["upload", "ai"].includes(source)) return { error: "Unsupported source." };
  const same = {
    p_title: content.title, p_skill: content.skill, p_level: content.level, p_passage: content.passage, p_questions: content.questions as Json, p_answers: content.answers, p_groups: content.groups as Json,
    ...(content.course ? { p_course: content.course } : {}),
    // With generated audio, the passage is the transcript; the database keeps it with the key.
    ...(content.audio ? { p_audio_path: content.audio } : {}),
    ...(content.mixed ? { p_mixed: true, p_transcript: content.mixed.script } : {}),
    p_files: (content.files ?? []) as Json,
  };
  const { data, error } = to?.edit
    ? await ctx.supabase.rpc("update_custom_assignment", { ...same, p_assignment: String(to.edit.id), p_revision: Number(to.edit.revision) })
    : await ctx.supabase.rpc("create_custom_assignment", { ...same, p_center: ctx.workspace.centerId, p_source: source, ...(content.exam ? { p_exam: content.exam } : {}) });
  if (error) return { error: homeworkError(error.message) };
  if (to?.draftId) await ctx.supabase.rpc("delete_assignment_draft", { p_id: String(to.draftId) });
  revalidatePath("/homework", "layout");
  return { id: data ?? undefined };
}

/** Saves a test as an assignment; the database checks its shape and who may save it. */
export async function saveExamDraft(draft: ExamDraft, source: "upload" | "ai", to: Saving = {}): Promise<Saved> {
  const exam = examOf(draft?.exam);
  if (!exam) return { error: "Unsupported source." };
  const problem = examProblem(draft);
  if (problem) return { error: problem };
  return store({ title: draft.title.trim(), skill: exam, level: pick<Level>(draft.level, LEVELS, "B2"), passage: "", questions: examQuestions(draft), answers: {}, groups: [], exam,
    course: draft.exam === "writing" && draft.kind === "general" ? "ielts_general" : "ielts_academic" }, source, to);
}

/** Save an edited draft: questions go to the assignment, answers to the key. */
export async function saveDraft(draft: Draft, source: "upload" | "ai", to: Saving = {}): Promise<Saved> {
  return store({
    title: draft.title, skill: pick<Skill>(draft.skill, SKILLS, "reading"), level: pick<Level>(draft.level, LEVELS, "B1"), passage: draft.passage ?? "",
    questions: storedQuestions(draft.questions), answers: storedAnswers(draft.questions, 1, draft.groups) as Json, groups: storedGroups(draft.groups, draft.questions),
    course: pick<Course>(draft.course ?? "", COURSES, "general"), audio: draft.skill === "listening" || draft.mixed ? draft.audio_path : undefined, ...(draft.mixed ? { mixed: { script: String(draft.script ?? "") } } : {}), files: Array.isArray(draft.files) ? draft.files : [],
  }, source, to);
}

/** Keeps unfinished work for its author; nothing has to be complete. */
export async function keepDraft(body: Draft | ExamDraft, source: "upload" | "ai", id?: string): Promise<Saved> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const { data, error } = await ctx.supabase.rpc("save_assignment_draft", { p_center: ctx.workspace.centerId, p_id: id ?? null, p_source: source, p_body: body as unknown as Json });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework");
  return { id: data ?? undefined };
}

export async function deleteDraft(id: string): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const { error } = await ctx.supabase.rpc("delete_assignment_draft", { p_id: String(id) });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework");
  return { ok: true };
}

export async function archiveAssignment(id: string, archived: boolean): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const { error } = await ctx.supabase.rpc("archive_assignment", { p_assignment: String(id), p_archived: archived });
  if (error) return { error: homeworkError(error.message) };
  revalidatePath("/homework", "layout");
  return { ok: true };
}
