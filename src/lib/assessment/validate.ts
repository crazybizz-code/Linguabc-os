/**
 * Checks what the model returned for one written or spoken answer, before
 * it is sent to the database (which checks it again, migration 0078).
 *
 * The model's own numbers are not trusted: criteria must be exactly the
 * task's rubric criteria, bands are snapped to halves, the overall band is
 * recomputed from the criteria, and corrections that do not quote the
 * student are dropped. Anything doubtful becomes a flag, and a flagged
 * result always waits for a mentor, whatever the model's confidence.
 *
 * Missing is never filled in. A criterion the model could not judge (null),
 * a recording nobody heard, or a band 0 that is not a non-attempt gives NO
 * item: the answer goes to the mentor unmarked ("unassessable").
 */
import { z } from "zod";
import { MODEL_FLAGS } from "./prompt.ts";
import { bandFromCriteria, snapBand } from "./policy.ts";
import { rubricFor, type TaskKind } from "./rubrics.ts";
import { minimumWords, stripInvisible, wordCount } from "./text.ts";
import type { SeenVisual } from "./visual.ts";

export type Flag =
  | "too_short" | "off_topic" | "not_english" | "suspected_injection" | "unverified_quotes"
  | "inconsistent" | "outlier" | "unassessable" | "no_audio" | "audio_too_long" | "visual_missing" | "visual_unreadable";

export type CleanItem = {
  band: number;
  criteria: { name: string; band: number; comment: string }[];
  corrections: { original: string; better: string; why: string }[];
  feedback: string;
  words: number;
  transcript?: string;
  /** What the model read from the task's picture; for the mentor. */
  visual?: SeenVisual;
};

// a number, or a number written as text; null stays null (Number(null) would be 0)
const num = z.union([z.number(), z.string().trim().regex(/^-?\d+(\.\d+)?$/).transform(Number)]);
const raw = z.object({
  band: num.nullish(),
  criteria: z.array(z.object({ name: z.string(), band: num.nullable(), comment: z.string().nullish().transform((c) => c ?? "") })).min(1).max(8),
  corrections: z.array(z.object({ original: z.string(), better: z.string().optional().default(""), why: z.string().optional().default("") })).optional().default([]),
  feedback: z.string().optional().default(""),
  transcript: z.string().optional(),
  flags: z.array(z.string()).optional().default([]),
});

const ALIASES: Record<string, string> = {
  tr: "Task Response", "task response": "Task Response", ta: "Task Achievement", "task achievement": "Task Achievement",
  cc: "Coherence and Cohesion", "coherence and cohesion": "Coherence and Cohesion", "coherence & cohesion": "Coherence and Cohesion",
  lr: "Lexical Resource", "lexical resource": "Lexical Resource",
  gra: "Grammatical Range and Accuracy", "grammatical range and accuracy": "Grammatical Range and Accuracy",
  "grammatical range & accuracy": "Grammatical Range and Accuracy",
  fc: "Fluency and Coherence", "fluency and coherence": "Fluency and Coherence", "fluency & coherence": "Fluency and Coherence",
  p: "Pronunciation", pronunciation: "Pronunciation",
};

export { minimumWords, wordCount } from "./text.ts";

const norm = (s: string) => stripInvisible(s).toLowerCase().replace(/[’`]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/** The same for work marked by the level (level-marker.ts). */
export type CleanLevelItem = Omit<CleanItem, "band" | "criteria"> & { scale: "level"; percent: number; criteria: { name: string; mark: number; comment: string }[] };

export type CheckResult = { item: CleanItem | null; flags: Flag[] } | { error: string };
export type CheckContext = {
  prompt: string;
  /** The student's text (written) or null (spoken: quotes are checked against the model's own transcript). */
  answer: string | null;
  /** The task it was marked as. Without one: homework writing, or a spoken answer. */
  task?: TaskKind;
  /** The rubric set of the release being run (engines.ts); the current one when absent. */
  set?: string;
  /** Spoken answers: whether a recording really was sent to the model. Without it nothing is scored. */
  audio?: boolean;
  /** Writing: whether the task material (passage or data) was sent. */
  material?: boolean;
};

/** One answer, checked against its task's rubric. */
export function checkItem(type: "open" | "speak", value: unknown, ctx: CheckContext): CheckResult {
  const parsed = raw.safeParse(value);
  if (!parsed.success) return { error: "shape" };
  const r = parsed.data;
  const flags = new Set<Flag>();
  const task = ctx.task ?? (type === "speak" ? "speaking_p1" : "writing_practice");
  const rubric = rubricFor(task, ctx.set);
  if ((rubric.skill === "speaking") !== (type === "speak")) return { error: "task" };

  const byName = new Map<string, { band: number | null; comment: string }>();
  for (const c of r.criteria) {
    const name = ALIASES[norm(c.name)] ?? c.name.trim();
    if (byName.has(name)) return { error: "duplicate_criterion" };
    byName.set(name, { band: c.band, comment: c.comment.slice(0, 400) });
  }
  const got: { name: string; band: number | null; comment: string }[] = [];
  for (const { name } of rubric.criteria) {
    // homework that is no particular IELTS task may be marked under either name
    const alt = task === "writing_practice" && name === "Task Response" && !byName.has(name) ? "Task Achievement" : name;
    const c = byName.get(alt);
    if (!c) return { error: "missing_criterion" };
    got.push({ name: alt, ...c });
  }
  if (byName.size !== rubric.criteria.length) return { error: "criteria_count" };

  for (const f of r.flags) if ((MODEL_FLAGS as readonly string[]).includes(f)) flags.add(f as Flag);
  const unmarked = (...why: Flag[]): CheckResult => { why.forEach((f) => flags.add(f)); return { item: null, flags: [...flags] }; };

  // nobody heard the student: no pronunciation, so no speaking result, whatever the model says
  if (type === "speak" && !ctx.audio) return unmarked("no_audio");
  if (type === "speak" && wordCount(r.transcript ?? "") === 0) return unmarked("unassessable");
  if (got.some((c) => c.band == null)) return unmarked("unassessable");

  const criteria: CleanItem["criteria"] = got.map((c) => ({ name: c.name, band: snapBand(c.band!), comment: c.comment }));
  if (got.some((c, i) => c.band !== criteria[i].band)) flags.add("inconsistent");
  const bands = criteria.map((c) => c.band);
  // band 0 is a non-attempt, all or nothing: only writing with no English in it
  const zeros = bands.filter((b) => b === 0).length;
  if (zeros > 0 && zeros < bands.length) return unmarked("unassessable", "inconsistent");
  if (zeros > 0 && (type === "speak" || !flags.has("not_english"))) return unmarked("unassessable");

  const band = bandFromCriteria(bands)!;
  if (r.band != null && Math.abs(r.band - band) > 0.5) flags.add("inconsistent");
  if (Math.max(...bands) - Math.min(...bands) >= 3) flags.add("inconsistent");
  // the figures in a report cannot be checked without the chart: a mentor must
  if (task === "writing_academic_t1" && !ctx.material) flags.add("unassessable");

  const source = type === "speak" ? (r.transcript ?? "") : (ctx.answer ?? "");
  const words = wordCount(source);
  const haystack = norm(source);
  const corrections: CleanItem["corrections"] = [];
  for (const c of r.corrections) {
    const original = c.original.trim();
    if (!original) continue;
    if (!haystack.includes(norm(original))) { flags.add("unverified_quotes"); continue; }
    if (corrections.length < 6) corrections.push({ original: original.slice(0, 300), better: c.better.slice(0, 300), why: c.why.slice(0, 200) });
  }

  if (type === "open") {
    const min = minimumWords(ctx.prompt);
    if (words < (min ?? rubric.minWords ?? 50)) flags.add("too_short");
    if (band >= 7.5 && words < 120) flags.add("outlier");
  } else {
    if (words < 15) flags.add("too_short");
    if (band >= 7.5 && words < 60) flags.add("outlier");
  }
  if (!r.feedback.trim()) flags.add("unassessable");

  const item: CleanItem = { band, criteria, corrections, feedback: r.feedback.trim().slice(0, 1500), words };
  if (type === "speak") item.transcript = (r.transcript ?? "").slice(0, 6000);
  return { item, flags: [...flags] };
}
