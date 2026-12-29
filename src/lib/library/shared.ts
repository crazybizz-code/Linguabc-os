/** What the files of articles, podcasts and tests (import.ts) and of sets (sets.ts) have in common. */
import { z } from "zod";
import type { AnswerKey, Question, QuestionGroup } from "../questions.ts";
import { isExpression } from "../ai/script.ts";

export const FORMAT = "jamy-library/1";
export const text = (max: number, min = 1) => z.string().max(max).refine((s) => s.trim().length >= min, `needs at least ${min} characters`);
export const cefr = z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]);
export const id = z.string().regex(/^q[1-9]\d?$/), gid = z.string().regex(/^s[1-4]-g[1-9]$/);
export const unique = (xs: string[]) => new Set(xs.map((x) => x.trim().toLowerCase())).size === xs.length;
export const options = (min: number, max: number) => z.array(text(300)).min(min).max(max).refine(unique, "two options are the same");
export const explanation = z.string().max(500).nullable();
export const speakers = z.array(z.string().regex(/^[A-Z][A-Za-z0-9 .'-]{0,30}$/)).min(1).max(5).refine(unique, "a speaker is named twice");

/** app.norm_answer: how marking reads an answer. Compared with the database in supabase/tests/49c_library_import.sh. */
export const norm = (s: string) => {
  const x = s.normalize("NFC").toLowerCase().replace(/[\u2018\u2019\u201B\u02BB\u02BC\u02B9\u0060\u00B4\u2032\uFF07]/g, "'")
    .replace(/[\u2010-\u2013\u2212]/g, "-").replace(/ё/g, "е").replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[àáâãäåçèéêëìíîïñòóôõöùúûüýÿ]/g, (c) => c.normalize("NFD")[0])
    .replace(/([0-9]),([0-9])/g, "$1$2").replace(/[^a-z0-9\u00DF-\u00F6\u00F8-\u024F\u0400-\u052F/'\-\s.]/g, " ")
    .replace(/\.(?![0-9])/g, " ").replace(/(^|[^0-9])\./g, "$1 ").replace(/\s+/g, " ").trim();
  return /^'.*'$/.test(x) ? x.replace(/^[' ]+|[' ]+$/g, "") : x;   // 'quoted'
};
export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
export const plainHtml = (s: string) => s.replace(/<[^>]*>/g, " ");
/** A script's words as heard: no names, no [notes]. */
export const spoken = (script: string) => script.split("\n").map((l) => l.replace(/^\s*[A-Z][A-Za-z0-9 .'-]{0,30}:\s+/, "").replace(/\[[^\]]*\]/g, " ")).join(" ");

export type Part = { id: string; text: string; script?: string; speakers?: string[]; groups: QuestionGroup[]; questions: Question[] };

export function checkScript(s: Part, part: number | null, err: (m: string) => void) {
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
  if (part == null) { if (breaks) err(`${s.id}: only a part of a whole test has a [break]`); return; }
  if (!/^Narrator: You will hear /.test(lines[0] ?? "")) err(`${s.id}: the first line is "Narrator: You will hear ..."`);
  if (breaks !== (part < 3 ? 1 : 0)) err(`${s.id}: parts 1 to 3 have one [break], part 4 has none`);
}

export function checkQuestion(q: Question, k: AnswerKey[string], s: Part, hay: string | null, err: (m: string) => void) {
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
    if (hay != null && !k.accepted.some((x) => norm(x) && hay.includes(` ${norm(x)} `))) err(`${q.id}: no accepted answer is in the text`);
  }
}

/** What is wrong with a file's shape, as sentences for its author. */
export function issuesOf(error: z.ZodError, course?: string): string[] {
  const errors = error.issues.map((i) => {
    const at = i.path.map(String).join(".").slice(0, 80) || "file";
    // the names of unknown fields help the author; anything odd is not repeated
    const names = i.code === "unrecognized_keys" ? i.keys.filter((k) => /^\w{1,30}$/.test(k)).join(", ") : "";
    if (at === "course" && course) return course;
    if (at.startsWith("answers.") && i.code === "invalid_union") return `${at}: not a valid kind of answer`;
    return `${at}: ${names ? `unknown field ${names}` : i.message.slice(0, 160)}`;
  });
  return [...new Set(errors)].slice(0, 30);
}
