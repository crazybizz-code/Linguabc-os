import "server-only";
import { draftModel, providerFor } from "./features";
import { aiReady, type Part, type Usage } from "./gemini";
import { extractDraft, extractLimit, generateDraft, generateLimit, type AiLimit, type Draft, type Level, type Skill } from "./assignment-draft";
import { examLimit, generateExam } from "./exam-draft";
import type { ExamDraft, ExamKind, WritingDraft } from "@/lib/exams";
import { routeOf } from "./routes";

/**
 * The two drafting jobs, each behind its own interface with its own key,
 * model (AI_GENERATION_MODEL, AI_EXTRACTION_MODEL) and limits, apart from
 * each other and from marking. A teacher checks every draft before it is
 * used, so their models may be changed in the settings.
 *
 * `limit` is what a request reserves before it is sent; `ready` is false when
 * there is no key, or no host that meets the privacy rules, and then nothing
 * is claimed or sent.
 */
type Drafted<D> = Promise<{ draft: D; usage: Usage }>;
export interface HomeworkGenerator {
  ready(): Promise<boolean>;
  homeworkLimit(i: { skill: Skill; count: number }): AiLimit;
  homework(i: { skill: Skill; level: Level; focus: string; topic: string; count: number }): Drafted<Draft>;
  examLimit(): AiLimit;
  exam(i: { exam: ExamKind; kind: WritingDraft["kind"]; level: Level; topic: string }): Drafted<ExamDraft>;
}
export interface FileExtractor {
  ready(): Promise<boolean>;
  /** Whether the model in use can read this file itself (not every model takes a PDF). */
  takes(file: Part): boolean;
  limit(file: Part): AiLimit;
  extract(i: { file: Part; skill: Skill; level: Level }): Drafted<Draft>;
}

export const homeworkGenerator: HomeworkGenerator = {
  ready: () => aiReady("homework_generation"),
  homeworkLimit: generateLimit, homework: generateDraft, examLimit, exam: generateExam,
};
export const fileExtractor: FileExtractor = {
  ready: () => aiReady("extraction"),
  takes: (file) => {
    const r = providerFor("extraction") === "openrouter" ? routeOf(draftModel("extraction").model) : null;
    return !r || "text" in file || r.takes.includes(file.inlineData.mimeType === "application/pdf" ? "file" : "image");
  },
  limit: extractLimit, extract: extractDraft,
};
