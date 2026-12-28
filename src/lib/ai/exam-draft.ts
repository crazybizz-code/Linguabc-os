import "server-only";
import { draftModel } from "./features";
import { generateJson, type Usage } from "./gemini";
import type { AiLimit } from "./assignment-draft";
import type { Level } from "./draft";
import { LEVEL_GUIDE } from "./level-guide";
import { blankExam, tableText, type ExamDraft, type ExamKind, type SpeakingDraft, type WritingDraft } from "@/lib/exams";

/** A speaking or writing test drafted by the AI, for the author to check and edit. */
type RawSpeaking = { title?: string; part1?: unknown[]; part2_topic?: string; part2_points?: unknown[]; part2_ending?: string; followup2?: string; part3?: unknown[]; followups3?: unknown[] };
type RawWriting = {
  title?: string; task1?: string; task2?: string;
  figure?: { chart?: string; title?: string; unit?: string; columns?: unknown[]; rows?: unknown[] };
};

const text = { type: "string" }, list = { type: "array", items: { type: "string" } };
const SPEAKING = {
  type: "object",
  properties: { title: text, part1: list, part2_topic: text, part2_points: list, part2_ending: text, followup2: text, part3: list, followups3: list },
  required: ["title", "part1", "part2_topic", "part2_points", "part2_ending", "followup2", "part3", "followups3"],
};
const WRITING = (academic: boolean) => ({
  type: "object",
  properties: {
    title: text, task1: text, task2: text,
    ...(academic ? { figure: {
      type: "object",
      properties: { chart: { type: "string", enum: ["table", "bar", "line"] }, title: text, unit: text, columns: list, rows: { type: "array", items: list } },
      required: ["chart", "title", "columns", "rows"],
    } } : {}),
  },
  required: ["title", "task1", "task2", ...(academic ? ["figure"] : [])],
});

const RULES = `You write IELTS-style tests for language-centre students, in the shape of the real exam.
- Original content only; never copy published tests, sample tests or known cue cards. Invent the figures; do not attribute them to a real organisation or present them as real statistics.
- Natural English at the requested CEFR level. No harmful, sexual, discriminatory or political-campaign content, and nothing that asks for private details.`;

const REASONING = 1536, OUTPUT = 2500;
/** The most a test's draft can use (our instructions and the schema, rounded up). */
export const examLimit = (): AiLimit => ({ ...draftModel("homework_generation"), input: 3000, output: OUTPUT + REASONING });

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const strings = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v : []).map((x) => str(x, max)).filter(Boolean).slice(0, n);
const cell = (v: unknown) => str(v, 60).replace(/\|/g, "/") || "-";

/** Whatever the model returned, as the editor's fields; anything missing is left for the author to fill in. */
export function speakingDraft(raw: RawSpeaking, level: string): SpeakingDraft {
  const topic = str(raw.part2_topic, 300), ending = str(raw.part2_ending, 300), points = strings(raw.part2_points, 4, 200);
  return {
    ...(blankExam("speaking") as SpeakingDraft), level, title: str(raw.title, 200),
    part1: strings(raw.part1, 8, 300).join("\n"),
    part2: [topic, points.length ? `You should say:\n${points.map((p) => `- ${p}`).join("\n")}` : "", ending].filter(Boolean).join("\n"),
    part3: strings(raw.part3, 5, 400).join("\n"),
    followup2: str(raw.followup2, 300), followups3: strings(raw.followups3, 2, 300).join("\n"),
  };
}
export function writingDraft(raw: RawWriting, level: string, kind: WritingDraft["kind"]): WritingDraft {
  const f = kind === "academic" ? raw.figure : undefined;
  const columns = strings(f?.columns, 8, 60).map(cell);
  const rows = (Array.isArray(f?.rows) ? f.rows : []).slice(0, 20).map((r) => columns.map((_, i) => cell(Array.isArray(r) ? r[i] : "")));
  return {
    ...(blankExam("writing") as WritingDraft), level, kind, title: str(raw.title, 200),
    task1: String(raw.task1 ?? "").trim().slice(0, 2000), task2: String(raw.task2 ?? "").trim().slice(0, 2000),
    chart: f?.chart === "bar" || f?.chart === "line" ? f.chart : "table", figureTitle: str(f?.title, 200), unit: str(f?.unit, 60),
    table: columns.length >= 2 && rows.length ? tableText({ columns, rows }) : "",
  };
}

export async function generateExam(input: { exam: ExamKind; kind: WritingDraft["kind"]; level: Level; topic: string }): Promise<{ draft: ExamDraft; usage: Usage }> {
  const opts = { feature: "homework_generation" as const, system: RULES, temperature: 0.8, maxOutput: OUTPUT, reasoningBudget: REASONING };
  const about = [`CEFR level ${input.level}: vocabulary ${LEVEL_GUIDE[input.level].vocabulary}; grammar ${LEVEL_GUIDE[input.level].grammar}. The shape and the lengths of the exam stay as they are.`, input.topic && `Topic: ${input.topic}.`].filter(Boolean).join(" ");
  if (input.exam === "speaking") {
    const { data, usage } = await generateJson<RawSpeaking>([{ text: `${about}
Write one IELTS-style Speaking test.
- part1: 6 short questions about the candidate's own life, on two familiar topics (three each).
- part2_topic: the card's task, starting "Describe". part2_points: 3 things to say, as short clauses ("where it was"). part2_ending: the last line, starting "and explain".
- part3: 4 discussion questions on wider, more abstract ideas linked to the Part 2 topic, from easier to harder.
- followup2: one short question the examiner can ask any candidate after the Part 2 talk ("Would you like to do it again?").
- followups3: 2 short questions that can follow the first and the second part3 question whatever the candidate answered ("Can you give me an example of that?" fits any answer; make yours fit the topic).
- title: 2 to 5 words naming the topic.` }], SPEAKING, opts);
    return { draft: speakingDraft(data, input.level), usage };
  }
  const academic = input.kind === "academic";
  const { data, usage } = await generateJson<RawWriting>([{ text: `${about}
Write one IELTS-style Writing test (${academic ? "Academic" : "General Training"}).
- task1: ${academic
    ? `the full instructions, as in the exam: what the figures below show, then "Summarise the information by selecting and reporting the main features, and make comparisons where relevant." and "Write at least 150 words."
- figure: invented numbers with clear trends and comparisons. chart is "line" for change over time, "bar" to compare categories, otherwise "table". columns: the row heading, then at most 3 data columns. rows: 4 to 8, each with one cell per column; plain numbers without units. unit: the unit of the numbers.`
    : `the full instructions for a letter: the situation, three bullet points to cover, "Write at least 150 words." and how to begin the letter.`}
- task2: a discussion or opinion essay question in the exam's form, ending "Give reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words."
- title: 2 to 5 words naming the topics.` }], WRITING(academic), opts);
  return { draft: writingDraft(data, input.level, input.kind), usage };
}
