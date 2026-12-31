// The CRM from end to end: lead -> enrolment -> group -> attendance ->
// payment -> debt -> payroll, then who may do what, and another centre.
// staging-qa.mjs walks the pages; this one checks the MONEY and the RIGHTS:
// it keeps its own ledger of what it did (three months of it) and compares
// every figure the database and the pages show with that.
//   export NEXT_PUBLIC_SUPABASE_URL=… NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=… SUPABASE_SECRET_KEY=…
//   node --no-warnings tests/e2e/crm-audit.mjs
//   QA_BASE=https://linguabc-os-staging.vercel.app node --no-warnings tests/e2e/crm-audit.mjs   (staging: needs a go-ahead, it writes)
// Local stack or staging only. It makes two centres of its own (qa-crm-…),
// touches no other row, starts no AI and sends nothing. Needs the
// database at 0096: the check of late lessons and the last three fail on
// anything older.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { add as plus, at, centreDay, monthOf, moreLessons } from "./dates.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const target = LOCAL.test(BASE) && LOCAL.test(API) ? "local" : BASE === "https://linguabc-os-staging.vercel.app" && API === "https://lgpxwpbaygwlaakajofb.supabase.co" ? "staging" : null;
if (!target) throw new Error("the local stack or staging only, app and database of the same one");
if (!KEY || !SECRET) throw new Error("set the three Supabase variables");
const RUN = String(Math.floor(Date.now() / 1000)).slice(-6), OUT = process.env.QA_OUT ?? `release-out/crm-${target}-${RUN}`; mkdirSync(OUT, { recursive: true });
const PASS = `Qa-${crypto.randomUUID()}`, opts = { auth: { persistSession: false } }, service = createClient(API, SECRET, opts);

// ------------------------------------------------------------ small tools
const results = [], browserErrors = [];
const same = (a, b, what) => { const s = (x) => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)); if (s(a) !== s(b)) throw new Error(`${what}: got ${s(a)}, expected ${s(b)}`); };
const must = async (q, what) => { const r = await q; if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const rpc = (c, fn, args) => must(c.rpc(fn, args), fn);
/** Refused by the database for this reason; "accepted" is the failure. */
async function refused(q, reason, what) { const r = await q; if (!r.error) throw new Error(`${what} was ACCEPTED`); if (reason && !reason.test(r.error.message)) throw new Error(`${what}: refused for another reason: ${r.error.message}`); }
async function step(area, name, fn) {
  const t0 = Date.now(); let r = { area, name, ok: true };
  try { const n = await fn(); if (n) r.note = n; } catch (e) { r = { area, name, ok: false, error: String(e.message ?? e).replace(/\s+/g, " ").slice(0, 900) }; }
  results.push({ ...r, ms: Date.now() - t0 }); console.log(`${r.ok ? "PASS" : "FAIL"}  [${area}] ${name}${r.note ? ` - ${r.note}` : ""}${r.error ? `: ${r.error}` : ""}`);
  return r.ok;
}
let browser;
async function finish(stopped) {
  if (browserErrors.length) results.push({ area: "pages", name: "no errors in the browser", ok: false, error: [...new Set(browserErrors)].slice(0, 5).join(" | ") });
  const bad = results.filter((r) => !r.ok).length;
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ target, at: new Date().toISOString(), centres: [`QA CRM ${RUN} A`, `QA CRM ${RUN} B`], stopped: !!stopped, passed: results.length - bad, failed: bad, results }, null, 2));
  await browser?.close(); console.log(`${stopped ? "STOPPED EARLY. " : ""}${results.length - bad} passed, ${bad} failed (${OUT})`); process.exit(bad ? 1 : 0);
}
const need = async (...a) => { if (!await step(...a)) await finish(true); };

// Dates in Tashkent, always said, never left to the database's default: that is the UTC day, and from 00:00 to
// 05:00 on the 1st it bills the month before as well (known defect, docs/STAGING-RELEASE-LOG.md). M[0] is this month, M[1] the last one, M[2] the one before.
const TODAY = centreDay(), M = [0, 1, 2].map((n) => monthOf(TODAY, n)), endOf = (m) => plus(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 10), -1);
const noon = (d) => at(d, "12:00"), localDay = (ts) => centreDay(0, Date.parse(ts));

// ------------------------------------------------------------ the audit's own ledger
const led = { invoices: [], payments: [], credits: [], expenses: [] };
/** What an invoice has to be: the fee less the discount, half up, due on the due day but never before the student joined. */
const bill = (s, m, fee, disc, group, start, dueDay = 5) => led.invoices.push({ s, m, group, amount: Math.round((fee * (100 - disc)) / 100 + 1e-9), due: [plus(m, dueDay - 1), start].sort().at(-1), void: false });
const inv = (s, m) => led.invoices.find((i) => i.s === s && i.m === m && !i.void);
const paidOn = (i) => led.payments.filter((p) => p.inv === i).reduce((a, p) => a + p.amount, 0), creditOn = (i) => led.credits.filter((c) => c.inv === i).reduce((a, c) => a + c.amount, 0);
const owes = (i) => (i.void ? 0 : i.amount - paidOn(i) - creditOn(i)), late = (i) => owes(i) > 0 && i.due < TODAY;
const sum = (xs, f = (x) => x) => xs.reduce((a, x) => a + f(x), 0), live = () => led.invoices.filter((i) => !i.void);
const cashIn = (from, to) => sum(led.payments.filter((p) => p.day >= from && p.day <= to), (p) => p.amount);

// ------------------------------------------------------------ people
const phoneOf = (n) => `+9989${n}${RUN}`;
async function account(name, digit) {
  const email = `qa.crm.${RUN}.${name}@linguabc.test`;
  await must(service.auth.admin.createUser({ email, password: PASS, email_confirm: true, user_metadata: { full_name: `QA ${name}`, phone: phoneOf(digit) } }), name);
  const c = createClient(API, KEY, opts); await must(c.auth.signInWithPassword({ email, password: PASS }), name); c.email = email; return c;
}
const anon = createClient(API, KEY, opts), P = {}, id = {}, A = {}, B = {};
async function invited(by, center, role, who, more = {}) { const [m] = await rpc(by, "invite_member", { p_center: center, p_role: role, p_full_name: `QA ${who}`, ...more }); await rpc(P[who], "accept_invite", { p_code: m.invite_code }); id[who] = m.membership_id; }

await need("setup", "two centres and every role, by invitation", async () => {
  await Promise.all(["owner", "admin", "academic", "mentor1", "mentor2", "student", "parent", "ownerB"].map(async (n, i) => { P[n] = await account(n, `${20 + i}`); }));
  A.id = await rpc(P.owner, "create_center", { p_name: `QA CRM ${RUN} A`, p_slug: `qa-crm-${RUN}-a`, p_owner_name: "QA owner" });
  B.id = await rpc(P.ownerB, "create_center", { p_name: `QA CRM ${RUN} B`, p_slug: `qa-crm-${RUN}-b`, p_owner_name: "QA ownerB" });
  await invited(P.owner, A.id, "admin", "admin"); for (const [r, w] of [["academic_manager", "academic"], ["mentor", "mentor1"], ["mentor", "mentor2"]]) await invited(P.admin, A.id, r, w);
  const base = async (c, X) => { X.branch = (await must(c.from("branches").insert({ center_id: X.id, name: "Chilonzor" }).select("id").single(), "branch")).id;
    X.course = (await must(c.from("courses").insert({ center_id: X.id, name: "IELTS", code: "IE", default_monthly_fee: 800000 }).select("id").single(), "course")).id; };
  await base(P.owner, A); await base(P.ownerB, B);
});

// ------------------------------------------------------------ groups
const group = (c, X, name, more = {}) => rpc(c, "create_group", { p_center: X.id, p_name: name, p_course: X.course, p_branch: X.branch, p_start_date: M[2], p_weekdays: [1, 2, 3, 4, 5, 6, 7], p_start_time: "06:00", p_end_time: "07:00", ...more });
await need("groups", "timetable made; the same teacher or room at the same time is refused; another room and teacher is fine", async () => {
  A.g1 = await group(P.admin, A, "Morning", { p_mentor: id.mentor1, p_room_name: "101", p_capacity: 12 });
  const n = await must(service.from("lessons").select("starts_at").eq("group_id", A.g1).order("starts_at").limit(1), "lessons"); same(localDay(n[0].starts_at), M[2], "first lesson");
  await refused(group(P.admin, A, "Same teacher", { p_mentor: id.mentor1, p_room_name: "102" }).then(() => ({}), (e) => ({ error: e })), /conflict|overlap|busy|exclusion|already|constraint/i, "the same teacher twice");
  await refused(group(P.admin, A, "Same room", { p_mentor: id.mentor2, p_room_name: "101" }).then(() => ({}), (e) => ({ error: e })), /conflict|overlap|busy|exclusion|already|constraint/i, "the same room twice");
  A.g2 = await group(P.admin, A, "Second", { p_mentor: id.mentor2, p_room_name: "102", p_capacity: 12 });
  // a group's first 12 weeks are made at once; the nightly job adds the rest, here the desk does it by hand
  // early in a month the first 12 weeks already reach two weeks ahead
  const rest = moreLessons(M[2], plus(TODAY, 14)); if (rest) for (const g of [A.g1, A.g2]) await rpc(P.admin, "generate_lessons", { p_group: g, ...rest });
  A.small = await group(P.admin, A, "One seat", { p_room_name: "103", p_capacity: 1, p_start_date: TODAY, p_weekdays: [] });
  same((await must(service.from("groups").select("name").eq("center_id", A.id), "groups")).length, 3, "refused groups leave nothing behind");
  B.g = await group(P.ownerB, B, "Other", { p_start_date: TODAY, p_weekdays: [] });
});

// ------------------------------------------------------------ leads
const S = {}, E = {}, I = {};
const enrolmentOf = async (s) => (await must(service.from("enrollments").select("id").eq("student_id", S[s]).eq("status", "active").single(), "enrolment")).id;
await step("leads", "called, trial booked, attended, enrolled: one student, one parent, one invoice; the history is complete", async () => {
  const lead = await rpc(P.admin, "create_lead", { p_center: A.id, p_full_name: "Lead One", p_phone: phoneOf("31"), p_source: "instagram", p_contact_name: "Mother One", p_course: A.course }); A.lead = lead;
  await refused(P.admin.rpc("create_lead", { p_center: A.id, p_full_name: "Again", p_phone: phoneOf("31") }), /duplicate phone/, "the same phone");
  await rpc(P.admin, "move_lead", { p_lead: lead, p_stage: "contacted", p_note: "called" });
  const next = (await must(service.from("lessons").select("id").eq("group_id", A.g1).gt("starts_at", new Date().toISOString()).order("starts_at").limit(1).single(), "a lesson")).id;
  await rpc(P.admin, "book_trial", { p_lead: lead, p_lesson: next }); await rpc(P.admin, "move_lead", { p_lead: lead, p_stage: "trial_attended" });
  // five clicks at once: one student
  const five = await Promise.all(Array.from({ length: 5 }, () => P.admin.rpc("convert_lead", { p_lead: lead, p_group: A.g1, p_parent_relationship: "mother", p_start: TODAY })));
  same(five.filter((r) => !r.error).length, 1, "enrolled once out of five clicks"); S.one = five.find((r) => !r.error).data; bill("one", M[0], 800000, 0, "g1", TODAY);
  // KNOWN DEFECT (docs/STAGING-RELEASE-LOG.md): a new lead's student starts on the database's UTC day, whatever p_start
  // says. While that is still last month in UTC, last month is billed as well. Counted here so that every later sum
  // stays exact; delete this line with the fix.
  if (monthOf(new Date().toISOString().slice(0, 10)) !== M[0]) { bill("one", M[1], 800000, 0, "g1", TODAY); console.log("KNOWN DEFECT  the lead's student is billed for last month too (00:00-05:00 on the 1st)"); }
  same((await must(service.from("students").select("id").eq("center_id", A.id), "students")).length, 1, "students");
  same(await must(service.from("guardians").select("full_name, phone").eq("student_id", S.one), "parent"), [{ full_name: "Mother One", phone: phoneOf("31") }], "the parent");
  same((await must(service.from("lead_events").select("kind, stage").eq("lead_id", lead).order("at").order("id"), "history")).map((e) => `${e.kind}:${e.stage}`), ["created:new", "stage:contacted", "trial:trial_booked", "stage:trial_attended", "converted:enrolled"], "history");
});
await step("leads", "lost needs a reason, comes back; the report by source adds up", async () => {
  const l = await rpc(P.admin, "create_lead", { p_center: A.id, p_full_name: "Lead Two", p_phone: phoneOf("32"), p_source: "telegram" });
  await refused(P.admin.rpc("move_lead", { p_lead: l, p_stage: "lost" }), /reason/, "lost without a reason"); await rpc(P.admin, "move_lead", { p_lead: l, p_stage: "lost", p_lost_reason: "price" });
  const r = await must(P.admin.from("lead_conversion").select("source, leads, enrolled, ever_lost, open").eq("center_id", A.id).order("source"), "report");
  same(r, [{ source: "instagram", leads: 1, enrolled: 1, ever_lost: 0, open: 0 }, { source: "telegram", leads: 1, enrolled: 0, ever_lost: 1, open: 0 }], "conversion");
});

// ------------------------------------------------------------ enrolment
await need("enrolment", "students from two months ago, a discount, a full group, a last seat taken by five at once", async () => {
  const add = async (s, g, fee, disc, start, more = {}) => { S[s] = await rpc(P.admin, "create_student", { p_center: A.id, p_full_name: `Student ${s}`, p_phone: phoneOf(`4${Object.keys(S).length}`), ...more });
    await rpc(P.admin, "enroll_student", { p_student: S[s], p_group: A[g], p_monthly_fee: fee, p_discount_percent: disc, p_start_date: start }); bill(s, `${start.slice(0, 7)}-01`, fee ?? 800000, disc, g, start); };
  await add("full", "g1", null, 0, M[2], { p_parent_name: "Father Full", p_parent_phone: phoneOf("50") }); await add("disc", "g1", 799999, 12.5, M[2]); await add("debt", "g2", 600000, 0, M[1]); await add("left", "g2", 600000, 0, M[1]); await add("move", "g2", 650000, 0, M[1]);
  await refused(P.admin.rpc("enroll_student", { p_student: S.full, p_group: A.g1 }), /already enrolled/, "the same group twice");
  await refused(P.admin.rpc("enroll_student", { p_student: S.full, p_group: A.g2, p_discount_percent: 101 }), null, "101% off");
  const extra = await Promise.all([1, 2, 3, 4, 5].map((n) => rpc(P.admin, "create_student", { p_center: A.id, p_full_name: `Waiting ${n}` })));
  const r = await Promise.all(extra.map((s) => P.admin.rpc("enroll_student", { p_student: s, p_group: A.small, p_monthly_fee: 0, p_start_date: TODAY }))); same(r.filter((x) => !x.error).length, 1, "one seat");
  if (r.some((x) => x.error && !/full/.test(x.error.message))) throw new Error(`another reason: ${r.map((x) => x.error?.message)}`);
  led.invoices.push({ s: "seat", m: M[0], group: "small", amount: 0, due: [plus(M[0], 4), TODAY].sort().at(-1), void: false });
});
await step("enrolment", "a file of students: good rows saved, bad rows named, the same file again adds nobody", async () => {
  const rows = [{ row: 2, full_name: "Import One", phone: phoneOf("61"), parent_name: "P", parent_phone: phoneOf("62"), group_id: A.g2, monthly_fee: 500000, due_day: 10 }, { row: 3, full_name: "Import Two", phone: phoneOf("61") }, { row: 4, full_name: "Import Three", phone: phoneOf("63"), group_id: B.g }];
  const r = await rpc(P.admin, "import_students", { p_center: A.id, p_rows: rows }); same(r.map((x) => [x.row_no, !!x.student_id]), [[2, true], [3, false], [4, false]], "rows"); S.imp = r[0].student_id; bill("imp", M[0], 500000, 0, "g2", TODAY, 10);
  const again = await rpc(P.admin, "import_students", { p_center: A.id, p_rows: rows.slice(0, 1) }); if (again[0].student_id) throw new Error("the same student twice");
});

// ------------------------------------------------------------ billing
await need("billing", "every month billed once, also when the button is pressed four times at once; amounts, due dates", async () => {
  for (const m of [M[1], M[0]]) await Promise.all([1, 2, 3, 4].map(() => rpc(P.admin, "generate_invoices", { p_center: A.id, p_period: m })));
  for (const s of ["full", "disc"]) for (const m of [M[1], M[0]]) bill(s, m, s === "full" ? 800000 : 799999, s === "full" ? 0 : 12.5, "g1", M[2]);
  for (const s of ["debt", "left", "move"]) bill(s, M[0], s === "move" ? 650000 : 600000, 0, "g2", M[1]);
  const rows = await must(service.from("invoices").select("id, student_id, period, amount, due_date").eq("center_id", A.id), "invoices"), nameOf = Object.fromEntries(Object.entries(S).map(([k, v]) => [v, k]));
  const flat = (xs) => xs.map((x) => x.join(" ")).sort(); same(flat(rows.map((r) => [nameOf[r.student_id] ?? "seat", r.period, r.amount, r.due_date])), flat(led.invoices.map((i) => [i.s, i.m, i.amount, i.due])), "invoices");
  for (const r of rows) { const i = inv(nameOf[r.student_id] ?? "seat", r.period); i.id = r.id; }
  return `${rows.length} invoices`;
});

// ------------------------------------------------------------ payments
const pay = async (s, m, amount, method, day) => { const i = inv(s, m), [p] = await rpc(P.admin, "record_payment", { p_invoice: i.id, p_amount: amount, p_method: method, p_paid_at: noon(day) }); led.payments.push({ inv: i, amount, method, day, id: p.payment_id, receipt: p.receipt_no }); return p.payment_id; };
const inLast = plus(M[1], 9);
await need("payments", "full, partial, too much, void; two desks at once cannot take the same debt twice", async () => {
  await pay("full", M[2], 800000, "cash", plus(M[2], 3)); await pay("full", M[1], 500000, "card", inLast); await pay("disc", M[2], inv("disc", M[2]).amount, "bank_transfer", plus(M[2], 4)); await pay("disc", M[1], inv("disc", M[1]).amount, "cash", inLast); await pay("move", M[1], 650000, "cash", inLast);
  const i = inv("full", M[1]).id; await refused(P.admin.rpc("record_payment", { p_invoice: i, p_amount: 300001, p_method: "cash" }), /exceeds the remaining balance 300000/, "one sum too much");
  for (const x of [0, -5]) await refused(P.admin.rpc("record_payment", { p_invoice: i, p_amount: x, p_method: "cash" }), /positive/, `an amount of ${x}`);
  const race = await Promise.all([1, 2, 3, 4, 5].map(() => P.admin.rpc("record_payment", { p_invoice: inv("move", M[0]).id, p_amount: 650000, p_method: "cash" }))), won = race.filter((r) => !r.error); same(won.length, 1, "payments out of five");
  led.payments.push({ inv: inv("move", M[0]), amount: 650000, method: "cash", day: TODAY, id: won[0].data[0].payment_id, receipt: won[0].data[0].receipt_no });
});
await step("payments", "a refund by the owner only, never more than was paid; a credit; a void with a reason; nothing can be edited or deleted", async () => {
  const p = led.payments.find((x) => x.inv === inv("disc", M[1])); await refused(P.admin.rpc("refund_payment", { p_payment: p.id, p_amount: 100000, p_reason: "test" }), /forbidden|permission/i, "a refund by the admin");
  const [r] = await rpc(P.owner, "refund_payment", { p_payment: p.id, p_amount: 100000, p_reason: "Ill for a week" }); led.payments.push({ inv: p.inv, amount: -100000, method: p.method, day: TODAY, id: r.payment_id, receipt: r.receipt_no });
  await refused(P.owner.rpc("refund_payment", { p_payment: p.id, p_amount: p.amount - 99999, p_reason: "more" }), /exceeds refundable/, "more than was paid");
  await rpc(P.admin, "credit_invoice", { p_invoice: inv("disc", M[0]).id, p_amount: 50000, p_reason: "goodwill" }); led.credits.push({ inv: inv("disc", M[0]), amount: 50000 });
  await refused(P.admin.rpc("void_invoice", { p_invoice: inv("full", M[2]).id, p_reason: "a mistake" }), null, "voiding a paid invoice");
  const v = inv("imp", M[0]); await rpc(P.admin, "void_invoice", { p_invoice: v.id, p_reason: "Paid before Jamy" }); v.void = true;
  for (const c of [P.admin, P.owner]) { await c.from("payments").update({ amount: 1 }).eq("id", p.id); await c.from("payments").delete().eq("id", p.id); }
  await refused(service.from("payments").update({ amount: 1 }).eq("id", p.id), /append/i, "editing a payment with the service key"); same((await must(service.from("payments").select("amount").eq("id", p.id).single(), "payment")).amount, p.amount, "the payment afterwards");
  const receipts = led.payments.map((x) => x.receipt); same(new Set(receipts).size, receipts.length, "receipt numbers");
});

// ------------------------------------------------------------ moving and leaving
await step("enrolment", "moving to another group bills nothing twice; leaving voids what comes after and keeps the debt before", async () => {
  await rpc(P.admin, "transfer_student", { p_enrollment: await enrolmentOf("move"), p_to_group: A.g1, p_date: TODAY, p_keep_fee: true });
  same((await must(service.from("invoices").select("id").eq("student_id", S.move).eq("status", "open"), "invoices")).length, 2, "invoices of the one who moved");
  const r = await rpc(P.admin, "end_enrollment", { p_enrollment: await enrolmentOf("left"), p_last_day: endOf(M[1]), p_reason: "price" }); same([r.voided, r.student_left], [1, true], "leaving"); inv("left", M[0]).void = true;
  await rpc(P.admin, "generate_invoices", { p_center: A.id, p_period: M[0] }); same((await must(service.from("invoices").select("id").eq("student_id", S.left).eq("status", "open"), "invoices")).length, 1, "open invoices of the one who left");
});

// ------------------------------------------------------------ attendance
let lessons;
await need("attendance", "the mentor marks last month; another mentor, a stranger's student and a future lesson are refused; a correction replaces", async () => {
  lessons = async (g, from, n) => (await must(service.from("lessons").select("id").eq("group_id", A[g]).gte("starts_at", noon(from)).lte("starts_at", new Date().toISOString()).order("starts_at").limit(n), "lessons")).map((l) => l.id);
  const mark = (c, l, list) => c.rpc("mark_attendance", { p_lesson: l, p_records: list.map(([s, status]) => ({ student_id: S[s] ?? s, status })) });
  const one = await lessons("g1", plus(M[1], 1), 6), two = await lessons("g2", plus(M[1], 1), 4);
  for (const [i, l] of one.entries()) await must(mark(P.mentor1, l, [["full", i < 2 ? "absent" : i === 2 ? "late" : i === 3 ? "excused" : "present"], ["disc", "present"]]), "marking");
  for (const l of two) await must(mark(P.mentor2, l, [["debt", "present"], ["left", "absent"]]), "marking");
  await must(mark(P.mentor1, one[0], [["full", "present"]]), "correcting");   // full: 1 absent, 1 late, 1 excused, 3 present
  await refused(mark(P.mentor2, one[0], [["full", "present"]]), /forbidden|permission/i, "another mentor's lesson"); await refused(mark(P.mentor1, one[0], [["debt", "present"]]), /not in this group/, "a student of another group");
  const next = (await must(service.from("lessons").select("id").eq("group_id", A.g1).gt("starts_at", new Date(Date.now() + 2 * 3600e3).toISOString()).order("starts_at").limit(1), "lesson"))[0].id; await refused(mark(P.mentor1, next, [["full", "present"]]), /not started/, "a future lesson");
  A.marked = { g1: one, g2: two };
});

// ------------------------------------------------------------ payroll
const PAYROLL = { mentor1: 6 * 60000 + 200000, mentor2: 0 };
await need("payroll", "per lesson and a share of the fees, a bonus, last month approved by the owner once; a payslip never changes afterwards", async () => {
  await rpc(P.owner, "set_payroll_enabled", { p_center: A.id, p_on: true });
  await rpc(P.admin, "set_pay_rule", { p_center: A.id, p_member: id.mentor1, p_kind: "per_lesson", p_starts_on: M[1], p_rate: 60000 }); await rpc(P.admin, "set_pay_rule", { p_center: A.id, p_member: id.mentor2, p_kind: "fee_share", p_starts_on: M[1], p_percent: 40 });
  await rpc(P.admin, "add_pay_adjustment", { p_center: A.id, p_member: id.mentor1, p_month: M[1], p_amount: 200000, p_reason: "exam results" });
  PAYROLL.mentor2 = Math.round(0.4 * sum(led.payments.filter((p) => p.inv.group === "g2" && p.day >= M[1] && p.day <= endOf(M[1])), (p) => p.amount));   // the fee of the one who moved later stays with the old group's teacher
  const read = async (c) => Object.fromEntries((await rpc(c, "payroll_month", { p_center: A.id, p_month: M[1] })).lines.map((l) => [Object.keys(id).find((k) => id[k] === l.member_id), Number(l.amount)]));
  same(await read(P.owner), PAYROLL, "pay"); same(await read(P.mentor1), { mentor1: PAYROLL.mentor1 }, "a mentor sees only their own");
  await refused(P.admin.rpc("approve_payroll", { p_center: A.id, p_month: M[1] }), /forbidden|permission/i, "approval by the admin"); await refused(P.owner.rpc("approve_payroll", { p_center: A.id, p_month: M[0] }), /once it has ended/, "a month that goes on");
  await refused(P.admin.rpc("set_pay_rule", { p_center: A.id, p_member: id.admin, p_kind: "fixed", p_starts_on: M[1], p_base: 1e7 }), /own pay/, "an admin's own pay");
  A.payroll = read;
});

// ------------------------------------------------------------ the pages, as the owner and the admin
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), T = (en) => new RegExp([en, uz[en], ru[en]].filter(Boolean).map((s) => esc(s).replace(/\\\{\w+\\\}/g, ".+")).join("|"), "i"), Exactly = (en) => new RegExp(`^\\s*(${T(en).source})\\s*$`, "i");
const numbers = (t) => new Set([...t.matchAll(/\d{1,3}(?:[,.\u00a0\u202f ]\d{3})+(?!\d)|\d+/g)].map((m) => Number(m[0].replace(/\D/g, ""))));
browser = await chromium.launch();
async function signIn(c) {
  const p = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage(); p.setDefaultTimeout(15000); p.on("pageerror", (e) => browserErrors.push(`${new URL(p.url()).pathname}: ${e.message}`)); p.on("response", (r) => { if (r.status() >= 500 && r.url().startsWith(BASE)) browserErrors.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await p.goto(`${BASE}/login`); await p.fill('input[name="identifier"]', c.email); await p.fill('input[name="password"]', PASS); await p.locator('button[type="submit"]').first().click(); await p.waitForURL((u) => !/\/login|^\/$/.test(u.pathname), { timeout: 30000 }); return p;
}
let shot = 0; const text = async (p, url) => { await p.goto(`${BASE}${url}`); await p.waitForLoadState("networkidle").catch(() => {}); await p.screenshot({ path: `${OUT}/${String(++shot).padStart(2, "0")}${url.replace(/\W+/g, "-")}.png`, fullPage: true }); return p.locator("main").last().innerText(); };
const shows = (t, n, what) => { if (!numbers(t).has(Math.abs(n))) throw new Error(`${what}: ${n.toLocaleString("en-US")} is not on the page`); };
let owner, admin;
await need("pages", "the owner and the admin sign in", async () => { [owner, admin] = await Promise.all([signIn(P.owner), signIn(P.admin)]); });
await step("payroll", "on the page: the total, approving last month; the salaries land in Finance once", async () => {
  const t = await text(owner, `/payroll?month=${M[1].slice(0, 7)}`), total = PAYROLL.mentor1 + PAYROLL.mentor2; for (const [n, w] of [[PAYROLL.mentor1, "the first mentor"], [PAYROLL.mentor2, "the second mentor"], [total, "the total"]]) shows(t, n, w);
  await owner.getByRole("button", { name: T("Approve {month}") }).first().click(); const d = owner.locator("dialog[open]"); shows(await d.innerText(), total, "the dialog"); await d.getByRole("button", { name: Exactly("Approve") }).click(); await d.waitFor({ state: "detached" });
  await refused(P.owner.rpc("approve_payroll", { p_center: A.id, p_month: M[1] }), /already approved/, "approving twice");
  for (const k of ["mentor1", "mentor2"]) led.expenses.push({ day: endOf(M[1]), amount: PAYROLL[k], category: "salaries" });
  await rpc(P.owner, "record_expense", { p_center: A.id, p_spent_on: TODAY, p_category: "rent", p_amount: 1234000, p_description: "Rent" }); led.expenses.push({ day: TODAY, amount: 1234000, category: "rent" });
});
await step("payroll", "a lesson marked after the approval: paid once in this month's payroll with its date and month, corrected and taken back exactly, on the pages of the owner and the teacher", async () => {
  const [lesson] = await lessons("g1", plus(M[1], 10), 1), day = localDay((await must(service.from("lessons").select("starts_at").eq("id", lesson).single(), "lesson")).starts_at);
  const mark = (s, status) => must(P.mentor1.rpc("mark_attendance", { p_lesson: lesson, p_records: [{ student_id: S[s], status }] }), "a lesson marked late");
  const line = async (c = P.owner) => (await rpc(c, "payroll_month", { p_center: A.id, p_month: M[0] })).lines.find((l) => l.member_id === id.mentor1);
  const had = Number((await line()).adjustments), extra = async () => Number((await line()).adjustments) - had;
  await Promise.all([mark("full", "present"), mark("full", "present"), mark("full", "present")]); same(await extra(), 60000, "one lesson, saved three times at once");
  await mark("full", "absent"); await mark("full", "present"); same(await extra(), 60000, "a price per lesson does not depend on who came");
  const row = (await line(P.mentor1)).adjustment_list.find((x) => x.late_month); same([row.late_month, row.late_days, row.late_cause, Number(row.amount)], [M[1], [day], "marked", 60000], "what it says");
  await refused(P.owner.rpc("void_pay_adjustment", { p_adjustment: row.id, p_reason: "test" }), /can't be removed/, "removing it by hand");
  await must(P.admin.from("lessons").update({ status: "scheduled" }).eq("id", lesson), "taken back"); same(await extra(), 0, "taken back"); await mark("full", "present"); same(await extra(), 60000, "held after all");
  same((await must(P.owner.from("audit_log").select("id").eq("table_name", "pay_adjustments").not("new_data->>late_month", "is", null), "audit log")).length, 3, "steps in the audit log");
  same(await A.payroll(P.owner), PAYROLL, "the payslips after it");
  const mentor = await signIn(P.mentor1), pages = await Promise.all([[owner, "the owner"], [mentor, "the teacher"]].map(async ([p, who]) => [await text(p, `/payroll?month=${M[0].slice(0, 7)}`), who]));
  for (const [t, who] of pages) { shows(t, 60000, `${who}'s page`); for (const n of [String(Number(day.slice(8))), day.slice(0, 4)]) if (!new RegExp(`\\b${n}\\b`).test(t)) throw new Error(`${who}'s page does not name the day ${day}`); if (!T("Attendance was marked after the payroll for {month} was approved.").test(t)) throw new Error(`${who}'s page does not say why`); }
  await mentor.context().close();
});
await step("debts", "the debtors page: exactly the people, the sums and nobody else", async () => {
  const debt = {}; for (const i of led.invoices) if (late(i)) debt[i.s] = (debt[i.s] ?? 0) + owes(i); if (Object.keys(debt).length < 3) throw new Error("too few debtors to test");
  const t = await text(admin, "/payments/debtors"); shows(t, sum(Object.values(debt)), "the total"); for (const [s, n] of Object.entries(debt)) shows(t, n, s);
  for (const s of ["one", "full", "disc", "debt", "left", "move", "imp"]) { const name = s === "one" ? "Lead One" : s === "imp" ? "Import One" : `Student ${s}`; if (t.includes(name) !== s in debt) throw new Error(`${name} is ${s in debt ? "missing" : "on the list"}`); }
  return `${Object.keys(debt).length} debtors, ${sum(Object.values(debt)).toLocaleString("en-US")} UZS`;
});
await step("money", "Finance and Reports: received, refunds, expenses, net, outstanding, overdue, by month and by method", async () => {
  const from = M[2], cash = cashIn(from, TODAY), exp = sum(led.expenses, (e) => e.amount), out = sum(live(), owes), over = sum(live().filter(late), owes);
  const f = await rpc(P.owner, "cash_operating_result", { p_center: A.id, p_from: from, p_to: TODAY });
  same([f.collected, f.refunds, f.expenses, f.net_cash_result, f.receivables_now].map((x) => (typeof x === "object" ? { outstanding: Number(x.outstanding), overdue: Number(x.overdue) } : Number(x))), [cash, 100000, exp, cash - exp, { outstanding: out, overdue: over }], "Finance");
  same(f.months.map((m) => [m.month, Number(m.collected), Number(m.expenses)]), [2, 1, 0].map((n) => [M[n], cashIn(M[n], endOf(M[n])), sum(led.expenses.filter((e) => e.day.startsWith(M[n].slice(0, 7))), (e) => e.amount)]), "by month");
  const r = await rpc(P.admin, "center_report", { p_center: A.id, p_from: from, p_to: TODAY }); same([r.money.collected, r.invoices.invoiced, r.invoices.outstanding, r.invoices.overdue].map(Number), [cash, sum(live(), (i) => i.amount), out, over], "Reports");
  same(Object.values(r.money.by_method).reduce((a, x) => a + Number(x), 0), cash + 100000, "by method"); same([r.attendance.present, r.attendance.absent, r.attendance.excused], [6 + 4 + 4 + 1, 1 + 4, 1], "attendance");
  const t = await text(owner, "/finance?period=quarter"); for (const [n, w] of [[cash, "received"], [exp, "expenses"], [cash - exp, "the result"], [out, "outstanding"], [over, "overdue"]]) shows(t, n, w); shows(await text(owner, "/reports?period=quarter"), cash, "Reports, received");
  const g = await rpc(P.owner, "group_economics", { p_center: A.id, p_from: from, p_to: TODAY }); same(Number(g.totals.paid), cash, "groups, paid"); same(Number(g.totals.invoiced), sum(live(), (i) => i.amount), "groups, invoiced"); same(Number(g.totals.owed), out, "groups, owed");
});
await step("money", "every page of the desk opens and shows the right student", async () => { for (const [u, s] of [["/dashboard", null], ["/leads?view=list&show=all", "Lead One"], [`/leads/${A.lead}`, "Mother One"], ["/leads/report", null], ["/students", "Student full"], [`/students/${S.full}`, "Father Full"], [`/groups/${A.g1}`, "Student move"], ["/payments", "Student debt"], ["/attendance", null], ["/schedule", null]]) { const t = await text(admin, u); if (new URL(admin.url()).pathname !== u.split("?")[0]) throw new Error(`${u} went to ${admin.url()}`); if (s && !t.includes(s)) throw new Error(`${u}: no ${s}`); } });
await step("money", "the student and the parent see their own balance, and it is the desk's", async () => {
  await invited(P.admin, A.id, "student", "student", { p_student: S.full }); const g = (await must(service.from("guardians").select("id").eq("student_id", S.full).single(), "guardian")).id; await invited(P.admin, A.id, "parent", "parent", { p_guardian: g });
  const debt = sum(live().filter((i) => i.s === "full"), owes);
  for (const [w, u] of [["student", "/student/payments"], ["parent", "/parent/payments"]]) { const rows = await must(P[w].from("invoice_balances").select("student_id, balance"), w); same([...new Set(rows.map((r) => r.student_id))], [S.full], `${w}: whose`); same(sum(rows, (r) => Number(r.balance)), debt, `${w}: balance`); const p = await signIn(P[w]); shows(await text(p, u), debt, u); await p.context().close(); }
});

// ------------------------------------------------------------ rights: every action, every role, and the other centre
const count = async () => Object.fromEntries(await Promise.all(["leads", "lead_events", "students", "guardians", "enrollments", "invoices", "payments", "invoice_credits", "expenses", "pay_rules", "pay_adjustments", "payslips", "payroll_months", "groups", "memberships", "attendance_records", "fee_changes"].map(async (t) => { const r = await service.from(t).select("center_id", { count: "exact", head: true }).in("center_id", [A.id, B.id]); return [t, r.error ? `error ${r.error.code}` : r.count]; })));
const DESK = ["owner", "admin"], OWNER = ["owner"], ALL = ["owner", "admin", "academic", "mentor1", "mentor2", "student", "parent", "ownerB", "visitor"];
await step("permissions", "27 actions as 9 kinds of people: only those who may, and a refusal changes nothing", async () => {
  P.visitor = anon; const e = await enrolmentOf("debt"), i = inv("debt", M[0]).id, pid = led.payments[0].id, x = { p_center: A.id };
  const acts = [
    ["create_lead", { ...x, p_full_name: "Sneaky" }, DESK], ["add_lead_note", { p_lead: A.lead, p_note: "x" }, DESK], ["move_lead", { p_lead: A.lead, p_stage: "contacted" }, DESK], ["convert_lead", { p_lead: A.lead, p_group: A.g1 }, DESK], ["save_lead_form", { ...x, p_enabled: true, p_with_test: true }, DESK],
    ["enroll_student", { p_student: S.debt, p_group: A.g1 }, DESK], ["transfer_student", { p_enrollment: e, p_to_group: A.g1, p_date: TODAY, p_keep_fee: true }, DESK], ["end_enrollment", { p_enrollment: e, p_last_day: TODAY, p_reason: "price" }, DESK], ["change_enrollment_fee", { p_enrollment: e, p_monthly_fee: 1, p_discount_percent: 0, p_reason: "correction", p_note: "test" }, DESK], ["set_billing_plan", { p_enrollment: e, p_mode: "package", p_price: 1, p_reason: "test", p_package_lessons: 8 }, DESK],
    ["generate_invoices", { ...x, p_period: M[0] }, DESK], ["record_payment", { p_invoice: i, p_amount: 1, p_method: "cash" }, DESK], ["credit_invoice", { p_invoice: i, p_amount: 1, p_reason: "goodwill" }, DESK], ["void_invoice", { p_invoice: i, p_reason: "test" }, DESK], ["refund_payment", { p_payment: pid, p_amount: 1, p_reason: "test" }, OWNER], ["remind_payment", { p_invoice: i }, DESK], ["import_students", { ...x, p_rows: [{ row: 1, full_name: "Sneaky" }] }, DESK], ["import_groups", { ...x, p_rows: [] }, DESK],
    ["set_pay_rule", { ...x, p_member: id.mentor1, p_kind: "fixed", p_starts_on: M[0], p_base: 1 }, DESK], ["add_pay_adjustment", { ...x, p_member: id.mentor1, p_month: M[0], p_amount: 1, p_reason: "test" }, DESK], ["approve_payroll", { ...x, p_month: M[1] }, OWNER], ["record_expense", { ...x, p_spent_on: TODAY, p_category: "other", p_amount: 1, p_description: "test" }, OWNER],
    ["cash_operating_result", { ...x, p_from: M[0], p_to: TODAY }, OWNER], ["center_report", { ...x, p_from: M[0], p_to: TODAY }, DESK], ["group_economics", { ...x, p_from: M[0], p_to: TODAY }, DESK], ["set_auto_billing", { ...x, p_on: true }, OWNER], ["invite_member", { ...x, p_role: "admin", p_full_name: "Sneaky" }, OWNER],
  ];
  const before = await count(), wrong = [];
  // those who may not; that those who may can, the steps above have shown
  for (const [fn, args, may] of acts) await Promise.all(ALL.filter((w) => !may.includes(w)).map(async (w) => { const r = await P[w].rpc(fn, args); if (!r.error) wrong.push(`${w} may ${fn}`); else if (!/forbidden|permission denied|only the owner|not allowed/i.test(r.error.message)) wrong.push(`${w}, ${fn}: "${r.error.message}"`); }));
  if (wrong.length) throw new Error(wrong.join("; ")); same(await count(), before, "rows"); return `${acts.length} actions, ${sum(acts, (a) => ALL.length - a[2].length)} refusals`;
});
const TABLES = ["leads", "lead_events", "students", "guardians", "enrollments", "invoices", "payments", "invoice_credits", "expenses", "pay_rules", "pay_adjustments", "payslips", "attendance_records", "groups", "lessons", "invoice_balances", "lead_conversion", "audit_log"];
await step("permissions", "reading: money, leads and pay only where they belong; nobody writes a table directly", async () => {
  const sees = async (w) => (await Promise.all(TABLES.map(async (t) => ((await P[w].from(t).select("center_id").eq("center_id", A.id).limit(1)).data?.length ? t : null)))).filter(Boolean);
  const money = ["invoices", "payments", "invoice_credits", "expenses", "invoice_balances", "leads", "lead_events", "lead_conversion", "audit_log"], bad = [];
  for (const w of ["academic", "mentor1", "mentor2"]) for (const t of await sees(w)) if (money.includes(t)) bad.push(`${w} reads ${t}`);
  for (const w of ["student", "parent"]) for (const t of await sees(w)) if (["expenses", "leads", "lead_events", "lead_conversion", "pay_rules", "pay_adjustments", "payslips", "audit_log"].includes(t)) bad.push(`${w} reads ${t}`);
  if ((await sees("admin")).includes("expenses")) bad.push("the admin reads expenses"); for (const w of ["ownerB", "visitor"]) for (const t of await sees(w)) bad.push(`${w} reads ${t}`);
  const roster = await must(P.mentor2.from("students").select("id"), "roster"); if (roster.some((r) => r.id === S.full)) bad.push("a mentor sees a student of another mentor's group");
  const slips = await must(P.mentor1.from("payslips").select("member_id"), "payslips"); if (slips.some((s) => s.member_id !== id.mentor1)) bad.push("a mentor reads another's payslip");
  const row = { invoices: [{ amount: 1 }, inv("debt", M[0]).id], payments: [{ amount: 1 }, led.payments[0].id], enrollments: [{ monthly_fee: 1 }, await enrolmentOf("debt")], students: [{ full_name: "Changed" }, S.debt], leads: [{ stage: "new" }, A.lead] };
  for (const w of ALL.filter((x) => !DESK.includes(x))) for (const [t, [set, key]] of Object.entries(row)) { const r = await P[w].from(t).update(set).eq("id", key).select("id"); if (r.data?.length) bad.push(`${w} changed ${t}`); const d = await P[w].from(t).delete().eq("id", key).select("id"); if (d.data?.length) bad.push(`${w} deleted from ${t}`); }
  for (const w of DESK) for (const t of ["invoices", "payments", "enrollments", "leads"]) { const r = await P[w].from(t).update(row[t][0]).eq("id", row[t][1]).select("id"); if (r.data?.length) bad.push(`${w} changed ${t} past the rules`); }
  if (bad.length) throw new Error(bad.join("; "));
});
await step("isolation", "nothing of one centre can be joined to another: student, group, teacher, branch, lead, payment", async () => {
  const sB = await rpc(P.ownerB, "create_student", { p_center: B.id, p_full_name: "Other centre" }), lB = await rpc(P.ownerB, "create_lead", { p_center: B.id, p_full_name: "Other lead" }), before = await count(), x = (c, fn, a) => refused(c.rpc(fn, a), null, fn);
  await x(P.admin, "enroll_student", { p_student: sB, p_group: A.g1 }); await x(P.ownerB, "enroll_student", { p_student: S.debt, p_group: B.g }); await x(P.admin, "transfer_student", { p_enrollment: await enrolmentOf("debt"), p_to_group: B.g, p_date: TODAY, p_keep_fee: true });
  await x(P.admin, "convert_lead", { p_lead: lB, p_group: A.g1 }); await x(P.ownerB, "convert_lead", { p_lead: lB, p_group: A.g1 }); await x(P.admin, "create_student", { p_center: A.id, p_full_name: "Mixed", p_group: B.g }); await x(P.ownerB, "create_student", { p_center: B.id, p_full_name: "Mixed", p_branch: A.branch });
  await x(P.ownerB, "create_group", { p_center: B.id, p_name: "Mixed", p_course: B.course, p_branch: B.branch, p_mentor: id.mentor1 }); await x(P.ownerB, "create_group", { p_center: B.id, p_name: "Mixed", p_course: A.course, p_branch: B.branch }); await x(P.ownerB, "invite_member", { p_center: B.id, p_role: "student", p_full_name: "Mixed", p_student: S.debt });
  await x(P.ownerB, "set_pay_rule", { p_center: B.id, p_member: id.mentor1, p_kind: "fixed", p_starts_on: M[0], p_base: 1 });
  same(await count(), before, "rows");
  const p = await signIn(P.ownerB); for (const u of [`/students/${S.debt}`, `/groups/${A.g1}`, `/leads/${A.lead}`, `/payments/receipt/${led.payments[0].id}`]) { await p.goto(`${BASE}${u}`); await p.waitForLoadState("networkidle").catch(() => {}); if (/Student debt|Morning|Mother One|Student full/.test(await p.locator("body").innerText())) throw new Error(`${u} is shown to the other centre`); }
});
await step("permissions", "a suspended teacher is out at once", async () => {
  await rpc(P.owner, "set_member_status", { p_membership: id.mentor2, p_status: "suspended" }); same(((await P.mentor2.from("students").select("id")).data ?? []).length, 0, "students seen"); await refused(P.mentor2.rpc("mark_attendance", { p_lesson: A.marked.g2[0], p_records: [{ student_id: S.debt, status: "absent" }] }), /forbidden|permission/i, "marking");
});
await step("audit", "every payment, invoice and enrolment left a line in the audit log, with who did it", async () => {
  for (const t of ["payments", "invoices", "enrollments"]) { const rows = await must(service.from("audit_log").select("row_id, actor_user_id").eq("center_id", A.id).eq("table_name", t).eq("action", "insert"), t), n = (await count())[t]; const have = new Set(rows.map((r) => r.row_id)); const real = await must(service.from(t).select("id").eq("center_id", A.id), t); const miss = real.filter((r) => !have.has(r.id)); if (miss.length) throw new Error(`${t}: ${miss.length} of ${n} without a line`); if (rows.some((r) => !r.actor_user_id)) throw new Error(`${t}: a line without a person`); }
});

// ------------------------------------------------------------ refused since 0095
await step("payments", "a payment dated in the future is refused, and leaves nothing", async () => {
  const before = await count(); for (const d of [40, 1]) await refused(P.admin.rpc("record_payment", { p_invoice: inv("one", M[0]).id, p_amount: 1, p_method: "cash", p_paid_at: noon(plus(TODAY, d)) }), /dated in the future/, `a payment dated ${d} days ahead`); same(await count(), before, "rows");
});
await step("attendance", "a student who left is not marked in lessons after the last day; the old marks stay, and can be corrected", async () => {
  const mark = (l, status) => P.admin.rpc("mark_attendance", { p_lesson: l, p_records: [{ student_id: S.left, status }] });
  const l = (await lessons("g2", M[0], 1))[0]; if (l) await refused(mark(l, "present"), /not in this group/, "marking a student who left last month");
  const old = async () => (await must(service.from("attendance_records").select("lesson_id, status").eq("student_id", S.left).order("lesson_id"), "marks")); const was = await old(); if (!was.length) throw new Error("the old marks are gone");
  await must(mark(was[0].lesson_id, "excused"), "correcting"); same((await old())[0].status, "excused", "the corrected mark"); await must(mark(was[0].lesson_id, was[0].status), "back"); same(await old(), was, "old marks");
  return l ? "" : "no lesson this month yet";
});
await step("payroll", "a payment can't be dated into the approved month; dated today it is this month's, and the payslips stand", async () => {
  const slips = async () => must(service.from("payslips").select("*").eq("center_id", A.id).order("member_id"), "payslips"), was = await slips();
  const late = (more) => P.admin.rpc("record_payment", { p_invoice: inv("debt", M[1]).id, p_amount: 1000, p_method: "cash", ...more });
  await refused(late({ p_paid_at: noon(inLast) }), /already approved.*today's date/, "a payment dated into the approved month");
  const base = async () => sum((await rpc(P.owner, "payroll_month", { p_center: A.id, p_month: M[0] })).lines, (r) => Number(r.fee_base)), had = await base();
  await must(late({}), "the same money, today"); same(await base(), had + 1000, "fees counted in this month's payroll"); same(await slips(), was, "payslips of the approved month");
});
await finish();
