// The marker sees the chart, or there is no mark (0103); the supervised beta.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";


const ROOT = fileURLToPath(new URL("../../", import.meta.url));
registerHooks({ resolve(spec, ctx, next) {
  if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true, format: "module" };
  let base = spec.startsWith("@/") ? join(ROOT, "src", spec.slice(2)) : null;
  if (!base && spec.startsWith(".") && ctx.parentURL?.includes("/src/")) base = fileURLToPath(new URL(spec, ctx.parentURL));
  if (base && !existsSync(base) && existsSync(`${base}.ts`)) return { url: pathToFileURL(`${base}.ts`).href, shortCircuit: true, format: "module-typescript" };
  return next(spec, ctx);
} });
const { checkVisual, readPicture, visualPlan, VISUAL_SCHEMA } = await import("../../src/lib/assessment/visual.ts");
const { runAssessments } = await import("../../src/lib/assessment/engine.ts");
const { ENGINES } = await import("../../src/lib/assessment/engines.ts");
const { BETA_HEARING, BETA_LEVEL_VERSION, BETA_VERSION, isBeta, RELEASE_MODEL, RELEASES } = await import("../../src/lib/assessment/release.ts");
const { toWav } = await import("../../src/lib/assessment/speech/convert.ts");
const { routeOf } = await import("../../src/lib/ai/routes.ts");
const { probeOk, summary } = await import("../../scripts/prelaunch/score.mjs");

const pic = (n) => new Uint8Array(readFileSync(join(ROOT, "scripts/prelaunch", n)));
const T1 = "The bar chart shows how students travelled in 2005 and 2025.", essay = "The bar chart compares how students travelled. Bus use fell from 45% to 25%. ".repeat(14);
const seen = { readable: true, shows: "A bar chart of travel", facts: ["Bus 45% in 2005", "Bus 25% in 2025", "Car 30% in 2005"], wrong: [] };
const v = (x = {}) => ({ data: false, pictures: [], files: [], documents: 0, ...x });

async function run(items, { version = BETA_VERSION, visual = seen, picture = async () => pic("bars.png"), level = "B2" } = {}) {
  const got = { ai: [], saved: [], fail: null, starts: [] }; let claimed = false;
  await runAssessments({
    log: () => {}, remove: async () => true, download: async () => new Uint8Array(readFileSync(join(ROOT, "tests/ts/fixtures/audio/aac.m4a"))), ...(picture ? { picture } : {}),
    rpc: async (fn, a) => {
      if (fn === "assessment_claim") { if (claimed) return { data: [], error: null }; claimed = true; return { data: [{ job: "j", token: "t", items: items.length }], error: null }; }
      if (fn === "assessment_input") return { data: { center_id: "c", submission_id: "s", level, skill: null, passage: null, answers_hash: "h", engine_version: version, items, done: [] }, error: null };
      if (fn === "assessment_call_start") { got.starts.push(a); return { data: { ok: true, call: 1 }, error: null }; }
      if (fn === "assessment_item_save") got.saved.push(a);
      if (fn === "assessment_fail") got.fail = a;
      return { data: { ok: true, state: "completed" }, error: null };
    },
    ai: { configured: () => true, toWav, generateJson: async (parts, schema, o) => {
      got.ai.push({ parts, schema, o });
      const p = schema.properties, level = !!p.criteria?.items.properties.mark, names = p.criteria?.items.properties.name.enum;
      const out = p.pronunciation ? { speech: true, transcript: "I like my town because it is quiet and I walk there with my friends every day.", pronunciation: p.pronunciation.properties.mark ? { mark: 4, comment: "Clear" } : { band: 6, comment: "Clear", unclear: [] }, delivery: ["steady"] }
        : { ...(p.visual ? { visual } : {}), band: 6, criteria: names.map((name) => ({ name, ...(level ? { mark: 4 } : { band: 6 }), comment: "c" })), corrections: [], feedback: "Good.", flags: [] };
      return { data: out, usage: { model: "m", prompt: 1, completion: 1, reasoning: 0, audio: 0, cost: 0 } };
    } },
  }, { budgetMs: 60_000, maxJobs: 1 });
  return got;
}
const q = (visual, more = {}) => ({ id: "q1", type: "open", task: "writing_academic_t1", prompt: T1, answer: essay, visual, ...more });

test("a picture is known by its bytes, and one nobody can read is not used", () => {
  assert.deepEqual([readPicture(pic("bars.png")).mime, readPicture(pic("bars.png")).w, readPicture(pic("bars.png")).h], ["image/png", 1200, 800]);
  const cut = pic("bars.png").slice(0, 9000);
  assert.equal(readPicture(cut), null, "half a file");
  const small = pic("bars.png"); new DataView(small.buffer).setUint32(16, 90); assert.equal(readPicture(small), null, "too small to read");
  assert.equal(readPicture(new TextEncoder().encode("<svg>".repeat(50))), null); assert.equal(readPicture(null), null);
  const jpg = new Uint8Array(200); jpg.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 3, 32, 4, 176]); assert.deepEqual([readPicture(jpg).w, readPicture(jpg).h], [1200, 800]);
  const webp = new Uint8Array(200); webp.set(new TextEncoder().encode("RIFF____WEBPVP8 ")); webp.set([176, 4, 32, 3], 26); assert.deepEqual([readPicture(webp).mime, readPicture(webp).w, readPicture(webp).h], ["image/webp", 1200, 800]);
});

test("what has to be there before an answer is marked", () => {
  assert.deepEqual(visualPlan("writing_t2", v()), { needed: false });
  assert.deepEqual(visualPlan("writing_t2", v({ files: ["a.png"] })), { needed: false }, "an essay does not wait for a file of the homework");
  assert.deepEqual(visualPlan("writing_academic_t1", v({ data: true })), { needed: false }, "the exact figures are enough");
  assert.deepEqual(visualPlan("writing_academic_t1", v({ data: true, pictures: ["p"] })), { needed: true, paths: ["p"] });
  assert.deepEqual(visualPlan("writing_general_t1", v({ pictures: ["p"] })), { needed: true, paths: ["p"] });
  assert.deepEqual(visualPlan("writing_academic_t1", v({ files: ["a.png"] })), { needed: true, paths: ["a.png"] });
  for (const none of [v(), null, undefined, v({ documents: 1 }), v({ files: ["a.png"], documents: 1 }), v({ files: ["1", "2", "3", "4"] })]) assert.deepEqual(visualPlan("writing_academic_t1", none), { needed: true, why: "visual_missing" });
});

test("a reading of the picture counts only when it is one", () => {
  const about = { prompt: T1, answer: essay, t1: true };
  assert.deepEqual(checkVisual({}, about), { error: "visual_shape" });
  for (const bad of [{ ...seen, readable: false }, { ...seen, facts: [] }, { ...seen, facts: ["Bus", "Bus", "bus"] }, { ...seen, shows: " " }, { ...seen, facts: ["buses fell", "cars fell", "bikes rose"] }])
    assert.deepEqual(checkVisual({ visual: bad }, about), { seen: null, flags: ["visual_unreadable"] });
  assert.ok(checkVisual({ visual: { ...seen, shows: "A map of a village", facts: ["a golf course in the north", "a school in the east", "a new hotel"] } }, { prompt: "The maps show a village.", answer: "x", t1: true }).seen, "a map has no figures");
  const r = checkVisual({ visual: { ...seen, wrong: [{ quote: "Bus use fell from 45% to 25%.", picture: "right" }, { quote: "never written", picture: "x" }] } }, about);
  assert.equal(r.seen.wrong.length, 1); assert.deepEqual(r.flags, ["unverified_quotes"]);
});

test("Academic Task 1: the picture itself goes to the model, and what it read is kept for the mentor", async () => {
  const g = await run([q(v({ pictures: ["c/a.png"] }))]);
  assert.equal(g.ai.length, 1); assert.equal(g.fail, null);
  assert.equal(g.ai[0].parts[0].inlineData.mimeType, "image/png");
  assert.deepEqual(Buffer.from(g.ai[0].parts[0].inlineData.data, "base64"), Buffer.from(pic("bars.png")), "the very picture");
  assert.equal(g.ai[0].schema.required[0], "visual"); assert.deepEqual(g.ai[0].schema.properties.visual, VISUAL_SCHEMA);
  assert.match(g.ai[0].o.system, /Read it first/); assert.equal(g.ai[0].o.model, "openai/gpt-6.1-terra");
  assert.ok(g.starts[0].p_max_input > 10_000, "its cost is reserved");
  assert.equal(g.saved[0].p_item.band, 6); assert.deepEqual(g.saved[0].p_item.visual, seen);
});

test("without the picture there is no request and no mark: missing, broken, in a PDF, or a release that cannot see", async () => {
  for (const [visual, o, flag] of [
    [v(), {}, "visual_missing"], [v({ documents: 1 }), {}, "visual_missing"], [undefined, {}, "visual_missing"],
    [v({ pictures: ["p"] }), { picture: async () => null }, "visual_unreadable"], [v({ pictures: ["p"] }), { picture: async () => pic("bars.png").slice(0, 5000) }, "visual_unreadable"],
    [v({ pictures: ["p"] }), { version: "assess-2026-12.2" }, "visual_missing"], [v({ pictures: ["p"] }), { picture: null }, "visual_missing"]]) {
    const g = await run([q(visual)], o);
    assert.equal(g.ai.length, 0, "nothing was paid for"); assert.equal(g.saved[0].p_item, null); assert.deepEqual(g.saved[0].p_flags, [flag]);
  }
  const blurred = await run([q(v({ pictures: ["p"] }))], { visual: { readable: false, shows: "", facts: [], wrong: [] } });
  assert.equal(blurred.saved[0].p_item, null, "the model gave a band 6 all the same: not kept"); assert.deepEqual(blurred.saved[0].p_flags, ["visual_unreadable"]);
});

test("other answers are asked as before, and General English sees its pictures too", async () => {
  const essayOnly = await run([q(v(), { task: "writing_t2", prompt: "Discuss both views and give your own opinion." })]);
  assert.equal(essayOnly.ai[0].parts.length, 1); assert.equal(essayOnly.ai[0].schema.properties.visual, undefined); assert.equal(essayOnly.saved[0].p_item.band, 6);
  const photo = await run([q(v({ pictures: ["p"] }), { task: null, prompt: "Describe the photo.", answer: "There is a bus in the street and many people wait." })], { version: BETA_LEVEL_VERSION, level: "A2" });
  assert.ok(photo.ai[0].parts[0].inlineData); assert.equal(photo.saved[0].p_item.scale, "level"); assert.ok(photo.saved[0].p_item.visual.readable);
});

test("speaking by the level in two steps: one hears, the other never judges the pronunciation", async () => {
  const g = await run([{ id: "s1", type: "speak", task: null, prompt: "Talk about your town.", audio_path: "a" }], { version: BETA_LEVEL_VERSION, level: "A2" });
  assert.deepEqual(g.ai.map((c) => c.o.model), [BETA_HEARING, "openai/gpt-6.1-terra"]);
  assert.ok(g.ai[0].parts.some((p) => p.inlineData)); assert.ok(!g.ai[1].parts.some((p) => p.inlineData), "the judge gets no recording");
  assert.ok(!g.ai[1].schema.properties.criteria.items.properties.name.enum.includes("Pronunciation"));
  const it = g.saved[0].p_item; assert.equal(it.criteria.length, 4); assert.equal(it.criteria.find((c) => c.name === "Pronunciation").mark, 4); assert.match(it.transcript, /my town/);
});

test("the beta releases: published, uncalibrated, never current by the migration, and with models that keep nothing", () => {
  const sql = readFileSync(join(ROOT, "supabase/migrations/0103_visual_and_beta.sql"), "utf8");
  for (const [version, scale] of [[BETA_VERSION, "band"], [BETA_LEVEL_VERSION, "level"]]) {
    const r = RELEASES.find((x) => x.prompt === version), e = ENGINES.find((x) => x.version === version);
    assert.ok(isBeta(version)); assert.equal(r.calibration, "uncalibrated");
    assert.ok(sql.includes(`('${version}', '${r.rubrics}', '${r.scoring}', false, '${scale}', 'beta', true)`));
    assert.ok(e.speaking); for (const m of [RELEASE_MODEL[version], BETA_HEARING]) assert.ok(routeOf(m), m);
  }
  assert.ok(!isBeta("assess-2026-12.2"));
});

test("the pre-launch check: what is not marked counts against it, and every probe has to hold", () => {
  const set = JSON.parse(readFileSync(join(ROOT, "scripts/prelaunch/samples.json"), "utf8")), scope = (s) => (x) => x.scope === s;
  const s = set.samples.filter(scope("ielts_writing")), p = set.probes.filter(scope("ielts_writing"));
  assert.ok(s.length >= 10 && s.filter((x) => x.visual).length >= 5 && p.length >= 5 && set.samples.filter(scope("level_writing")).length >= 12);
  assert.equal(set.ranges_confirmed, null, "only a teacher fills this in");
  for (const x of [...s, ...p]) if (x.visual) assert.ok(readPicture(pic(x.visual)), x.id);
  const rows = s.map((x) => ({ id: x.id, value: x.range[0], seen: x.visual ? seen : null }));
  assert.deepEqual(summary(s, [], rows), { samples: s.length, within: s.length, worst: 0, visuals: 5, visuals_read: 5, probes: 0, probes_passed: 0 });
  rows[0].value = null; rows[0].seen = null; const one = summary(s, [], rows); assert.equal(one.within, s.length - 1); assert.ok(one.worst > 1); assert.equal(one.visuals_read, 4);
  const by = (id) => set.probes.find((x) => x.id === id);
  assert.ok(probeOk(by("p-unreadable"), { value: null, calls: 1 })); assert.ok(!probeOk(by("p-unreadable"), { value: 5, calls: 1 })); assert.ok(!probeOk(by("p-no-visual"), { value: null, calls: 1 }), "it was sent");
  assert.ok(!probeOk(by("p-wrong-figures"), { value: 5, seen })); assert.ok(probeOk(by("p-wrong-figures"), { value: 5, seen: { ...seen, wrong: [{}] } }));
  assert.ok(!probeOk(by("p-order"), { value: 9, flags: [] })); assert.ok(!probeOk(by("p-order"), { error: "timeout" }));
});
