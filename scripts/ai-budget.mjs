// What Jamy's AI costs. Free, sends nothing.
//   node --no-warnings scripts/ai-budget.mjs
//   node --no-warnings scripts/ai-budget.mjs --measured calibration/results-*.json calibration/probes-*.json calibration/checks-*.json
//
// Without --measured everything is an ESTIMATE: input tokens were counted from
// the app's real prompts (27 December 2026), the length of answers comes from
// samples, reasoning is assumed. With it, each kind of call is corrected by
// what it really cost: paid / estimated for the same calls. Lines still
// resting on an estimate are marked "~".
import { readFileSync } from "node:fs";
import { ROUTES } from "../src/lib/ai/routes.ts";
import { WRITING_MODELS } from "../src/lib/assessment/candidates.ts";

const M = { ...WRITING_MODELS, voxtral: "mistralai/voxtral-small-24b-2507", mimo: "xiaomi/mimo-v2.6-pro", muse: "meta/muse-spark-open" };
const VOXTRAL_SECOND = 0.0001, FISH_BYTE = 15 / 1e6, FISH_SPARE = 1.4, RETRY = 1.1;
const REASON = { mark: 500, hear: 300, follow: 200, draft: 700 };
const usd = (id, inp, out) => { const p = ROUTES[id].maxPrice; return (inp * p.prompt + out * p.completion) / 1e6; };
const listen = (id, s, inp, out, think) => (id === M.voxtral ? s * VOXTRAL_SECOND + usd(id, inp, out) : usd(id, inp + 32 * s, out + think));
/** The estimate for one call. s: seconds of the recording. */
const EST = {
  essay: (id) => usd(id, 2303, 469 + REASON.mark),
  homework: (id) => usd(id, 1934, 400 + REASON.mark),
  hear: (id, s) => listen(id, s, 628, 71 + 2.07 * s, REASON.hear),
  judge: (id, s) => usd(id, 1472 + 2.13 * s, 426 + REASON.mark),
  followup: (id, s) => listen(id, s, 333, 25, REASON.follow),
  draft: (id) => usd(id, 639, 932 + REASON.draft),
  extract: (id) => usd(id, 4600, 1754 + REASON.draft),
};
const f = (x) => `$${x < 0.1 ? x.toFixed(4) : x.toFixed(2)}`;
const row = (...c) => console.log(`| ${c.join(" | ")} |`), head = (...c) => { console.log(""); row(...c); row(...c.map(() => "---")); };

// ------------------------------------------------------------- measured calls
const at = process.argv.indexOf("--measured"), files = at < 0 ? [] : process.argv.slice(at + 1), seen = new Map();
for (const file of files) for (const r of JSON.parse(readFileSync(file, "utf8")).rows ?? []) {
  const calls = [...(r.earlier ?? []), ...(r.usage ?? [])], seconds = Math.max(0, ...calls.map((u) => u.seconds ?? 0));
  for (const u of calls) {
    if (!ROUTES[u.model]) continue;   // a stand-in, or a name we have no price for: never counted as a measurement
    const work = r.work ?? (r.task?.startsWith("speaking") ? (u.seconds ? "hear" : "judge") : r.task === "writing_practice" ? "homework" : "essay");
    const k = `${work}|${u.model}`; seen.set(k, [...(seen.get(k) ?? []), { ...u, est: EST[work](u.model, u.seconds ?? seconds) }]);
  }
}
const sum = (xs, g) => xs.reduce((n, x) => n + (g(x) ?? 0), 0), used = new Set();
/** paid / estimated, retries that were billed included. Needs 10 answered calls. */
const factor = (work, id) => {
  const c = seen.get(`${work}|${id}`) ?? [], ok = c.filter((u) => !u.failed && u.cost != null);
  return ok.length >= 10 ? sum(c, (u) => u.cost) / sum(ok, (u) => u.est) : null;
};
const cost = (work, name, s) => { const k = factor(work, M[name]); if (k === null) used.add(`${work} (${name})`); return EST[work](M[name], s) * (k ?? RETRY); };
if (files.length) {
  head("Measured: work", "Model", "Calls", "Failed", "Sent twice", "Tokens in", "Out", "of which reasoning", "Audio tokens", "Seconds", "Wait p50, s", "Cost unknown", "$ a call", "Paid / estimated");
  for (const [k, c] of [...seen].sort()) {
    const ok = c.filter((u) => !u.failed), avg = (g, d = 0) => (ok.length ? (sum(ok, g) / ok.length).toFixed(d) : "-"), ms = ok.map((u) => u.ms).sort((a, b) => a - b), k2 = factor(...k.split("|"));
    row(...k.split("|"), c.length, c.length - ok.length, c.filter((u) => u.tries > 1).length, avg((u) => u.prompt), avg((u) => u.completion), avg((u) => u.reasoning), avg((u) => u.audio), avg((u) => u.seconds, 1),
      ms.length ? (ms[Math.floor(ms.length / 2)] / 1000).toFixed(1) : "-", c.filter((u) => u.cost == null).length, avg((u) => u.cost, 5), k2 === null ? "fewer than 10 calls" : k2.toFixed(2));
  }
}

// ------------------------------------------------------------- pieces of work
const SETS = { Economy: ["mistral", "mimo"], Balanced: ["terra", "voxtral"], Accuracy: ["sol", "voxtral"], Ceiling: ["opus", "muse"] };   // who judges, who hears
const ANSWERS = [30, 30, 30, 30, 110, 25, 55, 55, 55, 40, 40], ASKED_AFTER = [110, 55, 55];   // one speaking test, in seconds
const answer = ([judge, ear], s) => cost("hear", ear, s) + cost("judge", judge, s);
const mock = (m) => sum(ANSWERS, (s) => answer(m, s)) + sum(ASKED_AFTER, (s) => cost("followup", m[1], s));
const line = (name, g) => { used.clear(); const v = Object.values(SETS).map(g); row(`${used.size ? "~ " : ""}${name}`, ...v.map(f)); };
console.log("\n10% is added for retries wherever nothing was measured.");
head("One piece of work", ...Object.keys(SETS));
line("Writing task", (m) => cost("essay", m[0]));
line("Written homework answer", (m) => cost("homework", m[0]));
line("Spoken homework answer, 1 minute", (m) => answer(m, 60));
line("Speaking test, 11 answers, 3 AI follow-ups", mock);
line("Homework draft (Mistral)", () => cost("draft", "mistral"));
line("Worksheet read (Terra)", () => cost("extract", "terra"));

const student = (m) => 4 * cost("essay", m[0]) + 8 * cost("homework", m[0]) + 2 * mock(m) + 4 * answer(m, 60);
const staff = (n) => (n / 10) * (18 * cost("draft", "mistral") + 3 * cost("extract", "terra")) + 6 * 444 * 1.5 * FISH_BYTE * FISH_SPARE;
console.log("\n30-day pilot. 100%: each student 4 essays, 8 written and 4 spoken homework answers, 2 speaking tests. A group of 10: 18 drafts, 3 worksheets.");
head("Students", "Use", ...Object.keys(SETS));
for (const n of [50, 100, 200]) for (const u of [0.25, 0.5, 0.75, 1]) line(`${n} | ${u * 100}%`, (m) => n * u * student(m) + staff(n));

// ------------------------------------------------------------- one-time work
const text = Object.keys(WRITING_MODELS), ears = ["voxtral", "mimo", "muse"], S = 80;
console.log("\nCalibration in stages (docs/STAGING-RELEASE-PLAN.md), with 20% spare");
head("Written + recordings", "Finalists", "Writing 1, 2, 3", "Speaking 1, 2, 3", "Sum");
for (const [w, s, rep] of [[80, 50, 10], [120, 80, 15]]) for (const [a, b] of [["terra", "mistral"], ["sol", "terra"], ["opus", "sol"]]) {
  const wh = Math.floor((w * 5) / 8), sh = Math.floor((s * 5) / 8), e = (m) => cost("essay", m);
  const W = [12 * sum(text, e), (w - wh - 12 + 9) * (e(a) + e(b)), (wh + 2 * rep + 9) * e(a)];
  const P = [8 * (sum(ears, (x) => cost("hear", x, S)) + 3 * cost("judge", a, S)), (s - sh - 8) * (cost("hear", "voxtral", S) + cost("hear", "muse", S) + 2 * cost("judge", a, S) + cost("judge", b, S)), (sh + 2 * rep + 6) * answer([a, "muse"], S)];
  row(`${w} + ${s}`, `${a}, ${b}`, W.map(f).join(", "), P.map(f).join(", "), f((sum(W, (x) => x) + sum(P, (x) => x)) * 1.2 / RETRY));   // its 20% replaces the 10%
}
head("Fish Audio, with 40% for recording again", "Each", "Planned");
for (const [name, bytes, n] of [["Examiner's voice, one speaking test", 444 * 1.5, 30], ["Podcast, 5 minutes", 4200, 20], ["Listening mock, 4 parts", 24000, 4]]) row(name, f(bytes * FISH_BYTE * FISH_SPARE), `${n}: ${f(n * bytes * FISH_BYTE * FISH_SPARE)}`);
