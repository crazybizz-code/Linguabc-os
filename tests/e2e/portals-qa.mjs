// The three login portals in a real browser: /signin, /business/login,
// /academic/login, /learn/login. All six roles, a Jamy administrator, several
// roles and centres, the wrong portal, addresses changed by hand, another
// centre's pages, two-step sign-in, invitations, a forgotten password, signing
// out, and phones. A portal must never decide what somebody may do.
// Local stack only (tests/e2e/local-stack.sh, the app on :3100). No AI.
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/portals-qa.mjs
import { createRequire } from "node:module";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const DB = process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
for (const x of [BASE, API]) if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(x)) throw new Error("local stack only");
if (!/@(localhost|127\.0\.0\.1):/.test(DB)) throw new Error("local database only");
const OUT = process.env.QA_OUT ?? "/tmp/portals-qa"; mkdirSync(OUT, { recursive: true });
const RUN = String(Date.now()).slice(-6), PASS = `Qa-${crypto.randomUUID()}`, opts = { auth: { persistSession: false } };
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, opts), P = {};
const must = async (q, what) => { const r = await q; if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const same = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const sql = (q) => execFileSync("psql", [DB, "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q]).toString().trim();
const at = (p) => { const u = new URL(p.url()); return u.pathname + u.search; };
let bad = 0, n = 0; const problems = [];
const browser = await chromium.launch();
async function page(o = {}) { const p = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, ...o })).newPage(); p.setDefaultTimeout(12000); p.on("pageerror", (e) => problems.push(e.message)); return p; }
async function step(name, fn) {
  n++; const open = []; const mine = async (o) => { const p = await page(o); open.push(p); return p; };
  try { await fn(mine); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 400)} ${open.map(at)}`); await open.at(-1)?.screenshot({ path: `${OUT}/fail-${n}.png`, fullPage: true }).catch(() => {}); }
  for (const p of open) await p.context().close();
}
const submit = async (p, who, password = PASS) => { await p.fill('[name="identifier"]', who); await p.fill('[name="password"]', password); await p.click('button[type="submit"]'); };
const enter = async (p, portal, who, q = "?lang=en") => { await p.goto(`${BASE}/${portal}/login${q}`); await submit(p, who); };
const signOut = async (p) => { await p.getByRole("button", { name: new RegExp(["Sign out", uz["Sign out"], ru["Sign out"]].join("|")) }).first().click(); };
const phoneOf = (d) => `+99894${d}${RUN}`, mail = (w) => `qa.door.${RUN}.${w}@linguabc.test`;

// ------------------------------------------------------------------ people
for (const [i, w] of ["owner", "admin", "academic", "mentor", "student", "parent", "ownerB", "multi", "jamy", "nobody", "twostep"].entries()) {
  await must(service.auth.admin.createUser({ email: mail(w), password: PASS, email_confirm: true, user_metadata: { full_name: `QA ${w}`, phone: `+9989${50 + i}0${RUN}` } }), w);
  P[w] = createClient(API, KEY, opts); await must(P[w].auth.signInWithPassword({ email: mail(w), password: PASS }), w);
}
// signing out in a page ends every session of the account, the ones here too
const again = async (w) => must(P[w].auth.signInWithPassword({ email: mail(w), password: PASS }), w);
const rpc = async (w, fn, a) => { if (signedOut) await again(w); return must(P[w].rpc(fn, a), `${w} ${fn}`); };
let signedOut = false;
const A = await rpc("owner", "create_center", { p_name: `Alpha ${RUN}`, p_slug: `qa-door-${RUN}-a`, p_owner_name: "QA owner" }), B = await rpc("ownerB", "create_center", { p_name: `Beta ${RUN}`, p_slug: `qa-door-${RUN}-b`, p_owner_name: "QA B" });
const person = async (by, center, who) => (await must(P[by].from("students").insert({ center_id: center, full_name: `Pupil of ${who}` }).select("id").single(), who)).id;
async function join(by, center, role, who, extra = {}) { const [m] = await rpc(by, "invite_member", { p_center: center, p_role: role, p_full_name: `QA ${who}`, ...extra }); await rpc(who, "accept_invite", { p_code: m.invite_code }); return m.membership_id; }
await join("owner", A, "admin", "admin"); await join("owner", A, "academic_manager", "academic"); await join("owner", A, "mentor", "mentor"); await join("owner", A, "admin", "twostep"); await join("owner", A, "mentor", "twostep");
const pupil = await person("owner", A, "A"), pupilB = await person("ownerB", B, "B"), pupilJoin = await person("owner", A, "join");
const guardian = async (by, c, s) => (await must(P[by].from("guardians").insert({ center_id: c, student_id: s, full_name: "G", phone: phoneOf(1) }).select("id").single(), "guardian")).id;
await join("owner", A, "student", "student", { p_student: pupil }); await join("owner", A, "parent", "parent", { p_guardian: await guardian("owner", A, pupil) });
// one person: academic manager and mentor in Alpha, mentor in Beta, a parent in Beta
const M = { academicA: await join("owner", A, "academic_manager", "multi"), mentorA: await join("owner", A, "mentor", "multi"), mentorB: await join("ownerB", B, "mentor", "multi"), parentB: await join("ownerB", B, "parent", "multi", { p_guardian: await guardian("ownerB", B, pupilB) }) };
sql(`insert into platform_admins (user_id) select id from auth.users where email = '${mail("jamy")}'`);

signedOut = true;
const WHO = { owner: ["business", "/dashboard"], admin: ["business", "/dashboard"], academic: ["academic", "/dashboard"], mentor: ["academic", "/today"], student: ["learn", "/student"], parent: ["learn", "/parent"] };
const NAME = { business: "Jamy Business", academic: "Jamy Academic", learn: "Jamy Learn" };
const TITLE = { business: "Run your centre", academic: "Lead the learning", learn: "Follow your progress" };

// ------------------------------------------------------------------- pages
await step("the website's Log in opens the choice of three portals, in the page's language, and each opens its login", async (mine) => {
  const p = await mine();
  for (const [lang, d] of [["uz", uz], ["ru", ru], ["en", {}]]) {
    const q = lang === "uz" ? "" : `?lang=${lang}`, t = (s) => d[s] ?? s;
    await p.goto(`${BASE}/${q}`); await p.locator('header a[href^="/signin"]').click(); await p.waitForURL(`${BASE}/signin${q}`); await p.getByRole("heading", { name: t("Choose your portal") }).waitFor();
    if (lang === "uz") await p.screenshot({ path: `${OUT}/signin.png` });
    for (const k of Object.keys(NAME)) {
      await p.goto(`${BASE}/signin${q}`); await p.getByRole("link", { name: new RegExp(NAME[k]) }).click(); await p.waitForURL(`${BASE}/${k}/login${q}`);
      await p.getByRole("heading", { name: t(TITLE[k]), level: 1 }).waitFor(); await p.getByText(t(k === "learn" ? "Login, phone or email" : "Email or phone")).waitFor();
      same(await p.title(), NAME[k], "title"); await p.screenshot({ path: `${OUT}/${k}-${lang}.png` });
    }
  }
});
await step("the language can be changed on each page, and a wrong password is explained in it", async (mine) => {
  const p = await mine(); await p.goto(`${BASE}/learn/login`); await p.getByRole("link", { name: "RU", exact: true }).click(); await p.getByRole("heading", { name: ru["Follow your progress"], level: 1 }).waitFor();
  await submit(p, mail("student"), "wrong-password"); await p.getByText(ru["Invalid email/phone or password."]).waitFor();
  await submit(p, "+998 00 000 00 00", "wrong-password"); await p.getByText(ru["Invalid email/phone or password."]).waitFor(); same(at(p), "/learn/login?lang=ru", "address");
});
await step("phones: no sideways scrolling, fields and buttons big enough, in three languages", async (mine) => {
  for (const width of [320, 390, 768]) { const p = await mine({ viewport: { width, height: 740 }, isMobile: width < 700, hasTouch: true });
    for (const lang of ["uz", "ru", "en"]) for (const path of ["/signin", "/business/login", "/academic/login", "/learn/login", "/forgot-password?from=learn"]) {
      await p.goto(`${BASE}${path}${path.includes("?") ? "&" : "?"}lang=${lang}`);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (over > 0) throw new Error(`${path} ${lang} ${width}: ${over}px too wide`);
      const small = await p.locator('main input:not([type="hidden"]), main button[type="submit"], main ul a').evaluateAll((x) => x.filter((e) => e.getBoundingClientRect().height < 40).length); same(small, 0, `${path} ${width}: small targets`);
      if (lang !== "en" && width < 700) await p.screenshot({ path: `${OUT}/m${width}-${path.replace(/\W+/g, "-")}-${lang}.png`, fullPage: true });
    } }
});

// ------------------------------------------------------------------- roles
for (const [who, [own, home]] of Object.entries(WHO)) await step(`${who}: in through ${NAME[own]}, out again to the same page; the other two explain and offer the right one`, async (mine) => {
  const p = await mine(); await enter(p, own, mail(who)); await p.waitForURL(`${BASE}${home}`);
  await p.goto(`${BASE}/${own}/login`); await p.waitForURL(`${BASE}${home}`);   // already signed in
  if (home === "/student" || home === "/parent") await p.goto(`${BASE}${home}/profile`);
  await signOut(p); await p.waitForURL(`${BASE}/${own}/login?lang=en`); await p.goto(`${BASE}${home}`); await p.waitForURL(`${BASE}/login?next=${encodeURIComponent(home)}`);
  for (const other of Object.keys(NAME).filter((k) => k !== own)) {
    const q = await mine(); await enter(q, other, mail(who)); await q.getByRole("heading", { name: "This account has no access here" }).waitFor(); same(new URL(q.url()).pathname, `/${other}/login`, "stays there");
    same(await q.getByRole("button", { name: /Continue in/ }).count(), 1, "one way on"); same(await q.locator('[name="password"]').count(), 0, "no form");
    if (who === "mentor") await q.screenshot({ path: `${OUT}/wrong-${other}.png` });
    await q.getByRole("button", { name: `Continue in ${NAME[own]}` }).click(); await q.waitForURL(`${BASE}${home}`);
  }
});
await step("the wrong portal gives nothing: pages, data and the database's role are the same as through the right one", async (mine) => {
  const seen = async (portal) => {
    const p = await mine(); await enter(p, portal, mail("student")); await (portal === "learn" ? p.waitForURL(`${BASE}/student`) : p.getByRole("button", { name: /Continue in/ }).waitFor());
    const pages = []; for (const x of ["/dashboard", "/payments", "/students", "/academic", "/finance", "/parent", "/today"]) { await p.goto(`${BASE}${x}`); pages.push(new URL(p.url()).pathname); }
    const jar = (await p.context().cookies()).filter((c) => /auth-token/.test(c.name)).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.value).join("").replace(/^base64-/, "");
    const c = createClient(API, KEY, { ...opts, global: { headers: { Authorization: `Bearer ${JSON.parse(Buffer.from(jar, "base64url")).access_token}` } } });
    const rows = {}; for (const t of ["students", "payments", "memberships", "groups", "centers", "expenses", "leads"]) rows[t] = (await c.from(t).select("id")).data?.length ?? "refused";
    return { pages, rows };
  };
  const right = await seen("learn"); same(new Set(right.pages).size, 1, `one home: ${right.pages}`); same([right.pages[0], right.rows.students, right.rows.centers], ["/student", 1, 1], "a student's view");
  same(await seen("business"), right, "business"); same(await seen("academic"), right, "academic");
});
await step("a changed form (portal, role, membership) and a forged cookie change nothing", async (mine) => {
  for (const portal of ["platform", "constructor", "owner"]) {
    const p = await mine(); await p.goto(`${BASE}/learn/login`); await p.evaluate((v) => { document.querySelector('[name="portal"]').value = v; const f = document.querySelector("form:has([name=identifier])"); for (const [k, x] of [["role", "owner"], ["membershipId", v]]) { const i = document.createElement("input"); i.name = k; i.value = x; i.type = "hidden"; f.append(i); } }, portal);
    await submit(p, mail("student")); await p.waitForURL(`${BASE}/student`);
  }
  const p = await mine(), owner = sql(`select id from memberships where center_id = '${A}' and role = 'owner'`);
  await p.context().addCookies([["jamy_membership", owner], ["jamy_portal", "business.en"]].map(([name, value]) => ({ name, value, url: BASE })));
  await enter(p, "learn", mail("student")); await p.waitForURL(`${BASE}/student`); await p.goto(`${BASE}/payments`); await p.waitForURL(`${BASE}/student`);
});
await step("only addresses on this site are followed after signing in, and each role still reaches only its pages", async (mine) => {
  for (const [next, want] of [["https://evil.example/x", "/dashboard"], ["//evil.example", "/dashboard"], ["/\\evil.example", "/dashboard"], ["/payments", "/payments"], ["/finance", "/dashboard"]]) {
    const p = await mine(); await enter(p, "business", mail("admin"), `?lang=en&next=${encodeURIComponent(next)}`); await p.waitForURL(`${BASE}${want}`);
  }
  const p = await mine(); await p.goto(`${BASE}/signin?lang=en&next=/schedule`); await p.getByRole("link", { name: /Jamy Academic/ }).click(); await p.waitForURL(/academic\/login/); await submit(p, mail("mentor")); await p.waitForURL(`${BASE}/schedule`);
});
await step("/academic is still a protected page beside its login; signed-out visitors go to /login with the way back", async (mine) => {
  const p = await mine(); for (const x of ["/academic", "/business", "/learn", "/student", "/platform", "/academic/loginx"]) { await p.goto(`${BASE}${x}`); same(at(p), `/login?next=${encodeURIComponent(x)}`, x); }
  await p.goto(`${BASE}/login?next=/academic`); await submit(p, mail("academic")); await p.waitForURL(`${BASE}/academic`);
});

// ----------------------------------------------------- several roles, centres
await step("several roles: the portal opens one of its own; the last one used there is kept; switching and centres as before", async (mine) => {
  const enter2 = async (q) => { const all = await q.context().cookies(); await q.context().clearCookies(); await q.context().addCookies(all.filter((c) => !/auth-token/.test(c.name))); await enter(q, "academic", mail("multi")); };
  const p = await mine(), active = async () => (await p.context().cookies()).find((c) => c.name === "jamy_membership")?.value;
  await enter(p, "academic", mail("multi")); await p.waitForURL(`${BASE}/dashboard`); same(await active(), M.academicA, "the highest role here");
  await p.goto(`${BASE}/learn/login?lang=en`); await p.getByRole("heading", { name: "You are signed in" }).waitFor(); await p.getByText(`Academic manager at Alpha ${RUN}`).waitFor(); await p.screenshot({ path: `${OUT}/choose.png` });
  await p.getByRole("button", { name: `Parent · Beta ${RUN}` }).click(); await p.waitForURL(`${BASE}/parent`); same(await active(), M.parentB, "parent in Beta");
  await p.goto(`${BASE}/academic/login?lang=en`); same(await p.getByRole("button", { name: /Continue in Jamy Academic/ }).count(), 3, "all academic roles, in both centres");
  same((await p.getByRole("button", { name: /Continue in/ }).allInnerTexts()).map((x) => x.split("\n").at(-1)).sort(), [`Academic manager · Alpha ${RUN}`, `Mentor · Alpha ${RUN}`, `Mentor · Beta ${RUN}`], "each with its centre");
  await p.getByRole("button", { name: new RegExp(`Mentor · Beta ${RUN}`) }).click(); await p.waitForURL(`${BASE}/today`); same(await active(), M.mentorB, "mentor in Beta");
  await p.goto(`${BASE}/business/login?lang=en`); await p.getByRole("heading", { name: "This account has no access here" }).waitFor(); same(await p.getByRole("button", { name: /Continue in/ }).count(), 4, "all four of theirs, none of anybody else's");
  await p.getByRole("button", { name: "Use another account" }).click(); await p.waitForURL(`${BASE}/business/login?lang=en`); await p.locator('[name="password"]').waitFor();
  await enter(p, "academic", mail("multi")); await p.waitForURL(`${BASE}/dashboard`); same(await active(), M.academicA, "signing out forgets the choice, as before");
  await p.context().addCookies([{ name: "jamy_membership", value: M.mentorB, url: BASE }]); await enter2(p); await p.waitForURL(`${BASE}/today`); same(await active(), M.mentorB, "the last centre, when the session had only run out");
  await p.goto(`${BASE}/students/${pupil}`); same((await p.locator("body").innerText()).includes("Pupil of A"), false, "Alpha's student while working in Beta");
});
await step("another centre stays closed whatever the portal", async (mine) => {
  for (const [who, portal] of [["ownerB", "business"], ["owner", "business"]]) { const p = await mine(); await enter(p, portal, mail(who)); await p.waitForURL(`${BASE}/dashboard`);
    await p.goto(`${BASE}/students/${who === "owner" ? pupilB : pupil}`); same(/Pupil of/.test(await p.locator("body").innerText()), false, `${who} sees the other centre`);
    await p.goto(`${BASE}/students/${who === "owner" ? pupil : pupilB}`); await p.getByText(/Pupil of/).first().waitFor(); }
});

// ------------------------------------------------------- Jamy, no centre, MFA
await step("a Jamy administrator reaches /platform from /login and from every portal; nobody else does", async (mine) => {
  for (const x of ["/login", "/business/login", "/academic/login", "/learn/login"]) { const p = await mine(); await p.goto(`${BASE}${x}`); await submit(p, mail("jamy")); await p.waitForURL(/\/platform/); if (x === "/learn/login") { await p.goto(`${BASE}/business/login`); await p.waitForURL(/\/platform/); await signOut(p); await p.waitForURL(`${BASE}/learn/login`); } }
  const p = await mine(); await enter(p, "business", mail("owner"), "?lang=en&next=/platform"); await p.waitForURL(`${BASE}/platform`); await p.getByText(/404|not found/i).first().waitFor();
  await rpc("owner", "invite_member", { p_center: A, p_role: "mentor", p_full_name: "QA jamy" }).then(([m]) => rpc("jamy", "accept_invite", { p_code: m.invite_code }));
  const q = await mine(); await enter(q, "learn", mail("jamy")); await q.getByRole("button", { name: "Continue in Jamy Academic" }).waitFor(); await q.getByRole("link", { name: "Jamy platform" }).click(); await q.waitForURL(/\/platform/);
});
await step("an account without a centre is told to open its invitation, not sent in circles", async (mine) => { const p = await mine(); await enter(p, "learn", mail("nobody")); const h = p.getByRole("heading", { name: "No workspace yet" }); await h.waitFor(); await p.goto(`${BASE}/learn/login`); await h.waitFor(); });
await step("two-step sign-in comes before anything the portal would show, and leads back to it", async (mine) => {
  await again("twostep"); const f = await must(P.twostep.auth.mfa.enroll({ factorType: "totp", friendlyName: "x" }), "enroll");
  const code = () => { const bits = [...f.totp.secret.replace(/=+$/, "")].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join(""), key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))), t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac("sha1", key).update(t).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); };
  await must(P.twostep.auth.mfa.challengeAndVerify({ factorId: f.id, code: code() }), "verify");
  const second = async (p) => { await p.waitForURL(/\/mfa\?next=/); same((await p.locator("body").innerText()).includes("Alpha"), false, "a centre's name before the code"); await p.goto(`${BASE}/dashboard`); await p.waitForURL(/\/mfa/); await p.goBack(); await p.waitForURL(/\/mfa\?next=/); await p.fill('[name="code"]', code()); await p.click('button[type="submit"]'); };
  const p = await mine(); await enter(p, "business", mail("twostep")); await second(p); await p.waitForURL(`${BASE}/dashboard`);
  const q = await mine(); await enter(q, "academic", mail("twostep")); await second(q); await q.getByRole("button", { name: /Continue in Jamy Academic/ }).click(); await q.waitForURL(`${BASE}/today`);
  const r = await mine(); await enter(r, "learn", mail("twostep")); await second(r); await r.getByRole("heading", { name: "This account has no access here" }).waitFor();
});

// --------------------------------------------- what was there before, still is
await step("the old /login: every role lands where it did, and signs out to /login", async (mine) => {
  for (const [who, [, home]] of Object.entries(WHO)) { const p = await mine(); await p.goto(`${BASE}/login`); await submit(p, mail(who)); await p.waitForURL(`${BASE}${home}`); if (/student|parent/.test(home)) await p.goto(`${BASE}${home}/profile`); await signOut(p); await p.waitForURL(`${BASE}/login`); }
  const p = await mine(); await p.goto(`${BASE}/login`); await p.getByRole("link", { name: "Choose your portal" }).click(); await p.waitForURL(`${BASE}/signin?lang=en`);
});
const phone = phoneOf(7); let link;
await step("joining by invitation with a phone number, then in through the portal with that number", async (mine) => {
  const [m] = await rpc("admin", "invite_member", { p_center: A, p_role: "student", p_full_name: "Joiner", p_student: pupilJoin }); const p = await mine();
  await p.goto(`${BASE}/join?code=${m.invite_code}`); await p.fill('[name="phone"]', phone); await p.fill('[name="password"]', PASS); await p.fill('[name="confirm"]', PASS); await p.click('button[type="submit"]'); await p.waitForURL(`${BASE}/student`);
  const q = await mine(); await enter(q, "learn", phone.replace(/(\d{3})(\d{2})(\d{2})$/, " $1-$2-$3")); await q.waitForURL(`${BASE}/student`);
});
await step("somebody with an account opens an invitation: from /login, and from a portal that is not theirs yet", async (mine) => {
  const invite = async () => (await rpc("owner", "invite_member", { p_center: A, p_role: "mentor", p_full_name: "x" }))[0].invite_code;
  const code = await invite(), p = await mine(); await p.goto(`${BASE}/join?code=${code}`); await p.getByRole("link", { name: "Log in" }).click(); await submit(p, mail("student")); await p.waitForURL(`${BASE}/join?code=${code}`);
  const q = await mine(); await enter(q, "academic", mail("parent"), `?lang=en&next=${encodeURIComponent(`/join?code=${code}`)}`); await q.waitForURL(`${BASE}/join?code=${code}`); await q.locator('button[type="submit"]').first().waitFor();
  await q.goto(`${BASE}/register`); await q.locator('[name="center"]').waitFor();
});
await step("forgotten password: from the portal in its language and back; the emailed link; the new password at the portal", async (mine) => {
  const p = await mine(); await p.goto(`${BASE}/business/login?lang=ru`); await p.getByRole("link", { name: ru["Forgot?"] }).click(); await p.waitForURL(/forgot-password\?from=business&lang=ru/); await p.getByRole("heading", { name: ru["Reset password"] }).waitFor(); await p.screenshot({ path: `${OUT}/forgot-ru.png` });
  await p.fill('[name="email"]', mail("admin")); await p.click('button[type="submit"]'); await p.getByText(ru["Check your inbox"]).waitFor(); await p.getByRole("link", { name: ru["Back to log in"] }).click(); await p.waitForURL(`${BASE}/business/login?lang=ru`);
  link = (await must(service.auth.admin.generateLink({ type: "recovery", email: mail("admin") }), "link")).properties.hashed_token;
  const q = await mine(), NEW = `New-${PASS}`; await q.goto(`${BASE}/auth/confirm?type=recovery&token_hash=${link}`); await q.getByRole("button", { name: "Continue" }).click(); await q.waitForURL((u) => !u.pathname.startsWith("/auth/")); same(new URL(q.url()).pathname.replace("/login", "/reset-password"), "/reset-password", "the link");
  await q.goto(`${BASE}/reset-password`);   // `next start -H 0.0.0.0` sends the redirect to 0.0.0.0, where the cookie isn't
  await q.fill('[name="password"]', NEW); await q.fill('[name="confirm"]', NEW); await q.click('button[type="submit"]'); await q.waitForURL(`${BASE}/dashboard`);
  await p.goto(`${BASE}/business/login?lang=en`); await submit(p, mail("admin")); await p.getByText("Invalid email/phone or password.").waitFor(); await submit(p, mail("admin"), NEW); await p.waitForURL(`${BASE}/dashboard`);
});
await step("a session ended elsewhere: the portal shows its form again; other tabs follow a sign-out", async (mine) => {
  const p = await mine(); await enter(p, "learn", mail("parent")); await p.waitForURL(`${BASE}/parent`); const other = await p.context().newPage(); await other.goto(`${BASE}/parent/payments`);
  await p.goto(`${BASE}/parent/profile`); await signOut(p); await p.waitForURL(`${BASE}/learn/login?lang=en`); await other.waitForURL(/\/login/);
  await enter(p, "learn", mail("parent")); await p.waitForURL(`${BASE}/parent`); sql(`delete from auth.sessions where user_id = (select id from auth.users where email = '${mail("parent")}')`);
  await p.goto(`${BASE}/learn/login?lang=en`); await p.locator('[name="password"]').waitFor(); await submit(p, mail("parent")); await p.waitForURL(`${BASE}/parent`);
});
await step("the session ends while the page is open: the bell and the chat badge ask in the background and break nothing", async (mine) => {
  const p = await mine(); await enter(p, "learn", mail("parent")); await p.waitForURL(`${BASE}/parent`); await p.waitForLoadState("networkidle"); const before = problems.length; await p.context().clearCookies();
  const asked = []; p.on("request", (r) => { if (r.method() === "POST") asked.push(r.url()); }); await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await p.waitForTimeout(2500);
  if (!asked.length) throw new Error("nothing was asked"); if (problems.length > before) throw new Error(`in the browser: ${problems.slice(before)}`);
});
await browser.close(); if (problems.length) { bad++; console.log("FAIL  errors in the browser:", [...new Set(problems)].slice(0, 5)); }
console.log(`${n - Math.min(bad, n)}/${n} passed (${OUT})`); process.exit(bad ? 1 : 0);
