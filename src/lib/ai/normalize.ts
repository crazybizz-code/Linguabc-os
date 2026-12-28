/**
 * Reading a model's homework draft: whatever came back, in a shape the editor
 * and the database accept. Pure, so it is tested without a model
 * (tests/ts/homework-correct.test.mjs).
 */
import type { QuestionType } from "../questions.ts";
import { emptyQuestion, LEVELS, type Draft, type DraftGroup, type DraftQuestion, type Level, type Skill } from "./draft.ts";

export const TYPES: QuestionType[] = ["mc", "multi", "tfng", "ynng", "gap", "sentence", "matching", "headings", "open", "speak"];

type RawQuestion = {
  type?: string; prompt?: string; group?: string; options?: string[]; answer?: number;
  answers?: number[]; choice?: string; accepted?: string[]; max_words?: number; explanation?: string; key?: string;
};
export type Raw = { title?: string; level?: string; passage?: string; groups?: { id?: string; instructions?: string; options?: string[] }[]; questions?: RawQuestion[] };

const clean = (xs: unknown[] | undefined, max: number) => {
  const list = (xs ?? []).map((o) => String(o ?? "").trim()).filter(Boolean);
  return list.filter((o, i) => list.findIndex((x) => x.toLowerCase() === o.toLowerCase()) === i).slice(0, max);
};
/** Where the model's option `i` is after clean() left out empty and repeated ones. */
const moved = (raw: unknown[] | undefined, cleaned: string[], i: number | null | undefined) => {
  const o = i == null || !Number.isInteger(i) ? "" : String(raw?.[i] ?? "").trim().toLowerCase();
  const n = o ? cleaned.findIndex((x) => x.toLowerCase() === o) : -1;
  return n < 0 ? null : n;
};
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const strip = (s: string) => s.trim().replace(/^["'“”‘’]+|["'“”‘’.]+$/g, "").trim();

/** Option position from a key like "B", "2", "iii" or the option's own text. */
function keyIndex(key: string, options: string[], roman = false): number | null {
  const k = strip(key);
  if (!k) return null;
  const lower = k.toLowerCase();
  const byText = options.findIndex((o) => o.trim().toLowerCase() === lower);
  if (byText >= 0) return byText;
  const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv"];
  if (roman && ROMAN.includes(lower)) return ROMAN.indexOf(lower);
  if (/^[A-Za-z]$/.test(k) && !roman) return k.toUpperCase().charCodeAt(0) - 65;
  if (/^\d+$/.test(k)) return Number(k);
  const prefix = /^([A-Za-z]|[ivx]{1,4}|\d{1,2})[.)]\s/.exec(k);
  return prefix ? keyIndex(prefix[1], options, roman) : null;
}
/** The same from the key's words or letter; a letter counts the options as the model listed them. */
const keyed = (key: string, raw: string[] | undefined, cleaned: string[], roman = false) => moved(raw, cleaned, keyIndex(key, (raw ?? []).map((o) => String(o ?? "")), roman));

/** Bring whatever the model returned into a shape the editor and database accept. */
export function normalize(raw: Raw, skill: Skill, level: Level): Draft {
  const groups: DraftGroup[] = (raw.groups ?? [])
    .map((g, i) => ({ id: String(g.id ?? `g${i + 1}`).slice(0, 40), instructions: String(g.instructions ?? "").trim().slice(0, 500), options: clean(g.options, 14) }))
    .filter((g) => g.instructions || g.options.length > 0)
    .slice(0, 8);

  const questions: DraftQuestion[] = [];
  for (const q of raw.questions ?? []) {
    const prompt = (q.prompt ?? "").trim();
    if (prompt.length < 1) continue;
    const id = `q${questions.length + 1}`;
    const explanation = (q.explanation ?? "").trim().slice(0, 500);
    let type = (TYPES as string[]).includes(q.type ?? "") ? (q.type as QuestionType) : "open";
    const group = groups.find((g) => g.id === q.group)?.id;
    const options = clean(q.options, 10);
    const pool = groups.find((g) => g.id === group)?.options ?? [];
    const rawPool = (raw.groups ?? []).find((g, i) => String(g.id ?? `g${i + 1}`).slice(0, 40) === group)?.options;

    // Anything the model got structurally wrong becomes an open question
    // rather than a broken one the mentor has to untangle.
    if ((type === "matching" || type === "headings") && pool.length < 2) type = "open";
    if ((type === "mc" || type === "multi") && options.length < 2) type = "open";

    const base = { ...emptyQuestion(id, type), prompt: prompt.slice(0, 2000), explanation, group, options };
    const key = String(q.key ?? "");
    if (type === "mc") {
      base.answer = moved(q.options, options, q.answer) ?? keyed(key, q.options, options);
    } else if (type === "multi") {
      const picked = (q.answers?.length ? q.answers.map((i) => moved(q.options, options, i)) : key.split(/[,;&]|\band\b/).map((k) => keyed(k, q.options, options)))
        .filter((i): i is number => i != null);
      base.answers = [...new Set(picked)].sort((a, b) => a - b);
      if (base.answers.length < 2 || base.answers.length >= options.length) base.answers = [];
    } else if (type === "tfng" || type === "ynng") {
      const allowed = type === "tfng" ? ["true", "false", "not_given"] : ["yes", "no", "not_given"];
      const fromKey = strip(key).toLowerCase().replace(/[\s-]+/g, "_");
      base.choice = allowed.includes(q.choice ?? "") ? q.choice! : allowed.includes(fromKey) ? fromKey : "";
    } else if (type === "matching" || type === "headings") {
      base.answer = moved(rawPool, pool, q.answer) ?? keyed(key, rawPool, pool, type === "headings");
    } else if (type === "gap") {
      const fromKey = key.split(/\s*[|/;]\s*/).map(strip);
      base.accepted = clean([...(q.accepted ?? []), ...fromKey].map((a) => strip(String(a ?? ""))), 6);
      // A correct answer longer than the stated limit means the limit is wrong, not the answer.
      const longest = Math.max(0, ...base.accepted.map(words));
      base.max_words = Math.min(5, Math.max(1, q.max_words ?? 2, longest));
      base.accepted = base.accepted.filter((a) => words(a) <= base.max_words);
      if (base.accepted.length === 0) base.accepted = [""];
    }
    else if (type === "sentence") {
      // the sentences keep their punctuation: students see them as the right answer
      base.accepted = clean([...(q.accepted ?? []), ...(q.accepted?.length ? [] : key.split("|"))], 10).map((a) => a.slice(0, 500));
      if (base.accepted.length === 0) base.accepted = [""];
    }
    questions.push(base);
    if (questions.length >= 40) break;
  }

  const used = new Set(questions.map((q) => q.group).filter(Boolean));
  return {
    title: (raw.title ?? "").trim().slice(0, 200) || "Untitled assignment",
    skill,
    level: (LEVELS as readonly string[]).includes(raw.level ?? "") ? (raw.level as Level) : level,
    passage: (raw.passage ?? "").trim().slice(0, 30000),
    groups: groups.filter((g) => used.has(g.id)),
    questions,
  };
}
