// Logins that Jamy makes for students (0115), in a real browser: one student from "Add student", a spreadsheet of 110
// with brothers and sisters on one phone number and a connection that breaks in the middle, passwords seen once and
// copied one by one, nothing open before the password is changed (every page, every address, Supabase directly), the
// owner's replacement, Telegram recovery with the login, and the older kinds of account as before.
// Local stack only (tests/e2e/local-stack.sh, the app on :3100). Telegram is a stand-in on :8081 (in this script). No AI.
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/logins-qa.mjs
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import http from "node:http";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
for (const x of [BASE, API]) if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(x)) throw new Error("local stack only");
const OUT = process.env.QA_OUT ?? "/tmp/logins-qa"; mkdirSync(OUT, { recursive: true });
const RUN = String(Date.now()).slice(-6), PASS = `Qa-${crypto.randomUUID()}`, opts = { auth: { persistSession: false } };
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, opts), P = {};
const must = async (q, what) => { const r = await q; if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\w+\\\}/g, ".+"), T = (en) => new RegExp([en, uz[en], ru[en]].filter(Boolean).map(esc).join("|"));
const sql = (s) => execFileSync(process.env.PSQL ?? "psql", [process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-qtAc", s]).toString().trim();
const tg = [];
http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { if (/sendMessage$/.test(req.url)) tg.push(JSON.parse(b)); res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: true, result: /getMe$/.test(req.url) ? { id: 1, is_bot: true, username: process.env.TELEGRAM_BOT_USERNAME } : { message_id: 1 } })); }); }).listen(8081);
await new Promise((r) => setTimeout(r, 31_000));   // a failed check of the bot is kept for 30 seconds: as in recovery-qa.mjs
let bad = 0, n = 0; const problems = [], trail = [], cached = new Set(), chosen = [];
const browser = await chromium.launch();
async function page(o = {}) { const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...o }); await c.grantPermissions(["clipboard-read", "clipboard-write"]); const p = await c.newPage(); p.setDefaultTimeout(15000); p.on("pageerror", (e) => problems.push(e.message));
  c.on("request", (r) => trail.push(r.url(), r.headers().referer ?? "")); p.on("console", (m) => trail.push(m.text()));
  c.on("response", (r) => { if (r.request().method() === "POST" && r.url().startsWith(BASE) && !/no-store/.test(r.headers()["cache-control"] ?? "")) cached.add(new URL(r.url()).pathname); }); return p; }
// what this browser keeps: cookies, both storages, databases, caches, the address
const remains = async (p) => { trail.push(p.url(), JSON.stringify(await p.context().storageState({ indexedDB: true })), await p.evaluate(async () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, document.cookie, await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)))]))); };

async function step(name, p, fn) {
  n++; try { await fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 600)}`); }
  await p?.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}.png`, fullPage: true }).catch(() => {});
}
async function login(p, who, password, door = "/login") { await p.goto(`${BASE}${door}`); await p.fill('[name="identifier"]', who); await p.fill('[name="password"]', password); await p.click('form:has([name="identifier"]) button[type="submit"]'); }
const choose = async (p, a, b = a) => { chosen.push(a, b); await p.fill('[name="password"]', a); await p.fill('[name="confirm"]', b); await p.click('form:has([name="confirm"]) button[type="submit"]'); };
const at = async (p, re) => { await p.waitForURL(re); };
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// ------------------------------------------------------------ two centres
for (const w of ["owner", "admin", "academic", "mentor", "parent", "ownerB"]) {
  const email = `qa.log.${RUN}.${w}@linguabc.test`;
  await must(service.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name: `QA ${w}` } }), w);
  P[w] = createClient(API, KEY, opts); P[w].email = email; await must(P[w].auth.signInWithPassword({ email, password: PASS }), w);
}
const rpc = (w, fn, args) => must(P[w].rpc(fn, args), fn);
const center = await rpc("owner", "create_center", { p_name: `QA LOG ${RUN}`, p_slug: `qa-log-${RUN}`, p_owner_name: "QA owner" }); const centerB = await rpc("ownerB", "create_center", { p_name: `QA LOG ${RUN} B`, p_slug: `qa-log-${RUN}-b`, p_owner_name: "QA B" });
const id = {}; for (const [r, w] of [["admin", "admin"], ["academic_manager", "academic"], ["mentor", "mentor"]]) { const [m] = await rpc("owner", "invite_member", { p_center: center, p_role: r, p_full_name: `QA ${w}` }); await rpc(w, "accept_invite", { p_code: m.invite_code }); id[w] = m.membership_id; }
const branch = (await must(P.owner.from("branches").insert({ center_id: center, name: "B" }).select("id").single(), "branch")).id, course = (await must(P.owner.from("courses").insert({ center_id: center, name: "K", code: "K", default_monthly_fee: 1000 }).select("id").single(), "course")).id;
const groups = {}; for (const [g, from, to] of [["Morning", "06:00", "07:00"], ["Evening", "07:00", "08:00"]]) groups[g] = await rpc("admin", "create_group", { p_center: center, p_name: g, p_course: course, p_branch: branch, p_start_date: new Date().toISOString().slice(0, 10), p_weekdays: [1, 2, 3, 4, 5, 6, 7], p_start_time: from, p_end_time: to, p_mentor: id.mentor });
const student = async (who) => must(P.admin.from("students").select("id, membership_id").eq("center_id", center).eq("full_name", who).single(), who);
const PAGES = ["/student", "/student/homework", "/student/progress", "/student/schedule", "/student/profile", "/student/attendance", "/student/payments", "/parent", "/dashboard", "/students", "/today", "/chat", "/platform", "/", "/reset-password", "/login", "/learn/login", "/business/login"];
const TABLES = [...(await (await fetch(`${API}/rest/v1/`, { headers: { apikey: process.env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}` } })).json()).paths ? Object.keys((await (await fetch(`${API}/rest/v1/`, { headers: { apikey: process.env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}` } })).json()).paths) : []].filter((p) => /^\/[a-z_]+$/.test(p)).map((p) => p.slice(1));

const admin = await page(), owner = await page(), kid = await page({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const ALI = `Ali Valiyev ${RUN}`, OWN = `Own-${RUN}-pass`; let ali, aliId, seenPasswords = [];
const shown = async (p, login) => { const c = login ? p.locator(`[data-login="${login}"]`) : p.locator("[data-login]").first(); await c.waitFor(); const m = (await c.innerText()).match(/(jamy-[2-9a-hjkmnp-z]{6})[\s\S]*?([2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4})/); if (!m) throw new Error("no login on the page"); seenPasswords.push(m[2]); await remains(p); return { login: m[1], password: m[2], card: c }; };

// ------------------------------------------------------------ one student
await step("Add student without phone or email, and a login from there: shown once, copied as a message", admin, async () => {
  await login(admin, P.admin.email, PASS, "/business/login"); await at(admin, /dashboard/); await admin.goto(`${BASE}/students`);
  await admin.getByRole("button", { name: T("Add student") }).click(); const d = admin.locator("dialog[open]"); await d.locator("input:not([type=hidden])").first().fill(ALI);
  for (let i = 0; i < 4; i++) await d.getByRole("button", { name: T("Continue") }).click().catch(() => d.getByRole("button", { name: T("Next") }).click());
  await d.locator('button[type="submit"]').click(); await d.getByRole("link", { name: T("Make a login") }).click(); await at(admin, /students\/logins\?student=/);
  await admin.getByRole("button", { name: T("Make {n} logins") }).click(); ali = await shown(admin); aliId = (await student(ALI)).id;
  await ali.card.getByRole("button").click(); const text = await admin.evaluate(() => navigator.clipboard.readText());
  for (const part of [`${BASE}/learn/login`, ali.login, ali.password]) if (!text.includes(part)) throw new Error(`the message lacks ${part}: ${text}`);
  await admin.getByRole("button", { name: T("Done") }).click(); await admin.getByText(T("Every student can log in.")).waitFor();
  await remains(admin); await admin.goto(`${BASE}/students/${aliId}`); await admin.getByText(ali.login).waitFor(); same((await admin.content()).includes(ali.password), false, "the password is still there");
  await admin.goBack(); await admin.waitForLoadState(); same((await admin.content()).includes(ali.password), false, "the password comes back with the Back button");
});
await step("nothing keeps the password: no table, no log of the app; the login is not the name", null, async () => {
  const log = await must(service.from("audit_log").select("action, new_data").eq("table_name", "student_logins").eq("center_id", center), "log"); same(log.map((l) => l.action), ["login_created"], "log"); if (JSON.stringify(log).includes(ali.password)) throw new Error("in the log");
  if (/ali|valiyev/i.test(ali.login)) throw new Error("login from the name");
  same((await student(ALI)).membership_id != null, true, "membership");
});
const asTemp = async (c) => { const s = createClient(API, KEY, opts); await must(s.auth.signInWithPassword({ email: `${c.login}@login.linguabc.xyz`, password: c.password }), "sign in"); return s; };
await step("first login on a phone, however the login is typed: only the page for a new password, in Uzbek", kid, async () => {
  await login(kid, ali.login.toUpperCase().replace("-", " "), "wrong-password", "/learn/login"); await kid.getByText(uz["Wrong login or password."]).waitFor();
  await login(kid, ali.login.toUpperCase().replace("-", " "), ali.password, "/learn/login"); await at(kid, /first-password/); await kid.getByText(uz["Choose your own password"]).waitFor(); await kid.getByText(ali.login).waitFor(); await kid.getByText("Jamy Learn").locator("visible=true").first().waitFor(); if (await wide(kid) > 0) throw new Error("wider than the phone");
});
await step(`every page leads back there, every address of the app refuses (${PAGES.length} pages)`, kid, async () => {
  for (const p of PAGES) { await kid.goto(`${BASE}${p}`); same(new URL(kid.url()).pathname, "/first-password", p); }
  for (const [p, m] of [["/api/export/students", "GET"], ["/api/export/payments", "GET"], ["/exam/leave", "POST"], [`/student/schedule/join/${crypto.randomUUID()}`, "GET"]]) { const r = await kid.request.fetch(`${BASE}${p}`, { method: m, maxRedirects: 0 }); same(r.status(), 403, p); }
  const rsc = await kid.request.get(`${BASE}/student/homework?_rsc=x`, { headers: { RSC: "1" }, maxRedirects: 0 }); same([rsc.status(), new URL(rsc.headers().location, BASE).pathname], [303, "/first-password"], "a page asked for by the app itself");
});
await step(`Supabase directly, without our pages: no row of ${TABLES.length} tables, no function, no file, no change`, null, async () => {
  if (TABLES.length < 50) throw new Error("the list of tables is missing");
  const s = await asTemp(ali), reads = (await Promise.all(TABLES.map(async (t) => [t, (await s.from(t).select("*").limit(1)).data?.length ?? 0]))).filter(([, k]) => k); same(reads, [], "tables");
  for (const [f, a] of [["my_recovery"], ["my_live_lessons"], ["my_homework", {}], ["my_practice_blocked"], ["material_counts", { p_student: aliId }]]) { const r = await s.rpc(f, a); if (r.data != null && !(Array.isArray(r.data) && !r.data.length)) throw new Error(`${f} answers ${JSON.stringify(r.data)}`); }
  for (const f of ["start_first_password", "finish_first_password", "finish_student_login"]) if (!(await s.rpc(f, { p_user: crypto.randomUUID() })).error) throw new Error(f);
  if ((await s.from("profiles").update({ full_name: "x" }).neq("id", crypto.randomUUID()).select("id")).data?.length) throw new Error("writes");
  if (!(await s.from("student_logins").update({ must_change: false }).neq("login", "x")).error) throw new Error("the flag can be written");
  if ((await s.storage.from("speaking-answers").list("")).data?.length) throw new Error("files");
  same((await s.rpc("my_login_state")).data.must_change, true, "state");
  // a password set at Supabase itself, past our page, opens nothing; then back to the temporary one
  await must(s.auth.updateUser({ password: "Around-the-page-1" }), "own password"); same((await s.from("students").select("id")).data.length, 0, "opened by going around"); await must(s.auth.updateUser({ password: ali.password }), "back");
});
const other = await asTemp(ali);
await step("the new password: slips and the temporary one are refused, then the student is in, and only there", kid, async () => {
  await login(kid, ali.login, ali.password, "/learn/login"); await at(kid, /first-password/);
  await choose(kid, "new-pass-123", "new-pass-124"); await kid.getByText(uz["Passwords do not match."]).waitFor();
  await choose(kid, ali.login); await kid.getByText(uz["Your login can't be your password."]).waitFor();
  await choose(kid, ali.password); await kid.getByText(uz["This is the temporary password. Choose another one."]).waitFor();
  await choose(kid, OWN); await at(kid, /\/student$/); await remains(kid); await kid.goto(`${BASE}/student/profile`); await kid.getByText(ali.login).waitFor(); await kid.goto(`${BASE}/first-password`); await at(kid, /\/student$/);
  const r = await other.from("students").select("id"); same(r.data?.length ?? 0, 0, "another device with the temporary password"); if (!(await createClient(API, KEY, opts).auth.signInWithPassword({ email: `${ali.login}@login.linguabc.xyz`, password: ali.password })).error) throw new Error("the temporary password still works");
  if (await wide(kid) > 0) throw new Error("wider than the phone");
});

// ------------------------------------------------------------ 110 from a spreadsheet
const names = Array.from({ length: 110 }, (_, i) => `Pupil ${String(i + 1).padStart(3, "0")} ${RUN}`);
const csv = ["Full name,Phone,Parent name,Parent phone,Group", ...names.map((x, i) => `${x},${i % 10 === 9 ? "" : `+998 95 ${RUN.slice(0, 3)} ${RUN.slice(3, 5)} ${String(Math.floor(i / 3)).padStart(2, "0")}`},Parent ${Math.floor(i / 3)},+998 95 ${RUN.slice(0, 3)} ${RUN.slice(3, 5)} ${String(Math.floor(i / 3)).padStart(2, "0")},${i % 2 ? "Morning" : "Evening"}`)].join("\n");
const upload = async (p) => { await p.goto(`${BASE}/students/import`); await p.setInputFiles('input[type="file"]', { name: "students.csv", mimeType: "text/csv", buffer: Buffer.from(csv) }); };
const rows = () => must(P.owner.from("student_logins").select("login, user_id, student_id, delivered_at, must_change").eq("center_id", center), "logins");
const made = new Map();
await step("110 students from a spreadsheet, three to a family's phone number: a note, not a refusal", admin, async () => {
  await upload(admin); await admin.getByText(T("{n} ready")).first().waitFor(); await admin.getByText(T("Same phone number as row {row}. Brother or sister?")).first().waitFor(); same(await admin.getByText(T("{n} with problems (skipped)")).count(), 0, "problems");
  await admin.locator('input[name="this_month"]').nth(1).check(); await admin.getByRole("button", { name: T("Import {n} students") }).click(); await admin.getByText(T("{n} students imported")).waitFor({ timeout: 60000 });
  same((await must(service.from("students").select("id").eq("center_id", center).like("full_name", "Pupil %"), "students")).length, 110, "students");
});
await step("their logins: the connection breaks twice (before and after the server did it), Continue goes on, nobody twice", admin, async () => {
  let call = 0; const t0 = Date.now();
  await admin.route("**/students/import", async (r) => {
    const q = r.request(); if (q.method() !== "POST" || !/Pupil|"[0-9a-f-]{36}",\[/.test(q.postData() ?? "")) return r.continue();
    call++; if (call === 3) return r.abort(); if (call === 8) { await r.fetch(); return r.abort(); } return r.continue();
  });
  await admin.getByRole("button", { name: T("Make {n} logins") }).click();
  const go = admin.getByRole("button", { name: T("Continue") });
  for (let broken = 0; ; ) {
    await Promise.race([go.waitFor({ timeout: 90000 }), admin.getByRole("button", { name: T("Done") }).waitFor({ timeout: 90000 })]);
    if (!(await go.count())) break; if (++broken > 4) throw new Error("it does not finish"); await admin.getByText(T("The connection was lost. Press Continue: nobody gets two logins.")).waitFor(); await go.click(); await go.waitFor({ state: "detached" }).catch(() => {});
  }
  await admin.unroute("**/students/import"); if (call < 11) throw new Error(`the breaks were not tried (${call} calls)`);
  const cards = admin.locator("[data-login]"); same(await cards.count(), 110, "logins on the page");
  for (const text of await cards.allInnerTexts()) { const m = text.match(/(Pupil \d+ \d+)[\s\S]*?(jamy-\w{6})[\s\S]*?((?:\w{4}-){2}\w{4})/); made.set(m[1], { login: m[2], password: m[3] }); seenPasswords.push(m[3]); }
  await remains(admin); const all = (await rows()).filter((r) => r.login !== ali.login); same([made.size, all.length, new Set(all.map((r) => r.user_id)).size, all.filter((r) => r.delivered_at).length, all.every((r) => r.must_change)], [110, 110, 110, 110, true], "names, logins, accounts, shown, temporary");
  same(new Set([...made.values()].map((m) => m.password)).size, 110, "different passwords"); console.log(`      110 logins in ${Math.round((Date.now() - t0) / 1000)} s`);
});
await step("every one of the 110 passwords on the screen works, for its own student and nobody else", null, async () => {
  const who = [...made]; let ok = 0;
  for (let i = 0; i < who.length; i += 10) await Promise.all(who.slice(i, i + 10).map(async ([name, c]) => { const s = await asTemp(c); const { data: { user } } = await s.auth.getUser(); const st = await student(name); const m = await must(service.from("memberships").select("user_id, role, status, center_id").eq("id", st.membership_id).single(), name); same([m.user_id, m.role, m.status, m.center_id], [user.id, "student", "active", center], name); ok++; }));
  same(ok, 110, "sign-ins");
  const phones = await must(service.from("profiles").select("phone").in("id", (await rows()).map((r) => r.user_id)), "profiles"); same(phones.every((p) => p.phone === null), true, "a family's number was claimed");
});
await step("one copy button each; leaving with passwords not copied asks first; uploading the file again adds nobody", admin, async () => {
  const [name, c] = [...made][4], card = admin.locator(`[data-login="${c.login}"]`); await card.getByRole("button").click(); const text = await admin.evaluate(() => navigator.clipboard.readText());
  if (!text.includes(c.password) || [...made.values()].filter((m) => text.includes(m.password)).length !== 1) throw new Error("the message is not this student's alone"); if (!name) throw new Error();
  let asked = ""; admin.once("dialog", (d) => { asked = d.message(); return d.dismiss(); }); await admin.getByRole("button", { name: T("Done") }).click(); if (!/109/.test(asked)) throw new Error(`asked: ${asked}`); same(await admin.locator("[data-login]").count(), 110, "still there");
  for (const out of [admin.getByRole("link", { name: T("Open students") }), admin.getByRole("button", { name: T("Import another file") })]) { asked = ""; admin.once("dialog", (d) => { asked = d.message(); return d.dismiss(); }); await out.click(); if (!/109/.test(asked)) throw new Error(`a link inside the app: asked "${asked}"`); same(await admin.locator("[data-login]").count(), 110, "still there"); }
  same((await admin.locator("[data-login]").allInnerTexts()).map((x) => x.match(/Pupil \d+/)[0]).join(), names.map((x) => x.slice(0, 9)).join(), "the order of the file");
  admin.on("dialog", (d) => d.accept().catch(() => {})); await upload(admin); await admin.getByText(T("Already a student with this name and phone number. Somebody else? Give both a date of birth.")).first().waitFor(); same((await admin.getByText(T("{n} ready")).first().innerText()).match(/\d+/)[0], "0", "ready");
  await admin.goto(`${BASE}/students/logins`); await admin.getByText(T("Every student can log in.")).waitFor();
});
for (const [size, o] of [["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ["desktop", { viewport: { width: 1280, height: 900 } }]]) await step(`Uzbek, Russian and English on a ${size}: logging in and choosing a password, mistakes too`, null, async () => {
  for (const [i, [lang, d]] of [["uz", uz], ["ru", ru], ["en", {}]].entries()) {
    const c = made.get(names[20 + i + (size === "phone" ? 0 : 3)]), p = await page(o), say = (s) => p.getByText(d[s] ?? s).first().waitFor(), q = lang === "uz" ? "" : `?lang=${lang}`; if (lang !== "en" && !d["Choose your own password"]) throw new Error(`no ${lang}`);
    await p.goto(`${BASE}/learn/login${q}`); await say("Login, phone or email"); if (await wide(p) > 0) throw new Error(`${lang}: the login page is too wide`); await p.screenshot({ path: `${OUT}/${size}-${lang}-login.png`, fullPage: true });
    await login(p, c.login, "wrong-password", `/learn/login${q}`); await say("Wrong login or password."); await login(p, c.login, c.password, `/learn/login${q}`); await at(p, /first-password/);
    for (const s of ["Choose your own password", "New password", "Repeat the password", "Save and continue"]) await say(s); same(await p.locator("body div[lang]").first().getAttribute("lang"), lang, "the page's language");
    await choose(p, "new-pass-123", "new-pass-124"); await say("Passwords do not match."); if (await wide(p) > 0) throw new Error(`${lang}: the password page is too wide`);
    for (const b of await p.locator('input:visible, button[type="submit"]:visible').all()) if (size === "phone" && (await b.boundingBox()).height < 40) throw new Error(`${lang}: too small for a finger`);
    await p.screenshot({ path: `${OUT}/${size}-${lang}-password.png`, fullPage: true }); await choose(p, `${lang}-${size}-${RUN}-own`); await at(p, /\/student$/); if (!(await createClient(API, KEY, opts).auth.signInWithPassword({ email: `${c.login}@login.linguabc.xyz`, password: c.password })).error) throw new Error("the temporary password works again"); await p.close();
  }
});
await step("brother and sister with one phone number: each in their own account", null, async () => {
  const pair = [names[0], names[1]], ids = [];
  for (const x of pair) { const p = await page({ viewport: { width: 360, height: 740 }, isMobile: true }); await login(p, made.get(x).login, made.get(x).password, "/learn/login"); await at(p, /first-password/); await choose(p, `${x}-own`); await at(p, /\/student$/); await p.goto(`${BASE}/student/profile`); await p.getByText(x).first().waitFor(); ids.push(await p.getByText(pair.find((y) => y !== x)).count()); await p.close(); }
  same(ids, [0, 0], "the other one's name");
});

// ------------------------------------------------------------ who may do what
const LATE = (await must(P.admin.from("students").insert({ center_id: center, full_name: `Late ${RUN}` }).select("id").single(), "late")).id, FAR = (await must(P.ownerB.from("students").insert({ center_id: centerB, full_name: `Far ${RUN}` }).select("id").single(), "far")).id;
await step("other roles and another centre: no page, no function, no row", null, async () => {
  const st = createClient(API, KEY, opts); await must(st.auth.signInWithPassword({ email: `${ali.login}@login.linguabc.xyz`, password: OWN }), "student");
  for (const [w, c] of Object.entries({ academic: P.academic, mentor: P.mentor, ownerB: P.ownerB, parent: P.parent, student: st, visitor: createClient(API, KEY, opts) })) {
    for (const [f, a] of [["prepare_student_logins", { p_center: center, p_students: [LATE], p_request: crypto.randomUUID() }], ["start_login_replacement", { p_student: aliId, p_checked_by: "in_person", p_telegram_lost: true }]]) if (!/forbidden|only the owner|permission/i.test((await c.rpc(f, a)).error?.message ?? "")) throw new Error(`${w} ${f}`);
    if ((await c.from("student_logins").select("login")).data?.length) throw new Error(`${w} reads logins`);
  }
  if (!/forbidden/.test((await P.owner.rpc("prepare_student_logins", { p_center: center, p_students: [LATE, FAR], p_request: crypto.randomUUID() })).error?.message ?? "")) throw new Error("another centre's student");
  if (!/only the owner/.test((await P.admin.rpc("start_login_replacement", { p_student: aliId, p_checked_by: "in_person", p_telegram_lost: true })).error?.message ?? "")) throw new Error("an administrator replaces");
  const am = await page(); await login(am, P.academic.email, PASS); await at(am, /dashboard/); await am.goto(`${BASE}/students/logins`); await at(am, /dashboard/); await am.goto(`${BASE}/students/${LATE}`); await am.getByText(`Late ${RUN}`).first().waitFor(); same(await am.getByRole("button", { name: T("Make a login") }).count(), 0, "a button for the academic manager"); await am.close();
  await admin.goto(`${BASE}/students/${aliId}`); await admin.getByText(ali.login).waitFor(); same(await admin.getByRole("button", { name: T("New temporary password") }).count(), 0, "a button for the administrator");
});
await step("an open invitation becomes a login, and the old link is dead", admin, async () => {
  const [inv] = await rpc("admin", "invite_member", { p_center: center, p_role: "student", p_full_name: "Late", p_student: LATE });
  await admin.goto(`${BASE}/students/${LATE}`); await admin.getByRole("button", { name: T("Make a login") }).click(); await shown(admin); if (!/invalid or used/.test((await P.parent.rpc("accept_invite", { p_code: inv.invite_code })).error?.message ?? "")) throw new Error("the invitation still works");
});

// ------------------------------------------------------------ the owner's replacement, and Telegram
const guardian = (await must(P.admin.from("guardians").insert({ center_id: center, student_id: aliId, full_name: "Ali's mother", is_primary: true }).select("id").single(), "guardian")).id; const [pi] = await rpc("admin", "invite_member", { p_center: center, p_role: "parent", p_full_name: "Ali's mother", p_guardian: guardian }); await rpc("parent", "accept_invite", { p_code: pi.invite_code });
const aliUser = (await rows()).find((r) => r.login === ali.login).user_id;
const replace = async (why, lost) => { await owner.goto(`${BASE}/students/${aliId}`); await owner.getByRole("button", { name: T("New temporary password") }).click(); const d = owner.locator("dialog[open]"); await d.locator("select").selectOption(why); if (lost) await d.locator('[name="telegram_lost"]').check(); await d.getByRole("button", { name: T("Make the password") }).click(); return d; };
let second;
await step("the owner makes another temporary password: the phone is out at once, and everything is closed again", owner, async () => {
  await login(owner, P.owner.email, PASS, "/business/login"); await at(owner, /dashboard/); await replace("called_number"); second = await shown(owner, ali.login); same([second.login, second.password === ali.password], [ali.login, false], "the login stays, the password is new");
  await kid.goto(`${BASE}/student/homework`); if (/\/student/.test(new URL(kid.url()).pathname)) throw new Error("the old phone is still in"); await login(kid, ali.login, OWN, "/learn/login"); await kid.getByText(uz["Wrong login or password."]).waitFor();
  await login(kid, ali.login, second.password, "/learn/login"); await at(kid, /first-password/); await kid.goto(`${BASE}/student`); await at(kid, /first-password/);
  await owner.reload(); same((await owner.content()).includes(second.password), false, "shown again");
});
await step("the student and the parent are told, without the password; the audit log says who and how", null, async () => {
  const notes = await must(service.from("notifications").select("title, body, data, memberships!inner(user_id, role)").eq("center_id", center).eq("title", "New temporary password"), "notifications"); same(notes.map((x) => x.memberships.role).sort(), ["parent", "student"], "told"); same(new Set(notes.map((x) => x.memberships.user_id)).has(aliUser), true, "this student");
  const log = await must(service.from("audit_log").select("action, new_data, actor_user_id").eq("table_name", "student_logins").eq("center_id", center).order("id"), "log"), mine = log.filter((l) => l.new_data.student_id === aliId); same(mine.map((l) => l.action), ["login_created", "password_chosen", "replacement_started", "password_replaced"], "steps"); same(mine[2].new_data.checked_by, "called_number", "how");
  const { data: { user } } = await P.owner.auth.getUser(); same(mine[2].actor_user_id, user.id, "who"); const everything = JSON.stringify([notes, log]); for (const p of seenPasswords) if (everything.includes(p)) throw new Error("a password in a notification or the log");
});
await step("Telegram: connected by the student, so the owner is sent there; the link works with the login", kid, async () => {
  await kid.goto(`${BASE}/first-password`); await choose(kid, `${OWN}-2`); await at(kid, /\/student$/);
  const token = await must(service.rpc("start_recovery_connect", { p_user: aliUser }), "connect"); same(await must(service.rpc("finish_recovery_connect", { p_token: token, p_tg_user: 9e8, p_chat: 9e8, p_username: "ali" }), "connected"), true, "connected");
  const d = await replace("in_person"); await d.getByText(T("This student has connected Telegram. Send the link for a new password there.")).waitFor();
  await admin.goto(`${BASE}/students/${aliId}`); await admin.getByRole("button", { name: T("Reset password") }).click(); const r = admin.locator("dialog[open]"); await r.locator("select").selectOption("in_person"); await r.getByRole("button", { name: T("Send the link") }).click(); await r.getByRole("status").waitFor();
  const link = tg.at(-1).text.match(/http\S+\/recover#\w+/)[0]; const p = await page({ viewport: { width: 390, height: 844 } }); await p.goto(link); await p.waitForFunction(() => document.querySelector('[name="code"]')?.value);
  await p.fill('[name="phone"]', names[0]); await choose(p, `${OWN}-3`); await p.getByText("don't work together").waitFor(); await p.fill('[name="phone"]', ali.login.replace("-", "")); await choose(p, `${OWN}-3`); await p.getByText("Password changed").waitFor();
  await login(p, ali.login, `${OWN}-3`, "/learn/login"); await at(p, /\/student$/); await p.close();
});
await step("Telegram is lost: the owner says so, and it is disconnected", owner, async () => { await replace("parent", true); await shown(owner, ali.login); same(sql(`select count(*) from public.recovery_channels where user_id = '${aliUser}'`), "0", "channel"); });
await step("after 14 days the temporary password opens nothing, and says what to do", kid, async () => {
  const c = made.get(names[7]);
  sql(`update public.student_logins set temp_expires_at = now() where login = '${c.login}'`);
  await login(kid, c.login, c.password, "/learn/login"); await kid.getByText(uz["This temporary password has run out. Ask your centre for a new one."]).waitFor();
});

// ------------------------------------------------------------ as before
await step("invitation with a phone number, and with an email: in as before, never asked for a new password", null, async () => {
  const phone = `+99897${RUN}0`, mail = `qa.log.${RUN}.st@linguabc.test`, S2 = []; for (const w of ["Phone", "Mail"]) S2.push((await must(P.admin.from("students").insert({ center_id: center, full_name: `${w} ${RUN}` }).select("id").single(), w)).id);
  const [a] = await rpc("admin", "invite_member", { p_center: center, p_role: "student", p_full_name: "Phone", p_student: S2[0] }); const p = await page(); await p.goto(`${BASE}/join?code=${a.invite_code}`); await p.fill('[name="phone"]', phone); await choose(p, OWN); await at(p, /\/student/); await p.context().clearCookies(); await login(p, phone, OWN, "/learn/login"); await at(p, /\/student$/); await p.close();
  const [b] = await rpc("admin", "invite_member", { p_center: center, p_role: "student", p_full_name: "Mail", p_student: S2[1] }); await must(service.auth.admin.createUser({ email: mail, password: OWN, email_confirm: true }), mail); const c = createClient(API, KEY, opts); await must(c.auth.signInWithPassword({ email: mail, password: OWN }), mail); await must(c.rpc("accept_invite", { p_code: b.invite_code }), "accept");
  const q = await page(); await login(q, mail, OWN, "/learn/login"); await at(q, /\/student$/); await admin.goto(`${BASE}/students/${S2[0]}`); await admin.getByText(phone).waitFor(); same(await admin.getByRole("button", { name: T("Make a login") }).count(), 0, "a login for somebody who has one"); await q.close();
  if (!/has_login/.test(JSON.stringify(await rpc("admin", "prepare_student_logins", { p_center: center, p_students: S2, p_request: crypto.randomUUID() })))) throw new Error("replaced an account");
});
await step("Jamy Business and Jamy Academic look and work as before; a student's login there is explained, not let in", null, async () => {
  for (const [door, w, to] of [["business", "owner", /dashboard/], ["academic", "mentor", /today/]]) { const p = await page(); await p.goto(`${BASE}/${door}/login`); await p.getByText(uz["Email or phone"]).waitFor(); same(await p.getByPlaceholder("you@centre.uz / +998 90 000 00 00").count(), 1, door); await login(p, P[w].email, PASS, `/${door}/login`); await at(p, to); await p.close(); }
  const p = await page(); await p.goto(`${BASE}/learn/login`); await p.getByText(uz["Login, phone or email"]).waitFor(); await login(p, made.get(names[0]).login, `${names[0]}-own`, "/business/login"); await p.getByText(T("This account has no access here")).waitFor(); await p.close();
});
await step("the staff pages on a phone: nothing is cut off, buttons can be hit", null, async () => {
  const S3 = (await must(P.admin.from("students").insert([1, 2, 3].map((i) => ({ center_id: center, full_name: `Mobile ${i} with quite a long family name ${RUN}` }))).select("id"), "three")); const p = await page({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }); await login(p, P.admin.email, PASS); await at(p, /dashboard/);
  for (const u of ["/students", "/students/logins", `/students/${aliId}`]) { await p.goto(`${BASE}${u}`); if (await wide(p) > 0) throw new Error(`${u} is too wide`); }
  await p.goto(`${BASE}/students/logins`); await p.getByRole("button", { name: T("Choose all {n}") }).click(); await p.getByRole("button", { name: T("Make {n} logins") }).click(); await p.locator("[data-login]").nth(S3.length - 1).waitFor(); await p.getByRole("button", { name: T("Done") }).waitFor(); if (await wide(p) > 0) throw new Error("the logins are too wide");
  const h = await p.locator("[data-login] button").first().evaluate((b) => b.getBoundingClientRect().height); if (h < 44) throw new Error(`the copy button is ${h} high`); await p.screenshot({ path: `${OUT}/phone-logins.png`, fullPage: true }); await p.close();
});
await step(`no password anywhere afterwards: addresses, this browser's storage, its console, every table, every log`, null, async () => {
  const secret = [...new Set([...seenPasswords, ...chosen.filter((x) => x.length > 11)])]; if (secret.length < 120 || trail.length < 500) throw new Error("the check is blind");
  const look = (where, text) => { if (text.length < 50) throw new Error(`${where}: nothing to look at`); const k = secret.filter((s) => text.includes(s) || text.includes(encodeURIComponent(s)) || text.includes(Buffer.from(s).toString("base64").replace(/=+$/, ""))); if (k.length) throw new Error(`${k.length} passwords in ${where}`); };
  look("addresses, storage or console", trail.join("\n")); const run = (c, a) => { const r = spawnSync(c, a, { maxBuffer: 1 << 30 }); return `${r.stdout}${r.stderr}`; };
  look("the database", run("docker", ["exec", "supabase_db_sb", "pg_dump", "-U", "supabase_admin", "--data-only", "--inserts", "postgres"]));
  for (const c of ["auth", "db", "kong", "rest"]) look(`the log of ${c}`, run("docker", ["logs", "--since", "20m", `supabase_${c}_sb`])); if (process.env.QA_APP_LOG) look("the app's log", readFileSync(process.env.QA_APP_LOG, "utf8"));
  same([...cached], [], "answers that a cache may keep");
});
await browser.close(); if (problems.length) { bad++; console.log("FAIL  errors in the browser:", [...new Set(problems)].slice(0, 5)); }
if (!readdirSync(OUT).length) bad++;
console.log(`${n - Math.min(bad, n)}/${n} passed (${OUT})`); process.exit(bad ? 1 : 0);
