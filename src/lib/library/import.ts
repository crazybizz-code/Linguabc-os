/**
 * Jamy Library files ("jamy-library/1", docs/LIBRARY-IMPORT.md): checks one
 * and turns it into the entry import_library_batch (0094) stores. The database
 * checks again and decides; this is what can say where a mistake is.
 *
 * Messages name places (q7, s2), never a question, an answer or a text: they
 * are kept in the import's report.
 */
import { z } from "zod";
import { optionTexts, type AnswerKey, type Question, type QuestionGroup } from "../questions.ts";
import { frameListening } from "../ai/listening-frame.ts";
import { scriptToTranscript } from "../ai/podcast.ts";
import { isExpression, MAX_SCRIPT_CHARS } from "../ai/script.ts";

export const FORMAT = "jamy-library/1";
/** One batch: as the database allows, and what one request to Vercel can carry. */
export const MAX_FILES = 25;
export const MAX_BYTES = 4_000_000;

const text = (max: number, min = 1) => z.string().max(max).refine((s) => s.trim().length >= min, `needs at least ${min} characters`);
const cefr = z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]);
const id = z.string().regex(/^q[1-9]\d?$/), gid = z.string().regex(/^s[1-4]-g[1-9]$/);
const unique = (xs: string[]) => new Set(xs.map((x) => x.trim().toLowerCase())).size === xs.length;
const options = (min: number, max: number) => z.array(text(300)).min(min).max(max).refine(unique, "two options are the same");
const base = { id, prompt: text(2000) };
const mc = z.strictObject({ ...base, type: z.literal("mc"), options: options(3, 5) });
const multi = z.strictObject({ ...base, type: z.literal("multi"), options: options(5, 7) });
const tfng = z.strictObject({ ...base, type: z.literal("tfng") });
const ynng = z.strictObject({ ...base, type: z.literal("ynng") });
const gap = z.strictObject({ ...base, type: z.literal("gap"), max_words: z.int().min(1).max(5) });
const matching = z.strictObject({ ...base, type: z.literal("matching"), group: gid });
const headings = z.strictObject({ ...base, type: z.literal("headings"), group: gid });
const group = z.strictObject({ id: gid, instructions: text(500), options: options(2, 14) });

const explanation = z.string().max(500).nullable();
const key = z.union([
  z.strictObject({ answer: z.int().min(0).max(13), explanation }),
  z.strictObject({ answer: z.array(z.int().min(0).max(6)).length(2), explanation }),
  z.strictObject({ answer: z.enum(["true", "false", "yes", "no", "not_given"]), explanation }),
  z.strictObject({ accepted: z.array(text(120)).min(1).max(8).refine(unique, "two accepted answers are the same"), explanation }),
]);
const answers = z.record(id, key);
const vocab = z.strictObject({ word: text(60), pos: text(30), definition: text(300), example: text(300), phonetic: text(60).optional(), translation: text(120).optional() });
const speakers = z.array(z.string().regex(/^[A-Z][A-Za-z0-9 .'-]{0,30}$/)).min(1).max(5).refine(unique, "a speaker is named twice");
const head = { format: z.literal(FORMAT), revision: z.int().min(1).max(9999), title: text(200, 3) };
const item = {
  ...head, cefr, description: text(300, 10), topics: z.array(z.string().regex(/^[a-z][a-z -]{1,39}$/)).min(1).max(3).refine(unique, "a topic is named twice"),
  vocabulary: z.array(vocab).min(5).max(10), discussion: z.array(text(300, 10)).min(2).max(4), answers,
};
const list = <T extends z.ZodType>(q: T, min: number, max: number) => z.array(q).min(min).max(max);
const level = z.enum(["B1", "B2", "C1"]), sid = z.string().regex(/^s[1-4]$/), groups = z.array(group).max(4);

const article = z.strictObject({ ...item, material: z.literal("article"), external_id: z.string().regex(/^article-(a1|a2|b1|b2|c1|c2)-\d{2}$/),
  body_format: z.enum(["html", "text"]), body: text(20000, 200), questions: list(z.discriminatedUnion("type", [mc, multi, tfng, ynng, gap]), 5, 10) });
const podcast = z.strictObject({ ...item, material: z.literal("podcast"), external_id: z.string().regex(/^podcast-(a1|a2|b1|b2|c1|c2)-\d{2}$/),
  speakers, script: text(MAX_SCRIPT_CHARS, 200), questions: list(z.discriminatedUnion("type", [mc, multi, tfng, gap]), 5, 10) });
const readingTest = { ...head, level, answers, material: z.literal("reading_test"), external_id: z.string().regex(/^reading-mock-\d{2}$/) };
const readingSection = { id: sid, title: text(200), groups, questions: list(z.discriminatedUnion("type", [mc, tfng, ynng, gap, matching, headings]), 13, 14) };
const academic = z.strictObject({ ...readingTest, course: z.literal("ielts_academic"), sections: z.array(z.strictObject({ ...readingSection, passage: text(20000, 500) })).length(3) });
/** ielts.org: Section 1 has two or more short texts, Section 2 two, Section 3 one long one. */
const texts = (min: number, max: number) => z.strictObject({ ...readingSection, texts: z.array(z.strictObject({ title: text(200), text: text(20000, 40) })).min(min).max(max) });
const general = z.strictObject({ ...readingTest, course: z.literal("ielts_general"), sections: z.tuple([texts(2, 8), texts(2, 2), texts(1, 1)]) });
const listening = z.strictObject({ ...head, level, answers, material: z.literal("listening_test"), external_id: z.string().regex(/^listening-mock-\d{2}$/),
  sections: z.array(z.strictObject({ id: sid, title: text(200), speakers, script: text(11000, 200), groups, questions: list(z.discriminatedUnion("type", [mc, gap, matching]), 10, 10) })).length(4) });
export const libraryFile = z.discriminatedUnion("material", [article, podcast, z.discriminatedUnion("course", [academic, general]), listening]);
export type LibraryFile = z.infer<typeof libraryFile>;
export type Material = LibraryFile["material"];

/** app.norm_answer: how marking reads an answer. Compared with the database in supabase/tests/49c_library_import.sh. */
export const norm = (s: string) => {
  const x = s.normalize("NFC").toLowerCase().replace(/[\u2018\u2019\u201B\u02BB\u02BC\u02B9\u0060\u00B4\u2032\uFF07]/g, "'")
    .replace(/[\u2010-\u2013\u2212]/g, "-").replace(/ё/g, "е").replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[àáâãäåçèéêëìíîïñòóôõöùúûüýÿ]/g, (c) => c.normalize("NFD")[0])
    .replace(/([0-9]),([0-9])/g, "$1$2").replace(/[^a-z0-9\u00DF-\u00F6\u00F8-\u024F\u0400-\u052F/'\-\s.]/g, " ")
    .replace(/\.(?![0-9])/g, " ").replace(/(^|[^0-9])\./g, "$1 ").replace(/\s+/g, " ").trim();
  return /^'.*'$/.test(x) ? x.replace(/^[' ]+|[' ]+$/g, "") : x;   // 'quoted'
};
const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
const plainHtml = (s: string) => s.replace(/<[^>]*>/g, " ");
/** A script's words as heard: no names, no [notes]. */
const spoken = (script: string) => script.split("\n").map((l) => l.replace(/^\s*[A-Z][A-Za-z0-9 .'-]{0,30}:\s+/, "").replace(/\[[^\]]*\]/g, " ")).join(" ");

/** Lengths the launch content was ordered in. A file outside them can be imported; the reviewer sees it. */
const ARTICLE: Record<string, [number, number]> = { A1: [120, 180], A2: [180, 280], B1: [300, 450], B2: [500, 700], C1: [700, 900], C2: [850, 1100] };
const PODCAST: Record<string, [number, number]> = { A1: [180, 260], A2: [280, 400], B1: [420, 600], B2: [620, 850], C1: [850, 1100], C2: [1000, 1300] };
const COUNT: Record<string, number> = { A1: 5, A2: 6, B1: 7, B2: 8, C1: 8, C2: 8 };
const PASSAGE: [number, number][] = [[750, 850], [850, 950], [900, 1000]], PART: [number, number][] = [[750, 850], [800, 900], [850, 950], [900, 1000]];

/** ielts.org: 2,150 to 2,375 words in a General Training Reading test. */
const GENERAL: [number, number] = [2150, 2375];
/** A section as it is stored and shown: its texts one after the other, each under its title. */
const passageOf = (s: { passage: string } | { texts: { title: string; text: string }[] }) =>
  ("passage" in s ? s.passage.trim() : s.texts.map((x) => `${x.title.trim()}\n\n${x.text.trim()}`).join("\n\n\n"));

type Part = { id: string; text: string; script?: string; speakers?: string[]; groups: QuestionGroup[]; questions: Question[] };

function checkScript(s: Part, part: number | null, err: (m: string) => void) {
  const names = new Set<string>();
  let turns = 0, breaks = 0;
  const lines = s.script!.split("\n").map((l) => l.trim()).filter(Boolean);
  lines.forEach((l, k) => {
    const at = `${s.id}, script line ${k + 1}`;
    if (/^\[\s*break\s*\]$/i.test(l)) { breaks++; return; }
    const pause = /^\[\s*pause\s+(\d{1,3})\s*s?\s*\]$/i.exec(l);
    if (pause) { if (+pause[1] < 1 || +pause[1] > 120) err(`${at}: a pause is 1 to 120 seconds`); return; }
    const m = /^([A-Z][A-Za-z0-9 .'-]{0,30}):\s+(.+)$/.exec(l);
    if (!m) return err(`${at}: start every line with "Name: "`);
    names.add(m[1]); turns++;
    for (const t of m[2].matchAll(/\[([^\]]*)\]/g)) if (t[1] !== "short pause" && !isExpression(t[1])) err(`${at}: a note in [brackets] is not one the voices know`);
  });
  if ([...names].sort().join("|") !== [...s.speakers!].sort().join("|")) err(`${s.id}: the script's names are not the listed speakers`);
  if (turns > 130) err(`${s.id}: ${turns} turns; at most 130`);
  if (part == null) { if (breaks) err(`${s.id}: a podcast has no [break]`); return; }
  if (!/^Narrator: You will hear /.test(lines[0] ?? "")) err(`${s.id}: the first line is "Narrator: You will hear ..."`);
  if (breaks !== (part < 3 ? 1 : 0)) err(`${s.id}: parts 1 to 3 have one [break], part 4 has none`);
}

function checkQuestion(q: Question, k: AnswerKey[string], s: Part, hay: string, err: (m: string) => void) {
  const own = q.group ? s.groups.find((g) => g.id === q.group) : undefined;
  if (q.group && !own) return err(`${q.id}: its group is not in ${s.id}`);
  const n = (q.options ?? own?.options ?? []).length, a = k.answer;
  const index = (x: unknown) => typeof x === "number" && x >= 0 && x < n;
  if (["mc", "matching", "headings"].includes(q.type)) { if (!index(a)) err(`${q.id}: the answer must be the position of an option, from 0`); }
  else if (q.type === "multi") { if (!Array.isArray(a) || a.length !== 2 || a[0] === a[1] || !a.every(index)) err(`${q.id}: the answer must be two different option positions, from 0`); }
  else if (q.type === "tfng") { if (!["true", "false", "not_given"].includes(String(a))) err(`${q.id}: the answer is true, false or not_given`); }
  else if (q.type === "ynng") { if (!["yes", "no", "not_given"].includes(String(a))) err(`${q.id}: the answer is yes, no or not_given`); }
  else {
    if ((q.prompt.match(/_{3,}/g) ?? []).length !== 1 || q.prompt.includes("\n")) err(`${q.id}: one line with exactly one ___`);
    if (!k.accepted) return err(`${q.id}: needs accepted answers`);
    k.accepted.forEach((x, i) => {
      const at = `${q.id}, accepted answer ${i + 1}`, w = words(norm(x));
      if (!w) err(`${at}: nothing is left of it when it is marked`);
      if (w > (q.max_words ?? 3)) err(`${at}: counts as ${w} words, the limit is ${q.max_words}`);
      if (/[^\x20-\x7e’£€]/.test(x)) err(`${at}: has a letter that marking removes`);
    });
    if (!k.accepted.some((x) => norm(x) && hay.includes(` ${norm(x)} `))) err(`${q.id}: no accepted answer is in the text`);
  }
}

const TAG = /^<\/?(h2|h3|p|ul|ol|li|em|strong|blockquote)>$/;

/** What the format cannot say by its shape. `long`: outside the launch lengths, not wrong. */
export function checkFile(f: LibraryFile): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [];
  const err = (m: string) => { errors.push(m); }, long = (m: string) => { warnings.push(m); };
  const parts: Part[] = f.material === "article" ? [{ id: "text", text: f.body_format === "html" ? plainHtml(f.body) : f.body, groups: [], questions: f.questions }]
    : f.material === "podcast" ? [{ id: "script", text: spoken(f.script), script: f.script, speakers: f.speakers, groups: [], questions: f.questions }]
    : f.material === "reading_test" ? f.sections.map((s) => ({ ...s, text: passageOf(s) }))
    : f.sections.map((s) => ({ ...s, text: spoken(s.script) }));
  const test = f.material === "reading_test" || f.material === "listening_test";

  if (f.material === "article" && f.body_format === "html") {
    if ((f.body.match(/<[^>]*>?/g) ?? []).some((x) => !TAG.test(x))) err("body: only h2, h3, p, ul, ol, li, em, strong and blockquote, without attributes");
    if (!f.body.includes("<p>")) err("body: put paragraphs in <p>");
  }
  const plain = f.material === "reading_test" ? parts : f.material === "article" && f.body_format === "text" ? parts : [];
  for (const s of plain) if (/<\/?[a-z][^>]*>|\*\*|^#/im.test(s.text)) err(`${s.id}: plain text only, no HTML or Markdown`);

  let n = 0; const keyed = new Set<string>(), all: Question[] = [];
  parts.forEach((s, i) => {
    if (test && s.id !== `s${i + 1}`) err(`section ${i + 1}: its id must be s${i + 1}`);
    if (s.script != null) checkScript(s, test ? i : null, err);
    if (new Set(s.groups.map((g) => g.id)).size !== s.groups.length) err(`${s.id}: two groups have the same id`);
    for (const g of s.groups) {
      const users = s.questions.filter((q) => q.group === g.id);
      if (!g.id.startsWith(`${s.id}-`)) err(`${g.id}: must start with ${s.id}-`);
      if (!users.length) err(`${g.id}: no question uses it`);
      if (users.some((q) => q.type === "headings") && g.options!.length < users.length + 2) err(`${g.id}: give at least 2 headings too many`);
      if (optionTexts(g.options!).some((x, k) => x !== g.options![k].trim())) err(`${g.id}: leave out the A, B, C or i, ii, iii in front of options`);
    }
    const hay = ` ${norm(s.text)} `;
    for (const q of s.questions) {
      n++; all.push(q);
      if (q.id !== `q${n}`) err(`${q.id}: should be q${n}; number through the whole file`);
      if (q.options && optionTexts(q.options).some((x, k) => x !== q.options![k].trim())) err(`${q.id}: leave out the A, B, C in front of options`);
      const k = (f.answers as AnswerKey)[q.id];
      if (!k) { err(`${q.id}: no answer`); continue; }
      keyed.add(q.id);
      checkQuestion(q, k, s, hay, err);
    }
    const w = words(s.text);
    const range: [number, number] = f.material === "reading_test" && f.course === "ielts_general" ? [0, Infinity] : f.material === "article" ? ARTICLE[f.cefr] : f.material === "podcast" ? PODCAST[f.cefr] : f.material === "reading_test" ? PASSAGE[i] : PART[i];
    if (w < range[0] || w > range[1]) long(`${s.id}: ${w} words, ordered ${range[0]} to ${range[1]}`);
    const need = f.material === "reading_test" ? [13, 13, 14][i] : f.material === "listening_test" ? 10 : null;
    if (need && s.questions.length !== need) err(`${s.id}: ${s.questions.length} questions, needs ${need}`);
  });
  if (f.material === "reading_test") {
    for (const s of parts) if (s.text.length < 500 || s.text.length > 20000) err(`${s.id}: its texts need 500 to 20,000 characters together`);
    const all = parts.reduce((w, s) => w + words(s.text), 0);
    if (f.course === "ielts_general" && (all < GENERAL[0] || all > GENERAL[1])) long(`${all} words in the test, General Training has ${GENERAL[0]} to ${GENERAL[1]}`);
  }
  for (const x of Object.keys(f.answers)) if (!keyed.has(x)) err(`${x}: an answer without a question`);
  if (f.material === "article" || f.material === "podcast") {
    if (!f.external_id.includes(`-${f.cefr.toLowerCase()}-`)) err("external_id: names another level than cefr");
    if (f.questions.length !== COUNT[f.cefr]) long(`${f.questions.length} questions, ordered ${COUNT[f.cefr]} for ${f.cefr}`);
  }
  const one = all.filter((q) => q.type === "mc"), top = Math.max(...[0, 1, 2, 3, 4].map((i) => one.filter((q) => (f.answers as AnswerKey)[q.id]?.answer === i).length));
  if (one.length >= 6 && top / one.length > 0.5) long("more than half of the multiple choice answers are the same letter");
  return { errors, warnings };
}

/** The entry as it will be stored; answers and scripts apart from what students read. */
export function toEntry(f: LibraryFile) {
  const same = { external_id: f.external_id, material: f.material, revision: f.revision, title: f.title.trim(), answers: f.answers };
  if (f.material === "article" || f.material === "podcast") {
    const about = { ...same, level: f.cefr, description: f.description.trim(), topics: f.topics, vocabulary: f.vocabulary, discussion: f.discussion, questions: f.questions };
    return f.material === "podcast" ? { ...about, transcript: scriptToTranscript(f.script) }
      : { ...about, body_format: f.body_format, body_html: f.body.trim(), minutes: Math.max(1, Math.ceil(words(f.body_format === "html" ? plainHtml(f.body) : f.body) / 120)) };
  }
  if (f.material === "reading_test") {
    return { ...same, level: f.level, course: f.course, transcripts: {}, sections: f.sections.map((s) => ({ id: s.id, title: s.title.trim(), passage: passageOf(s), groups: s.groups, questions: s.questions })) };
  }
  return { ...same, level: f.level,
    transcripts: Object.fromEntries(f.sections.map((s, i) => [s.id, frameListening(s.script, i, i * 10 + 1, i * 10 + 10)])),
    sections: f.sections.map((s) => ({ id: s.id, title: s.title.trim(), groups: s.groups, questions: s.questions })) };
}
export type Entry = ReturnType<typeof toEntry>;

export type Checked = { file: string; external_id?: string; material?: string; course?: string; title?: string; entry?: Entry; errors: string[]; warnings: string[] };
const short = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

function checkOne(file: string, raw: unknown): Checked {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const about = { file, external_id: short(o.external_id, 80), material: short(o.material, 20), course: short(o.course, 20), title: short(o.title, 200) };
  const r = libraryFile.safeParse(raw);
  if (!r.success) {
    const errors = r.error.issues.map((i) => {
      const at = i.path.map(String).join(".").slice(0, 80) || "file";
      // the names of unknown fields help the author; anything odd is not repeated
      const names = i.code === "unrecognized_keys" ? i.keys.filter((k) => /^\w{1,30}$/.test(k)).join(", ") : "";
      if (at === "course") return "course: say ielts_academic or ielts_general";
      if (at.startsWith("answers.") && i.code === "invalid_union") return `${at}: not a valid kind of answer`;
      return `${at}: ${names ? `unknown field ${names}` : i.message.slice(0, 160)}`;
    });
    return { ...about, errors: [...new Set(errors)].slice(0, 30), warnings: [] };
  }
  const { errors, warnings } = checkFile(r.data);
  if (errors.length) return { ...about, errors: errors.slice(0, 30), warnings };
  const entry = toEntry(r.data);
  if ("transcripts" in entry) for (const [k, v] of Object.entries(entry.transcripts)) if (v.length > MAX_SCRIPT_CHARS) errors.push(`${k}: too long to record with the exam's announcements`);
  return { ...about, ...(errors.length ? {} : { entry }), errors, warnings };
}

/** Reads one uploaded file: one item, or a list of items. */
export function readLibraryFile(file: string, source: string): Checked[] {
  let raw: unknown;
  try { raw = JSON.parse(source.replace(/^\uFEFF/, "")); } catch { return [{ file, errors: ["This is not a JSON file."], warnings: [] }]; }
  if (Array.isArray(raw)) return raw.length ? raw.slice(0, MAX_FILES + 1).map((x, i) => checkOne(`${file} #${i + 1}`, x)) : [{ file, errors: ["The list is empty."], warnings: [] }];
  return [checkOne(file, raw)];
}
