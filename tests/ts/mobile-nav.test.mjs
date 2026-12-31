// The phone's menu reaches everything the desktop menu does, for each role and
// nothing the role may not open; dates written in the browser match the server's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { STAFF, canOpen } from "../../src/lib/auth/access.ts";
import { menuFor, mobileMenu } from "../../src/lib/auth/nav.ts";
import { PORTAL_NAV } from "../../src/lib/portal/nav.ts";
import { localDate } from "../../src/i18n/dates.ts";
import { keepOnError } from "../../src/lib/forms.ts";

const hrefs = (sections) => sections.flatMap((s) => s.items.map((i) => i.href));

test("staff: More holds the whole desktop menu, and Settings, Profile and Help", () => {
  for (const role of STAFF) for (const platform of [false, true]) for (const payroll of [false, true]) {
    const m = mobileMenu(role, platform, payroll), all = hrefs(m.sections);
    for (const h of hrefs(menuFor(role, platform, payroll).sections)) assert.ok(all.includes(h), `${role}: ${h} is on the phone`);
    for (const h of ["/settings", "/profile", "/help"]) assert.equal(all.includes(h), canOpen(role, h), `${role}: ${h}`);
    for (const h of all) assert.ok(h === "/platform" ? platform : canOpen(role, h), `${role} may open ${h}`);
    assert.equal(all.includes("/payroll"), payroll || role === "owner", `${role}: payroll only where the desktop shows it`);
    assert.equal(new Set(all).size, all.length, `${role}: nothing twice`);
    assert.equal(m.tabs.length, 4, `${role}: four pages and More fit in the bar`);
    for (const t of m.tabs) assert.ok(all.includes(t.href), `${role}: ${t.href}`);
  }
});

test("student and parent: every page of the portal is in More, four are in the bar", () => {
  for (const [kind, nav] of Object.entries(PORTAL_NAV)) {
    const dir = new URL(`../../src/app/(portal)/${kind}/`, import.meta.url);
    const pages = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
      .filter((d) => { try { readFileSync(new URL(`${d}/page.tsx`, dir)); return true; } catch { return false; } });
    const have = nav.items.map((i) => i.href);
    for (const p of pages) assert.ok(have.includes(`/${kind}/${p}`), `${kind}: /${kind}/${p} is in the menu`);
    assert.equal(nav.tabs.length, 4);
    for (const k of nav.tabs) assert.ok(nav.items.some((i) => i.key === k), k);
  }
});

test("Uzbek dates in the browser are the server's, never M12 31", () => {
  for (const at of ["2026-12-31T05:20:00Z", "2027-01-03T19:30:00Z", "2026-06-05T20:01:00Z"]) {
    const L = "uz-Latn-UZ", timeZone = "Asia/Tashkent", d = new Date(at);
    assert.equal(localDate(at, L, { day: true, month: "short", time: true }), d.toLocaleString(L, { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(/^(\d+-)(.)/, (_, a, b) => a + b.toLowerCase()));
    assert.equal(localDate(at, L, { month: "long", year: true }).toLowerCase(), d.toLocaleString(L, { timeZone, month: "long", year: "numeric" }).toLowerCase());
    assert.equal(localDate(at, "ru-RU", { day: true, month: "short" }), d.toLocaleString("ru-RU", { timeZone, day: "numeric", month: "short" }));
  }
});

test("a refused form keeps what was typed; an accepted one is emptied", () => {
  let kept = 0; const e = { preventDefault: () => { kept++; } };
  keepOnError({ error: "Check the phone number." })(e); assert.equal(kept, 1);
  keepOnError({ ok: true })(e); keepOnError(undefined)(e); assert.equal(kept, 1);
  // every form that shows the answer of a server action
  for (const f of readdirSync(new URL("../../src/", import.meta.url), { recursive: true }).filter((x) => x.endsWith(".tsx"))) {
    const s = readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8");
    for (const [, act] of s.matchAll(/const \[\w+, (\w+)(?:, \w+)?\] = useActionState/g)) {
      for (const [form] of s.matchAll(new RegExp(`<form[^>]*action=\\{${act}\\}[^>]*>`, "g"))) assert.ok(form.includes("onReset={keepOnError("), `${f}: ${form}`);
    }
  }
});
