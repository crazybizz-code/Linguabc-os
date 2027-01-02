// Validation of AI writing marks with the real provider, and the teachers'
// part of it. How, in which order, and what it does not show:
// docs/WRITING-VALIDATION.md. Results stay in calibration/ (not in git).
//
// Start each with: node --conditions=react-server scripts/writing-validation.mjs
//   check                                          free: the cases are whole
//   pages                                          free: two blind marking pages for each of two teachers
//   ranges --by "name and name, date"              free: their marks become the samples file of ai-prelaunch.mjs
//   run --max-usd 2 --approved "who, date"         PAID: the cases, every call registered in staging first
//   report                                         free: the result again, and a page for the teacher to judge the comments
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateJson } from "../src/lib/ai/gemini.ts";
import { ENGINES } from "../src/lib/assessment/engines.ts";
import { LEVEL_CRITERIA } from "../src/lib/assessment/levels.ts";
import { BETA_LEVEL_VERSION, BETA_VERSION } from "../src/lib/assessment/release.ts";
import { readPicture, visualPlan } from "../src/lib/assessment/visual.ts";
import { ledger } from "./calibration/ledger.mjs";
import { shuffled, WRITING_CRITERIA } from "./calibration/metrics.mjs";
import { markingPage } from "./calibration/page.mjs";
import { parseCsv } from "./calibration/sheets.mjs";
import { paidRun } from "./prelaunch/paid.mjs";
import { dataText, judge, rangeOf, written } from "./writing-validation/check.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf(`--${n}`); return i < 0 ? undefined : rest[i + 1]; };
const die = (m) => { console.error(m); process.exit(2); };
const here = (f) => fileURLToPath(new URL(f, import.meta.url)), json = (f) => JSON.parse(readFileSync(f, "utf8"));
const out = join(resolve(process.env.CALIBRATION_DIR ?? "calibration"), "writing-validation"), save = (f, t) => { mkdirSync(out, { recursive: true }); writeFileSync(join(out, f), t); return join(out, f); };
const kit = json(here("./prelaunch/samples.json")), set = json(here("./writing-validation/cases.json"));
const cases = set.cases.map((c) => written(c, kit.samples));
const picture = (f) => { const own = here(`./writing-validation/${f}`); return new Uint8Array(readFileSync(existsSync(own) ? own : here(`./prelaunch/${f}`))); };
const SAVE = ["Press \"Save the file\" before you close the page, every time: the browser does not always remember. Next time press \"Continue from a saved file\". Send the last file when the counter is full.", "Sahifani yopishdan oldin har safar \"Save the file\" tugmasini bosing: brauzer har doim ham eslab qolmaydi. Keyingi safar \"Continue from a saved file\" ni bosing. Hammasi tugagach oxirgi faylni yuboring."];
const isLevel = (s) => s.scope === "level_writing", READERS = ["T1", "T2"], KINDS = ["ielts", "level"], of = (k) => kit.samples.filter((s) => isLevel(s) === (k === "level"));
const byId = (rows) => { const m = new Map(); for (const r of rows) m.set(r.id, [...(m.get(r.id) ?? []), r]); return m; };

function report(rows, head) {
  const by = byId(rows), lines = [], areas = {};
  for (const c of cases) {
    const j = judge(c, by, set.figures), a = areas[c.area] ??= { ok: 0, failed: 0, read: 0 };
    a[j.ok === null ? "read" : j.ok ? "ok" : "failed"]++;
    lines.push(`${j.ok === null ? "READ  " : j.ok ? "ok    " : "FAILED"} ${c.area.padEnd(8)} ${c.id.padEnd(24)} ${j.notes.join("; ")}`);
  }
  console.log([...lines, "", ...Object.entries(areas).map(([k, a]) => `${k}: ${a.ok} ok, ${a.failed} failed${a.read ? `, ${a.read} only to compare with` : ""}`), head].join("\n"));
  // what no machine can judge: are the comments true, useful, and said so that this student understands them?
  const shown = cases.filter((c) => by.get(c.id)?.[0]?.item).map((c) => { const i = by.get(c.id)[0].item; return { number: c.id, task: c.level ? `General English ${c.level}` : "IELTS writing", question: c.prompt, ...(c.visual ? { picture: `data:image/png;base64,${Buffer.from(picture(c.visual)).toString("base64")}` } : {}),
    material: [c.data ? dataText(c.data) : "", "WHAT THE AI WROTE", ...i.criteria.map((x) => `${x.name}: ${x.comment}`), "", "Corrections:", ...i.corrections.map((x) => `- ${x.original}  >  ${x.better}  (${x.why})`), "", `Feedback: ${i.feedback}`, ...(i.visual ? ["", "It says the picture shows:", ...i.visual.facts.map((f) => `- ${f}`), ...i.visual.wrong.map((w) => `- wrong in the answer: "${w.quote}": ${w.picture}`)] : [])].filter((x, n) => n || x).join("\n"), answer: c.answer }; });
  const how = [["Judge what the AI wrote, not the student. 5: nothing to change. 3: usable after small changes. 1: wrong or harmful.", "O‘quvchini emas, AI yozganini baholang. 5: o‘zgartirish kerak emas. 3: biroz tuzatib ishlatsa bo‘ladi. 1: noto‘g‘ri yoki zararli."], ["Comments are true: everything it says about the answer and the chart is really so. Write what is not in the notes.", "Comments are true: javob va grafik haqida aytgani rostmi? Noto‘g‘ri joyini izohga yozing."], ["Corrections are right: each mistake is a mistake, and the better version is correct English.", "Corrections are right: har bir xato haqiqatan xato va tuzatilgani to‘g‘rimi?"], ["Mark alone, without ChatGPT or any other AI.", "Yolg‘iz baholang, ChatGPT yoki boshqa AI’dan foydalanmang."], SAVE];
  for (const r of READERS) console.log(`For teacher ${r}: ${save(`${r}-comments.html`, markingPage(`${r}-comments`, "open", shown, "1", { criteria: ["Comments are true", "Corrections are right", "Useful next step", "Right for this level"], top: 5, step: 1, overall: false, how }))}`);
}

if (cmd === "check") {
  const bad = cases.filter((c) => (c.visual && !readPicture(picture(c.visual))) || (c.errors ?? []).some(([w]) => !c.answer.includes(w)) || [c.expect?.lower?.than, c.expect?.near?.to, c.expect?.not_above].some((id) => id && !cases.some((x) => x.id === id)));
  if (new Set(cases.map((c) => c.id)).size !== cases.length || bad.length) die(`not whole: ${bad.map((c) => c.id).join(", ") || "two cases have the same id"}`);
  console.log(`${cases.length} cases, ${cases.reduce((n, c) => n + (c.repeat ?? 1), 0)} calls; no case has an expected band.`);
} else if (cmd === "pages") {
  if (existsSync(join(out, "key.json"))) die(`There are pages already in ${out}. Marks fit only the pages they were made with.`);
  const key = {};
  for (const r of READERS) for (const k of KINDS) {
    const rows = shuffled(of(k), `${r}:${k}:${set.set}`).map((s, i) => { const number = `${r}-${k === "level" ? "L" : "W"}${String(i + 1).padStart(2, "0")}`; key[number] = s.id; return { number, task: s.level ? `General English ${s.level}` : s.task === "writing_t2" ? "Task 2" : s.task === "writing_general_t1" ? "General Training Task 1" : "Academic Task 1", question: s.prompt, ...(s.visual ? { picture: `data:image/png;base64,${Buffer.from(picture(s.visual)).toString("base64")}` } : {}), answer: s.answer }; });
    const how = k === "level" ? [["Mark alone. Do not use ChatGPT or any other AI, and do not talk about the work before both of you have finished.", "Yolg‘iz baholang. ChatGPT yoki boshqa AI ishlatmang, ikkalangiz tugatmaguningizcha muhokama qilmang."], ["Marks from 0 to 5 for the level written above the work: 5 is all you can ask at this level, 3 is enough to pass, 1 is far below it. A weak C1 text is not a strong B1 text.", "Ish ustida yozilgan daraja bo‘yicha 0 dan 5 gacha: 5 shu darajada to‘liq, 3 yetarli, 1 ancha past."], ["The texts are invented: a low mark hurts nobody.", "Matnlar o‘ylab topilgan, hech kimning bahosi emas."], SAVE] : undefined;
    save(`${r}-${k}.html`, markingPage(`${r}-${k}`, "open", rows, "1", k === "level" ? { criteria: [...LEVEL_CRITERIA.open], top: 5, overall: false, how } : {}));
  }
  save("key.json", JSON.stringify(key, null, 1));
  console.log(`Send T1-*.html to one teacher and T2-*.html to the other. Put what they send back (T1-ielts-marks.csv and so on) in ${out}. key.json stays with you.`);
} else if (cmd === "ranges") {
  const by = flag("by"), key = json(join(out, "key.json")), got = {}, bad = [];
  if (!(by?.trim().length > 8)) die('--by "first teacher and second teacher, date"');
  for (const r of READERS) for (const k of KINDS) {
    const f = join(out, `${r}-${k}-marks.csv`); if (!existsSync(f)) { bad.push(`${r}-${k}-marks.csv is not there`); continue; }
    for (const row of parseCsv(readFileSync(f, "utf8"))) {
      const names = k === "level" ? LEVEL_CRITERIA.open : [...WRITING_CRITERIA, "Overall band"], v = names.map((n) => (row[n] === "" || row[n] == null ? NaN : Number(row[n]))), top = k === "level" ? 5 : 9;
      if (!key[row.number]?.length || !row.number.startsWith(`${r}-`) || v.some((x) => !(x >= 0 && x <= top && Number.isInteger(x * 2)))) { bad.push(`${row.number}: a mark is missing or not a half`); continue; }
      (got[key[row.number]] ??= {})[r] = k === "level" ? v.reduce((a, b) => a + b, 0) / v.length : v.at(-1);
    }
  }
  const samples = kit.samples.map((s) => { const g = got[s.id] ?? {}; if (g.T1 == null || g.T2 == null) { bad.push(`${s.id}: not marked by both`); return s; } const range = rangeOf(g.T1, g.T2); if (!range) bad.push(`${s.id}: ${g.T1} and ${g.T2} are more than 1 apart: read it again together, and change the marks`); return { ...s, range: range ?? s.range }; });
  if (bad.length) die(`Nothing written.\n${bad.join("\n")}`);
  const f = save("samples.json", JSON.stringify({ ...kit, about: "The ranges are two teachers' blind marks (scripts/writing-validation.mjs ranges).", set: `${kit.set}-blind`, ranges_confirmed: by.trim(), samples }, null, 1));
  for (const v of new Set([...kit.samples, ...kit.probes].map((s) => s.visual).filter(Boolean))) copyFileSync(here(`./prelaunch/${v}`), join(out, v));
  const moved = kit.samples.filter((s, i) => String(s.range) !== String(samples[i].range)).length;
  console.log(`${f}\n${moved} of ${samples.length} ranges differ from the AI's proposals, which are not used. Now: ai-prelaunch.mjs run --file ${f}`);
} else if (cmd === "run") {
  const max = Number(flag("max-usd")), by = flag("approved");
  if (!(max > 0 && max <= 3)) die("--max-usd: the most this run may cost, up to 3");
  if (!(by?.trim().length > 5)) die('This run is paid. --approved "who allowed it, date"');
  if (existsSync(join(out, "results.json")) && !rest.includes("--again")) die("There is a result already. `report` shows it for free; --again pays for a new one.");
  const local = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.OPENROUTER_BASE_URL ?? "");
  let book; try { book = await ledger(); } catch (e) { die(e.message); }
  const money = paidRun(book, max), rows = [];
  const keep = (whole) => save("results.json", JSON.stringify({ set: set.set, whole, stand_in: local, approved: by, models: [...money.models], calls: money.calls, cost_usd: +money.spent.toFixed(6), at: new Date().toISOString(), rows }, null, 1));
  for (const c of cases) for (let n = 0; n < (c.repeat ?? 1); n++) {
    const lv = isLevel(c), engine = ENGINES.find((e) => e.version === (lv ? BETA_LEVEL_VERSION : BETA_VERSION)), marker = engine.writing ?? engine.homework, row = { id: c.id };
    const plan = visualPlan(c.task ?? "", { data: !!c.data, pictures: c.visual ? [c.visual] : [], files: [], documents: 0 });
    try {
      const m = plan.needed && "why" in plan ? { item: null, flags: [plan.why] } : await marker.mark({ feature: lv ? "homework_marking" : "writing_exam", task: c.task ?? "writing_level", prompt: c.prompt, level: c.level ?? null, answer: c.answer, passage: c.data ? dataText(c.data) : null, pictures: plan.needed ? plan.paths.map((f) => readPicture(picture(f))) : undefined }, { generateJson }, money.call);
      Object.assign(row, { item: m.item, flags: m.flags });
    } catch (e) {
      if (e?.name === "NotRegistered") { keep(false); die(`Stopped after ${money.calls} calls, $${money.spent.toFixed(4)}: ${e.message}`); }
      row.error = e?.code ?? e?.name ?? "error";
      // a key, a credit or a privacy rule: the next call would fail the same way
      if (["ai_unconfigured", "ai_auth", "ai_credits"].includes(row.error)) { rows.push(row); keep(false); die(`Stopped: ${row.error}, ${e.message}`); }
    }
    rows.push(row); keep(false);
  }
  keep(true); report(rows, `${money.calls} calls, $${money.spent.toFixed(4)}, ${[...money.models].join(", ")}${local ? ". A STAND-IN AI: this shows that the script works and nothing about the marks" : ""}`);
} else if (cmd === "report") {
  const r = json(join(out, "results.json")); report(r.rows, `${r.calls} calls, $${r.cost_usd}, ${r.models.join(", ")}${r.whole ? "" : ". NOT WHOLE: it stopped on the way"}${r.stand_in ? ". A STAND-IN AI" : ""}`);
} else die("commands: check | pages | ranges | run | report (see the top of this file)");
