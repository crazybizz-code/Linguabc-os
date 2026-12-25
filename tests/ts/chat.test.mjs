// Chat (0086): merging live messages, the menu, and translations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeMessages, chatBase } from "../../src/components/chat/types.ts";
import { NAV } from "../../src/lib/auth/nav.ts";
import { canOpen } from "../../src/lib/auth/access.ts";
import { chat } from "../../src/i18n/parts/chat.ts";

const m = (id, seq, body = `m${seq}`) => ({ id, seq, body, deleted: body === null });

test("messages merge once each, in order, whatever order they arrive in", () => {
  const out = mergeMessages([m("b", 2), m("c", 3)], [m("c", 3), m("a", 1), m("d", 4)]);
  assert.deepEqual(out.map((x) => x.id), ["a", "b", "c", "d"]);
});

test("a deleted message never comes back as text", () => {
  assert.equal(mergeMessages([m("a", 1)], [m("a", 1, null)])[0].deleted, true);
  assert.equal(mergeMessages([m("a", 1, null)], [m("a", 1)])[0].body, null, "a slower, older answer loses");
});

test("chat is in the menu of admin, academic manager and mentor, not the owner", () => {
  const has = (r) => NAV[r].sections.some((s) => s.items.some((i) => i.href === "/chat"));
  for (const r of ["admin", "academic_manager", "mentor"]) assert.ok(has(r) && canOpen(r, "/chat/abc"), r);
  assert.ok(!has("owner") && !canOpen("owner", "/chat"));
  assert.equal(chatBase("parent"), "/parent/chat");
});

test("every string has Uzbek and Russian, with the same placeholders", () => {
  const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of Object.entries(chat)) for (const l of ["uz", "ru"]) assert.ok(v[l]?.trim() && vars(v[l]) === vars(k), `${l}: ${k}`);
});
