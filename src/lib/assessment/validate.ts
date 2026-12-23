/**
 * Checks what the model returned for one written or spoken answer, before
 * it is sent to the database (which checks it again, migration 0078).
 *
 * The model's own numbers are not trusted: criteria are matched to their
 * exact names, bands are snapped to halves, the overall band is recomputed
 * from the criteria, and corrections that do not quote the student are
 * dropped. Anything doubtful becomes a flag, and a flagged result always
 * waits for a mentor, whatever the model's confidence.
 */
import { z } from "zod";
import { MODEL_FLAGS, SPEAKING_CRITERIA, WRITING_CRITERIA } from "./prompt.ts";
import { bandFromCriteria } from "./score.ts";

export type Flag =
  | "too_short" | "off_topic" | "not_english" | "suspected_injection" | "unverified_quotes"
  | "inconsistent" | "outlier" | "unassessable" | "no_audio" | "audio_too_long";

export type CleanItem = {
  band: number;
  criteria: { name: string; band: number; comment: string }[];
  corrections: { original: string; better: string; why: string }[];
  feedback: string;
  words: number;
  transcript?: string;
};

const num = z.coerce.number().finite();
const raw = z.object({
  band: num,
  criteria: z.array(z.object({ name: z.string(), band: num, comment: z.string().optional().default("") })).min(1).max(8),
  corrections: z.array(z.object({ original: z.string(), better: z.string().optional().default(""), why: z.string().optional().default("") })).optional().default([]),
  feedback: z.string().optional().default(""),
  words: num.optional(),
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

export const wordCount = (text: string) => (text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/**
 * The minimum the question asks for: "at least 250 words", or the lower end
 * of a range ("40-60 words", "40–60 words", "40 to 60 words"). Null when none
 * is stated, or when the range is reversed ("60-40 words").
 */
export function minimumWords(prompt: string): number | null {
  const m = prompt.match(/\b(?:at\s+least|minimum(?:\s+of)?|no\s+(?:fewer|less)\s+than)\s+(\d{2,4})\s+words\b/i);
  if (m) return Number(m[1]);
  const range = prompt.match(/\b(\d{2,4})(?:\s*[-‐‑–—]\s*|\s+to\s+)(\d{2,4})\s+words\b/i);
  if (!range) return null;
  const [low, high] = [Number(range[1]), Number(range[2])];
  return low <= high ? low : null;
}

const norm = (s: string) => s.toLowerCase().replace(/[’`]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const snap = (b: number) => Math.min(Math.max(Math.round(b * 2) / 2, 0), 9);

export type CheckResult = { item: CleanItem; flags: Flag[] } | { error: string };

/**
 * One answer. `answer` is the student's text (written) or null (spoken:
 * corrections are then checked against the model's own transcript).
 */
export function checkItem(type: "open" | "speak", value: unknown, ctx: { prompt: string; answer: string | null }): CheckResult {
  const parsed = raw.safeParse(value);
  if (!parsed.success) return { error: "shape" };
  const r = parsed.data;
  const flags = new Set<Flag>();

  const want: readonly string[] = type === "speak" ? SPEAKING_CRITERIA : WRITING_CRITERIA;
  const byName = new Map<string, { name: string; band: number; comment: string }>();
  for (const c of r.criteria) {
    const name = ALIASES[norm(c.name)] ?? c.name.trim();
    if (byName.has(name)) return { error: "duplicate_criterion" };
    byName.set(name, { name, band: snap(c.band), comment: c.comment.slice(0, 400) });
    if (c.band !== snap(c.band)) flags.add("inconsistent");
  }
  const criteria: CleanItem["criteria"] = [];
  for (const w of want) {
    const c = byName.get(w) ?? (w === "Task Response" ? byName.get("Task Achievement") : undefined);
    if (!c) return { error: "missing_criterion" };
    criteria.push(c);
  }
  if (byName.size !== 4) return { error: "criteria_count" };

  const bands = criteria.map((c) => c.band);
  const band = bandFromCriteria(bands)!;
  if (Math.abs(r.band - band) > 0.5) flags.add("inconsistent");
  if (Math.max(...bands) - Math.min(...bands) >= 3) flags.add("inconsistent");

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
    if (words < (min ?? 50)) flags.add("too_short");
    if (band >= 7.5 && words < 120) flags.add("outlier");
  } else {
    if (words < 15) flags.add("too_short");
    if (band >= 7.5 && words < 60) flags.add("outlier");
  }
  for (const f of r.flags) if ((MODEL_FLAGS as readonly string[]).includes(f)) flags.add(f as Flag);
  if (!r.feedback.trim()) flags.add("unassessable");

  const item: CleanItem = { band, criteria, corrections, feedback: r.feedback.trim().slice(0, 1500), words };
  if (type === "speak") item.transcript = (r.transcript ?? "").slice(0, 6000);
  return { item, flags: [...flags] };
}
