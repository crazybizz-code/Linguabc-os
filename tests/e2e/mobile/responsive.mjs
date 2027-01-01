// Every page of every role on seven screen widths, on a LOCAL stack with
// realistic data (docs/MOBILE.md): nothing past the edge of the screen, no
// letters small enough to make an iPhone zoom, no cut words in the menu,
// nothing under the bar, and a menu that reaches every page the desktop has.
//   node --no-warnings tests/e2e/mobile/responsive.mjs
//   QA_BASE=http://localhost:3110 QA_REPORT=1 …   (another build: lists, does not judge)
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { mobileMenu } from "../../../src/lib/auth/nav.ts";
import { canOpen } from "../../../src/lib/auth/access.ts";
import { PORTAL_NAV } from "../../../src/lib/portal/nav.ts";
import { PRACTICE_OPEN } from "../../../src/lib/portal/practice.ts";   // closed: the page answers "not found" and no menu names it
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.QA_BASE ?? "http://localhost:3100", REPORT = !!process.env.QA_REPORT, PASS = "Qa-pass-12345";
if (!/^http:\/\/(localhost|127\.0\.0\.1):/.test(BASE)) throw new Error("local stack only");
const OUT = `${process.env.QA_OUT ?? "/tmp/jamy-mobile-qa"}/`; mkdirSync(OUT, { recursive: true });
const WIDTHS = (process.env.QA_WIDTHS ?? "320,360,375,390,414,430,768").split(",").map(Number), SHOTS = (process.env.QA_SHOTS ?? "390").split(",").map(Number);
const LOCALES = (process.env.QA_LOCALES ?? "uz").split(",");
const sql = (q) => execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-qtA", "-c", q], { encoding: "utf8" }).trim();
const PEOPLE = { owner: "owner", admin: "admin", academic_manager: "am", mentor: "mentor", student: "student", parent: "parent" };
const PART = process.env.QA_PART ?? "pages,menu";
const ROLES = (process.env.QA_ROLES ?? Object.keys(PEOPLE).join(",")).split(",");

// ------------------------------------------------ which pages
const app = new URL("../../../src/app/", import.meta.url).pathname;
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(`${dir}/${f.name}`) : f.name === "page.tsx" ? [dir] : []));
const pages = (g) => walk(app + g).map((d) => d.slice((app + g).length) || "/");
const C = sql("select center_id from memberships m join auth.users u on u.id=m.user_id where u.email='qa.mentor@linguabc.test'");
const MENTOR = `(select m.id from memberships m join auth.users u on u.id=m.user_id where u.email='qa.mentor@linguabc.test')`;
const ME = `(select s.id from students s join memberships m on m.id=s.membership_id join auth.users u on u.id=m.user_id where u.email='qa.student@linguabc.test')`;
const mine = `select g.id from groups g join enrollments e on e.group_id=g.id where g.mentor_id=${MENTOR} and e.student_id=${ME} order by g.name`;
const group = sql(`${mine} limit 1`);
const hw = sql(`select h.id from homework h join submissions s on s.homework_id=h.id where s.student_id=${ME} order by s.status desc, h.id limit 1`);
const ID = {
  "/students/[id]": sql(`select ${ME}`), "/groups/[id]": group, "/homework/[id]": hw,
  "/attendance/[lessonId]": sql(`select id from lessons where group_id='${group}' and status='held' order by starts_at desc limit 1`),
  "/mocks/[id]": sql(`select id from mock_sessions where group_id='${group}' and status='completed' limit 1`),
  "/leads/[id]": sql(`select id from leads where center_id='${C}' limit 1`),
  "/homework/assignments/[id]": sql(`select assignment_id from homework where id='${hw}'`),
  "/payments/receipt/[id]": sql(`select id from payments where center_id='${C}' limit 1`),
  "/chat/[id]": sql(`select id from chat_threads where group_id='${group}'`), "/student/chat/[id]": sql(`select id from chat_threads where group_id='${group}'`),
  "/student/homework/[id]": hw, "/branches/[id]": sql(`select id from branches where center_id='${C}' limit 1`), "/groups/[id]/materials": group,
  "/student/materials/[id]": sql(`select m.id from learning_materials m join learning_units u on u.id=m.unit_id where u.group_id='${group}' limit 1`),
  "/parent/receipt/[id]": sql(`select id from payments where student_id=${ME} limit 1`), "/homework/library/[id]": sql("select id from library_items limit 1"),
  "/homework/library/tests/[id]": sql("select id from library_tests limit 1"), "/mocks/tests/[id]": sql("select id from library_tests limit 1"), "/student/practice/[id]": sql("select id from library_items limit 1"),
};
const skipped = new Set();
const fill = (p) => { if (!p.includes("[")) return p; const id = ID[p] ?? (p.startsWith("/chat/") ? ID["/chat/[id]"] : p.startsWith("/student/chat/") ? ID["/chat/[id]"] : undefined); if (!id) { skipped.add(p); return null; } return p.replace(/\[[^\]]+\]/, id); };
const TABS = ["overview", "progress", "payments", "attendance", "parents"].map((t) => `${`/students/${ID["/students/[id]"]}`}?tab=${t}`);
const staff = [...pages("(staff)").map(fill).filter(Boolean), ...TABS, "/groups?tab=courses"], portal = pages("(portal)").map(fill).filter(Boolean);
const forRole = (r) => (r === "student" || r === "parent" ? portal.filter((p) => (p === `/${r}` || p.startsWith(`/${r}/`)) && (PRACTICE_OPEN || !p.startsWith("/student/practice"))) : staff.filter((p) => canOpen(r, p)));

// ------------------------------------------------ what a page must be
const look = (W) => {
  const vis = (e) => { if (!e.checkVisibility()) return false; const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.clipPath === "none"; };
  const holder = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === "auto" || o === "scroll") return "scroll"; if (o === "hidden" || o === "clip") return getComputedStyle(a).textOverflow === "ellipsis" ? "scroll" : "cut"; } return "page"; };
  const past = { page: new Set(), cut: new Set(), scroll: new Set() };
  for (const e of document.querySelectorAll("body *")) {
    if (e.closest("svg, [data-nextjs-toast]") || !vis(e)) continue;
    const r = e.getBoundingClientRect();
    if ((r.right > W + 1 || r.left < -1) && (!e.children.length || ["INPUT", "BUTTON", "A", "SELECT", "TEXTAREA"].includes(e.tagName))) past[holder(e)].add(`${e.tagName}:${(e.innerText || e.className || "").toString().trim().slice(0, 28)}`);
  }
  const fields = [...document.querySelectorAll('input:not([type=hidden],[type=checkbox],[type=radio],[type=range],[type=file]),select,textarea')].filter(vis);
  const bar = document.querySelector("[data-tabbar]") ?? [...document.querySelectorAll("nav")].find((n) => getComputedStyle(n).position === "fixed");
  const labels = [...(bar?.querySelectorAll("span,a") ?? [])].filter((s) => !s.children.length && s.textContent.trim() && vis(s));
  const slotCut = labels.filter((s) => { const r = s.getBoundingClientRect(), b = s.closest("li").getBoundingClientRect(); return s.scrollWidth > s.clientWidth + 1 && getComputedStyle(s).overflow === "hidden" || r.left < b.left - 1 || r.right > b.right + 1 || r.bottom > innerHeight + 1; }).map((s) => s.textContent.trim());
  const small = [...document.querySelectorAll("main button, main a, main select, header button, header a")].filter((e) => vis(e) && getComputedStyle(e).display !== "inline" && !e.closest("label")).filter((e) => e.getBoundingClientRect().height < 32);
  window.scrollTo(0, document.documentElement.scrollHeight);
  const boxed = (e) => { for (let a = e; a && a.tagName !== "MAIN"; a = a.parentElement) if (getComputedStyle(a).overflowY !== "visible" && a.scrollHeight > a.clientHeight + 1 || a.tagName === "OPTION") return true; return false; };
  const last = Math.max(0, ...[...document.querySelectorAll("main *")].filter((e) => vis(e) && !e.children.length && !boxed(e)).map((e) => e.getBoundingClientRect().bottom));
  const under = bar && vis(bar) ? Math.round(last - bar.getBoundingClientRect().top) : 0;
  window.scrollTo(0, 0);
  return { over: document.documentElement.scrollWidth - W, page: [...past.page].slice(0, 4), cut: [...past.cut].slice(0, 4), scroll: past.scroll.size, small: small.length, smallSeen: [...new Set(small.map((e) => `${e.tagName} ${Math.round(e.getBoundingClientRect().height)} ${(e.innerText || e.getAttribute("aria-label") || "").trim().slice(0, 18)}`))].slice(0, 4),
    zoom: fields.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length, slotCut, under, bar: !!bar, error: /Application error|went wrong|couldn.t load|This page couldn/i.test(document.body.innerText) };
};

const browser = await chromium.launch();
const found = [], bad = (role, path, w, what) => found.push({ role, path, w, what });
const rows = [], shots = [];
const ctx = {};
await Promise.all(ROLES.map(async (role) => {
  ctx[role] = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx[role].newPage();
  await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', `qa.${PEOPLE[role]}@linguabc.test`); await p.fill('input[name="password"]', PASS);
  await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 }); await p.close();
}));
for (const locale of LOCALES) {
  sql(`update profiles set locale='${locale}' where id in (select id from auth.users where email like 'qa.%@linguabc.test')`);
  const jobs = !PART.includes("pages") ? [] : ROLES.flatMap((role) => forRole(role).map((path) => [role, path]));
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job; (job = jobs.shift());) {
      const [role, path] = job, page = await ctx[role].newPage(); const errors = [];
      page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 120)));
      try {
        const res = await page.goto(BASE + path, { waitUntil: "load", timeout: 30000 }); await page.waitForTimeout(350);
        const at = new URL(page.url()).pathname, want = path.split("?")[0];
        if (res.status() >= 400) bad(role, path, 0, `status ${res.status()}`);
        if (at !== want) { rows.push({ role, path, locale, redirected: at }); continue; }
        for (const w of WIDTHS) {
          await page.setViewportSize({ width: w, height: w < 340 ? 568 : w === 768 ? 1024 : 844 }); await page.waitForTimeout(60);
          const x = await page.evaluate(look, w); rows.push({ role, path, locale, w, ...x });
          if (x.over > 1 || x.page.length) bad(role, path, w, `past the edge by ${x.over}: ${x.page.join(" | ")}`);
          if (x.cut.length) bad(role, path, w, `cut off: ${x.cut.join(" | ")}`);
          if (x.zoom) bad(role, path, w, `${x.zoom} fields make an iPhone zoom`);
          if (x.slotCut.length) bad(role, path, w, `menu words cut: ${x.slotCut.join(", ")}`);
          if (x.under > 1) bad(role, path, w, `${x.under}px under the bar`);
          if (x.error) bad(role, path, w, "error page");
          if (!x.bar && !/receipt/.test(path)) bad(role, path, w, "no bar");
          if (SHOTS.includes(w)) { const f = `${role}${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "id").replace(/[^a-z0-9]+/gi, "_")}-${w}-${locale}.png`; await page.screenshot({ path: OUT + f }); shots.push(f); }
        }
        for (const e of errors) if (!/Hydration|#418/.test(e) || REPORT === false) bad(role, path, 0, `script error: ${e}`);
      } catch (e) { bad(role, path, 0, String(e.message).split("\n")[0].slice(0, 160)); } finally { await page.close(); }
    }
  }));
  // ---------------------------------------------- every form that opens over a page
  // Presses every button of every page; whatever would write is stopped here, so nothing changes.
  if (!REPORT && PART.includes("dialogs")) {
    const opened = {}, lost = [], todo = ROLES.flatMap((role) => forRole(role).map((path) => [role, path]));
    await Promise.all(Array.from({ length: 5 }, async () => {
      for (let job; (job = todo.shift());) {
        const [role, path] = job, page = await ctx[role].newPage(); page.setDefaultTimeout(3000);
        await page.route("**/*", (r) => (r.request().method() === "GET" ? r.continue() : r.abort()));
        try {
          await page.goto(BASE + path, { waitUntil: "load", timeout: 30000 }); await page.waitForTimeout(300);
          // one of each: a hundred rows with the same button open the same form
          const url = page.url(), names = await page.evaluate(() => [...new Set([...document.querySelectorAll("main button")].filter((e) => e.checkVisibility() && !e.disabled).map((e) => (e.innerText || e.ariaLabel || e.title || "").trim()))]);
          const press = (name) => page.evaluate((x) => { const e = [...document.querySelectorAll("main button")].find((b) => b.checkVisibility() && !b.disabled && (b.innerText || b.ariaLabel || b.title || "").trim() === x); e?.click(); return !!e; }, name);
          for (const [i, name] of names.entries()) {
            // a press can change the page (a switch, an opened part): then start from the page as it was
            if (page.url() !== url || !(await press(name))) { await page.goto(url, { waitUntil: "load" }); await page.waitForTimeout(400); if (!(await press(name))) { lost.push(`${role} ${path} "${name}"`); continue; } }
            await page.waitForTimeout(100);
            const d = page.locator("dialog[open]").last(); if (!(await d.count())) continue;
            opened[role] = (opened[role] ?? 0) + 1;
            for (const w of [320, 390, 768]) {
              const H = w === 320 ? 568 : w === 768 ? 1024 : 844; await page.setViewportSize({ width: w, height: H }); await page.waitForTimeout(40);
              const wrong = await d.evaluate((el, [W, H]) => {
                const out = [], box = el.getBoundingClientRect(); if (box.left < -1 || box.right > W + 1 || box.top < -1 || box.bottom > H + 1) out.push(`the sheet does not fit: ${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}`);
                for (const e of el.querySelectorAll("*")) { if (!e.checkVisibility() || e.closest("svg")) continue; const r = e.getBoundingClientRect(); if (r.width > 1 && (r.right > box.right + 1 || r.left < box.left - 1) && (!e.children.length || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.tagName))) out.push(`past the edge: ${e.tagName} ${(e.innerText || e.name || "").slice(0, 24)}`); }
                for (const e of el.querySelectorAll("input:not([type=hidden],[type=checkbox],[type=radio],[type=file],[type=range]),select,textarea")) if (e.checkVisibility() && parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`zooms: ${e.name}`);
                for (const e of el.querySelectorAll("button")) if (e.checkVisibility()) { e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); if (r.bottom > H + 1 || r.top < -1) out.push(`cannot be reached: ${e.innerText.slice(0, 24)}`); }
                return [...new Set(out)].slice(0, 4);
              }, [w, H]);
              for (const x of wrong) bad(role, path, w, `"${name.slice(0, 30)}" ${x}`);
              if (w === 390) await page.screenshot({ path: `${OUT}dialog-${role}${path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "id").replace(/[^a-z0-9]+/gi, "_")}-${i}.png` });
            }
            await page.setViewportSize({ width: 390, height: 844 }); await page.keyboard.press("Escape"); await d.waitFor({ state: "hidden" }).catch(() => page.goto(url));
          }
        } catch (e) { bad(role, path, 0, `dialogs: ${String(e.message).split("\n")[0].slice(0, 140)}`); } finally { await page.close(); }
      }
    }));
    console.log("forms opened:", JSON.stringify(opened), "buttons that went away before the press:", lost.join("; ") || "none");
  }
  // ---------------------------------------------- the menu, by tapping
  if (!REPORT && PART.includes("menu")) await Promise.all(ROLES.map(async (role) => {
    const page = await ctx[role].newPage(), portalRole = role in PORTAL_NAV, home = portalRole ? `/${role}` : role === "mentor" ? "/today" : "/dashboard";
    const want = portalRole ? PORTAL_NAV[role].items.filter((i) => PRACTICE_OPEN || i.key !== "practice").map((i) => i.href) : mobileMenu(role, false, true).sections.flatMap((s) => s.items.map((i) => i.href));
    page.setDefaultTimeout(8000);
    for (const w of WIDTHS) try {
      await page.setViewportSize({ width: w, height: w < 340 ? 568 : 844 }); await page.goto(BASE + home);
      await page.locator("[data-tabbar] button").tap(); const sheet = page.locator("dialog[open]"); await sheet.waitFor();
      const got = await sheet.locator("a").evaluateAll((a) => a.map((x) => x.getAttribute("href").split("?")[0]));
      for (const h of want) if (!got.includes(h)) bad(role, home, w, `More has no ${h}`);
      const wrong = await sheet.evaluate((d, W) => [...d.querySelectorAll("[data-label], button, form")].filter((e) => { const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || r.right > W + 1 || r.left < 0; }).map((e) => e.textContent.trim().slice(0, 30)), w);
      if (wrong.length) bad(role, home, w, `More: cut ${wrong.join(", ")}`);
      const box = await sheet.boundingBox(); if (box.y < 0 || box.y + box.height > (w < 340 ? 568 : 844) + 1) bad(role, home, w, "More is taller than the screen");
      if (w === 390 || w === 320) { const f = `${role}_more-${w}-${locale}.png`; await page.screenshot({ path: OUT + f }); }
      if (w === WIDTHS[0] && locale === LOCALES[0]) for (const h of want) {
        if (!(await sheet.isVisible())) await page.locator("[data-tabbar] button").tap();
        await sheet.locator(`a[href="${h}"], a[href^="${h}?"]`).first().tap(); await page.waitForURL((u) => u.pathname === h, { timeout: 15000 }).catch(() => bad(role, h, w, `tapping it led to ${new URL(page.url()).pathname}`));
        await sheet.waitFor({ state: "hidden" });
      }
    } catch (e) { bad(role, new URL(page.url()).pathname, w, `menu: ${String(e.message).split("\n")[0]}`); }
    await page.close();
  }));
}
sql("update profiles set locale='uz' where id in (select id from auth.users where email like 'qa.%@linguabc.test')");
await browser.close();
writeFileSync(`${OUT}report-${PART.replace(",", "-")}.json`, JSON.stringify({ found, rows, shots }));
if (skipped.size) console.log("not opened (no example in the data):", [...skipped].join(" "));
for (const role of ROLES) {
  const mine = found.filter((f) => f.role === role), seen = new Set(rows.filter((r) => r.role === role && r.w).map((r) => r.path));
  console.log(`${mine.length ? "FAIL" : "PASS"}  ${role}: ${seen.size} pages × ${WIDTHS.length} widths × ${LOCALES.join("+")}, ${mine.length} problems`);
  const by = new Map(); for (const f of mine) { const k = `${f.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "[id]")} ${f.what.replace(/\d+px|by -?\d+/g, "")}`; by.set(k, [...(by.get(k) ?? []), f.w]); }
  for (const [k, w] of [...by].slice(0, 40)) console.log(`      ${k.slice(0, 190)}  @${[...new Set(w)].join(",")}`);
}
const tiny = new Map(); for (const r of rows) if (r.w === 390 && r.small) for (const s of r.smallSeen) tiny.set(s, (tiny.get(s) ?? 0) + 1);
console.log("targets lower than 32px:", [...tiny].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `${k} ×${n}`).join("; ") || "none");
const side = [...new Set(rows.filter((r) => r.scroll && r.w === 390).map((r) => `${r.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "[id]")}(${r.scroll})`))]; console.log("scrolls sideways inside a box @390:", side.join(" ") || "none");
if (!REPORT) process.exitCode = found.length ? 1 : 0;
