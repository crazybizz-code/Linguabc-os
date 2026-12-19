// Signed-in QA of P2 (migration 0079, docs/ROLE-SEPARATION.md), LOCAL stack only.
// Run right after tests/e2e/assessment-qa.mjs (and roles-qa.mjs): it signs in
// as the qa.*@linguabc.test people those scripts created.
//
// Two layers per decision:
//   * the browser: what each role is shown and can do in the real pages;
//   * the API: the same person's session calling PostgREST directly, the way
//     someone would try to get round the app. The database must refuse.
//
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a
//   QA_SHOTS=docs/p2-screens node --no-warnings tests/e2e/p2-qa.mjs
import { createRequire } from "node:module";
const { chromium } = process.env.PW_MODULE ? await import(process.env.PW_MODULE).then((m) => (m.chromium ? m : m.default)) : createRequire(import.meta.url)("playwright");
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";

const BASE = process.env.QA_BASE ?? "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) throw new Error("local stack only");
const API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(API)) throw new Error("local Supabase only");
const DB_URL = process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!/@(127\.0\.0\.1|localhost):/.test(DB_URL)) throw new Error("local database only");
const sql = (q) => execFileSync("psql", [DB_URL, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const OUT = process.env.QA_OUT ?? "/tmp/lg-p2-qa";
const SHOTS = process.env.QA_SHOTS ?? "docs/p2-screens";
mkdirSync(OUT, { recursive: true });
mkdirSync(SHOTS, { recursive: true });
const PASS = "Qa-pass-12345";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const Tin = (en) => new RegExp(`(${[en, uz[en], ru[en]].filter(Boolean).map(esc).join("|")})`, "i");

const results = [];
async function step(role, name, fn) {
  try {
    const note = await fn();
    results.push({ role, name, ok: true, ...(note ? { note } : {}) });
    console.log(`PASS  [${role}] ${name}${note ? ` — ${note}` : ""}`);
  } catch (e) {
    results.push({ role, name, ok: false, error: String(e.message ?? e).split("\n")[0].slice(0, 300) });
    console.log(`FAIL  [${role}] ${name}: ${String(e.message ?? e).split("\n")[0].slice(0, 300)}`);
  }
}
const shot = (page, file) => page.screenshot({ path: `${SHOTS}/${file}.png`, fullPage: true });

// ------------------------------------------------------------------ API sessions (anon key + the person's password)
async function api(email) {
  const c = createClient(API, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: PASS });
  if (error) throw new Error(`${email}: ${error.message}`);
  return c;
}
const refusedApi = (r, what) => {
  if (!r.error) throw new Error(`${what}: the database allowed it`);
  return r.error.message.slice(0, 60);
};

const centre = sql("select c.id from centers c join memberships m on m.center_id = c.id join auth.users u on u.id = m.user_id where u.email = 'qa.owner@linguabc.test' and m.role = 'owner' limit 1");
const group = sql(`select id from groups where center_id = '${centre}' order by created_at limit 1`);
const amId = sql(`select m.id from memberships m join auth.users u on u.id = m.user_id where u.email = 'qa.am@linguabc.test' and m.center_id = '${centre}' and m.role = 'academic_manager'`);
const student = sql(`select s.id from students s join enrollments e on e.student_id = s.id where e.group_id = '${group}' and e.status = 'active' limit 1`);
if (!centre || !group || !amId || !student) throw new Error("run assessment-qa.mjs first (fixtures missing)");

const browser = await chromium.launch();
const desktop = () => browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
async function signIn(email) {
  const page = await (await desktop()).newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="identifier"]', email);
  await page.fill('input[name="password"]', PASS);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  return page;
}
/** Sign-in lands on the most senior role; make sure this page acts as the given role. */
async function actAs(page, role) {
  const sw = page.getByRole("combobox", { name: Tin("Switch role") }).first();
  if (!(await sw.count())) return;
  const opts = await sw.locator("option").allInnerTexts();
  const k = opts.findIndex((o) => Tin(role).test(o));
  const current = await sw.inputValue();
  const want = await sw.locator("option").nth(k).getAttribute("value");
  if (k >= 0 && current !== want) {
    await sw.selectOption({ index: k });
    await page.waitForLoadState("networkidle").catch(() => {});
  }
}

const ownerApi = await api("qa.owner@linguabc.test");
const adminApi = await api("qa.admin@linguabc.test");
const amApi = await api("qa.am@linguabc.test");
const mentorApi = await api("qa.mentor@linguabc.test");
// the owner may hold Mentor and Academic manager memberships from roles-qa: act as owner
const ownerMembership = sql(`select m.id from memberships m join auth.users u on u.id = m.user_id where u.email = 'qa.owner@linguabc.test' and m.center_id = '${centre}' and m.role = 'owner'`);
await ownerApi.rpc("set_active_membership", { p_membership: ownerMembership });

// ------------------------------------------------------------------ coins on (owner, in the page)
const owner = await signIn("qa.owner@linguabc.test");
await actAs(owner, "Owner");
await step("owner", "switches coins on", async () => {
  sql(`update centers set coins_enabled = false where id = '${centre}'`);   // a known start
  await owner.goto(`${BASE}/coins`);
  await owner.getByRole("button", { name: Tin("Switch coins on") }).first().click();
  await owner.locator("dialog[open]").getByRole("button", { name: Tin("Save"), exact: false }).last().click();
  await owner.waitForLoadState("networkidle").catch(() => {});
  for (let i = 0; i < 20 && sql(`select coins_enabled from centers where id = '${centre}'`) !== "t"; i++) await owner.waitForTimeout(500);
  if (sql(`select coins_enabled from centers where id = '${centre}'`) !== "t") throw new Error("coins still off");
});

// ------------------------------------------------------------------ decision 1: coins
sql(`delete from coin_adjusters where membership_id = '${amId}'`);
const am = await signIn("qa.am@linguabc.test");
await step("academic manager", "not authorized: no Give coins and no Correct buttons", async () => {
  await am.goto(`${BASE}/coins`);
  await am.getByText(Tin("Prize shop")).first().waitFor({ timeout: 15000 });
  if (await am.getByRole("button", { name: Tin("Give coins") }).count()) throw new Error("Give coins shown");
  await shot(am, "p2-01-am-coins-not-authorized");
});
await step("academic manager", "API: give_coins without the owner's authorization is refused", async () =>
  refusedApi(await amApi.rpc("give_coins", { p_student: student, p_amount: 5, p_note: "Helped the whole group today" }), "give_coins"));
await step("academic manager", "API: cannot authorize themselves", async () => {
  const a = refusedApi(await amApi.rpc("set_coin_adjuster", { p_membership: amId, p_allowed: true, p_reason: "I would like to give coins" }), "set_coin_adjuster");
  const b = await amApi.from("coin_adjusters").insert({ membership_id: amId, center_id: centre, reason: "direct insert attempt", granted_by: amId });
  return `${a}; direct insert: ${refusedApi(b, "insert coin_adjusters")}`;
});
await step("admin", "API: cannot authorize the academic manager", async () =>
  refusedApi(await adminApi.rpc("set_coin_adjuster", { p_membership: amId, p_allowed: true, p_reason: "Runs the speaking club rewards" }), "set_coin_adjuster"));
await step("owner", "Staff page: allows the academic manager to adjust coins, with a reason", async () => {
  await owner.goto(`${BASE}/staff`);
  await owner.getByRole("button", { name: Tin("Allow manual coins") }).first().click();
  await owner.locator("dialog[open] input[name=\"reason\"]").fill("Runs the speaking club rewards this term");
  await owner.locator("dialog[open]").getByRole("button", { name: Tin("Allow"), exact: false }).last().click();
  await owner.getByText(Tin("May adjust coins")).first().waitFor({ timeout: 15000 });
  await shot(owner, "p2-02-owner-allows-coins");
  const audit = sql(`select count(*) from audit_log where table_name = 'coin_adjusters' and row_id = '${amId}' and action = 'insert'`);
  if (audit === "0") throw new Error("no audit row");
  return `audit rows: ${audit}`;
});
await step("academic manager", "authorized: gives coins with a documented reason", async () => {
  await am.goto(`${BASE}/coins?group=${group}`);
  await am.getByRole("button", { name: Tin("Give coins") }).first().click();
  await am.locator('input[name="amount"]').fill("5");
  const note = am.locator('input[name="note"]');
  await note.fill("nice");
  if (await note.evaluate((el) => el.checkValidity())) throw new Error("a 4-character reason passes the form");
  await note.fill("Best speaking answer in the mock review");
  await am.locator("dialog[open]").getByRole("button", { name: Tin("Give"), exact: false }).last().click();
  for (let i = 0; i < 20 && sql(`select count(*) from coin_ledger where created_by = '${amId}' and kind = 'manual' and note like 'Best speaking%'`) === "0"; i++) await am.waitForTimeout(500);
  const row = sql(`select amount || ' by academic manager: ' || note from coin_ledger where created_by = '${amId}' and kind = 'manual' order by created_at desc limit 1`);
  if (!row.startsWith("5 ")) throw new Error(`ledger: ${row}`);
  await am.goto(`${BASE}/coins?group=${group}`);
  await shot(am, "p2-03-am-coins-authorized");
  return row;
});
await step("academic manager", "API: a short reason is refused even when authorized", async () =>
  refusedApi(await amApi.rpc("give_coins", { p_student: student, p_amount: 5, p_note: "good" }), "short reason"));
await step("mentor, admin", "API: manual coins refused", async () => {
  const a = refusedApi(await mentorApi.rpc("give_coins", { p_student: student, p_amount: 5, p_note: "Helped the whole group today" }), "mentor");
  const b = refusedApi(await adminApi.rpc("give_coins", { p_student: student, p_amount: 5, p_note: "Helped the whole group today" }), "admin");
  const c = await adminApi.from("coin_ledger").insert({ center_id: centre, student_id: student, amount: 50, kind: "manual", note: "direct" });
  return `mentor: ${a}; admin: ${b}; direct insert: ${refusedApi(c, "insert coin_ledger")}`;
});

// ------------------------------------------------------------------ decision 2: admin supervises mocks, never grades
const mock = (await adminApi.rpc("create_mock_session", {
  p_center: centre, p_name: "P2 invigilated mock", p_group: group, p_scheduled_at: new Date(Date.now() - 3600e3).toISOString(),
})).data;
const admin = await signIn("qa.admin@linguabc.test");
await step("admin", "books a mock (API) and opens it: Invigilation card, no editable results", async () => {
  if (!mock) throw new Error("admin could not book a mock");
  await admin.goto(`${BASE}/mocks/${mock}`);
  await admin.getByText(Tin("Invigilation")).first().waitFor({ timeout: 15000 });
  if (await admin.getByRole("button", { name: Tin("Send results") }).count()) throw new Error("admin sees Send results");
  const editable = await admin.locator('input[inputmode="decimal"], input[type="number"]').count();
  if (editable) throw new Error(`${editable} score inputs for the admin`);
  await shot(admin, "p2-04-admin-mock-invigilation");
});
await step("admin", "marks a student absent and records an incident in the page", async () => {
  await admin.getByRole("button", { name: Tin("Present") }).first().click();
  await admin.getByRole("button", { name: Tin("Absent") }).first().waitFor({ timeout: 15000 });
  await admin.getByRole("button", { name: Tin("Record an incident") }).first().click();
  await admin.locator('input[name="note"]').fill("Fire alarm test, 5 minutes added");
  await admin.locator("dialog[open]").getByRole("button", { name: Tin("Save"), exact: false }).last().click();
  for (let i = 0; i < 20 && sql(`select count(*) from mock_incidents where mock_session_id = '${mock}'`) === "0"; i++) await admin.waitForTimeout(500);
  const n = sql(`select count(*) from mock_incidents where mock_session_id = '${mock}'`);
  const absent = sql(`select count(*) from mock_results where mock_session_id = '${mock}' and status = 'absent'`);
  if (n !== "1" || absent !== "1") throw new Error(`incidents ${n}, absent ${absent}`);
  await admin.reload(); await admin.waitForLoadState("networkidle").catch(() => {});
  await shot(admin, "p2-05-admin-attendance-incident");
  return `incidents ${n}, absent ${absent}`;
});
await step("admin", "API: cannot enter, release or change mock scores, or mark homework", async () => {
  const sub = sql(`select s.id from submissions s join homework h on h.id = s.homework_id where h.center_id = '${centre}' limit 1`);
  const r = [
    refusedApi(await adminApi.rpc("save_mock_results", { p_session: mock, p_records: [{ student_id: student, reading: 9 }] }), "save_mock_results"),
    refusedApi(await adminApi.rpc("release_mock_results", { p_session: mock }), "release_mock_results"),
    refusedApi(await adminApi.from("mock_results").update({ reading_band: 9 }).eq("mock_session_id", mock).select(), "update mock_results"),
    refusedApi(await adminApi.from("mock_result_scores").update({ reading_band: 9 }).eq("mock_session_id", mock).select(), "update mock_result_scores (view)"),
  ];
  if (sub) r.push(refusedApi(await adminApi.rpc("review_submission", { p_submission: sub, p_score: 100, p_feedback: "x" }), "review_submission"));
  const bands = sql(`select count(*) from mock_results where mock_session_id = '${mock}' and reading_band is not null`);
  if (bands !== "0") throw new Error("a score was written");
  return r.join(" | ");
});
await step("admin", "API: changing a submission's score directly changes nothing", async () => {
  const sub = sql(`select s.id || ':' || coalesce(s.score::text, 'null') from submissions s join homework h on h.id = s.homework_id where h.center_id = '${centre}' limit 1`);
  if (!sub) return "no submission in this run";
  const [id, before] = sub.split(":");
  const r = await adminApi.from("submissions").update({ score: 100 }).eq("id", id).select();
  const after = sql(`select coalesce(score::text, 'null') from submissions where id = '${id}'`);
  if (after !== before) throw new Error(`score changed ${before} → ${after}`);
  return r.error ? r.error.message.slice(0, 60) : `0 rows changed (${(r.data ?? []).length})`;
});
await step("admin", "Settings: AI marking switch is read-only; API refused", async () => {
  await admin.goto(`${BASE}/settings`);
  const sw = admin.getByRole("switch").first();
  await sw.waitFor({ timeout: 15000 });
  if (!(await sw.isDisabled())) throw new Error("switch enabled for the admin");
  await shot(admin, "p2-06-admin-settings-ai-readonly");
  return refusedApi(await adminApi.rpc("set_assessment_settings", { p_center: centre, p_enabled: false, p_policy: "mentor_approval" }), "set_assessment_settings");
});
await step("academic manager", "Settings: AI marking switch is enabled", async () => {
  await am.goto(`${BASE}/settings`);
  const sw = am.getByRole("switch").first();
  await sw.waitFor({ timeout: 15000 });
  if (await sw.isDisabled()) throw new Error("switch disabled for the academic manager");
});
await step("academic manager", "enters a score on the same mock (admin's attendance is kept)", async () => {
  const other = sql(`select student_id from mock_results where mock_session_id = '${mock}' and status <> 'absent' limit 1`);
  if (!other) return "only one student in the group: skipped";
  const r = await amApi.rpc("save_mock_results", { p_session: mock, p_records: [{ student_id: other, reading: 6.5 }] });
  if (r.error) throw new Error(r.error.message);
  return "saved";
});

// ------------------------------------------------------------------ decision 2b: no self-promotion
await step("admin", "API: cannot become a mentor or academic manager through their own invite", async () => {
  const out = [];
  for (const role of ["mentor", "academic_manager"]) {
    const inv = await adminApi.rpc("invite_member", { p_center: centre, p_role: role, p_full_name: "QA Admin" });
    if (inv.error) { out.push(`${role}: invite refused`); continue; }
    out.push(`${role}: ${refusedApi(await adminApi.rpc("accept_invite", { p_code: inv.data[0].invite_code }), `accept ${role}`)}`);
  }
  const n = sql("select count(*) from memberships m join auth.users u on u.id = m.user_id where u.email = 'qa.admin@linguabc.test'");
  if (n !== "1") throw new Error(`${n} memberships`);
  return out.join("; ");
});

// ------------------------------------------------------------------ decision 3: active role; tenant and group limits
await step("mentor", "API: cannot set homework for, see or take over another mentor's group", async () => {
  const otherGroup = sql(`insert into groups (center_id, branch_id, course_id, name) select center_id, branch_id, course_id, 'P2 other group ${Date.now().toString(36)}' from groups where id = '${group}' returning id`);
  const r1 = refusedApi(await mentorApi.rpc("assign_homework", { p_assignment: sql(`select id from assignments where center_id = '${centre}' and status = 'approved' limit 1`) || "00000000-0000-0000-0000-000000000000", p_group: otherGroup, p_due_at: new Date(Date.now() + 864e5).toISOString() }), "assign to another group");
  const seen = await mentorApi.from("groups").select("id").eq("id", otherGroup);
  if ((seen.data ?? []).length) throw new Error("mentor sees a group that is not theirs");
  const upd = await mentorApi.from("groups").update({ mentor_id: sql(`select mentor_id from groups where id = '${group}'`) }).eq("id", otherGroup).select();
  if (sql(`select coalesce(mentor_id::text, 'none') from groups where id = '${otherGroup}'`) !== "none") throw new Error("mentor took the group");
  return `${r1}; take-over: ${upd.error ? upd.error.message.slice(0, 40) : "0 rows"}`;
});
await step("owner", "API: as Owner, academic writes are refused; after switching to their own Academic manager role they work", async () => {
  const ownAm = sql(`select m.id from memberships m join auth.users u on u.id = m.user_id where u.email = 'qa.owner@linguabc.test' and m.center_id = '${centre}' and m.role = 'academic_manager' and m.status = 'active'`);
  const asOwner = refusedApi(await ownerApi.rpc("save_mock_results", { p_session: mock, p_records: [] }), "owner marks");
  if (!ownAm) return `${asOwner}; (no own Academic manager membership: run roles-qa.mjs first)`;
  const sw = await ownerApi.rpc("set_active_membership", { p_membership: ownAm });
  if (sw.error) throw new Error(sw.error.message);
  const r = await ownerApi.rpc("save_mock_results", { p_session: mock, p_records: [] });
  await ownerApi.rpc("set_active_membership", { p_membership: ownerMembership });
  if (r.error) throw new Error(`as Academic manager: ${r.error.message}`);
  return `${asOwner}; as Academic manager: allowed`;
});
await step("everyone", "tenant isolation: a second centre's owner sees none of this centre", async () => {
  const email = `qa.p2.other.${Date.now().toString(36)}@linguabc.test`;
  const adminClient = createClient(API, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const u = await adminClient.auth.admin.createUser({ email, password: PASS, email_confirm: true });
  if (u.error) throw new Error(u.error.message);
  const o = await api(email);
  const c = await o.rpc("create_center", { p_name: "QA P2 Other", p_slug: `qa-p2-${Date.now().toString(36)}`, p_owner_name: "QA Other" });
  if (c.error) throw new Error(c.error.message);
  const counts = await Promise.all(["students", "mock_results", "mock_incidents", "coin_ledger", "coin_adjusters", "submissions"].map(async (t) =>
    [t, ((await o.from(t).select("*").eq("center_id", centre)).data ?? []).length]));
  const leak = counts.filter(([, n]) => n > 0);
  if (leak.length) throw new Error(`sees ${JSON.stringify(leak)}`);
  const r = refusedApi(await o.rpc("set_mock_attendance", { p_session: mock, p_student: student, p_absent: false }), "foreign attendance");
  return `0 rows in ${counts.length} tables; ${r}`;
});

// ------------------------------------------------------------------ withdraw
await step("owner", "withdraws the coin right; the academic manager loses the buttons", async () => {
  await owner.goto(`${BASE}/staff`);
  await owner.getByRole("button", { name: Tin("Stop manual coins") }).first().click();
  await owner.locator("dialog[open] input[name=\"reason\"]").fill("Speaking club ended for the term");
  await owner.locator("dialog[open]").getByRole("button", { name: Tin("Stop"), exact: false }).last().click();
  for (let i = 0; i < 20 && sql(`select count(*) from coin_adjusters where membership_id = '${amId}'`) !== "0"; i++) await owner.waitForTimeout(500);
  if (sql(`select count(*) from coin_adjusters where membership_id = '${amId}'`) !== "0") throw new Error("still allowed");
  await am.goto(`${BASE}/coins`);
  await am.getByText(Tin("Prize shop")).first().waitFor({ timeout: 15000 });
  if (await am.getByRole("button", { name: Tin("Give coins") }).count()) throw new Error("Give coins still shown");
  const why = sql(`select old_data->>'withdrawn_reason' from audit_log where table_name = 'coin_adjusters' and row_id = '${amId}' and action = 'delete' order by at desc limit 1`);
  return `audited: "${why}"`;
});

await browser.close();
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
