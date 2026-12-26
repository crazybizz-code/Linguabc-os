// Signed-in QA of what 0090 and its app promise, LOCAL stack only: a reload,
// a lost answer or a second tab never pays twice; the overall limit holds
// under many kinds of request at once; the library's AI is off; calibration
// cannot go round the limit. Run after tests/e2e/assessment-qa.mjs (it signs in
// as those people), with fake-ai.mjs started with FAKE_AI_DELAY_MS=1500.
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/ai-protection-qa.mjs
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const DB_URL = process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
for (const u of [BASE, API, DB_URL.replace(/^postgresql:\/\/[^@]*@/, "http://")]) if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(`${u}/`)) throw new Error("local stack only");
const sql = (q) => execFileSync("psql", [DB_URL, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const PASS = "Qa-pass-12345", CENTRE = "QA Assess Centre";
const MAIL = (who) => `qa.${who}@linguabc.test`;
const calls = async () => (await (await fetch("http://127.0.0.1:54399/calls")).json()).calls;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const T = (en) => new RegExp([en, uz[en], ru[en]].filter(Boolean).map(esc).join("|"), "i");
let bad = 0;
const step = async (name, fn) => { try { const note = await fn(); console.log(`PASS  ${name}${note ? ` — ${note}` : ""}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).slice(0, 400)}`); } };
const same = (a, b, what) => { if (a !== b) throw new Error(`${what}: ${a}, expected ${b}`); };

const CENTER = sql(`select id from centers where name = '${CENTRE}'`);
sql(`insert into center_ai_limits (center_id) values ('${CENTER}') on conflict (center_id) do nothing;
     update center_ai_limits set features = '{assessment,generate,extract,audio}', no_budget_cap = true, monthly_budget_usd = null, valid_until = null where center_id = '${CENTER}';
     ${process.env.QA_WITHOUT_0090 ? "" : "update app.ai_total set cap_usd = 30, period = 'total', library_on = false;"}
     update ai_requests set created_at = created_at - interval '3 hours'`);   // (not the hourly limit's test)
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`);
await page.fill('input[name="identifier"]', MAIL("mentor")); await page.fill('input[name="password"]', PASS);
await page.locator('button[type="submit"]').first().click();
await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 });

const sheet = (word) => ({ name: "sheet.txt", mimeType: "text/plain", buffer: Buffer.from(`MC: Which one is ${word}? | ${word} | other\nOPEN: Write about ${word}.`) });
const run = String(Date.now());
const send = async (p, word) => {
  if (!/homework\/new\/upload/.test(p.url())) await p.goto(`${BASE}/homework/new/upload`);
  await p.setInputFiles('input[name="file"]', sheet(word));
  await p.getByRole("button", { name: T("Extract questions") }).click();
};
const drafted = (p) => p.getByText(T("Check the draft")).first().waitFor({ timeout: 20000 });
const EARLIER = T("You asked for exactly this in the last 24 hours, so here it is again. It was not paid for twice.");

if (process.env.QA_WITHOUT_0090) {
  await step("this app on a database without 0090: a draft is refused, and nothing is sent", async () => {
    const n = await calls(); await send(page, `none${run}`);
    await page.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor({ timeout: 15000 }); await new Promise((r) => setTimeout(r, 2500));
    same(await calls(), n, "calls"); return (await page.getByRole("alert").filter({ hasText: /\S/ }).first().innerText()).slice(0, 90);
  });
  await browser.close(); process.exit(bad ? 1 : 0);
}
await step("a draft is paid once; after a reload the same request gives it again, free", async () => {
  const n = await calls();
  await send(page, `alpha${run}`); await drafted(page); same(await calls(), n + 1, "calls");
  await page.reload(); await send(page, `alpha${run}`); await drafted(page);
  await page.getByText(EARLIER).waitFor({ timeout: 5000 }); same(await calls(), n + 1, "calls after the reload");
});
await step("\"Make a new one\" is the only way to pay for another", async () => {
  const n = await calls();
  await page.getByRole("button", { name: T("Make a new one") }).click();
  await page.getByText(EARLIER).waitFor({ state: "detached", timeout: 20000 }); same(await calls(), n + 1, "calls");
});
await step("the page is closed while the draft is made: it is waiting afterwards, free", async () => {
  const n = await calls(), other = await ctx.newPage();
  await send(other, `beta${run}`); await new Promise((r) => setTimeout(r, 700)); await other.close();
  await new Promise((r) => setTimeout(r, 2500)); same(await calls(), n + 1, "calls");
  await page.goto(`${BASE}/homework/new/upload`); await send(page, `beta${run}`); await drafted(page); same(await calls(), n + 1, "calls after coming back");
});
await step("the answer is lost on the way: trying again gives it, free", async () => {
  const n = await calls(); let lost = 0;
  await page.goto(`${BASE}/homework/new/upload`);
  await page.route("**/homework/new/upload", async (route) => { if (route.request().method() === "POST" && lost++ === 0) { await route.fetch(); await route.abort(); } else await route.continue(); });
  await send(page, `gamma${run}`);
  await page.getByText(T("The answer did not arrive. Try again: it is not made twice.")).waitFor({ timeout: 20000 });
  await send(page, `gamma${run}`); await drafted(page); await page.unroute("**/homework/new/upload");
  same(lost >= 2, true, "sent again"); same(await calls(), n + 1, "calls");
});
await step("two tabs at once: one call, the other tab is told to wait", async () => {
  const n = await calls(), a = await ctx.newPage(), b = await ctx.newPage();
  await Promise.all([a, b].map((p) => p.goto(`${BASE}/homework/new/upload`)));
  await Promise.all([send(a, `delta${run}`), send(b, `delta${run}`)]);
  const seen = (await Promise.all([a, b].map((p) => Promise.any([drafted(p).then(() => "draft"), p.getByText(T("This is already being made. Wait a minute, then try again: you will get the same one.")).waitFor({ timeout: 20000 }).then(() => "wait")])))).sort().join();
  same(seen, "draft,wait", "the two tabs"); same(await calls(), n + 1, "calls"); await a.close(); await b.close();
});

const signIn = async (who) => { const c = createClient(API, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } }); const { error } = await c.auth.signInWithPassword({ email: MAIL(who), password: PASS }); if (error) throw error; return c; };
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const jamy = await signIn("owner"), staff = [await signIn("mentor"), await signIn("am")];
const hex = (i) => `${run}${i}`.padStart(64, "0");

await step("the library's AI is off, whoever asks", async () => {
  const r = await jamy.rpc("claim_admin_ai_request", { p_kind: "test", p_model: "x/y", p_max_input: 1, p_max_output: 1, p_cost_reported: true });
  if (!/library is switched off/.test(r.error?.message ?? "")) throw new Error(JSON.stringify(r));
  const o = await jamy.rpc("claim_ai_once", { p_center: null, p_kind: "audio", p_fingerprint: hex(1), p_attempt: crypto.randomUUID(), p_model: "x/y", p_max_input: 1, p_max_output: 0, p_cost_reported: true });
  if (!/library is switched off/.test(o.error?.message ?? "")) throw new Error(JSON.stringify(o));
});
await step("40 requests of three kinds at once for the last $0.52: ten fit, the limit holds", async () => {
  sql("update app.ai_total set cap_usd = 1000");
  const spent = Number(sql("select app.ai_total_spent()"));
  const cap = Math.ceil((spent + 0.5) * 100) / 100; sql(`update app.ai_total set cap_usd = ${cap}`);
  const room = Math.floor((cap - spent) / 0.05 + 1e-9);
  const ask = (i) => i % 4 === 0 ? service.rpc("claim_calibration_ai", { p_model: "x/y", p_max_input: 4000, p_max_output: 3000, p_max_audio: 0 })
    : i % 4 === 1 ? staff[i % 8 === 1 ? 0 : 1].rpc("claim_ai_request", { p_center: CENTER, p_kind: "extract", p_model: "x/y", p_max_input: 4000, p_max_output: 3000, p_cost_reported: true })
    : staff[i % 2].rpc("claim_ai_once", { p_center: CENTER, p_kind: "extract", p_fingerprint: hex(1000 + i), p_attempt: crypto.randomUUID(), p_model: "x/y", p_max_input: 4000, p_max_output: 3000, p_cost_reported: true });
  const r = await Promise.all(Array.from({ length: 40 }, (_, i) => ask(i)));
  const ok = r.filter((x) => !x.error).length, no = r.filter((x) => /overall AI limit/.test(x.error?.message ?? "")).length;
  if (ok !== room || ok + no !== 40) throw new Error(`${ok} fit (room for ${room}), ${no} refused; ${[...new Set(r.map((x) => x.error?.message))].join(" | ")}`);
  if (sql("select app.ai_total_spent() <= cap_usd from app.ai_total") !== "t") throw new Error("the limit was passed");
  return `${ok} fit, ${no} refused`;
});
await step("at the limit: the page says why and nothing is sent; calibration cannot go round it", async () => {
  const n = await calls();
  await page.goto(`${BASE}/homework/new/upload`); await send(page, `omega${run}`);
  await page.getByText(T("Jamy's overall AI limit is reached, so AI is paused. Tell Jamy.")).waitFor({ timeout: 15000 });
  const c = spawnSync(process.execPath, ["--no-warnings", "--conditions=react-server", "scripts/assessment-calibration.mjs", "probes", "--max-usd", "5", "--out", `/tmp/probes-${run}.json`], { encoding: "utf8" });
  if (!/stopped after 0 of 9: Jamy's overall AI limit/.test(c.stderr)) throw new Error(c.stderr.slice(-300));
  same(await calls(), n, "calls");
});
sql("update app.ai_total set cap_usd = 30");
await step("Jamy AI page shows the limit and the library switch", async () => {
  const p = await (await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 })).newPage();
  await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', MAIL("owner")); await p.fill('input[name="password"]', PASS);
  await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 });
  await p.goto(`${BASE}/platform/ai`); await p.getByText(T("Overall AI limit")).first().waitFor({ timeout: 15000 });
  await p.getByText(T("AI for the Jamy library is off: no drafts and no recordings.")).waitFor({ timeout: 5000 });
  if (process.env.QA_OUT) await p.screenshot({ path: `${process.env.QA_OUT}/platform-ai.png` });
});
await browser.close();
console.log(bad ? `${bad} FAILED` : "ALL PASSED"); process.exit(bad ? 1 : 0);
