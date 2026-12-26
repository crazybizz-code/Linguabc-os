// What Jamy's AI costs, from the app's own price list (src/lib/ai/routes.ts)
// and the assumptions below. Free, sends nothing. ESTIMATES: token counts are
// assumptions until the first paid calls; change them here and run it again.
//   node --no-warnings scripts/ai-budget.mjs
import { ROUTES } from "../src/lib/ai/routes.ts";
import { WRITING_MODELS as W } from "../src/lib/assessment/candidates.ts";

const M = { ...W, voxtral: "mistralai/voxtral-small-24b-2507", mimo: "xiaomi/mimo-v2.6-pro", muse: "meta/muse-spark-open" };
const FISH = 15 / 1e6;                    // a byte of text (src/lib/ai/fish.ts)
const VOXTRAL_SECOND = 0.0001;
const AUDIO_TOKENS = 32;                  // a second; assumed for MiMo and Muse
const SPARE = 1.15;                       // retries, second opinions, answers cut off
const text = (m, inp, out) => { const p = ROUTES[M[m]].maxPrice; return (inp * p.prompt + out * p.completion) / 1e6; };
const hear = (m, s, out, inp = 1100) => (m === "voxtral" ? s * VOXTRAL_SECOND + text(m, inp, out) : text(m, inp + s * AUDIO_TOKENS, out));

// one piece of work: tokens in and out, reasoning included
const essay = (m) => text(m, 2100, 1500);
const short = (m) => text(m, 1700, 900);
const spoken = (ear, judge, s) => hear(ear, s, 400 + s * 6) + text(judge, 1900 + s * 3, 1300);
const followup = (ear, s) => hear(ear, s, 500, 500);
const draft = text("mistral", 1200, 3000);
const extract = text("terra", 5000, 4000);

// who marks: unknown until calibration
const SETS = {
  Lean: { write: "mistral", ear: "mimo", judge: "mistral" },
  Middle: { write: "terra", ear: "voxtral", judge: "terra" },
  High: { write: "sol", ear: "voxtral", judge: "sol" },
  Ceiling: { write: "opus", ear: "muse", judge: "opus" },
};
// one student in 30 days
const USE = { essays: 4, shortAnswers: 8, speakingTests: 2, answersPerTest: 10, secondsPerAnswer: 55, followupsPerTest: 2, spokenHomework: 4, spokenHomeworkSeconds: 60 };
// one group of 10 in 30 days, and the centre
const GROUP = 10, DRAFTS = 12, UPLOADS = 3, TESTS = 6, VOICE_PER_TEST = 0.03;

const f = (x) => `$${x < 0.1 ? x.toFixed(4) : x.toFixed(2)}`;
const row = (...c) => console.log(`| ${c.join(" | ")} |`);
const head = (...c) => { row(...c); row(...c.map(() => "---")); };
const sets = Object.values(SETS);

console.log("Per piece of work");
head("", ...Object.keys(SETS));
const testCost = (s) => USE.answersPerTest * spoken(s.ear, s.judge, USE.secondsPerAnswer) + USE.followupsPerTest * followup(s.ear, 90);
row("Essay", ...sets.map((s) => f(essay(s.write))));
row("Short homework answer", ...sets.map((s) => f(short(s.write))));
row("2-minute spoken answer", ...sets.map((s) => f(spoken(s.ear, s.judge, 120))));
row("Speaking test with 2 AI follow-ups", ...sets.map((s) => f(testCost(s))));
row("Homework draft / worksheet read", f(draft), f(extract), "", "");

console.log("\n30-day pilot");
head("Students", ...Object.keys(SETS));
const student = (s) => (USE.essays * essay(s.write) + USE.shortAnswers * short(s.write) + USE.speakingTests * testCost(s) + USE.spokenHomework * spoken(s.ear, s.judge, USE.spokenHomeworkSeconds)) * SPARE;
const staff = (n) => (Math.ceil(n / GROUP) * (DRAFTS * draft * 1.5 + UPLOADS * extract) + TESTS * VOICE_PER_TEST) * SPARE;
for (const n of [50, 100, 200]) row(n, ...sets.map((s) => f(n * student(s) + staff(n))));
row("One student's marking", ...sets.map((s) => f(student(s))));
row("Drafts, uploads, voice at 50 / 100 / 200", f(staff(50)), f(staff(100)), f(staff(200)), "");

console.log("\nCalibration");
head("", "Writing dev", "Writing holdout", "Speaking dev", "Speaking holdout", "Traps", "Sum", "With 30% spare");
// dev: all five writers; three ears with one judge, then one ear with three more judges. Holdout: the dearest finalist and its repeats.
const LONG = 110;
for (const [name, w, s, rep] of [["Minimum", 80, 50, 10], ["Recommended", 120, 80, 15], ["Full", 240, 160, 30]]) {
  const wd = Math.round(w * 0.375), sd = Math.round(s * 0.375);
  const a = wd * Object.keys(W).reduce((n, m) => n + essay(m), 0);
  const b = (w - wd + 2 * rep) * essay("opus");
  const c = sd * (["voxtral", "mimo", "muse"].reduce((n, e) => n + spoken(e, "terra", LONG), 0) + ["mistral", "sol", "opus"].reduce((n, j) => n + spoken("voxtral", j, LONG), 0));
  const d = (s - sd + 2 * rep) * spoken("voxtral", "opus", LONG);
  const t = 9 * essay("opus") + 6 * spoken("voxtral", "opus", 60);
  const sum = a + b + c + d + t;
  row(`${name}: ${w} + ${s}`, f(a), f(b), f(c), f(d), f(t), f(sum), f(sum * 1.3));
}

console.log("\nLibrary");
head("One item", "Text", "Voice", "Sum");
const section = text("sol", 3000, 8000) * 1.5;   // half of them drafted twice
const items = [
  ["Reading mock (3 passages)", 3 * section, 0],
  ["Listening mock (4 parts, 28 minutes)", 4 * section, 24000 * FISH * 1.4],
  ["Podcast (5 minutes)", text("sol", 2000, 4000) * 1.3, 4500 * FISH * 1.3],
];
for (const [n, t, v] of items) row(n, f(t), f(v), f(t + v));
const [reading, listening, podcast] = items.map(([, t, v]) => t + v);
row("4 + 4 mocks", "", "", f(4 * reading + 4 * listening));
row("4 + 4 mocks and 60 podcasts", "", "", f(4 * reading + 4 * listening + 60 * podcast));
row("4 + 4 mocks and 195 podcasts", "", "", f(4 * reading + 4 * listening + 195 * podcast));
