// Learning materials and live classes: links, files, the join window, translations and guards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FILE_TYPES, explain, fileExt, fileView, hostOf, httpsUrl, joinState, linkFor, MAX_FILE_MB } from "../../src/lib/learning.ts";
import { learning } from "../../src/i18n/parts/learning.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { can } from "../../src/lib/auth/access.ts";

const read = (f) => readFileSync(join(import.meta.dirname, "../..", f), "utf8");
const SQL84 = read("supabase/migrations/0084_learning_materials.sql"), SQL85 = read("supabase/migrations/0085_live_classes.sql");

test("only https links with a real host are accepted", () => {
  for (const u of ["https://meet.google.com/abc-defg-hij", "https://us05web.zoom.us/j/8?pwd=a#x", "https://telemost.yandex.ru/j/1", " https://a.uz ", "HTTPS://A.uz/x"]) assert.ok(httpsUrl(u), u);
  for (const u of ["", "meet.google.com/abc", "http://a.uz", "javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "https:a.uz", "https://a", "https://localhost/x", "https://1.2.3.4/",
    "https://u:p@a.uz/", "https://a.uz@evil.uz/", "ftp://a.uz", "https://a.uz/" + "x".repeat(2000)]) assert.equal(httpsUrl(u), null, u);
  // what is stored is the normal form: nothing that could leave an attribute
  assert.equal(httpsUrl('https://a.uz/"><script>'), "https://a.uz/%22%3E%3Cscript%3E");
  assert.equal(hostOf("https://meet.google.com/abc?x"), "meet.google.com");
});

test("file types match the bucket", () => {
  assert.equal(fileExt("Unit 1.PDF"), "pdf");
  assert.equal(fileExt("photo.jpeg"), "jpg");
  for (const f of ["x.html", "x.svg", "x.exe", "pdf", "x.pdf.js", "x.constructor", ""]) assert.equal(fileExt(f), null, f);
  assert.equal(fileView("a/b/c.pptx"), "document");
  for (const { mime } of Object.values(FILE_TYPES)) assert.ok(SQL84.includes(`'${mime}'`), mime);
  assert.ok(SQL84.includes(`\\.(${Object.keys(FILE_TYPES).join("|")})$`), "the path rule has the same extensions");
  assert.ok(SQL84.includes(`false, ${MAX_FILE_MB * 1024 * 1024}, array[`), "the same size, private");
});

test("a lesson's own setting wins over the group's link", () => {
  const links = [{ group_id: "g", lesson_id: null, url: "https://a.uz" }, { group_id: "g", lesson_id: "l1", url: "https://b.uz" }, { group_id: "g", lesson_id: "l2", url: null }];
  assert.equal(linkFor(links, { id: "l1", group_id: "g" }), "https://b.uz");
  assert.equal(linkFor(links, { id: "l2", group_id: "g" }), null);
  assert.equal(linkFor(links, { id: "l3", group_id: "g" }), "https://a.uz");
  assert.equal(linkFor(links, { id: "l3", group_id: "other" }), null);
});

test("the join button's window", () => {
  const at = Date.parse("2026-12-28T09:45:00Z"), end = "2026-12-28T11:00:00Z", opens = "2026-12-28T09:45:00Z";
  assert.equal(joinState(at - 1, opens, end), "early");
  assert.equal(joinState(at, opens, end), "open");
  assert.equal(joinState(Date.parse(end) + 1, opens, end), "over");
});

test("who sets a meeting link in the app: as in the database", () => {
  for (const r of ["admin", "academic_manager", "mentor"]) assert.ok(can(r, "live_links"), r);
  for (const r of ["owner", "student", "parent"]) assert.ok(!can(r, "live_links"), r);
  const actions = read("src/app/(staff)/groups/[id]/live-actions.ts");
  assert.equal(actions.match(/staffWith\("live_links"\)/g).length, 2);
  assert.ok(read("src/app/(staff)/groups/[id]/materials/actions.ts").includes('staffWith("author")'));
});

test("student pages never read the meeting link themselves", () => {
  for (const f of ["src/app/(portal)/portal-pages.tsx", "src/components/portal/join-button.tsx", "src/lib/portal/summary.ts"]) assert.ok(!read(f).includes("live_links"), f);
});

test("every new text has Uzbek and Russian", () => {
  const files = ["src/app/(staff)/groups/[id]/materials/page.tsx", "src/app/(staff)/groups/[id]/materials/manage.tsx", "src/app/(staff)/groups/[id]/materials/actions.ts",
    "src/app/(staff)/groups/[id]/live-actions.ts", "src/app/(staff)/groups/[id]/page.tsx", "src/app/(staff)/attendance/[lessonId]/page.tsx", "src/app/(staff)/attendance/[lessonId]/sheet.tsx",
    "src/app/(staff)/schedule/page.tsx", "src/app/(portal)/student/materials/page.tsx", "src/app/(portal)/student/materials/[id]/page.tsx",
    "src/app/(portal)/student/materials/done-button.tsx", "src/app/(portal)/student/materials/actions.ts", "src/app/(portal)/portal-pages.tsx",
    "src/components/learning/live-forms.tsx", "src/components/learning/start-class.tsx", "src/components/portal/join-button.tsx", "src/components/notifications/describe.ts"];
  const keys = new Set([explain("forbidden"), "As usual for the group", "Online, with its own link", "In the classroom", "Start class", "Enter a full link that starts with https://"]);
  for (const f of files) {
    const s = read(f);
    for (const m of s.matchAll(/\bt\((?:[^"()]*\?\s*)?("(?:[^"\\]|\\.)+")(?:\s*:\s*("(?:[^"\\]|\\.)+"))?/g)) for (const k of m.slice(1)) if (k) keys.add(JSON.parse(k));
    for (const m of s.matchAll(/error: "([^"]+)"/g)) keys.add(m[1]);
  }
  for (const m of (SQL84 + SQL85).matchAll(/raise exception '((?:[^']|'')+)'/g)) keys.add(m[1].replaceAll("''", "'"));
  const missing = [...keys].filter((k) => !uz[k] || !ru[k]);
  assert.deepEqual(missing, []);
});

test("translations keep their placeholders", () => {
  const vars = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
  for (const [k, v] of Object.entries(learning)) for (const l of ["uz", "ru"]) assert.equal(vars(v[l]), vars(k), `${l}: ${k}`);
});
