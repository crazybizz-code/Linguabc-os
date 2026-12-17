// Role separation P1: route access, menus, page guards and the role switcher's choice.
// The UI layer only; the database is the security boundary (docs/ROLE-SEPARATION.md, P2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { ROUTE_ACCESS, STAFF, canOpen, can, homePath, pickWorkspace, routeRule } from "../../src/lib/auth/access.ts";
import { NAV, PLATFORM_NAV, menuFor } from "../../src/lib/auth/nav.ts";

const STAFF_DIR = join(import.meta.dirname, "../../src/app/(staff)");
function pages(dir = STAFF_DIR) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return pages(p);
    return name === "page.tsx" ? [p] : [];
  });
}
const routeOf = (file) => "/" + relative(STAFF_DIR, file).split(sep).slice(0, -1).join("/");

test("every staff page is guarded with its own route", () => {
  const files = pages();
  assert.ok(files.length > 40, "found the staff pages");
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    const route = routeOf(f);
    assert.ok(src.includes(`requireAccess("${route}")`), `${route} calls requireAccess("${route}")`);
    assert.ok(!/getStaffContext\(\)/.test(src), `${route} does not bypass the guard with getStaffContext()`);
    assert.ok(routeRule(route), `${route} has a ROUTE_ACCESS rule`);
  }
});

test("every menu link opens for its role, and no menu repeats a destination", () => {
  for (const [role, nav] of Object.entries(NAV)) {
    const hrefs = nav.sections.flatMap((s) => s.items.map((i) => i.href));
    assert.equal(new Set(hrefs).size, hrefs.length, `${role}: no duplicate entries (${hrefs.join(", ")})`);
    for (const href of [...hrefs, ...nav.mobile.map((i) => i.href)]) assert.ok(canOpen(role, href), `${role} may open ${href}`);
    assert.ok(nav.mobile.every((m) => hrefs.includes(m.href)), `${role}: mobile items are in the menu`);
    assert.ok(canOpen(role, homePath(role)), `${role} may open their home ${homePath(role)}`);
  }
  // the platform area is separate from every centre workspace
  for (const i of PLATFORM_NAV.items) assert.ok(i.href === "/platform" || i.href.startsWith("/platform/"), i.href);
  for (const role of STAFF) assert.ok(!canOpen(role, "/platform"), `${role}: the platform is not a centre page`);
});

test("owner: business, academic overview and AI budget; not the mentor's day", () => {
  for (const p of ["/dashboard", "/finance", "/ai-usage", "/academic", "/payments", "/reports", "/leads"]) assert.ok(canOpen("owner", p), p);
  assert.ok(!canOpen("owner", "/today"));
  const hrefs = NAV.owner.sections.flatMap((s) => s.items.map((i) => i.href));
  for (const p of ["/academic", "/ai-usage", "/finance"]) assert.ok(hrefs.includes(p), `owner menu has ${p}`);
  for (const p of ["/attendance", "/homework", "/mocks", "/today"]) assert.ok(!hrefs.includes(p), `owner menu leaves ${p} to teaching roles`);
  // founder decision 2: an owner who teaches adds a separate Mentor membership; the owner role itself does not teach
  for (const c of ["author", "approve", "grade"]) assert.equal(can("owner", c), false, `owner cannot ${c}`);
  assert.ok(can("owner", "teach_self"));
  assert.ok(!canOpen("owner", "/homework/new"));
});

test("admin: operations and money, academic results read-only", () => {
  for (const p of ["/leads", "/payments", "/attendance", "/attendance/abc", "/students/import", "/progress", "/analytics", "/academic", "/homework/abc", "/mocks/abc"]) assert.ok(canOpen("admin", p), p);
  for (const p of ["/finance", "/ai-usage", "/today", "/homework/new", "/homework/new/ai", "/homework/new/upload"]) assert.ok(!canOpen("admin", p), p);
  for (const c of ["author", "approve", "grade"]) assert.equal(can("admin", c), false, `admin cannot ${c}`);
});

test("academic manager: academic work, no money", () => {
  for (const p of ["/dashboard", "/homework/new", "/analytics", "/mentors", "/mocks/x", "/academic"]) assert.ok(canOpen("academic_manager", p), p);
  for (const p of ["/payments", "/finance", "/reports", "/leads", "/parents", "/ai-usage", "/students/import"]) assert.ok(!canOpen("academic_manager", p), p);
  for (const c of ["author", "approve", "grade", "schedule_mocks"]) assert.ok(can("academic_manager", c));
  assert.ok(!can("mentor", "schedule_mocks") && can("admin", "schedule_mocks"));
});

test("mentor: Today and own teaching only", () => {
  assert.equal(homePath("mentor"), "/today");
  for (const p of ["/today", "/groups", "/students/x", "/attendance/x", "/homework/new/ai", "/mocks", "/payroll"]) assert.ok(canOpen("mentor", p), p);
  for (const p of ["/dashboard", "/payments", "/payments/receipt/x", "/finance", "/settings", "/branches", "/branches/x", "/staff", "/mentors", "/analytics", "/academic", "/ai-usage", "/leads"]) assert.ok(!canOpen("mentor", p), p);
  assert.ok(can("mentor", "author") && can("mentor", "grade") && !can("mentor", "approve"));
});

test("families and unknown pages never open staff pages", () => {
  for (const role of ["student", "parent"]) for (const p of Object.keys(ROUTE_ACCESS)) assert.ok(!canOpen(role, p), `${role} ${p}`);
  assert.ok(!canOpen("owner", "/no-such-page"));
  assert.ok(!canOpen("owner", "/financeX"), "a prefix must end at a path segment");
  assert.equal(routeRule("/homework/new/ai?x=1"), "/homework/new");
  assert.equal(routeRule("/homework/abc"), "/homework");
});

test("the role switcher's choice is honoured only among the user's own memberships", () => {
  const ws = [
    { membershipId: "m-mentor", role: "mentor" },
    { membershipId: "m-owner", role: "owner" },
    { membershipId: "m-parent", role: "parent" },
  ];
  assert.equal(pickWorkspace(ws, null).membershipId, "m-owner", "most privileged by default");
  assert.equal(pickWorkspace(ws, "m-mentor").membershipId, "m-mentor");
  assert.equal(pickWorkspace(ws, "forged-id").membershipId, "m-owner", "an unknown id selects nothing");
  assert.equal(pickWorkspace(ws, "m-parent", ["owner", "admin", "academic_manager", "mentor"]).membershipId, "m-owner", "staff pages ignore a family membership");
  assert.equal(pickWorkspace(ws, "m-owner", ["parent"]).membershipId, "m-parent");
  assert.equal(pickWorkspace(ws, null, ["student"]), undefined);
});

test("menuFor keeps payroll for the owner and hides it elsewhere when off", () => {
  const has = (m) => m.sections.some((s) => s.items.some((i) => i.href === "/payroll"));
  assert.ok(has(menuFor("owner", false, false)));
  assert.ok(!has(menuFor("mentor", false, false)));
  assert.ok(has(menuFor("mentor", false, true)));
  assert.ok(menuFor("admin", true, false).sections.some((s) => s.title === "Jamy"));
});

// P2 (migration 0079): the same table the database enforces for the active role.
test("academic writes: academic department only; owners and admins read", () => {
  for (const r of ["owner", "admin"]) {
    for (const c of ["author", "approve", "grade", "adjust_coins"]) assert.ok(!can(r, c), `${r} cannot ${c}`);
  }
  assert.ok(can("academic_manager", "approve") && can("academic_manager", "grade") && can("academic_manager", "author"));
  assert.ok(can("mentor", "grade") && can("mentor", "author") && !can("mentor", "approve"));
});

test("mocks: admins book and invigilate, never mark; mentors book their own", () => {
  assert.ok(can("admin", "schedule_mocks") && can("admin", "invigilate") && !can("admin", "grade"));
  assert.ok(can("academic_manager", "invigilate") && can("mentor", "invigilate"));
  assert.ok(!can("owner", "invigilate") && !can("owner", "schedule_mocks"));
});

test("manual coins: the academic manager only", () => {
  for (const r of ["owner", "admin", "mentor", "student", "parent"]) assert.ok(!can(r, "adjust_coins"), `${r} cannot adjust coins`);
  assert.ok(can("academic_manager", "adjust_coins"));
});

test("manual coins also need the owner's authorization, checked on the page and in the database", () => {
  const page = readFileSync(join(STAFF_DIR, "coins", "page.tsx"), "utf8");
  assert.ok(/can\("adjust_coins"\) && [\s\S]{0,80}from\("coin_adjusters"\)/.test(page), "coins page checks coin_adjusters");
  const actions = readFileSync(join(STAFF_DIR, "actions.ts"), "utf8");
  const body = actions.slice(actions.indexOf("export async function setCoinAdjuster(")).split("\nexport ")[0];
  assert.ok(body.includes(`workspace.role !== "owner"`) && body.includes(`rpc("set_coin_adjuster"`), "only the owner authorizes");
  for (const fn of ["giveCoins", "reverseCoins", "setCoinAdjuster"]) {
    const b = actions.slice(actions.indexOf(`export async function ${fn}(`)).split("\nexport ")[0];
    assert.ok(/length < 10\)/.test(b), `${fn} asks for a documented reason (10+ characters)`);
  }
});

test("AI marking settings: owner and academic manager, not the admin", () => {
  assert.ok(can("owner", "assessment_settings") && can("academic_manager", "assessment_settings"));
  for (const r of ["admin", "mentor", "student", "parent"]) assert.ok(!can(r, "assessment_settings"), `${r} cannot change AI marking`);
  const src = readFileSync(join(STAFF_DIR, "settings", "ai-actions.ts"), "utf8");
  assert.ok(src.includes(`staffWith("assessment_settings")`));
});

test("academic server actions check a capability before calling the database", () => {
  const src = readFileSync(join(STAFF_DIR, "actions.ts"), "utf8");
  const body = (name) => src.slice(src.indexOf(`export async function ${name}(`)).split("\nexport ")[0];
  for (const [fn, cap] of [["saveMockResults", "grade"], ["releaseMockResults", "grade"], ["setMockTests", "grade"],
    ["giveCoins", "adjust_coins"], ["reverseCoins", "adjust_coins"], ["recordMockIncident", "invigilate"], ["setMockAttendance", "invigilate"]]) {
    assert.ok(body(fn).includes(`staffWith("${cap}")`), `${fn} requires ${cap} only`);
  }
});

test("each request tells the database which membership acts", () => {
  for (const f of ["src/lib/auth/current.ts", "src/lib/portal/context.ts", "src/lib/auth/switch.ts"]) {
    const src = readFileSync(join(import.meta.dirname, "../..", f), "utf8");
    assert.ok(/await actAs\(/.test(src), `${f} calls actAs`);
  }
  const current = readFileSync(join(import.meta.dirname, "../../src/lib/auth/current.ts"), "utf8");
  assert.ok(current.includes(`rpc("set_active_membership"`), "through set_active_membership");
});
