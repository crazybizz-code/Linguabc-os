/**
 * Speaking tests (Parts 1-3) and full Writing tests (Task 1 + Task 2): an
 * assignment with content.exam. What a test must look like, its deadline and
 * its estimate are decided in the database (0083); these are the shared
 * shapes and what the screens need. Pure: no server imports.
 */
import type { Question } from "./questions.ts";
import type { Picture } from "./homework/files.ts";

export type ExamKind = "speaking" | "writing";
export const examOf = (v: unknown): ExamKind | null => (v === "speaking" || v === "writing" ? v : null);
/** What runs on the test screen: these, and a whole Reading or Listening test from the Library (0101). */
export type TestKind = ExamKind | "reading" | "listening";
export const testOf = (v: unknown): TestKind | null => (v === "reading" || v === "listening" ? v : examOf(v));
export const isObjective = (k: TestKind | null | undefined): k is "reading" | "listening" => k === "reading" || k === "listening";
export const TEST_LABEL: Record<TestKind, string> = { speaking: "Speaking test", writing: "Writing test", reading: "Reading test", listening: "Listening test" };

/** The parts of a test, as homework.exam_parts has them: task types without the follow-ups. */
export const examParts = (questions: Question[]): string[] =>
  [...new Set(questions.filter((q) => (q.type === "open" || q.type === "speak") && !q.followup && q.task).map((q) => q.task!))];
const SHORT: Record<string, string> = { speaking_p1: "Part 1", speaking_p2: "Part 2", speaking_p3: "Part 3", writing_academic_t1: "Task 1", writing_general_t1: "Task 1", writing_t2: "Task 2" };
/** All of Writing or Speaking? Without a list (homework from before 0101) it is. */
export const isWhole = (kind: TestKind, parts: readonly string[] | null | undefined) => isObjective(kind) || !parts?.length || parts.length >= (kind === "writing" ? 2 : 3);
/** "Speaking test", or "Speaking test: Part 2" for some of it. */
export const testName = (kind: TestKind, parts: readonly string[] | null | undefined, t: (k: string) => string) =>
  isWhole(kind, parts) ? t(TEST_LABEL[kind]) : `${t(TEST_LABEL[kind])}: ${parts!.map((p) => t(SHORT[p] ?? p)).join(", ")}`;
/** Minutes on the clock (app.exam_minutes). */
export const testMinutes = (kind: TestKind, parts: readonly string[] | null | undefined) => kind === "reading" ? 60 : kind === "listening" ? 40
  : kind === "writing" ? (isWhole(kind, parts) ? 60 : parts![0] === "writing_t2" ? 40 : 20) : isWhole(kind, parts) ? 45 : 25;

/** Where a recording of several parts, played once in order, is after `elapsed` seconds. Null: it is over. */
export function playedTo(durations: number[], elapsed: number, gap = 3): { part: number; at: number } | null {
  let left = Math.max(0, elapsed);
  for (const [part, d] of durations.entries()) {
    if (left < d) return { part, at: left };
    left = Math.max(0, left - d - gap);
  }
  return null;
}

/** What app.exam_estimate returns: a Jamy estimate, never an official result. No band when anything is missing. */
export type ExamEstimate = {
  exam: ExamKind; policy: string; complete: boolean; band?: number | null; missing?: string[];
  /** One writing task or some speaking parts (0101): speaking then has criteria and no band. */
  partial?: boolean;
  criteria?: { name: string; band: number }[] | null;
  parts?: { task: string; answers: number; marked: number; band?: number | null }[];
};

// ------------------------------------------------------------------ Task 1 figures

/** The figures of a Task 1 question, all as text; the first column names the rows. */
export type Figure = { chart: "table" | "bar" | "line" | "pie" | "process"; title?: string; unit?: string; columns: string[]; rows: string[][] };
/** Colours are checked for up to three series; more than that is shown as a table. */
export const MAX_SERIES = 3;
/** A pie has a colour per row: checked for up to six next to each other. */
export const MAX_SLICES = 6;

export const cellNumber = (s: string): number | null => {
  const x = s.replace(/[\s,%]/g, "");
  return x !== "" && Number.isFinite(Number(x)) ? Number(x) : null;
};
/** The values to draw, or null when these figures can only be a table. */
export function chartValues(f: Figure): number[][] | null {
  if (f.chart === "table" || f.chart === "process" || f.columns.length - 1 > MAX_SERIES || (f.chart === "line" && f.rows.length < 2)) return null;
  const v = f.rows.map((r) => r.slice(1).map(cellNumber));
  if (!v.every((r) => r.every((n) => n != null && n >= 0))) return null;
  if (f.chart === "pie" && (v.length < 2 || v.length > MAX_SLICES || v[0].some((_, s) => !v.some((r) => r[s]! > 0)))) return null;
  return v as number[][];
}

/** A pasted table: a row per line, cells split by tabs (a spreadsheet) or by "|". */
export function parseTable(text: string): { columns: string[]; rows: string[][] } | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "" && !/^[\s|:-]+$/.test(l));
  const cells = lines.map((l) => (l.includes("\t") ? l.split("\t") : l.trim().replace(/^\||\|$/g, "").split("|")).map((c) => c.trim()));
  if (cells.length < 2) return null;
  return { columns: cells[0], rows: cells.slice(1) };
}
export const tableText = (f?: Pick<Figure, "columns" | "rows"> | null) => (f ? [f.columns, ...f.rows].map((r) => r.join(" | ")).join("\n") : "");

export function figureProblem(f: Figure): string | null {
  if (f.columns.length < 2 || f.columns.length > 8 || f.rows.length < 1 || f.rows.length > 20) return "The table needs 2 to 8 columns and 1 to 20 rows under the column names.";
  if ([f.columns, ...f.rows].some((r) => r.length !== f.columns.length || r.some((c) => !c || c.length > (f.chart === "process" ? 200 : 60)))) return "Every row of the table needs the same number of filled cells.";
  if (f.chart === "process") return f.columns.length === 2 ? null : "The steps need two columns: the step and what happens.";
  if (f.chart === "pie" && !chartValues(f)) return "A pie chart needs 2 to 6 rows with numbers, and three data columns at most.";
  if (f.chart !== "table" && !chartValues(f)) return "A chart needs numbers in every column after the first, and three data columns at most. Choose the table instead.";
  return null;
}

/** Figures as the editor holds them: the cells as text. */
export type FigureDraft = { chart: Figure["chart"]; title: string; unit: string; table: string };
export const blankFigure = (): FigureDraft => ({ chart: "table", title: "", unit: "", table: "" });
export function figureOf(d: FigureDraft | undefined): Figure | undefined {
  if (!d?.table.trim()) return undefined;
  const t = parseTable(d.table) ?? { columns: [], rows: [] };
  return { chart: d.chart, ...(d.title.trim() ? { title: d.title.trim() } : {}), ...(d.unit.trim() ? { unit: d.unit.trim() } : {}), ...t };
}
export const figureDraftOf = (f: Figure | undefined): FigureDraft | undefined => f && { chart: f.chart, title: f.title ?? "", unit: f.unit ?? "", table: tableText(f) };

// ------------------------------------------------------------------ writing a test

/** The editor's fields. Speaking: one question per line. `parts`: only these ("2"), missing for the whole test; the other fields are kept but not saved. */
export type SpeakingDraft = { exam: "speaking"; parts?: string[]; title: string; level: string; part1: string; part2: string; part3: string; seconds1: number; seconds3: number;
  /** Follow-ups: one after the card, and a line for each of the first Part 3 questions. (Missing in drafts stored before 0092.) */
  followup2?: string; followups3?: string };
export type WritingDraft = {
  exam: "writing"; parts?: string[]; title: string; level: string; kind: "academic" | "general"; task1: string; task2: string;
  chart: Figure["chart"]; figureTitle: string; unit: string; table: string;
  /** Task 1 as a picture: a map, a process, a chart from a book. */
  image?: Picture;
};
export type ExamDraft = SpeakingDraft | WritingDraft;

/** Part 2: a minute to prepare, up to two minutes to talk. */
export const PREP_SECONDS = 60;
export const PART2_SECONDS = 120;
export const MAX_SPEAKING_QUESTIONS = 14;
export const MAX_FOLLOWUPS = 4;
export const FOLLOWUP2_SECONDS = 45;
export const blankExam = (exam: ExamKind): ExamDraft => exam === "speaking"
  ? { exam, title: "", level: "B2", part1: "", part2: "", part3: "", seconds1: 45, seconds3: 90, followup2: "", followups3: "" }
  : { exam, title: "", level: "B2", kind: "academic", task1: "", task2: "", chart: "table", figureTitle: "", unit: "", table: "" };

const lines = (s: string) => s.split(/\r?\n/).map((x) => x.replace(/^\s*(?:\d+[.)]|[-•])\s*/, "").trim()).filter(Boolean);

const NUMBERS: Record<ExamKind, string[]> = { speaking: ["1", "2", "3"], writing: ["1", "2"] };
/** Is this part of the test being written? */
export const hasPart = (d: ExamDraft, n: string) => !d.parts?.length || d.parts.includes(n);
/** The choice as it is stored: nothing for the whole test. */
export const chosenParts = (exam: ExamKind, parts: string[]) => { const p = NUMBERS[exam].filter((n) => parts.includes(n)); return p.length === NUMBERS[exam].length ? undefined : p; };

export function examFigure(d: WritingDraft): Figure | null {
  return (d.kind === "academic" && figureOf({ chart: d.chart, title: d.figureTitle, unit: d.unit, table: d.table })) || null;
}

/** The questions as create_custom_assignment stores them. Writing marks are 10 and 20: Task 2 counts twice in the score too. */
export function examQuestions(d: ExamDraft): Question[] {
  const qs: Omit<Question, "id">[] = [];
  if (d.exam === "speaking") {
    if (hasPart(d, "1")) for (const prompt of lines(d.part1)) qs.push({ type: "speak", task: "speaking_p1", prompt, max_seconds: d.seconds1 });
    if (hasPart(d, "2")) qs.push({ type: "speak", task: "speaking_p2", prompt: d.part2.trim(), max_seconds: PART2_SECONDS });
    const [after2] = lines(d.followup2 ?? ""), after3 = lines(d.followups3 ?? "");
    if (after2 && hasPart(d, "2")) qs.push({ type: "speak", task: "speaking_p3", prompt: after2, max_seconds: FOLLOWUP2_SECONDS, followup: true });
    if (hasPart(d, "3")) lines(d.part3).forEach((prompt, i) => {
      qs.push({ type: "speak", task: "speaking_p3", prompt, max_seconds: d.seconds3 });
      if (after3[i]) qs.push({ type: "speak", task: "speaking_p3", prompt: after3[i], max_seconds: d.seconds3, followup: true });
    });
  } else {
    const data = examFigure(d);
    if (hasPart(d, "1")) qs.push({ type: "open", task: d.kind === "academic" ? "writing_academic_t1" : "writing_general_t1", prompt: d.task1.trim(), marks: 10, ...(data ? { data } : {}), ...(d.kind === "academic" && d.image ? { image: d.image } : {}) });
    if (hasPart(d, "2")) qs.push({ type: "open", task: "writing_t2", prompt: d.task2.trim(), marks: 20 });
  }
  return qs.map((q, i) => ({ id: `q${i + 1}`, ...q }));
}

/** What still has to be filled in (translated in the UI), or null. The database checks again. */
export function examProblem(d: ExamDraft): string | null {
  if (d.title.trim().length < 3) return "Give the test a title.";
  if (d.exam === "speaking") {
    if (hasPart(d, "1") && !lines(d.part1).length) return "Write at least one Part 1 question.";
    if (hasPart(d, "2") && !d.part2.trim()) return "Write the Part 2 card.";
    if (hasPart(d, "3") && !lines(d.part3).length) return "Write at least one Part 3 question.";
    if (hasPart(d, "2") && lines(d.followup2 ?? "").length > 1) return "Write one follow-up after the card.";
    if (hasPart(d, "3") && lines(d.followups3 ?? "").length > lines(d.part3).length) return "There are more Part 3 follow-ups than questions.";
    if (examQuestions(d).filter((q) => q.followup).length > MAX_FOLLOWUPS) return "Keep a speaking test to 4 follow-up questions.";
    if (examQuestions(d).length > MAX_SPEAKING_QUESTIONS) return "Keep a speaking test to 14 questions or fewer.";
    return null;
  }
  if (hasPart(d, "1") && !d.task1.trim()) return "Write Task 1.";
  if (hasPart(d, "2") && !d.task2.trim()) return "Write Task 2.";
  const f = hasPart(d, "1") ? examFigure(d) : null;
  return f ? figureProblem(f) : null;
}

/** A student's questions as they were really asked: an AI follow-up stands in the place of the author's (submission_followups). */
export const asAsked = (questions: Question[], asked: { question_id: string; prompt: string | null }[]): Question[] =>
  questions.map((q) => { const a = asked.find((x) => x.question_id === q.id); return a?.prompt ? { ...q, prompt: a.prompt, asked: "ai" } : q; });

/** What the examiner says for a question; the card's points stay on the screen, as in the real test. */
export function examinerLine(q: Question): string {
  return q.task === "speaking_p2"
    ? "Now I'm going to give you a topic, and I'd like you to talk about it for one to two minutes. Before you talk, you have one minute to think about what you're going to say. You can make some notes if you wish."
    : q.prompt;
}

/** Back from a stored test to the editor's fields (editing and copying). */
export function examDraftOf(exam: ExamKind, title: string, level: string, questions: Question[], course?: string): ExamDraft {
  const parts = chosenParts(exam, examParts(questions).map((p) => (SHORT[p] ?? "").slice(-1)));
  const b: ExamDraft = { ...blankExam(exam), ...(parts?.length ? { parts } : {}) };
  if (b.exam === "writing") {
    const [one, two] = [questions.find((q) => q.task !== "writing_t2"), questions.find((q) => q.task === "writing_t2")];
    return { ...b, title, level, kind: one?.task === "writing_general_t1" || course === "ielts_general" ? "general" : "academic", task1: one?.prompt ?? "", task2: two?.prompt ?? "",
      ...(one?.data ? { chart: one.data.chart, figureTitle: one.data.title ?? "", unit: one.data.unit ?? "", table: tableText(one.data) } : {}), ...(one?.image ? { image: one.image } : {}) };
  }
  const p1 = questions.filter((q) => q.task === "speaking_p1"), p3 = questions.filter((q) => q.task === "speaking_p3");
  const first3 = p3.findIndex((q) => !q.followup), before = first3 < 0 ? p3.length : first3;   // a follow-up before Part 3 belongs to the card
  const prompts = (qs: Question[]) => qs.map((q) => q.prompt).join("\n");
  return { ...b, title, level, part1: prompts(p1), part2: questions.find((q) => q.task === "speaking_p2")?.prompt ?? "", part3: prompts(p3.filter((q) => !q.followup)),
    seconds1: p1[0]?.max_seconds ?? b.seconds1, seconds3: p3.find((q) => !q.followup)?.max_seconds ?? b.seconds3,
    followup2: prompts(p3.slice(0, before)), followups3: prompts(p3.slice(before).filter((q) => q.followup)) };
}
