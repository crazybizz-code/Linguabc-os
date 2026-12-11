// Ops alerts: what an error alert says (and never says), rate limit, sending.
import { test } from "node:test";
import assert from "node:assert/strict";
import { errorAlertText, sendAlert, shouldAlert, QUIET_MS } from "../../src/lib/ops/alert.ts";

test("an error alert names the page, kind and digest only", () => {
  const t = errorAlertText({ routePath: "/students/[id]", routeType: "render", digest: "2938471", method: "GET" }, new Date("2026-12-11T10:00:00Z"));
  assert.equal(t, "⚠️ Jamy: server error\nPage: /students/[id]\nKind: render (GET)\nDigest: 2938471 (search it in Vercel logs)\nTime: 11 Dec, 15:00 Tashkent");
  assert.doesNotMatch(errorAlertText({ routePath: "<b>x</b>" }, new Date()), /<|>/);
});

test("one alert per page per quiet period", () => {
  const t0 = 1_000_000;
  assert.equal(shouldAlert("/a", t0), true);
  assert.equal(shouldAlert("/a", t0 + 1000), false);
  assert.equal(shouldAlert("/b", t0 + 1000), true);
  assert.equal(shouldAlert("/a", t0 + QUIET_MS + 1), true);
});

test("sending needs a token and a numeric chat, and never throws", async () => {
  const calls = [];
  const ok = async (url, init) => { calls.push([url, JSON.parse(init.body)]); return { ok: true }; };
  assert.equal(await sendAlert(undefined, "123456789", "x", ok), false);
  assert.equal(await sendAlert("T", "@someone", "x", ok), false);
  assert.equal(await sendAlert("T", "123456789", "hello", ok), true);
  assert.equal(calls[0][0], "https://api.telegram.org/botT/sendMessage");
  assert.deepEqual(calls[0][1], { chat_id: "123456789", text: "hello", disable_web_page_preview: true });
  assert.equal(await sendAlert("T", "123456789", "x", async () => { throw new Error("network"); }), false);
});
