// Signed-in browser QA of role separation P1 (docs/ROLE-SEPARATION.md),
// against the LOCAL stack only. Run it right after tests/e2e/assessment-qa.mjs:
// it signs in as the people that script created (qa.*@linguabc.test) and
// checks, per role: where they land, what the menu offers, which pages send
// them away, the owner's own Mentor / Academic manager membership with the
// role switcher, and the separate Jamy platform area. Screenshots of every
// dashboard go to QA_SHOTS (docs/p1-screens by default).
import { createRequire } from "node:module";
const { chromium } = process.env.PW_MODULE ? await import(process.env.PW_MODULE).then((m) => (m.chromium ? m : m.default)) : createRequire(import.meta.url)("playwright");
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";

const BASE = process.env.QA_BASE ?? "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) throw new Error("local stack only");
const DB_URL = process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!/@(127\.0\.0\.1|localhost):/.test(DB_URL)) throw new Error("local database only");
const sql = (q) => execFileSync("psql", [DB_URL, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const OUT = process.env.QA_OUT ?? "/tmp/lg-roles-qa";
const SHOTS = process.env.QA_SHOTS ?? "docs/p1-screens";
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
const path = (page) => new URL(page.url()).pathname;
const expectPath = (page, re) => { if (!re.test(path(page))) throw new Error(`at ${path(page)}, expected ${re}`); };
const menu = async (page) => [...new Set(await page.locator("aside a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href"))))];

const browser = await chromium.launch();
const desktop = () => browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
const phone = () => browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

async function signIn(context, email) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill('input[name="identifier"]', email);
  await page.fill('input[name="password"]', PASS);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  return page;
}
/** Each forbidden page must send the role back to its home (or 404 for /platform). */
async function refused(page, home, paths) {
  const where = [];
  for (const p of paths) {
    const res = await page.goto(`${BASE}${p}`);
    // a redirect from a page that has started streaming finishes in the browser
    await page.waitForURL((u) => u.pathname !== p, { timeout: 15000 }).catch(() => {});
    await page.waitForLoadState("networkidle").catch(() => {});
    const at = path(page);
    if (at === p) throw new Error(`${p} opened (status ${res?.status()})`);
    where.push(`${p}→${at}`);
    if (home && at !== home) throw new Error(`${p} went to ${at}, not ${home}`);
  }
  return where.join(", ");
}

// ------------------------------------------------------------------ owner
const owner = await signIn(await desktop(), "qa.owner@linguabc.test");
await step("owner", "lands on the owner overview with business, centre and academic summary", async () => {
  expectPath(owner, /^\/dashboard$/);
  await owner.getByText(Tin("Academic summary")).first().waitFor({ timeout: 10000 });
  await owner.getByText(Tin("AI this month")).first().waitFor();
  await shot(owner, "01-owner-dashboard");
});
await step("owner", "menu: business, centre, academic overview; no teaching pages", async () => {
  const m = await menu(owner);
  for (const h of ["/finance", "/academic", "/ai-usage", "/leads", "/payroll"]) if (!m.includes(h)) throw new Error(`menu lacks ${h}`);
  for (const h of ["/homework", "/today", "/attendance", "/mocks"]) if (m.includes(h)) throw new Error(`menu has ${h}`);
  if (m.includes("/platform")) return `menu: ${m.length} links, plus the Jamy platform link (qa.owner is a Jamy admin locally)`;
  return `menu: ${m.length} links`;
});
await step("owner", "academic overview (read-only) and AI usage open", async () => {
  await owner.goto(`${BASE}/academic`); expectPath(owner, /^\/academic$/); await shot(owner, "02-owner-academic");
  await owner.goto(`${BASE}/ai-usage`); expectPath(owner, /^\/ai-usage$/);
  await owner.getByText(Tin("AI marking plan")).first().waitFor({ timeout: 10000 });
  await shot(owner, "03-owner-ai-usage");
});
await step("owner", "teaching pages send the owner role back to the overview", async () =>
  refused(owner, "/dashboard", ["/today", "/homework/new", "/homework/new/ai"]));

// ------------------------------------------------------------------ owner who teaches: own Mentor membership + role switcher
await step("owner", "Staff page offers 'I teach classes too'; it adds a Mentor membership and opens Today", async () => {
  await owner.goto(`${BASE}/staff`);
  await shot(owner, "04-owner-staff-own-roles");
  await owner.getByRole("button", { name: Tin("I teach classes too") }).click();
  await owner.waitForURL(/\/today/, { timeout: 20000 });
  const n = sql("select count(*) from memberships m join auth.users u on u.id = m.user_id where u.email = 'qa.owner@linguabc.test' and m.role in ('owner','mentor') and m.status = 'active'");
  if (n !== "2") throw new Error(`${n} memberships`);
  await shot(owner, "05-owner-as-mentor-today");
  return "owner + mentor memberships in the same centre";
});
await step("owner", "as Mentor: the menu is the mentor's, and the owner's pages are closed", async () => {
  const m = await menu(owner);
  if (m.includes("/finance") || m.includes("/dashboard")) throw new Error(`mentor menu has owner pages: ${m.join(",")}`);
  return refused(owner, "/today", ["/dashboard", "/finance", "/payments"]);
});
await step("owner", "role switcher goes back to Owner", async () => {
  await owner.goto(`${BASE}/today`);
  const sw = owner.getByRole("combobox", { name: Tin("Switch role") }).first();
  const opts = await sw.locator("option").allInnerTexts();
  const k = opts.findIndex((o) => Tin("Owner").test(o));
  if (k < 0) throw new Error(`options: ${opts.join(" | ")}`);
  await sw.selectOption({ index: k });
  await owner.waitForURL(/\/dashboard/, { timeout: 20000 });
  return `options: ${opts.join(" | ")}`;
});
await step("owner", "also adds Academic manager; the switcher lists three roles", async () => {
  await owner.goto(`${BASE}/staff`);
  await owner.getByRole("button", { name: Tin("I lead the academic side too") }).click();
  await owner.waitForURL(/\/dashboard/, { timeout: 20000 });
  await owner.getByText(Tin("Academic department")).first().waitFor({ timeout: 10000 });
  const opts = await owner.getByRole("combobox", { name: Tin("Switch role") }).first().locator("option").allInnerTexts();
  if (opts.length !== 3) throw new Error(`options: ${opts.join(" | ")}`);
  await owner.locator("header, aside").first().screenshot({ path: `${SHOTS}/06-role-switcher.png` }).catch(() => {});
  const sw = owner.getByRole("combobox", { name: Tin("Switch role") }).first();
  await sw.selectOption({ index: opts.findIndex((o) => Tin("Owner").test(o)) });
  await owner.waitForURL(/\/dashboard/, { timeout: 20000 });
  await owner.getByText(Tin("Academic summary")).first().waitFor({ timeout: 10000 });
  return `options: ${opts.join(" | ")}`;
});
await step("owner", "a cookie naming someone else's membership is ignored", async () => {
  const other = sql("select m.id from memberships m join auth.users u on u.id = m.user_id where u.email = 'qa.mentor@linguabc.test' limit 1");
  await owner.context().addCookies([{ name: "jamy_membership", value: other, url: BASE }]);
  await owner.goto(`${BASE}/`);
  await owner.waitForLoadState("networkidle").catch(() => {});
  if (/QA Mentor/.test(await owner.locator("aside").innerText())) throw new Error("acting as the other person");
  return `landed on ${path(owner)}`;
});

// ------------------------------------------------------------------ admin
const admin = await signIn(await desktop(), "qa.admin@linguabc.test");
await step("admin", "lands on the operations overview: lessons, leads, money, invitations", async () => {
  expectPath(admin, /^\/dashboard$/);
  await admin.getByText(Tin("Today's lessons")).first().waitFor({ timeout: 10000 });
  await admin.getByText(Tin("Leads to call")).first().waitFor();
  await shot(admin, "07-admin-dashboard");
});
await step("admin", "academic results are read-only; no authoring, approving or marking", async () => {
  await admin.goto(`${BASE}/academic`); expectPath(admin, /^\/academic$/); await shot(admin, "08-admin-academic-readonly");
  const m = await menu(admin);
  for (const h of ["/finance", "/ai-usage", "/today"]) if (m.includes(h)) throw new Error(`menu has ${h}`);
  return refused(admin, "/dashboard", ["/finance", "/ai-usage", "/homework/new", "/homework/new/ai", "/today"]);
});
await step("admin", "the Jamy platform area is not found for a centre admin", async () => {
  await admin.goto(`${BASE}/dashboard`);
  await admin.waitForLoadState("networkidle").catch(() => {});
  const res = await admin.goto(`${BASE}/platform`);
  if (res?.status() !== 404) throw new Error(`status ${res?.status()}`);
  if (await admin.getByText(Tin("Jamy platform admin")).count()) throw new Error("platform shell shown");
  const old = await admin.goto(`${BASE}/admin/ai`);
  if (!/^\/platform\/ai$/.test(path(admin)) || old?.status() !== 404) throw new Error(`old link: ${path(admin)} ${old?.status()}`);
  return "404; /admin/ai redirects to /platform/ai, which is also 404";
});

// ------------------------------------------------------------------ academic manager
const am = await signIn(await desktop(), "qa.am@linguabc.test");
await step("academic_manager", "lands on the academic department overview", async () => {
  expectPath(am, /^\/dashboard$/);
  await am.getByText(Tin("Academic department")).first().waitFor({ timeout: 10000 });
  await am.getByText(Tin("Marking queue by mentor")).first().waitFor();
  await shot(am, "09-academic-manager-dashboard");
});
await step("academic_manager", "no money or lead pages", async () => {
  const m = await menu(am);
  for (const h of ["/payments", "/finance", "/leads", "/payroll"]) if (m.includes(h)) throw new Error(`menu has ${h}`);
  return refused(am, "/dashboard", ["/payments", "/finance", "/leads", "/ai-usage", "/reports"]);
});

// ------------------------------------------------------------------ mentor
const mentor = await signIn(await desktop(), "qa.mentor@linguabc.test");
await step("mentor", "lands on Today, not the centre overview", async () => {
  expectPath(mentor, /^\/today$/);
  await shot(mentor, "10-mentor-today");
});
await step("mentor", "centre and money pages send the mentor back to Today", async () =>
  refused(mentor, "/today", ["/dashboard", "/payments", "/finance", "/academic", "/staff", "/leads", "/ai-usage"]));

// ------------------------------------------------------------------ student and parent portals
const student = await signIn(await phone(), "qa.student@linguabc.test");
await step("student", "lands in the student portal; staff pages stay closed", async () => {
  expectPath(student, /^\/student/);
  await shot(student, "11-student-portal");
  for (const p of ["/dashboard", "/today", "/academic", "/platform"]) {
    await student.goto(`${BASE}${p}`);
    if (path(student) === p && (await student.locator("aside a[href='/dashboard']").count())) throw new Error(`${p} opened`);
  }
});
const parent = await signIn(await phone(), "qa.parent@linguabc.test");
await step("parent", "lands in the parent portal; staff pages stay closed", async () => {
  expectPath(parent, /^\/parent/);
  await shot(parent, "12-parent-portal");
  for (const p of ["/dashboard", "/today", "/academic"]) {
    await parent.goto(`${BASE}${p}`);
    if (path(parent) === p) throw new Error(`${p} opened`);
  }
});

// ------------------------------------------------------------------ Jamy platform admin
await step("jamy", "platform area: own shell, every platform page opens", async () => {
  await owner.goto(`${BASE}/platform`);
  await owner.getByText(Tin("Jamy platform admin")).first().waitFor({ timeout: 10000 });
  await shot(owner, "13-platform-overview");
  for (const p of ["/platform/ai", "/platform/tests", "/platform/podcasts"]) {
    const res = await owner.goto(`${BASE}${p}`);
    if (res?.status() !== 200 || path(owner) !== p) throw new Error(`${p}: ${res?.status()} at ${path(owner)}`);
  }
  await shot(owner, "14-platform-podcasts");
  await owner.goto(`${BASE}/platform/ai`);
  await shot(owner, "15-platform-ai");
  // the centre's sidebar is not part of the platform shell
  if (await owner.getByText(Tin("Academic summary")).count()) throw new Error("centre content inside the platform");
});
await step("jamy", "a Jamy admin with no centre membership lands on /platform", async () => {
  const env = Object.fromEntries(readFileSync(process.env.QA_ENV ?? "/tmp/jamy-e2e/env.e2e", "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(env.NEXT_PUBLIC_SUPABASE_URL)) throw new Error("local stack only");
  // setup (local only): a user without any centre, made a Jamy admin
  const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST", headers: { apikey: env.SUPABASE_SECRET_KEY, authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ email: "qa.jamy@linguabc.test", password: PASS, email_confirm: true, user_metadata: { full_name: "QA Jamy" } }),
  });
  if (!r.ok && r.status !== 422) throw new Error(`create user: ${r.status}`);
  sql("insert into platform_admins (user_id) select id from auth.users where email = 'qa.jamy@linguabc.test' on conflict do nothing");
  const jamy = await signIn(await desktop(), "qa.jamy@linguabc.test");
  await jamy.goto(`${BASE}/`);
  await jamy.waitForURL(/\/platform/, { timeout: 20000 });
  await shot(jamy, "16-platform-admin-no-centre");
  const res = await jamy.goto(`${BASE}/dashboard`);
  return `/ → ${path(jamy)} … /dashboard → ${path(jamy)} (${res?.status()})`;
});

writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed; screenshots in ${SHOTS}`);
await browser.close();
process.exit(failed.length ? 1 : 0);
