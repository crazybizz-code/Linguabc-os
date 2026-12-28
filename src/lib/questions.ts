/**
 * Shared shapes for IELTS-style question sets.
 *
 * Marking happens in the database against a key students never receive, so
 * nothing here decides whether an answer is right — these are display types
 * and the small helpers both the student and staff views need.
 */
import type { Figure } from "./exams.ts";
import type { HomeworkFile, Picture } from "./homework/files.ts";

export const QUESTION_TYPES = ["mc", "multi", "tfng", "ynng", "gap", "sentence", "matching", "headings", "open", "speak"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export type Question = {
  id: string;
  type: QuestionType | string;
  prompt: string;
  options?: string[];
  /** Matching and headings take their options from this group. */
  group?: string;
  /** Gap-fill word limit (default 3). */
  max_words?: number;
  /** How many options a "multi" question asks for. Never the answers. */
  select?: number;
  /** "speak": how long the recorder runs (15 to 300 seconds, default 120). */
  max_seconds?: number;
  /** "open" and "speak": the question's maximum marks in the homework score (1 to 100, default 10). */
  marks?: number;
  /**
   * "open" and "speak": the IELTS task this is, which decides the rubric
   * (src/lib/assessment/tasks.ts). Read it with authoredTask(); guessed from
   * the wording when absent.
   */
  task?: string;
  /** A table, chart or process with the question; the assessor gets its numbers too. */
  data?: Figure;
  image?: Picture;
  /** A speaking test: asked after the question before it. The AI may ask its own instead; this one is the spare (0092). */
  followup?: boolean;
  /** Who asked a follow-up, once it is settled for this student. `prompt` is then what was really asked. */
  asked?: "ai" | "spare";
};

/** A shared list; its picture or figure (a map to label, a table to complete) stands above all its questions. */
export type QuestionGroup = { id: string; instructions?: string; options?: string[]; image?: Picture; data?: Figure };

export type Content = {
  passage?: string | null;
  audio_url?: string | null;
  /** Generated listening audio in the private bucket; played through a signed link. */
  audio_path?: string | null;
  groups?: QuestionGroup[];
  questions?: Question[];
  /** Pictures shown with the text, and documents to open. */
  files?: HomeworkFile[];
  /** A speaking or writing test (src/lib/exams.ts), taken in the test screen. */
  exam?: string | null;
  /** A whole Library test (0101): its passages or recordings in order, each with the ids of its questions. */
  sections?: TestSection[];
  /** One part of a Library Listening test: its recording in the Library's bucket. */
  library_audio?: string;
};
export type TestSection = { id: string; title?: string; passage?: string; audio_path?: string; questions: string[] };

/** One student answer: option index, several indices, or written text (for "speak", the recording's storage path). */
export type AnswerValue = number | number[] | string;
export type Answers = Record<string, AnswerValue>;

export type KeyEntry = { answer?: number | number[] | string; accepted?: string[]; explanation?: string | null };
export type AnswerKey = Record<string, KeyEntry>;

/** What the database awarded per question: {earned, total}. */
export type Marks = Record<string, { earned: number; total: number }>;

export const TFNG = ["true", "false", "not_given"] as const;
export const YNNG = ["yes", "no", "not_given"] as const;
export const CHOICE_LABEL: Record<string, string> = {
  true: "TRUE", false: "FALSE", yes: "YES", no: "NO", not_given: "NOT GIVEN",
};

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv"];

const MARKER = /^\s*([A-Za-z]|[ivx]{1,5}|[IVX]{2,5}|\d{1,2})\s*([.)]?)\s+(?=\S)/;

/**
 * The options as students see them, without markers the writer typed ("A.",
 * "ii)"), because the screen adds its own. A marker is only a marker when the
 * whole list counts up (A, B, C or i, ii, iii or 1. 2. 3.): "A library", "I
 * agree", "15 minutes" and "5 km" are the options' own words. Numbers need
 * their dot or bracket, since "1 hour, 2 hours, 3 hours" counts up as well.
 */
export function optionTexts(options: string[]): string[] {
  const own = options.map((o) => MARKER.exec(o));
  const counts = (at: (i: number) => string | undefined, dot = false) =>
    options.length > 1 && own.every((m, i) => m && m[1] === at(i) && (!dot || m[2] !== ""));
  const marked = counts((i) => String.fromCharCode(65 + i)) || counts((i) => String.fromCharCode(97 + i), true)
    || counts((i) => ROMAN[i]) || counts((i) => ROMAN[i]?.toUpperCase(), true) || counts((i) => String(i + 1), true);
  return options.map((o, i) => (marked ? o.slice(own[i]![0].length) : o).trim());
}

/** Headings are listed with roman numerals, everything else with letters. */
export function optionLabel(index: number, type?: string) {
  return type === "headings" ? (ROMAN[index] ?? String(index + 1)) : String.fromCharCode(65 + index);
}

export function wordLimit(q: Question) {
  const n = q.max_words ?? 3;
  return n === 1 ? "ONE WORD" : n === 2 ? "TWO WORDS" : n === 3 ? "THREE WORDS" : `${n} WORDS`;
}

/** How many options a "choose TWO" question asks for. */
export function selectCount(q: Question) {
  return Math.max(2, q.select ?? 2);
}

export function content(raw: unknown): Content {
  return (raw ?? {}) as Content;
}

export function questionsOf(raw: unknown): Question[] {
  return content(raw).questions ?? [];
}

export function groupOf(groups: QuestionGroup[] | undefined, id: string | undefined) {
  return id ? groups?.find((g) => g.id === id) : undefined;
}

/** Options a question draws on: its own, or its group's for matching types. */
export function optionsFor(q: Question, groups?: QuestionGroup[]) {
  return q.options ?? groupOf(groups, q.group)?.options ?? [];
}

/** What to show for each choice, in order: fixed for the types that have them, so one renderer covers all. */
export function choicesFor(q: Question, groups?: QuestionGroup[]): string[] {
  if (q.type === "tfng") return TFNG.map((c) => CHOICE_LABEL[c]);
  if (q.type === "ynng") return YNNG.map((c) => CHOICE_LABEL[c]);
  return optionTexts(optionsFor(q, groups));
}

/** The value stored for choice `i` of a question: text for TF/YN, index otherwise. */
export function choiceValue(q: Question, i: number): AnswerValue {
  if (q.type === "tfng") return TFNG[i];
  if (q.type === "ynng") return YNNG[i];
  return i;
}

export function isChosen(q: Question, i: number, answer: AnswerValue | undefined) {
  if (answer == null) return false;
  if (q.type === "multi") return Array.isArray(answer) && answer.includes(i);
  return answer === choiceValue(q, i);
}

export function isAnswered(q: Question, answer: AnswerValue | undefined) {
  if (answer == null) return false;
  if (Array.isArray(answer)) return answer.length > 0;
  if (typeof answer === "string") return answer.trim() !== "";
  return true;
}

/** How the key reads in plain words, for the staff view. */
export function correctText(q: Question, key: KeyEntry | undefined, groups?: QuestionGroup[]): string {
  if (!key) return "—";
  if (q.type === "gap" || q.type === "sentence") return (key.accepted ?? []).join(" / ") || "—";
  if (q.type === "open") return "—";
  const opts = choicesFor(q, groups);
  if (q.type === "multi" && Array.isArray(key.answer)) {
    return key.answer.map((i) => `${optionLabel(i, q.type)}. ${opts[i] ?? ""}`).join(" · ");
  }
  if (q.type === "tfng" || q.type === "ynng") return CHOICE_LABEL[String(key.answer)] ?? String(key.answer ?? "—");
  const i = typeof key.answer === "number" ? key.answer : -1;
  return i >= 0 ? `${optionLabel(i, q.type)}. ${opts[i] ?? ""}` : "—";
}

/** The student's answer in plain words, for the mentor's review. */
export function answerText(q: Question, answer: AnswerValue | undefined, groups?: QuestionGroup[]): string | null {
  if (!isAnswered(q, answer)) return null;
  const opts = choicesFor(q, groups);
  if (Array.isArray(answer)) return answer.map((i) => `${optionLabel(i, q.type)}. ${opts[i] ?? ""}`).join(" · ");
  if (typeof answer === "number") return `${optionLabel(answer, q.type)}. ${opts[answer] ?? ""}`;
  if (typeof answer === "string") {
    return q.type === "tfng" || q.type === "ynng" ? CHOICE_LABEL[answer] ?? answer : answer;
  }
  return null;
}

/** Splits a gap prompt around its blank so the input can sit inline. */
export function splitGap(prompt: string): [string, string] | null {
  const m = prompt.match(/_{3,}/);
  if (!m || m.index === undefined) return null;
  return [prompt.slice(0, m.index), prompt.slice(m.index + m[0].length)];
}

/** Groups questions in order, starting a new block whenever the group changes. */
export function blocksOf(questions: Question[], groups?: QuestionGroup[], start = 1) {
  const blocks: { group?: QuestionGroup; type: string; items: { q: Question; n: number }[] }[] = [];
  questions.forEach((q, i) => {
    const last = blocks[blocks.length - 1];
    const g = groupOf(groups, q.group);
    if (last && last.group?.id === g?.id && (g || last.type === q.type)) last.items.push({ q, n: i + start });
    else blocks.push({ group: g, type: q.type, items: [{ q, n: i + start }] });
  });
  return blocks;
}
