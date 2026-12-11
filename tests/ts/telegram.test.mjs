// Parent Telegram bot (src/lib/telegram/*) with a fake database and a fake
// Telegram. The fake database follows the 0031/0032 rules: a Telegram user
// sees only their linked children, anything else is "forbidden".
// Run: npm run test:ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleUpdate, TEXT } from "../../src/lib/telegram/bot.ts";
import { dispatchOutbox } from "../../src/lib/telegram/dispatch.ts";
import { sameSecret } from "../../src/lib/telegram/api.ts";
import { renderNotification, renderSection, som, when, esc, invoiceLabel } from "../../src/lib/telegram/format.ts";

const KID1 = "11111111-1111-4111-8111-111111111111";
const KID2 = "22222222-2222-4222-8222-222222222222";
const STRANGER_KID = "33333333-3333-4333-8333-333333333333";
const PARENT = 5001;

function world({ kids = { [PARENT]: [KID1, KID2] }, tokens = { "good-token-good-token-good-tok": PARENT } } = {}) {
  const sent = [];
  const calls = [];
  const blocked = new Map();
  const locales = new Map();
  const names = { [KID1]: "Aziz", [KID2]: "Dilnoza", [STRANGER_KID]: "Other" };
  const rpc = async (fn, args) => {
    calls.push([fn, args]);
    const mine = kids[args.p_tg_user] ?? [];
    switch (fn) {
      case "tg_set_blocked": blocked.set(args.p_tg_user, args.p_blocked); return { data: null, error: null };
      case "tg_children": return { data: mine.map((id) => ({ student_id: id, full_name: names[id], center_name: "Alpha" })), error: null };
      case "tg_redeem_link": {
        const ok = tokens[args.p_token] === args.p_tg_user && args.p_chat === args.p_tg_user;
        if (ok) delete tokens[args.p_token];
        return { data: ok ? { ok: true, center: "Alpha", children: mine.length } : { ok: false }, error: null };
      }
      case "tg_unlink": kids[args.p_tg_user] = []; return { data: 1, error: null };
      case "tg_locale": return { data: mine.length ? locales.get(args.p_tg_user) ?? "uz" : null, error: null };
      case "tg_set_locale": if (mine.length) locales.set(args.p_tg_user, args.p_locale); return { data: mine.length ? 1 : 0, error: null };
      default:
        if (fn.startsWith("tg_child_") || fn === "tg_center_contact") {
          if (!mine.includes(args.p_student)) return { data: null, error: { message: "forbidden" } };
          return { data: { center: "Alpha", groups: [], recent: [], lessons: [], open: [], items: [], mocks: [] }, error: null };
        }
        throw new Error(`unexpected rpc ${fn}`);
    }
  };
  const send = async (method, body) => { sent.push([method, body]); return { ok: true, status: 200 }; };
  return { rpc, send, sent, calls, blocked, locales };
}
const msg = (text, { from = PARENT, chat = PARENT, type = "private" } = {}) =>
  ({ update_id: 1, message: { message_id: 9, from: { id: from }, chat: { id: chat, type }, text } });
const cb = (data, { from = PARENT, chat = PARENT, type = "private" } = {}) =>
  ({ update_id: 2, callback_query: { id: "q", from: { id: from }, data, message: { message_id: 7, chat: { id: chat, type } } } });
const texts = (w) => w.sent.filter(([m]) => m !== "answerCallbackQuery").map(([, b]) => b.text);

test("sameSecret: exact match only, and never with a short or missing secret", () => {
  const s = "x".repeat(32);
  assert.equal(sameSecret(s, s), true);
  assert.equal(sameSecret(s + "y", s), false);
  assert.equal(sameSecret("x".repeat(31) + "y", s), false);
  assert.equal(sameSecret(null, s), false);
  assert.equal(sameSecret("short", "short"), false);
  assert.equal(sameSecret("", undefined), false);
});

test("group chats and forwarded identities are ignored: nothing is read or sent", async () => {
  for (const u of [msg("/start", { type: "group", chat: -100 }), msg("/start", { chat: 999 }), cb(`v:pay:${KID1}`, { type: "supergroup", chat: -100 })]) {
    const w = world();
    await handleUpdate(u, w);
    assert.equal(texts(w).length, 0);
    assert.ok(!w.calls.some(([fn]) => fn.startsWith("tg_child") || fn === "tg_children"));
  }
});

test("/start with a valid token links once; the second use is refused", async () => {
  const w = world({ kids: { [PARENT]: [KID1] } });
  await handleUpdate(msg("/start good-token-good-token-good-tok"), w);
  assert.match(texts(w)[0], /ulandi/);
  await handleUpdate(msg("/start good-token-good-token-good-tok"), w);
  assert.equal(texts(w).at(-1), TEXT.badLink);
});

test("not linked: the bot explains how to connect and shows no data", async () => {
  const w = world({ kids: {} });
  await handleUpdate(msg("salom", { from: 42, chat: 42 }), w);
  assert.equal(texts(w)[0], TEXT.notLinked);
});

test("two children: a picker first, then each child's own menu", async () => {
  const w = world();
  await handleUpdate(msg("/start"), w);
  const picker = w.sent.at(-1)[1].reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.deepEqual(picker.slice(0, 2), [`s:${KID1}`, `s:${KID2}`]);
  await handleUpdate(cb(`s:${KID2}`), w);
  assert.match(texts(w).at(-1), /Dilnoza/);
  await handleUpdate(cb(`v:pay:${KID2}`), w);
  assert.ok(w.calls.some(([fn, a]) => fn === "tg_child_payments" && a.p_student === KID2 && a.p_tg_user === PARENT));
});

test("a forged button for another family's child gets 'forbidden' and no data", async () => {
  const w = world();
  await handleUpdate(cb(`v:pay:${STRANGER_KID}`), w);
  assert.equal(texts(w).at(-1), TEXT.forbidden);
  assert.ok(!w.calls.some(([fn]) => fn === "tg_child_payments"));
  await handleUpdate(cb("v:pay:not-a-uuid"), w);
  assert.ok(!w.calls.some(([fn]) => fn === "tg_child_payments"));
});

test("blocking and unblocking the bot is recorded", async () => {
  const w = world();
  await handleUpdate({ update_id: 3, my_chat_member: { from: { id: PARENT }, chat: { id: PARENT, type: "private" }, new_chat_member: { status: "kicked" } } }, w);
  assert.equal(w.blocked.get(PARENT), true);
  await handleUpdate({ update_id: 4, my_chat_member: { from: { id: PARENT }, chat: { id: PARENT, type: "private" }, new_chat_member: { status: "member" } } }, w);
  assert.equal(w.blocked.get(PARENT), false);
});

test("unlink asks first, then disconnects", async () => {
  const w = world();
  await handleUpdate(cb("u"), w);
  assert.equal(texts(w).at(-1), TEXT.unlinkAsk);
  await handleUpdate(cb("u!"), w);
  assert.equal(texts(w).at(-1), TEXT.unlinked);
  assert.ok(w.calls.some(([fn]) => fn === "tg_unlink"));
});

test("a Telegram failure throws so the webhook answers 500 and Telegram retries", async () => {
  const w = world();
  w.send = async () => ({ ok: false, status: 502 });
  await assert.rejects(handleUpdate(msg("/start"), w));
});

test("dispatch: sent, blocked (403), and 429 retry_after stops the run", async () => {
  const rows = [
    { id: "a", claim: "c1", chat_id: 1, kind: "attendance", data: { status: "absent", student: "Aziz", group: "B2", at: "2026-12-01T09:00:00Z" }, attempts: 1 },
    { id: "b", claim: "c2", chat_id: 2, kind: "payment", data: { student: "Aziz", amount: 500000, receipt: "R-7" }, attempts: 1 },
    { id: "c", claim: "c3", chat_id: 3, kind: "payment_due", data: { student: "Dilnoza", amount: 800000, due: "2026-12-05" }, attempts: 1 },
    { id: "d", claim: "c4", chat_id: 4, kind: "attendance", data: { status: "present" }, attempts: 1 },
  ];
  const done = [];
  const rpc = async (fn, a) => {
    if (fn === "tg_outbox_claim") return { data: rows, error: null };
    if (fn === "tg_outbox_done") { done.push(a); return { data: null, error: null }; }
    if (fn === "tg_locale") return { data: "uz", error: null };
    throw new Error(fn);
  };
  const send = async (_m, body) => body.chat_id === 1 ? { ok: true, status: 200 }
    : body.chat_id === 2 ? { ok: false, status: 403, blocked: true, description: "Forbidden: bot was blocked by the user" }
    : { ok: false, status: 429, retryAfter: 30, description: "Too Many Requests" };
  const r = await dispatchOutbox({ rpc, send }, { gapMs: 0 });
  assert.deepEqual(r, { claimed: 4, sent: 1, retry: 1, blocked: 1, skipped: 0 });
  assert.deepEqual(done.map((d) => [d.p_id, d.p_claim, d.p_ok, d.p_blocked, d.p_retry_after]),
    [["a", "c1", true, false, null], ["b", "c2", false, true, null], ["c", "c3", false, false, 30]]);
});

test("Uzbek texts: money, Tashkent time, HTML escaping, no English titles", () => {
  assert.equal(som(1250000), "1 250 000 so‘m");
  assert.equal(when("2026-12-01T09:00:00Z"), "Seshanba, 1-dekabr, 14:00");
  assert.equal(esc("<b>&"), "&lt;b&gt;&amp;");
  assert.match(renderNotification("attendance", { status: "absent", student: "<Aziz>", group: "B2", at: "2026-12-01T09:00:00Z" }), /&lt;Aziz&gt;.*kelmadi/s);
  assert.equal(renderNotification("attendance", { status: "present" }), null);
  assert.equal(renderNotification("homework_new", {}), null);
  // 0069: homework scores and announcements
  assert.equal(renderNotification("teacher_comment", { student: "Aziz", author: "Malika <M>", body: "Speaking improved" }),
    "💬 O‘qituvchi izohi: <b>Aziz</b>\n👨‍🏫 Malika &lt;M&gt;\n\nSpeaking improved");
  assert.equal(renderNotification("homework_reviewed", { student: "Aziz", title: "Essay <1>", score: 72, feedback: "Clearer <topic> sentence" }),
    "📝 Uy vazifasi tekshirildi: <b>Aziz</b>\n«Essay &lt;1&gt;»: <b>72%</b>\n💬 O‘qituvchi izohi: Clearer &lt;topic&gt; sentence");
  assert.equal(renderNotification("homework_reviewed", { student: "Aziz", title: "Essay", score: null }), "📝 Uy vazifasi tekshirildi: <b>Aziz</b>\n«Essay»");
  assert.equal(renderNotification("announcement", { centre: "Alpha", group: "B2 Morning", body: "Ertaga dars <yo‘q>" }),
    "📢 <b>E’lon</b> · Alpha · B2 Morning\n\nErtaga dars &lt;yo‘q&gt;");
  assert.equal(renderNotification("announcement", { centre: "Alpha", group: null, body: "1-yanvar dam" }), "📢 <b>E’lon</b> · Alpha\n\n1-yanvar dam");
  const wk = renderNotification("weekly_report", { student: "Aziz", week: "2026-11-28", attended: 3, lessons: 4, hw_done: 2, hw_due: 3, coins: 40,
    mock: "December mock", band: 6.5, score: null, level: null });
  assert.match(wk, /Haftalik hisobot: <b>Aziz<\/b>\n🗓 28-noyabr – 4-dekabr/);
  assert.match(wk, /Darslarda: 3\/4\n/);
  assert.match(wk, /Uy vazifasi: 2\/3/);
  assert.match(wk, /Tangalar: \+40/);
  assert.match(wk, /«December mock»: <b>6.5<\/b>/);
  const quiet = renderNotification("weekly_report", { student: "<b>", week: "2026-12-05", attended: 2, lessons: 2, hw_due: 0, coins: null, mock: "ML", score: 56, level: "B2" });
  assert.match(quiet, /&lt;b&gt;/);
  assert.match(quiet, /hammasida qatnashdi/);
  assert.doesNotMatch(quiet, /Uy vazifasi|Tangalar/);
  assert.match(quiet, /«ML»: <b>56 \(B2\)<\/b>/);
  assert.match(renderNotification("mock_released", { name: "ML", score: 56, level: "B2" }), /umumiy ball <b>56<\/b> \(B2\)/);
  assert.match(renderNotification("mock_released", { name: "Dec", overall: 6.5 }), /umumiy ball <b>6.5<\/b>/);
  assert.match(renderSection("pay", "Aziz", { due_total: 720000, overdue_total: 0, open: [], recent: [] }), /720 000 so‘m/);
});

test("invoice labels say what the invoice is for", () => {
  assert.equal(invoiceLabel({ kind: "monthly", period: "2026-12-01" }), "dekabr 2026");
  assert.equal(invoiceLabel({ period: "2026-12-01" }), "dekabr 2026");
  assert.equal(invoiceLabel({ kind: "package", seq: 2, lessons: 12, period: "2026-12-01" }), "2-paket (12 dars)");
  assert.equal(invoiceLabel({ kind: "course", seq: 1, of_n: 3 }), "Kurs to‘lovi 1/3");
  assert.equal(invoiceLabel({ kind: "course", seq: 1, of_n: 1 }), "Kurs to‘lovi");
  assert.match(renderSection("pay", "Aziz", { due_total: 800000, overdue_total: 0, recent: [],
    open: [{ kind: "package", seq: 3, lessons: 8, balance: 800000, status: "pending", due: "2026-12-15", period: "2026-12-01" }] }), /3-paket \(8 dars\): 800 000 so‘m/);
});

test("pay: Payme link per open invoice only when the centre has Payme on", () => {
  const inv = { id: "11111111-2222-4333-8444-555555555555", period: "2026-12-01", balance: 600000, status: "pending", due: "2026-12-05", kind: "monthly" };
  const off = renderSection("pay", "Aziz", { due_total: 600000, overdue_total: 0, recent: [], open: [inv] });
  assert.doesNotMatch(off, /Payme/);
  assert.match(off, /markazda qabul qilinadi/);
  const on = renderSection("pay", "Aziz", { due_total: 600000, overdue_total: 0, recent: [], open: [inv],
    payme: { merchant_id: "0123456789abcdef01234567", test_mode: true } }, { botName: "linguabc_bot" });
  const href = on.match(/<a href="([^"]+)">Payme orqali to‘lash<\/a>/);
  assert.ok(href, "link present");
  assert.ok(href[1].startsWith("https://test.paycom.uz/"));
  const params = Buffer.from(href[1].slice("https://test.paycom.uz/".length), "base64").toString("utf8");
  assert.equal(params, `m=0123456789abcdef01234567;ac.invoice_id=${inv.id};a=60000000;l=uz;c=https://t.me/linguabc_bot`);
  assert.match(on, /Payme orqali yoki markazda/);
  const pending = renderSection("pay", "Aziz", { due_total: 600000, overdue_total: 0, recent: [], open: [{ ...inv, pay_pending: true }],
    payme: { merchant_id: "0123456789abcdef01234567", test_mode: false } });
  assert.doesNotMatch(pending, /<a href/);
  assert.match(pending, /to‘lov boshlangan/);
});

// ---- Russian (0072) ----
test("Russian notices and sections; Uzbek stays the default", () => {
  assert.equal(renderNotification("payment", { student: "Aziz", amount: 500000, receipt: "R-7" }, "Asia/Tashkent", "ru"),
    "✅ Оплата получена: <b>Aziz</b> — 500 000 сум, чек R-7. Спасибо!");
  assert.match(renderNotification("attendance", { status: "absent", student: "Aziz", group: "B2", at: "2026-12-01T09:00:00Z" }, "Asia/Tashkent", "ru"),
    /^❌ Пропуск урока: <b>Aziz<\/b>\.\n👥 B2 · Вторник, 1 декабря, 14:00$/);
  assert.match(renderNotification("payment", { student: "Aziz", amount: 500000 }), /To‘lov qabul qilindi.*so‘m/);
  const pay = renderSection("pay", "Aziz", { due_total: 600000, open: [{ id: "i1", period: "2026-12-01", balance: 600000, status: "overdue", due: "2026-12-05" }], recent: [] }, { lang: "ru" });
  assert.match(pay, /К оплате: 600 000 сум/);
  assert.match(pay, /декабрь 2026: 600 000 сум \(просрочен, срок 5 декабря\)/);
  assert.doesNotMatch(pay, /so‘m|to‘la/);
  assert.equal(invoiceLabel({ kind: "course", seq: 2, of_n: 3 }, "ru"), "Оплата курса 2/3");
});

test("parent switches the bot to Russian from the menu, and back", async () => {
  const w = world({ kids: { [PARENT]: [KID1] } });
  await handleUpdate(cb(`l:ru:${KID1}`), w);
  assert.equal(w.locales.get(PARENT), "ru");
  const [, body] = w.sent.at(-1);
  assert.match(body.text, /Выберите раздел:/);
  const labels = body.reply_markup.inline_keyboard.flat().map((b) => b.text);
  assert.ok(labels.includes("📅 Расписание") && labels.includes("🌐 O‘zbekcha") && labels.includes("🔌 Отключить бот"), labels.join(" | "));
  await handleUpdate(cb(`v:pay:${KID1}`), w);
  assert.match(w.sent.at(-1)[1].text, /К оплате/);
  await handleUpdate(cb(`l:uz:${KID1}`), w);
  assert.equal(w.locales.get(PARENT), "uz");
  assert.match(w.sent.at(-1)[1].text, /Bo‘limni tanlang:/);
});

test("before linking, the reply follows the Telegram app language", async () => {
  const w = world({ kids: {} });
  const u = msg("salom", { from: 42, chat: 42 });
  u.message.from.language_code = "ru";
  await handleUpdate(u, w);
  assert.match(w.sent.at(-1)[1].text, /^👋 Здравствуйте! Это бот Jamy/);
  const u2 = msg("salom", { from: 43, chat: 43 });
  await handleUpdate(u2, w);
  assert.equal(w.sent.at(-1)[1].text, TEXT.notLinked);
});

test("a parent whose Telegram is in Russian is linked in Russian", async () => {
  const w = world({ kids: { [PARENT]: [KID1] } });
  const u = msg("/start good-token-good-token-good-tok");
  u.message.from.language_code = "ru-RU";
  await handleUpdate(u, w);
  assert.equal(w.locales.get(PARENT), "ru");
  assert.match(w.sent[0][1].text, /^✅ Аккаунт подключён: <b>Alpha<\/b>/);
});

test("queued notices use each parent's language", async () => {
  const rows = [
    { id: "a", claim: "c1", chat_id: 1, kind: "payment", data: { student: "Aziz", amount: 500000, receipt: "R-7" }, attempts: 1 },
    { id: "b", claim: "c2", chat_id: 2, kind: "payment", data: { student: "Aziz", amount: 500000, receipt: "R-7" }, attempts: 1 },
    { id: "c", claim: "c3", chat_id: 2, kind: "lesson_cancelled", data: { group: "B2", at: "2026-12-01T09:00:00Z" }, attempts: 1 },
  ];
  const lookups = [];
  const rpc = async (fn, a) => {
    if (fn === "tg_outbox_claim") return { data: rows, error: null };
    if (fn === "tg_outbox_done") return { data: null, error: null };
    if (fn === "tg_locale") { lookups.push(a.p_tg_user); return { data: a.p_tg_user === 2 ? "ru" : null, error: null }; }
    throw new Error(fn);
  };
  const texts = [];
  await dispatchOutbox({ rpc, send: async (_m, b) => { texts.push([b.chat_id, b.text]); return { ok: true, status: 200 }; } }, { gapMs: 0 });
  assert.match(texts[0][1], /To‘lov qabul qilindi/);
  assert.match(texts[1][1], /Оплата получена/);
  assert.match(texts[2][1], /^🚫 Урок отменён: B2/);
  assert.deepEqual(lookups, [1, 2], "one lookup per chat");
});
