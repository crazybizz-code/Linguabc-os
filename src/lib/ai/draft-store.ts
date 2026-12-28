/**
 * Converting between the editor's questions (answers inline) and the stored
 * shape (questions for students, answers in a separate key). Shared by the
 * homework and library-test editors; no server-only imports.
 */
import type { AnswerKey, Question, QuestionGroup } from "../questions.ts";
import { authoredTask, taskOf, tasksFor } from "../assessment/tasks.ts";
import { figureDraftOf, figureOf } from "../exams.ts";
import { emptyQuestion, type Course, type Draft, type DraftGroup, type DraftQuestion, type Focus } from "./draft.ts";

/**
 * The options that have words, and where each one was. Empty lines in the
 * editor are left out, so an answer has to move with its option; an answer
 * that pointed at an empty line is no answer (the database then asks for one).
 */
function filled(options: string[]) {
  const at = options.map((o, i) => (o.trim() ? i : -1)).filter((i) => i >= 0);
  return { options: at.map((i) => options[i].trim()), move: (i: number | null) => { const n = i == null ? -1 : at.indexOf(i); return n < 0 ? null : n; } };
}

/** The picture and the figure, as stored. */
const media = (x: Pick<DraftQuestion, "image" | "figure">) => {
  const data = figureOf(x.figure);
  return { ...(x.image ? { image: x.image } : {}), ...(data ? { data } : {}) };
};

/** Questions as stored (no answers), numbered from `from`. */
export function storedQuestions(qs: DraftQuestion[], from = 1, groupId: (id?: string) => string | undefined = (id) => id) {
  return qs.map((q, i) => ({
    id: `q${from + i}`,
    type: q.type,
    prompt: q.prompt.trim(),
    ...(q.type === "mc" || q.type === "multi" ? { options: filled(q.options).options } : {}),
    ...(q.type === "matching" || q.type === "headings" ? { group: groupId(q.group) } : {}),
    ...(q.type === "gap" ? { max_words: q.max_words } : {}),
    ...(q.type === "speak" ? { max_seconds: q.max_seconds } : {}),
    ...((q.type === "open" || q.type === "speak") && q.marks && q.marks !== 10 ? { marks: Math.min(Math.max(Math.round(q.marks), 1), 100) } : {}),
    ...(taskOf(q.type, q.task) ? { task: q.task } : {}),
    ...media(q),
  }));
}

/** The answer key for the same numbering. `groups`: the lists the matching questions use, as in the editor. */
export function storedAnswers(qs: DraftQuestion[], from = 1, groups: DraftGroup[] = []): AnswerKey {
  return Object.fromEntries(qs.map((q, i) => {
    const id = `q${from + i}`;
    const explanation = q.explanation.trim() || null;
    if (q.type === "multi") return [id, { answer: q.answers.map(filled(q.options).move).filter((i) => i != null), explanation }];
    if (q.type === "tfng" || q.type === "ynng") return [id, { answer: q.choice, explanation }];
    if (q.type === "gap" || q.type === "sentence") return [id, { accepted: q.accepted.map((a) => a.trim()).filter(Boolean), explanation }];
    if (q.type === "open" || q.type === "speak") return [id, { explanation }];
    const list = q.type === "mc" ? q.options : groups.find((g) => g.id === q.group)?.options ?? [];
    return [id, { answer: filled(list).move(q.answer), explanation }] as [string, AnswerKey[string]];
  }));
}

/** Groups some question uses, trimmed, renamed with `groupId`. */
export function storedGroups(groups: DraftGroup[], qs: DraftQuestion[], groupId: (id: string) => string = (id) => id): QuestionGroup[] {
  const used = new Set(qs.map((q) => q.group).filter(Boolean));
  return groups.filter((g) => used.has(g.id))
    .map((g) => ({ id: groupId(g.id), instructions: g.instructions.trim(), options: filled(g.options).options, ...media(g) }));
}

/** Takes option `index` out of a shared list; every question that uses the list keeps its own answer. */
export function withoutGroupOption<D extends { groups: DraftGroup[]; questions: DraftQuestion[] }>(d: D, groupId: string, index: number): D {
  return {
    ...d,
    groups: d.groups.map((g) => (g.id === groupId ? { ...g, options: g.options.filter((_, k) => k !== index) } : g)),
    questions: d.questions.map((q) => (q.group === groupId && (q.type === "matching" || q.type === "headings") && q.answer != null
      ? { ...q, answer: q.answer === index ? null : q.answer > index ? q.answer - 1 : q.answer } : q)),
  };
}

/** Another course: task types that do not belong to it are taken off. */
export const withCourse = <D extends { questions: DraftQuestion[] }>(d: D, course: Course): D & { course: Course } =>
  ({ ...d, course, questions: d.questions.map((q) => (q.task && !(tasksFor(q.type, course) as string[]).includes(q.task) ? { ...q, task: undefined } : q)) });

/** One skill, or several. The listening script moves to where that kind of homework keeps it, so nothing typed is lost. */
export function withFocus(d: Draft, focus: Focus): Draft {
  if (focus === "mixed") return d.mixed ? d : d.skill === "listening" ? { ...d, mixed: true, script: d.passage, passage: "" } : { ...d, mixed: true };
  const { mixed, script, ...rest } = d;
  if (!mixed) return { ...rest, skill: focus };
  return { ...rest, skill: focus, passage: focus === "listening" ? script?.trim() ? script : d.passage : d.passage };
}

/** Back from stored question + key to the editor shape. */
export function toDraftQuestion(q: Question, key: AnswerKey[string] | undefined): DraftQuestion {
  const type = q.type as DraftQuestion["type"];
  const d: DraftQuestion = { ...emptyQuestion(q.id, type), prompt: q.prompt, options: q.options ?? [], group: q.group, explanation: key?.explanation ?? "" };
  if (q.image) d.image = q.image;
  if (q.data) d.figure = figureDraftOf(q.data);
  const a = key?.answer;
  if (type === "multi") d.answers = Array.isArray(a) ? a : [];
  else if (type === "tfng" || type === "ynng") d.choice = typeof a === "string" ? a : "";
  else if (type === "gap") { d.accepted = key?.accepted?.length ? key.accepted : [""]; d.max_words = q.max_words ?? 3; }
  else if (type === "sentence") d.accepted = key?.accepted?.length ? key.accepted : [""];
  else if (type === "speak") d.max_seconds = q.max_seconds ?? 120;
  if (type === "open" || type === "speak") {
    d.options = [];   // older homework may carry a task tag here, never real options
    d.task = authoredTask(q);
  }
  if ((type === "open" || type === "speak") && typeof q.marks === "number") d.marks = q.marks;
  else if (type !== "open") d.answer = typeof a === "number" ? a : null;
  return d;
}
