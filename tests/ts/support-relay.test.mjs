// Support bot relay: person -> group, team reply -> person, greeting, note, failures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleSupportUpdate, header, langOf, TEXT } from "../../src/lib/support/relay.ts";

const GROUP = -1001234567890;
function world({ blocked = false } = {}) {
  const sent = [], links = new Map(), acks = new Set();
  let next = 100;
  const send = async (method, body) => {
    sent.push([method, body]);
    if (blocked && method === "copyMessage" && body.chat_id > 0) return { ok: false, status: 403, blocked: true };
    return { ok: true, status: 200, result: method === "setMessageReaction" ? true : { message_id: next++ } };
  };
  const store = {
    link: async (g, u) => { links.set(g, u); },
    owner: async (g) => links.get(g) ?? null,
    takeAck: async (u) => { if (acks.has(u)) return false; acks.add(u); return true; },
  };
  return { deps: { send, store, groupId: GROUP }, sent, links };
}
const person = (text, extra = {}) => ({ update_id: 1, message: { message_id: 7, from: { id: 555, first_name: "Ali", username: "ali_uz", language_code: "ru", ...extra }, chat: { id: 555, type: "private" }, text } });
const groupReply = (to, from = 42) => ({ update_id: 2, message: { message_id: 900, from: { id: from, first_name: "Firdavs" }, chat: { id: GROUP, type: "supergroup" }, text: "Hello!", reply_to_message: { message_id: to } } });

test("language from the Telegram app", () => {
  assert.equal(langOf("ru-RU"), "ru");
  assert.equal(langOf("en"), "en");
  assert.equal(langOf("uz"), "uz");
  assert.equal(langOf(undefined), "uz");
});

test("/start greets in the person's language and copies nothing", async () => {
  const w = world();
  await handleSupportUpdate(person("/start"), w.deps);
  assert.deepEqual(w.sent, [["sendMessage", { chat_id: 555, text: TEXT.ru.hello }]]);
});

test("a message goes to the group under a header, and the person gets the note once", async () => {
  const w = world();
  await handleSupportUpdate(person("My parents cannot sign in"), w.deps);
  const [h, c, a] = w.sent;
  assert.equal(h[0], "sendMessage"); assert.equal(h[1].chat_id, GROUP);
  assert.equal(h[1].text, "💬 Ali (@ali_uz) · id 555 · ru");
  assert.deepEqual(c, ["copyMessage", { chat_id: GROUP, from_chat_id: 555, message_id: 7, reply_parameters: { message_id: 100 } }]);
  assert.deepEqual(a, ["sendMessage", { chat_id: 555, text: TEXT.ru.ack }]);
  assert.equal(w.links.get(100), 555); assert.equal(w.links.get(101), 555);
  await handleSupportUpdate(person("one more thing"), w.deps);
  assert.equal(w.sent.filter(([, b]) => b.text === TEXT.ru.ack).length, 1, "note not repeated");
});

test("a reply in the group reaches the person and gets a 👍", async () => {
  const w = world();
  await handleSupportUpdate(person("question"), w.deps);
  w.sent.length = 0;
  await handleSupportUpdate(groupReply(101), w.deps);
  assert.deepEqual(w.sent[0], ["copyMessage", { chat_id: 555, from_chat_id: GROUP, message_id: 900 }]);
  assert.equal(w.sent[1][0], "setMessageReaction");
  assert.equal(w.links.get(900), 555, "a follow-up reply to the answer also reaches the person");
});

test("replies to other messages, other chats and bots are ignored", async () => {
  const w = world();
  await handleSupportUpdate(groupReply(12345), w.deps);
  await handleSupportUpdate({ update_id: 3, message: { message_id: 1, from: { id: 9, first_name: "X" }, chat: { id: -100999, type: "supergroup" }, text: "hi", reply_to_message: { message_id: 101 } } }, w.deps);
  await handleSupportUpdate({ update_id: 4, message: { message_id: 1, from: { id: 9, is_bot: true }, chat: { id: 9, type: "private" }, text: "spam" } }, w.deps);
  await handleSupportUpdate({ update_id: 5 }, w.deps);
  assert.equal(w.sent.length, 0);
});

test("a blocked person: the team is told the answer was not delivered", async () => {
  const w = world({ blocked: true });
  await handleSupportUpdate(person("question"), w.deps);
  w.sent.length = 0;
  await handleSupportUpdate(groupReply(101), w.deps);
  assert.match(w.sent.at(-1)[1].text, /Not delivered: the person blocked the bot/);
});

test("a failed copy into the group throws, so Telegram retries", async () => {
  const w = world();
  w.deps.send = async () => ({ ok: false, status: 500 });
  await assert.rejects(handleSupportUpdate(person("question"), w.deps));
});

test("the header never carries control characters", () => {
  assert.equal(header({ id: 1, first_name: "A\nB", username: "u" }), "💬 A B (@u) · id 1 · uz");
});
