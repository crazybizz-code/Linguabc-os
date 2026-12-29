/**
 * Library sets (docs/LIBRARY-AUTHORS.md, migration 0109): grammar, vocabulary,
 * mixed, reading, listening, writing and speaking work, A1 to C2, General
 * English and IELTS. One file is one set. It becomes ordinary homework: the
 * entry below holds what create_custom_assignment would take, and the database
 * checks it with the same functions.
 *
 * Messages name places (q7, g1), never a question, an answer or a text.
 */
import { z } from "zod";
import { optionTexts, type AnswerKey, type Question, type QuestionGroup } from "../questions.ts";
import { MAX_SCRIPT_CHARS } from "../ai/script.ts";
import { chartValues, MAX_SERIES, MAX_SLICES } from "../exams.ts";
import { cefr, checkQuestion, checkScript, explanation, FORMAT, id, issuesOf, norm, options, speakers, spoken, text, unique, words, type Part } from "./shared.ts";

export const SET_MATERIALS = ["grammar_set", "vocabulary_set", "mixed_set", "reading_passage", "listening_section", "writing_task", "speaking_task"] as const;
export type SetMaterial = (typeof SET_MATERIALS)[number];
export const isSetMaterial = (m: unknown): m is SetMaterial => (SET_MATERIALS as readonly unknown[]).includes(m);

// ------------------------------------------------------------------ the format
const ielts = z.enum(["ielts_academic", "ielts_general"]), general = z.literal("general"), anyCourse = z.union([general, ielts]);
const gid = z.string().regex(/^g[1-9]$/);
/** A file chosen together with the .json: small letters, digits and dashes, so that every computer writes it the same way. */
const file = (ext: string) => z.string().regex(new RegExp(`^[a-z0-9][a-z0-9-]{0,60}\\.(${ext})$`), `a file name like town-map.${ext.split("|")[0]}: small letters, digits and dashes`);
/** `alt`: what the picture shows, in words. For students who cannot see it and for whoever marks. */
const picture = z.strictObject({ file: file("png|jpg|webp"), alt: text(1500, 20) });
const cell = z.string().max(200).refine((s) => s.trim().length > 0, "an empty cell");
const figure = z.strictObject({ chart: z.enum(["table", "bar", "line", "pie", "process"]), title: text(200).optional(), unit: text(40).optional(),
  columns: z.array(cell).min(2).max(8), rows: z.array(z.array(cell).min(2).max(8)).min(1).max(20) });
const show = { image: picture.optional(), data: figure.optional() };
const base = { id, prompt: text(2000), group: gid.optional(), ...show }, marks = z.int().min(1).max(100).optional();
const Q = {
  mc: z.strictObject({ ...base, type: z.literal("mc"), options: options(2, 8) }),
  multi: z.strictObject({ ...base, type: z.literal("multi"), options: options(4, 8) }),
  tfng: z.strictObject({ ...base, type: z.literal("tfng") }),
  ynng: z.strictObject({ ...base, type: z.literal("ynng") }),
  gap: z.strictObject({ ...base, type: z.literal("gap"), max_words: z.int().min(1).max(5) }),
  sentence: z.strictObject({ ...base, type: z.literal("sentence") }),
  matching: z.strictObject({ ...base, group: gid, type: z.literal("matching") }),
  headings: z.strictObject({ ...base, group: gid, type: z.literal("headings") }),
  open: z.strictObject({ ...base, type: z.literal("open"), marks }),
  speak: z.strictObject({ ...base, type: z.literal("speak"), marks, max_seconds: z.int().min(15).max(300) }),
};
const language = z.array(z.discriminatedUnion("type", [Q.mc, Q.multi, Q.gap, Q.sentence, Q.matching])).min(5).max(40);
const reading = z.array(z.discriminatedUnion("type", [Q.mc, Q.multi, Q.tfng, Q.ynng, Q.gap, Q.matching, Q.headings])).min(3).max(20);
const listening = z.array(z.discriminatedUnion("type", [Q.mc, Q.multi, Q.tfng, Q.gap, Q.matching])).min(3).max(20);
const every = z.array(z.discriminatedUnion("type", [Q.mc, Q.multi, Q.tfng, Q.ynng, Q.gap, Q.sentence, Q.matching, Q.headings, Q.open, Q.speak])).min(5).max(60);

const key = z.union([
  z.strictObject({ answer: z.int().min(0).max(13), explanation }),
  z.strictObject({ answer: z.array(z.int().min(0).max(7)).length(2), explanation }),
  z.strictObject({ answer: z.enum(["true", "false", "yes", "no", "not_given"]), explanation }),
  z.strictObject({ accepted: z.array(text(500)).min(1).max(20).refine(unique, "two accepted answers are the same"), explanation }),
]);
const answers = z.record(id, key), model_answers = z.record(id, text(5000)).optional(), model = { model_answer: text(5000).optional() };
const groups = z.array(z.strictObject({ id: gid, instructions: text(500), options: options(2, 14).optional(), ...show })).max(9).optional();
const document = z.strictObject({ file: file("png|jpg|webp|pdf|docx"), name: text(190), alt: text(1500, 20).optional() });
const about = <M extends string>(material: M, prefix: string) => ({
  format: z.literal(FORMAT), material: z.literal(material), external_id: z.string().regex(new RegExp(`^${prefix}-(a1|a2|b1|b2|c1|c2)-\\d{3}$`)), revision: z.int().min(1).max(9999),
  title: text(200, 3), description: text(300, 10), topics: z.array(z.string().regex(/^[a-z][a-z -]{1,39}$/)).min(1).max(5).refine(unique, "a topic is named twice"),
  teacher_notes: text(3000).optional(), files: z.array(document).max(10).optional(),
});
const heard = { speakers, script: text(MAX_SCRIPT_CHARS, 40), recording: file("mp3|m4a|wav").optional() }, passage = text(20000, 40);

const band = z.enum(["B1", "B2", "C1"]), timed = z.boolean(), prompt = text(2000, 40);
const W = { ...about("writing_task", "writing") }, S = { ...about("speaking_task", "speaking") };
const part1 = { questions: z.array(text(300, 5)).min(3).max(8), seconds: z.int().min(15).max(60) };
const part2 = { card: z.strictObject({ topic: text(200, 10), points: z.array(text(150)).min(3).max(4), ending: text(200, 5) }), followup: text(300, 5).optional() };
const part3 = { questions: z.array(z.strictObject({ prompt: text(300, 5), followup: text(300, 5).optional() })).min(2).max(6), seconds: z.int().min(30).max(120) };
const writing = z.discriminatedUnion("task", [
  z.strictObject({ ...W, level: band, task: z.literal("academic_1"), course: z.literal("ielts_academic"), timed, prompt, ...show, ...model }),
  z.strictObject({ ...W, level: band, task: z.literal("general_1"), course: z.literal("ielts_general"), timed, prompt, ...model }),
  z.strictObject({ ...W, level: band, task: z.literal("task_2"), course: ielts, timed, prompt, ...model }),
  z.strictObject({ ...W, level: band, task: z.literal("full"), course: ielts, timed: z.literal(true), task_1: z.strictObject({ prompt, ...show, ...model }), task_2: z.strictObject({ prompt, ...model }) }),
  z.strictObject({ ...W, level: cefr, task: z.literal("level"), course: general, prompt: text(2000, 20), marks, ...show, ...model }),
]);
const speaking = z.discriminatedUnion("task", [
  z.strictObject({ ...S, level: band, task: z.literal("part_1"), course: ielts, timed, ...part1 }),
  z.strictObject({ ...S, level: band, task: z.literal("part_2"), course: ielts, timed, ...part2, ...model }),
  z.strictObject({ ...S, level: band, task: z.literal("part_3"), course: ielts, timed, ...part3 }),
  z.strictObject({ ...S, level: band, task: z.literal("full"), course: ielts, timed: z.literal(true), part_1: z.strictObject(part1), part_2: z.strictObject(part2), part_3: z.strictObject(part3) }),
  z.strictObject({ ...S, level: cefr, task: z.literal("level"), course: general, questions: z.array(z.strictObject({ prompt: text(1000, 5), seconds: z.int().min(15).max(300), marks, ...show, ...model })).min(1).max(10) }),
]);
export const SETS = {
  grammar_set: z.strictObject({ ...about("grammar_set", "grammar"), level: cefr, course: general, groups, questions: language, answers }),
  vocabulary_set: z.strictObject({ ...about("vocabulary_set", "vocabulary"), level: cefr, course: general, groups, questions: language, answers }),
  mixed_set: z.strictObject({ ...about("mixed_set", "mixed"), level: cefr, course: anyCourse, passage: passage.optional(), listening: z.strictObject(heard).optional(), groups, questions: every, answers, model_answers }),
  reading_passage: z.strictObject({ ...about("reading_passage", "passage"), level: cefr, course: anyCourse, passage, groups, questions: reading, answers }),
  listening_section: z.strictObject({ ...about("listening_section", "section"), level: cefr, course: anyCourse, ...heard, groups, questions: listening, answers }),
  writing_task: writing,
  speaking_task: speaking,
} as const;
export type SetFile = z.infer<(typeof SETS)[SetMaterial]>;

// ------------------------------------------------------------------ files that come with it
/** What became of the chosen files: their name and the place in the Library's storage. */
export type Files = Record<string, { path: string; w?: number; h?: number }>;
type Picture = z.infer<typeof picture>; type Shown = { image?: Picture; data?: z.infer<typeof figure> };
const tasksOf = (f: SetFile): Shown[] => (f.material === "writing_task" ? (f.task === "full" ? [f.task_1] : [f as Shown]) : f.material === "speaking_task" ? (f.task === "level" ? f.questions : []) : [...(f.groups ?? []), ...f.questions]);
const heardOf = (f: SetFile) => (f.material === "listening_section" ? f : f.material === "mixed_set" ? f.listening : undefined);
/** Every file a set names, once: what has to be chosen together with its .json. */
export const filesOf = (f: SetFile): string[] => [...new Set([...tasksOf(f).flatMap((x) => (x.image ? [x.image.file] : [])), ...(f.files ?? []).map((x) => x.file), ...(heardOf(f)?.recording ? [heardOf(f)!.recording!] : [])])];

// ------------------------------------------------------------------ into homework
const LETTER = "writing_general_t1", CHART = "writing_academic_t1";
const ask = (prompt: string, max_seconds: number, part?: number, more: object = {}) => ({ type: "speak", prompt: prompt.trim(), max_seconds, ...(part ? { task: `speaking_p${part}` } : {}), ...more });
const follow = (f?: string) => (f ? [ask(f, 45, 3, { followup: true })] : []);
const P1 = (p: { questions: string[]; seconds: number }) => p.questions.map((q) => ask(q, p.seconds, 1));
const P2 = (p: { card: { topic: string; points: string[]; ending: string }; followup?: string }) =>
  [ask(`${p.card.topic.trim()}\nYou should say:\n${p.card.points.map((x) => `- ${x.trim()}`).join("\n")}\n${p.card.ending.trim()}`, 120, 2), ...follow(p.followup)];
const P3 = (p: { questions: { prompt: string; followup?: string }[]; seconds: number }) => p.questions.flatMap((q) => [ask(q.prompt, p.seconds, 3), ...follow(q.followup)]);

/** The questions as homework has them, numbered; pictures still by the name of their file. */
function questionsOf(f: SetFile): { questions: Question[]; models: Record<string, string>; exam: string | null } {
  if (f.material === "writing_task") {
    const one = f.course === "ielts_general" ? LETTER : CHART;
    const w = (o: { prompt: string; marks?: number } & Shown, task?: string) => ({ type: "open", prompt: o.prompt.trim(), ...(task && { task }), ...(o.marks && { marks: o.marks }), ...(o.image && { image: o.image }), ...(o.data && { data: o.data }) });
    const list = f.task === "full" ? [w(f.task_1, one), w(f.task_2, "writing_t2")] : [w(f, f.task === "level" ? undefined : f.task === "task_2" ? "writing_t2" : one)];
    const said = f.task === "full" ? [f.task_1.model_answer, f.task_2.model_answer] : [f.model_answer];
    return { questions: number(list), models: modelsOf(said), exam: f.task !== "level" && f.timed ? "writing" : null };
  }
  if (f.material === "speaking_task") {
    if (f.task === "level") return { questions: number(f.questions.map((q) => ask(q.prompt, q.seconds, undefined, { ...(q.marks && { marks: q.marks }), ...(q.image && { image: q.image }), ...(q.data && { data: q.data }) }))), models: modelsOf(f.questions.map((q) => q.model_answer)), exam: null };
    const list = f.task === "full" ? [...P1(f.part_1), ...P2(f.part_2), ...P3(f.part_3)] : f.task === "part_1" ? P1(f) : f.task === "part_2" ? P2(f) : P3(f);
    return { questions: number(list), models: f.task === "part_2" ? modelsOf([f.model_answer]) : {}, exam: f.timed ? "speaking" : null };
  }
  return { questions: f.questions as unknown as Question[], models: (f.material === "mixed_set" && f.model_answers) || {}, exam: null };
}
const number = (list: object[]) => list.map((q, i) => ({ id: `q${i + 1}`, ...q })) as Question[];
const modelsOf = (list: (string | undefined)[]) => Object.fromEntries(list.flatMap((m, i) => (m ? [[`q${i + 1}`, m.trim()]] : [])));

/** What the shape cannot say. Warnings are for the reviewer: the file can be imported. */
export function checkSet(f: SetFile): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [], err = (m: string) => { errors.push(m); }, look = (m: string) => { warnings.push(m); };
  if (!f.external_id.includes(`-${f.level.toLowerCase()}-`)) err("external_id: names another level than level");
  const { questions, models } = questionsOf(f), list = ("groups" in f && f.groups) || [], h = heardOf(f), read = "passage" in f && f.passage ? f.passage : "";
  const own = f.material !== "writing_task" && f.material !== "speaking_task", keys = ("answers" in f ? f.answers : {}) as AnswerKey;
  const part: Part = { id: h ? "script" : "text", text: f.material === "mixed_set" ? "" : h ? spoken(h.script) : read, script: h?.script, speakers: h?.speakers, groups: list as unknown as QuestionGroup[], questions };

  if (f.material === "mixed_set" && !read && !h) err("mixed work needs a passage or a listening part");
  if (read && /<\/?[a-z][^>]*>|\*\*|^#/im.test(read)) err("passage: plain text only, no HTML or Markdown");
  if (h) { checkScript(part, null, err); if (!h.recording) look("no recording: it can be imported, but published only with one"); }

  if (new Set(list.map((g) => g.id)).size !== list.length) err("two groups have the same id");
  for (const g of list) {
    const users = questions.filter((q) => q.group === g.id), choose = users.some((q) => q.type === "matching" || q.type === "headings");
    if (!users.length) err(`${g.id}: no question uses it`);
    if (choose && !g.options) err(`${g.id}: its questions need options to choose from`);
    if (users.some((q) => q.type === "headings") && (g.options?.length ?? 0) <= users.length) err(`${g.id}: give more headings than paragraphs`);
    if (g.options && optionTexts(g.options).some((x, i) => x !== g.options![i].trim())) err(`${g.id}: leave out the A, B, C or i, ii, iii in front of options`);
  }
  // on the screen the questions of one group stand together
  questions.forEach((q, i) => { if (q.group && questions[i - 1]?.group !== q.group && questions.slice(0, i).some((x) => x.group === q.group)) err(`${q.id}: put the questions of ${q.group} one after the other`); });

  const hay = ` ${norm(part.text)} `, seen = new Map<string, string>();
  questions.forEach((q, i) => {
    if (own && q.id !== `q${i + 1}`) err(`${q.id}: should be q${i + 1}; number through the whole file`);
    const same = JSON.stringify([q.type, norm(q.prompt), q.options, q.group]);
    if (seen.has(same)) err(`${q.id}: the same question as ${seen.get(same)}`); else seen.set(same, q.id);
    if (q.options && optionTexts(q.options).some((x, k) => x !== q.options![k].trim())) err(`${q.id}: leave out the A, B, C in front of options`);
    if (q.type === "open" || q.type === "speak") { if (keys[q.id]) err(`${q.id}: marked by a person, so it has no answer; a good example goes to model_answers`); return; }
    if (q.group && !list.some((g) => g.id === q.group)) return err(`${q.id}: there is no group ${q.group}`);
    const k = keys[q.id];
    if (!k) return err(`${q.id}: no answer`);
    if (q.type === "sentence") {
      if (!k.accepted) return err(`${q.id}: needs accepted answers`);
      k.accepted.forEach((x, n) => { if (!/[\p{L}\p{N}]/u.test(x)) err(`${q.id}, accepted answer ${n + 1}: nothing is left of it when it is marked`); });
      return;
    }
    if (q.type !== "gap" && k.accepted) return err(`${q.id}: needs answer, not accepted`);
    checkQuestion(q, k, part, part.text ? hay : null, err);
  });
  for (const x of Object.keys(keys)) if (!questions.some((q) => q.id === x)) err(`${x}: an answer without a question`);
  for (const x of Object.keys(models)) if (!questions.some((q) => q.id === x && (q.type === "open" || q.type === "speak"))) err(`model_answers.${x}: only written and spoken questions have one`);
  const one = questions.filter((q) => q.type === "mc"), top = Math.max(0, ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => one.filter((q) => keys[q.id]?.answer === i).length));
  if (one.length >= 6 && top / one.length > 0.5) look("more than half of the multiple choice answers are the same letter");

  for (const [i, x] of tasksOf(f).entries()) if (x.data) {
    const d = x.data, at = `figures ${i + 1}`;
    if (d.rows.some((r) => r.length !== d.columns.length)) err(`${at}: every row needs ${d.columns.length} cells, one for each column`);
    if (d.chart === "process" && d.columns.length !== 2) err(`${at}: a process has two columns, the step and what happens`);
    if (d.chart !== "process" && [d.columns, ...d.rows].flat().some((c) => c.trim().length > 60)) err(`${at}: a cell has at most 60 characters`);
    if (["bar", "line", "pie"].includes(d.chart) && !chartValues(d)) look(`${at}: shown as a table; a ${d.chart} chart needs plain numbers, at most ${MAX_SERIES} columns of them, and at most ${MAX_SLICES} slices in a pie`);
  }
  if (f.material === "writing_task") {
    const tasks = f.task === "full" ? [[f.task_1, 150], [f.task_2, 250]] as const : [[f, f.task === "level" ? null : f.task === "task_2" ? 250 : 150]] as const;
    for (const [x, least] of tasks) {
      if (least ? !new RegExp(`at least ${least} words`, "i").test(x.prompt) : !/\d+[^.]{0,12}words?/i.test(x.prompt)) look(least ? `the task does not say "at least ${least} words"` : "the task does not say how many words to write");
    }
    const t1 = f.task === "academic_1" ? f : f.task === "full" ? f.task_1 : null;
    if (t1 && f.course === "ielts_academic" && !t1.image && !t1.data) err("Academic Task 1 needs a picture (image) or figures (data)");
    if (t1 && f.course === "ielts_general" && (t1.image || t1.data)) err("the letter of General Training has no picture");
  }
  if (f.material === "speaking_task" && f.task !== "level" && !f.timed && questions.some((q) => q.followup)) err("follow-up questions need timed: true");
  if (f.material === "speaking_task" && f.task !== "level" && f.timed) {
    if (questions.length > 14) err(`${questions.length} questions; a speaking test has at most 14, follow-ups included`);
    if (questions.filter((q) => q.followup).length > 4) err("at most 4 follow-up questions");
    if (questions.reduce((n, q) => n + (q.max_seconds ?? 0), 0) > 1200) err("the answers of a speaking test last 20 minutes at most");
  }
  const w = words(read || (h ? spoken(h.script) : "")), wanted = LENGTH[f.level];
  if (w && (w < wanted[0] || w > wanted[1])) look(`${w} words; for ${f.level} we expect ${wanted[0]} to ${wanted[1]}`);
  return { errors, warnings };
}
/** Words in a text or a script, wide: a reviewer looks when one is outside. */
const LENGTH: Record<string, [number, number]> = { A1: [40, 220], A2: [60, 350], B1: [100, 600], B2: [150, 900], C1: [200, 1100], C2: [250, 1300] };

/** What import_library_batch stores. `files`: where the pictures, documents and the recording were put. */
export function toSetEntry(f: SetFile, files: Files) {
  const { questions, models, exam } = questionsOf(f), h = heardOf(f), notes = f.teacher_notes?.trim();
  const pic = (p: Picture) => ({ ...files[p.file], alt: p.alt.trim() });
  const shown = <T extends object>(x: T) => ("image" in x && x.image ? { ...x, image: pic(x.image as Picture) } : x);
  const recording = h?.recording && files[h.recording].path;
  return {
    external_id: f.external_id, material: f.material, revision: f.revision, title: f.title.trim(), level: f.level, course: f.course, description: f.description.trim(), topics: f.topics,
    ...(exam && { exam }), ...("passage" in f && f.passage && { passage: f.passage.trim() }), ...(h && { script: h.script.trim() }), ...(recording && { recording }),
    groups: (("groups" in f && f.groups) || []).map(shown), questions: questions.map(shown), answers: "answers" in f ? f.answers : {},
    ...(f.files?.length && { files: f.files.map((x) => ({ ...files[x.file], name: x.name.trim(), ...(x.alt && { alt: x.alt.trim() }) })) }),
    staff_notes: { ...(notes && { teacher: notes }), ...(Object.keys(models).length && { models }) },
  };
}
export type SetEntry = ReturnType<typeof toSetEntry>;

/** Reads one set. `files` null: nobody looks for the files, only the .json is checked. */
export function readSet(raw: { material: SetMaterial }, files: Files | null): { entry?: SetEntry; files?: string[]; errors: string[]; warnings: string[] } {
  const r = (SETS[raw.material] as z.ZodType<SetFile>).safeParse(raw);
  if (!r.success) return { errors: issuesOf(r.error), warnings: [] };
  const { errors, warnings } = checkSet(r.data), names = filesOf(r.data);
  if (files) for (const x of names) if (!files[x]) errors.push(`${x}: choose this file together with the .json`);
  if (errors.length) return { errors: errors.slice(0, 30), warnings, files: names };
  const places = files ?? Object.fromEntries(names.map((x) => [x, { path: x }]));
  return { entry: toSetEntry(r.data, places), files: names, errors, warnings };
}
