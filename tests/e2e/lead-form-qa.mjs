// Browser QA of the public lead form (0089) against a LOCAL stack only.
//   PW_MODULE=.../playwright-core/index.mjs PW_CHANNEL=chrome QA_BASE=http://localhost:3100 node tests/e2e/lead-form-qa.mjs
// Registers a throwaway centre, turns the link on, fills the form in on a
// phone, takes the test and checks the lead. Screenshots in QA_OUT.
const pw = await import(process.env.PW_MODULE ?? "/opt/node22/lib/node_modules/playwright/index.mjs");
const { chromium } = pw.chromium ? pw : pw.default;
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { part } from "../../src/i18n/parts/index.ts";

const BASE = process.env.QA_BASE ?? "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE)) throw new Error("local stack only");
const OUT = process.env.QA_OUT ?? "/tmp/lead-form-qa";
mkdirSync(OUT, { recursive: true });
const run = String(Date.now()).slice(-7);
const uz = part("uz");
const either = (en) => new RegExp(`^\\s*(${[en, uz[en]].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\s*$`);
let bad = 0, shot = 0;
const errors = [];
async function step(page, name, fn) {
  try { await fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).slice(0, 400)}`); }
  await page.screenshot({ path: `${OUT}/${String(++shot).padStart(2, "0")}-${name.replace(/[^a-z0-9]+/gi, "-")}.png`, fullPage: true }).catch(() => {});
}
const watch = (p) => { p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && errors.push(m.text())); return p; };
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
const owner = watch(await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage());
const phone = watch(await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage());
phone.setDefaultTimeout(10000); owner.setDefaultTimeout(10000);
let url = "";
const number = `90${run}`;
const field = (n) => phone.locator(`input[name="${n}"]`);
const ANSWERS = ["is", "Do", "apples", "get", "went", "cheaper", "am cooking", "mustn't", "since", "will stay", "was sent", "at"];

await step(owner, "register a centre", async () => {
  await owner.goto(`${BASE}/register`);
  for (const [k, v] of Object.entries({ name: "QA Lead Owner", center: `QA Lead ${run}`, phone: `+99891${run}`, email: `qa.lead.${run}@linguabc.test`, password: "Qa-pass-12345", confirm: "Qa-pass-12345" })) await owner.fill(`input[name="${k}"]`, v);
  await owner.click('button[type="submit"]');
  await owner.waitForURL(/dashboard/, { timeout: 20000 });
});
await step(owner, "turn the link on", async () => {
  await owner.goto(`${BASE}/leads`);
  await owner.getByRole("button", { name: either("Lead link") }).click();
  const d = owner.locator("dialog[open]");
  url = "";
  await d.locator('input[name="enabled"]').check();
  await d.locator('button[type="submit"]').click();
  const link = d.locator('a[target="_blank"]');
  await link.waitFor();
  url = (await link.getAttribute("href")).replace(/^https?:\/\/[^/]+/, BASE);
  assert.match(url, /\/c\/[a-z0-9-]+$/);
  // the box stays ticked, and saving again does not turn the link off
  assert.ok(await d.locator('input[name="enabled"]').isChecked(), "still ticked after saving");
  await Promise.all([owner.waitForResponse((r) => r.request().method() === "POST"), d.locator('button[type="submit"]').click()]);
  await owner.reload();
  await owner.getByRole("button", { name: either("Lead link") }).click();
  assert.ok(await d.locator('input[name="enabled"]').isChecked(), "still on after saving twice");
});
await step(phone, "signed out, wrong details are explained", async () => {
  await phone.goto(`${url}?s=instagram`);
  await phone.click('button[type="submit"]');
  await phone.getByRole("alert").filter({ hasText: "Ismni yozing" }).waitFor();
  await field("name").fill("Laylo Karimova");
  await field("phone").fill("+998 90 12");
  await phone.click('button[type="submit"]');
  await phone.getByRole("alert").filter({ hasText: "raqamini" }).waitFor();
});
await step(phone, "language keeps the source", async () => {
  await phone.getByRole("link", { name: "ru", exact: true }).click();
  await phone.getByText("Подберите подходящую группу").waitFor();
  assert.match(phone.url(), /s=instagram/);
  await phone.getByRole("link", { name: "uz", exact: true }).click();
  await phone.getByText("mos guruhni").waitFor();
});
await step(phone, "contact saved, test opens", async () => {
  await field("name").fill("Laylo Karimova");
  await field("phone").fill(`+998 ${number}`);
  await field("comment").fill("Kechki guruh kerak");
  await phone.click('button[type="submit"]');
  await phone.getByText("20 tadan 1-savol").waitFor();
});
await step(owner, "the lead is there before the test is finished", async () => {
  await owner.goto(`${BASE}/leads`);
  await owner.getByText("Laylo Karimova").waitFor();
});
await step(phone, "back keeps the answer", async () => {
  await phone.getByRole("button", { name: "is", exact: true }).click();
  await phone.getByText("20 tadan 2-savol").waitFor();
  await phone.getByRole("button", { name: "Orqaga" }).click();
  await phone.getByText("20 tadan 1-savol").waitFor();
  assert.match(await phone.getByRole("button", { name: "is", exact: true }).getAttribute("class"), /border-\[#12392B\] bg-white/);
});
await step(phone, "test finished, B1", async () => {
  for (const [i, a] of ANSWERS.entries()) { await phone.getByText(`20 tadan ${i + 1}-savol`).waitFor(); await phone.getByRole("button", { name: a, exact: true }).click(); }
  for (let i = ANSWERS.length; i < 20; i++) { await phone.getByText(`20 tadan ${i + 1}-savol`).waitFor(); await phone.getByRole("button", { name: "Bilmayman" }).click(); }
  await phone.getByText("20 tadan 12 ta").waitFor();
  await phone.getByText("B1", { exact: true }).waitFor();
});
await step(owner, "result and comment on the lead", async () => {
  await owner.goto(`${BASE}/leads`);
  await owner.getByText("Laylo Karimova").click();
  await owner.waitForURL(/leads\/[0-9a-f-]{36}/);
  await owner.getByText(/12.*20.*B1|20.*12.*B1/).first().waitFor();
  await owner.getByText("Kechki guruh kerak").waitFor();
  assert.match(await owner.locator("dl").innerText(), /Instagram/);
});
await step(owner, "staff are notified", async () => {
  await owner.goto(`${BASE}/notifications`);
  await owner.getByText(/Laylo Karimova/).first().waitFor();
});
await step(owner, "link off: the page is gone", async () => {
  await owner.goto(`${BASE}/leads`);
  await owner.getByRole("button", { name: either("Lead link") }).click();
  const d = owner.locator("dialog[open]");
  await d.locator('input[name="enabled"]').uncheck();
  await d.locator('button[type="submit"]').click();
  await d.locator('a[target="_blank"]').waitFor({ state: "detached" });
  assert.equal((await phone.goto(url)).status(), 404);
  assert.equal((await phone.goto(`${BASE}/c/no-such-centre`)).status(), 404);
});
if (errors.length) { bad++; console.log("FAIL  browser errors:", [...new Set(errors)].slice(0, 5)); }
await browser.close();
console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
