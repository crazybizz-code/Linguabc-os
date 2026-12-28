// Calibration step by step: one short command for each step of
// docs/CALIBRATION.md and part C of docs/STAGING-RELEASE-PLAN.md.
// Writing (with homework) and speaking are kept apart, so writing can go on
// while recordings are still being marked.
//
//   node scripts/calibrate.mjs writing|speaking <step>
//
//   Free:   start       folders and an empty collecting sheet
//           collect     the filled collecting sheet -> data.json; says what is missing or not allowed
//           sheets      four mentors' folders (--mentors 2: two), and key.json for you
//           marks       puts their files (returned/*.csv) into data.json
//           status      where it stands and what it has cost
//           compare     the candidates on the development answers
//           comments    the finalist's comments for two mentors to rate
//           report      the gate: PASS or NOT READY
//           doctor      is this computer ready for the paid steps? Sends nothing to a model
//   Paid:   screen      every candidate on the same few answers
//           dev         --candidate terra[,mistral]: the rest of the development answers
//           gate        --candidate terra: the held-out answers, once
//           probes      --candidate terra: the traps
//
// A paid step says the most it can cost and waits for "pay" (or --yes). All
// paid steps together, writing and speaking, stay under $8 (go-ahead G3);
// each call is also registered with staging's overall limit. Everything lives
// in calibration/, which git ignores: students' work, never commit or upload it.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GATE, validateRecord } from "./calibration/metrics.mjs";
import { cell, parseCsv } from "./calibration/sheets.mjs";

const LIMIT = 8, UNKNOWN = 0.1172;   // a call whose price nobody knows counts as this
const ROOT = resolve(process.env.CALIBRATION_DIR ?? "calibration"), [kind, step, ...rest] = process.argv.slice(2);
const flag = (n, d) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : d; };
const die = (m) => { console.error(m); process.exit(2); };
if (!["writing", "speaking"].includes(kind) || !step) die("node scripts/calibrate.mjs writing|speaking start|collect|sheets|marks|doctor|screen|dev|compare|gate|probes|comments|report|status");
const SPEAK = kind === "speaking", DIR = join(ROOT, kind), DATA = join(DIR, "data.json"), at = (f) => join(DIR, f), read = (f) => JSON.parse(readFileSync(f, "utf8"));
const SCREEN = SPEAK ? { few: 8, max: 0.5, all: ["voxtral+terra", "mimo+terra", "muse+terra"] } : { few: 12, max: 0.8, all: ["mistral", "terra", "sol", "sonnet", "opus"] };
const TASKS = SPEAK ? { "part 1": "speaking_part1", "part 2": "speaking_part2", "part 3": "speaking_part3" }
  : { "task 1 academic": "writing_task1_academic", "task 1 general": "writing_task1_general", "task 2": "writing_task2", homework: "short_writing" };
const LANGS = { uzbek: "uz", russian: "ru", tajik: "tg", kazakh: "kk", karakalpak: "kaa", other: "other" };

const files = (dir, re) => (existsSync(dir) ? readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => join(dir, f)) : []);
const resultsOf = (dir) => files(dir, /^(results|probes)-.*\.json$/).filter((f) => read(f).rows);
/** What every paid run so far has cost, repeated calls included. */
const spent = () => ["writing", "speaking"].flatMap((k) => resultsOf(join(ROOT, k))).flatMap((f) => read(f).rows).flatMap((r) => [...(r.earlier ?? []), ...(r.usage ?? [])]).reduce((s, u) => s + (u.cost ?? UNKNOWN), 0);
const cal = (...args) => { const r = spawnSync(process.execPath, ["--no-warnings", "--conditions=react-server", fileURLToPath(new URL("./assessment-calibration.mjs", import.meta.url)), ...args], { stdio: "inherit" }); if (r.status !== 0) process.exit(r.status ?? 1); };
const named = (what, c, tail = "") => at(`${what}-${c.replace(/[^\w.+-]/g, "_")}${tail}.json`);
const candidates = (n) => { const c = (flag("candidate") ?? "").split(",").filter(Boolean); if (!c.length || c.length > n) die(`--candidate: ${n === 1 ? "the one finalist" : "one or more, with commas"}`); return c; };
const data = () => (existsSync(DATA) ? read(DATA) : die(`no ${DATA} yet: "collect" first`));
const count = (rs) => ({ all: rs.length, homework: rs.filter((r) => r.task === "short_writing").length });

/** Asks once for the whole step; every run gets at most its own share. */
async function pay(what, runs) {
  const left = LIMIT - spent(), most = Math.min(left, runs.reduce((s, r) => s + r.max, 0));
  if (left < 0.06) die(`$${spent().toFixed(2)} of $${LIMIT} is spent: a new go-ahead is needed`);
  console.log(`${what}\nSpent so far: $${spent().toFixed(2)} of $${LIMIT}. This step: at most $${most.toFixed(2)}.`);
  if (!rest.includes("--yes")) { const io = createInterface({ input: process.stdin, output: process.stdout }), a = await io.question('This sends students\' answers to the AI providers and costs money (go-ahead G3). Type "pay" to go on: '); io.close(); if (a.trim() !== "pay") die("Nothing was sent."); }
  for (const r of runs) {
    const now = LIMIT - spent(); if (now < 0.06) die(`the $${LIMIT} are used up; the results so far are kept`);
    console.log(`\n${r.name}`); cal(...r.args, "--max-usd", Math.min(r.max, now).toFixed(3));
  }
}

const STEPS = {
  start() {
    if (existsSync(at("collect.csv"))) die(`${at("collect.csv")} exists already`);
    mkdirSync(at(SPEAK ? "recordings" : "answers"), { recursive: true }); mkdirSync(at("returned"), { recursive: true });
    const head = ["id", "task", "level", "first_language", "question", ...(SPEAK ? [] : ["material", "answer"]), "consent_signed", "names_removed"];
    const rows = Array.from({ length: SPEAK ? 80 : 120 }, (_, i) => [`${SPEAK ? "s" : "w"}${String(i + 1).padStart(3, "0")}`, ...head.slice(1).map(() => "")]);
    writeFileSync(at("collect.csv"), "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n");
    console.log(`${at("collect.csv")}: one row for each ${SPEAK ? "recording" : "answer"}; leave the ids as they are, empty rows are skipped.
  task            ${Object.keys(TASKS).join(" | ")}
  level           A1 A2 B1 B2 C1 C2        first_language  ${Object.keys(LANGS).join(" | ")}
  ${SPEAK ? `recording       put it into ${at("recordings")} under its id: s001.m4a, s002.ogg ...` : `answer          in the cell, or as ${at("answers")}/w001.txt. Copy it exactly, mistakes included`}
  consent_signed, names_removed   yes, or the row is refused`);
  },
  collect() {
    if (existsSync(at("sheets"))) die("the mentors' sheets are made already: the answers can no longer change");
    const src = resolve(flag("from", at("collect.csv"))); if (!existsSync(src)) die(`no ${src}: "start" makes it`);
    const problems = [], yes = (v) => /^(yes|ha|да)$/i.test(v ?? ""), recordings = files(at("recordings"), /\.(webm|ogg|oga|m4a|mp4|wav|mp3)$/i).map((f) => basename(f));
    const records = parseCsv(readFileSync(src, "utf8")).flatMap((r) => {
      const typed = existsSync(at(`answers/${r.id}.txt`)) ? readFileSync(at(`answers/${r.id}.txt`), "utf8").replace(/^\uFEFF/, "").trim() : r.answer, audio = recordings.filter((f) => f.replace(/\.\w+$/, "") === r.id);
      if (!r.question && !typed && !audio.length && !r.task) return [];
      const bad = (m) => problems.push(`${r.id}: ${m}`), task = TASKS[(r.task ?? "").toLowerCase()], lang = LANGS[(r.first_language ?? "").toLowerCase()];
      if (!task) bad(`task must be ${Object.keys(TASKS).join(", ")}`);
      if (!/^[ABC][12]$/.test((r.level ?? "").toUpperCase())) bad("level must be A1 to C2"); if (!lang) bad(`first_language must be ${Object.keys(LANGS).join(", ")}`);
      if (audio.length > 1) bad("two recordings have this id");
      const x = { id: r.id, type: SPEAK ? "speak" : "open", ...(task ? { task } : {}), level: (r.level ?? "").toUpperCase(), ...(lang ? { first_language: lang } : {}), prompt: r.question, ...(r.material ? { passage: r.material } : {}),
        ...(SPEAK ? { ...(audio[0] ? { audio_file: `recordings/${audio[0]}` } : {}) } : { answer: typed }), consent: yes(r.consent_signed), anonymised: yes(r.names_removed) };
      validateRecord({ split: "dev", ...x }, false).forEach((p) => bad(p === "answer" ? "no answer" : p === "prompt" ? "no question" : p === "audio_file" ? "no recording with this name" : p));
      return [x];
    });
    const seen = new Map(); for (const r of records) { if (records.filter((x) => x.id === r.id).length > 1) problems.push(`${r.id}: the id is there twice`); const k = (r.answer ?? "").replace(/\s+/g, " ").trim().toLowerCase(); if (k) { if (seen.has(k)) problems.push(`${r.id}: the same answer as ${seen.get(k)}`); else seen.set(k, r.id); } }
    if (problems.length) die(`nothing was saved:\n${[...new Set(problems)].join("\n")}`);
    if (!records.length) die("no filled rows");
    writeFileSync(DATA, JSON.stringify({ version: 1, records }, null, 2));
    const c = count(records), need = SPEAK ? GATE.min_spoken_all : GATE.min_written_all;
    console.log(`${c.all} ${SPEAK ? "recordings" : `answers, ${c.homework} of them homework`} saved.`); const by = (k) => Object.entries(Object.groupBy(records, (r) => r[k])).map(([n, l]) => `${n} ${l.length}`).join(", "); console.log(`  ${by("task")}\n  ${by("level")}\n  ${by("first_language")}`);
    if (c.all < need) console.log(`TOO FEW: the gate needs at least ${need}. Go on collecting before you make the sheets.`);
    if (!SPEAK && c.homework < 24) console.log(`HOMEWORK: ${c.homework} of the 24 (better 30) it needs. Without them AI marks writing tests only.`);
  },
  sheets() {
    const c = count(data().records), need = SPEAK ? GATE.min_spoken_all : GATE.min_written_all;
    if (c.all < need && !rest.includes("--rehearsal")) die(`${c.all} of ${need}: sheets are made once, so collect first`);
    const n = Number(flag("mentors", 4)); if (![2, 4].includes(n)) die("--mentors 2 or 4");
    cal("prepare", DATA, "--seed", flag("seed", `jamy-${kind}`), "--people", String(n / 2));
    console.log(`Send each mentor one folder as a zip: ${readdirSync(at("sheets")).filter((f) => f !== "key.json").join(", ")}. They open the .html in Chrome on a computer and send back <folder>-${kind}-marks.csv; put those into ${at("returned")}`);
  },
  marks() {
    const back = files(at("returned"), /\.csv$/i), of = (r) => back.filter((f) => basename(f).toUpperCase().startsWith(r));
    if (!of("A").length || !of("B").length) die(`put the mentors' files into ${at("returned")} (A1-…, A2-…, B1-…, B2-…)`);
    const stop = back.flatMap((f) => parseCsv(readFileSync(f, "utf8"))).filter((r) => /\bstop\b/i.test(r.notes ?? "")).map((r) => r.number);
    if (stop.length && !rest.includes("--checked")) die(`mentors wrote STOP at ${stop.join(", ")}: look at the notes (a name, a student they know). Then again with --checked`);
    cal("marks", DATA, `A=${of("A").join(",")}`, `B=${of("B").join(",")}`);
  },
  async doctor() {
    const bad = [], url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SECRET_KEY, say = (ok, what, fix) => { console.log(`${ok ? "ok     " : "MISSING"} ${what}${ok ? "" : `: ${fix}`}`); if (!ok) bad.push(what); };
    say(+process.versions.node.split(".")[0] >= 22, "Node 22 or newer", process.versions.node);
    if (SPEAK) say(spawnSync("ffmpeg", ["-version"]).status === 0, "ffmpeg", "install it");
    const own = `AI_${SPEAK ? "SPEAKING" : "WRITING"}_EXAM_OPENROUTER_API_KEY`; say(!!(process.env[own] || process.env.OPENROUTER_API_KEY), "a key for the examiner", own); say(process.env.AI_STUDENT_PRIVACY === "confirmed", "AI_STUDENT_PRIVACY=confirmed", "only after steps 1 and 2 of \"Student privacy\" in docs/RELEASE-0090.md");
    say(!!url && !!key && !/qycffcuuavtlojkxrkiz/.test(url), "staging's address and secret key", "never production's");
    if (url && key && !/qycffcuuavtlojkxrkiz/.test(url)) { const r = await fetch(`${url}/rest/v1/`, { headers: { apikey: key } }).then((x) => x.text()).catch(() => ""); say(r.includes("/rpc/claim_calibration_ai"), "staging counts calibration calls (0090)", "migrations 0083 to 0092 are not on staging yet"); }
    say(existsSync(DATA) && data().records.every((r) => r.marks?.length === 2), "both mentors' marks", "collect, sheets, marks"); console.log(`$${spent().toFixed(2)} of $${LIMIT} spent`); if (bad.length) process.exit(1);
  },
  screen: () => pay(`Screening: ${SCREEN.few} answers, ${SCREEN.all.join(", ")}`, SCREEN.all.filter((c) => !existsSync(named("results", c, "-dev"))).map((c) => ({ name: c, max: SCREEN.max, args: ["run", DATA, "--split", "dev", "--first", String(SCREEN.few), "--candidate", c, "--out", named("results", c, "-dev")] }))),
  dev: () => pay("All development answers", candidates(5).map((c) => { const out = named("results", c, "-dev"); return { name: c, max: 1.5, args: ["run", DATA, "--split", "dev", "--candidate", c, "--out", out, ...(existsSync(out) ? ["--add", out] : [])] }; })),
  compare() { const f = files(DIR, /^results-.*-dev\.json$/); if (f.length < 2) die("two or more candidates first (screen)"); cal("compare", DATA, ...f); },
  gate() { const [c] = candidates(1), out = named("results", c, "-holdout"); return pay(`THE GATE for ${c}: the held-out answers. They can be used once, for one candidate`, [{ name: c, max: 2.5, args: ["run", DATA, "--split", "holdout", "--repeat", "15", "--candidate", c, "--out", out, ...(existsSync(out) ? ["--add", out] : [])] }]); },
  probes() {
    const [c] = candidates(1), own = at("probes/probes.json"); if (SPEAK && !existsSync(own)) die(`speaking needs its own traps in ${own}, recorded by an adult colleague (docs/CALIBRATION.md, "Speaking probes")`);
    return pay(`The traps for ${c}`, [{ name: c, max: 0.6, args: ["probes", "--candidate", c, "--out", named("probes", c), ...(SPEAK ? ["--file", own] : [])] }]);
  },
  comments() {
    const [c] = candidates(1), [one, two] = [1, 2].map((n) => at(`comments-${n}.csv`)); if (existsSync(one) || existsSync(two)) die(`${one} exists already: it may have ratings in it`);
    cal("sheet", DATA, named("results", c, "-holdout"), "--out", one); writeFileSync(one, `\uFEFF${readFileSync(one, "utf8")}`); copyFileSync(one, two);
    console.log(`Give ${one} and comments-2.csv to two mentors, who rate every row from 1 to 5; save them back under the same names`);
  },
  report() {
    const [c] = candidates(1), rated = [1, 2].map((n) => at(`comments-${n}.csv`)).filter(existsSync).flatMap((f) => parseCsv(readFileSync(f, "utf8"))).filter((r) => r.correct_1_5 || r.useful_1_5), both = at("comments-rated.csv");
    if (rated.length) writeFileSync(both, ["correct_1_5,useful_1_5", ...rated.map((r) => [r.correct_1_5, r.useful_1_5].map(cell).join(","))].join("\n") + "\n");
    cal("report", DATA, named("results", c, "-holdout"), "--out", named("report", c), ...(rated.length ? ["--sheet", both] : []), ...(existsSync(named("probes", c)) ? ["--probes", named("probes", c)] : []));
  },
  status() {
    const d = existsSync(DATA) ? data().records : [], c = count(d), done = files(at("returned"), /\.csv$/i);
    console.log(`${kind}: ${c.all} collected${SPEAK ? "" : ` (${c.homework} homework)`}, sheets ${existsSync(at("sheets")) ? "made" : "not made"}, ${done.length} files back, ${d.filter((r) => r.marks?.length === 2).length} with both marks`);
    for (const f of resultsOf(DIR)) { const r = read(f); console.log(`  ${basename(f)}: ${r.rows.filter((x) => !x.error).length} of ${r.rows.length} answered`); } console.log(`$${spent().toFixed(2)} of $${LIMIT} spent on writing and speaking`);
  },
};
if (!STEPS[step]) die(`no step "${step}"`);
await STEPS[step]();
