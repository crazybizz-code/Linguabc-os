// Joining with a phone, or by email: a short number is stopped, a refused invitation leaves no account behind,
// a number is taken only by a finished sign-up, and an account that is in use never loses its own;
// and login and recovery use the number the account was made with. The real server actions, on a small stand-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { fullPhone, storedForms } from "../../src/lib/auth/phone.ts";
import * as notices from "../../src/lib/auth/notices.ts";
import * as first from "../../src/lib/auth/first-password.ts";
import * as logins from "../../src/lib/auth/logins.ts";
import * as busy from "../../src/lib/auth/busy.ts";
import * as phones from "../../src/lib/auth/phone.ts";

const require = createRequire(import.meta.url);
const A = "+998760000001", B = "+998760000002", CODE = "0123456789AB";

const load = (file, stubs) => {
  const js = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: "CommonJS", target: "ES2022", esModuleInterop: true } }).outputText;
  const m = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] ?? require(id), m, m.exports);
  return m.exports;
};

/** Users, profiles (one phone, one account; a sign-up's metadata.phone is taken at once, as the trigger does) and memberships. */
function world() {
  const w = { users: new Map(), members: [], invite: { code: CODE, open: true }, refuse: null, lost: false, race: null, claims: [], session: null, n: 0 };
  const holder = (p) => [...w.users.values()].find((u) => u.phone === p);
  const roles = (id) => w.members.filter((m) => m.user === id);
  const add = (email, password, meta, confirmed) => {
    if (w.race) { const phone = w.race; w.race = null; add("other@qa.test", "x", { phone }, true); }
    const u = { id: `u${++w.n}`, email, password, phone: meta.phone && !holder(meta.phone) ? meta.phone : null, user_metadata: { ...meta },
      email_confirmed_at: confirmed ? new Date().toISOString() : null, created_at: new Date().toISOString() };
    w.users.set(u.id, u); return u;
  };
  /** The few table calls the code makes; `own`: row-level security, only one's own profile. */
  const from = (own) => (table) => {
    let change = null; const where = [];
    const run = () => {
      if (table === "memberships") return { data: roles(where[0][1]).map((m, i) => ({ id: `m${i}`, role: m.role, full_name: "", center_id: "c", centers: { name: "" } })), count: roles(where[0][1]).length, error: null };
      const rows = [...w.users.values()].filter((u) => (!own || u.id === w.session) && where.every(([k, v]) => u[k] === v));
      if (change?.phone && rows.length && holder(change.phone)) return { data: null, error: { code: "23505", message: "duplicate key" } };
      const data = rows.map((u) => { if (change) Object.assign(u, change); return { id: u.id, phone: u.phone }; });
      return { data, error: null };
    };
    const q = { select: () => q, update: (c) => { change = c; return q; }, eq: (k, v) => { where.push([k, v]); return q; }, is: (k, v) => { where.push([k, v]); return q; },
      maybeSingle: async () => ({ data: run().data?.[0] ?? null }), then: (ok, no) => Promise.resolve(run()).then(ok, no) };
    return q;
  };
  const admin = {
    from: from(false),
    rpc: async (_, a) => { w.claims.push(a.p_phone); return { data: [], error: null }; },
    auth: { admin: {
      createUser: async (u) => ({ data: { user: add(u.email, u.password, u.user_metadata, true) }, error: null }),
      deleteUser: async (id) => { w.users.delete(id); return { error: null }; },
      getUserById: async (id) => ({ data: { user: w.users.get(id) ? { ...w.users.get(id), phone: "" } : null } }),
    } },
  };
  const client = {
    from: from(true),
    rpc: async (fn, a) => {
      const good = w.invite.open && a.p_code === w.invite.code;
      if (fn === "invite_preview") return { data: good ? [{}] : [], error: null };
      if (fn === "create_center") { w.members.push({ user: w.session, role: "owner" }); return { error: null }; }
      if (w.refuse || !good) return { error: { message: w.refuse ?? "invalid or used invite code, or it has expired" } };
      w.members.push({ user: w.session, role: "student" }); w.invite.open = false;
      return { error: w.lost ? { message: "fetch failed" } : null };
    },
    auth: {
      signUp: async ({ email, password, options }) => { if (![...w.users.values()].some((u) => u.email === email)) add(email, password, options.data, false); return { data: {}, error: null }; },
      signInWithPassword: async ({ email, password }) => { const user = [...w.users.values()].find((u) => u.email === email && u.password === password && u.email_confirmed_at); w.session = user?.id ?? null; return user ? { data: { user }, error: null } : { data: {}, error: { message: "no" } }; },
      getUser: async () => ({ data: { user: w.users.get(w.session) ?? null } }),
      signOut: async () => { w.session = null; },
      updateUser: async ({ data }) => { Object.assign(w.users.get(w.session).user_metadata, data); return {}; },
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: null }) },
    },
  };
  const workspace = load("../../src/lib/auth/workspace.ts", { "server-only": {}, "./notices": notices, "./phone": phones, "./access": {} });
  const actions = load("../../src/app/(auth)/actions.ts", {
    "next/headers": { cookies: async () => ({ get: () => undefined, set() {}, delete() {} }) },
    "next/navigation": { redirect: (to) => { throw Object.assign(new Error("redirect"), { to }); } },
    "@/lib/safe-next": { safeNext: () => "/" }, "@/lib/supabase/server": { createClient: async () => client }, "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/auth/workspace": workspace, "@/lib/auth/portals": { isPortal: () => false }, "@/lib/auth/access": {}, "@/lib/auth/notices": notices, "@/lib/auth/phone": phones, "@/lib/auth/logins": logins, "@/lib/auth/busy": busy, "@/lib/auth/guard": { TRIES: "tries", guarded: async (_, f) => f() }, "@/lib/auth/first-password": first, "@/lib/auth/student-logins": {},
    "@/lib/supabase/config": { siteUrl: () => "https://qa.test" },
  });
  const send = async (action, fields) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); try { return await actions[action](undefined, f); } catch (e) { if (e.to) return { to: e.to }; throw e; } };
  const pass = { password: "First-pass-1", confirm: "First-pass-1" };
  w.byMail = (email) => [...w.users.values()].find((u) => u.email === email);
  w.old = (email, days) => { w.byMail(email).created_at = new Date(Date.now() - days * 864e5).toISOString(); };
  w.join = (phone, more = {}) => send("joinWithInvite", { code: CODE, full_name: "Aziz QA", phone, email: "", ...pass, ...more });
  w.register = (phone, email) => send("registerCenter", { name: "Aziz QA", center: "QA", phone, email, ...pass });
  /** The link in the email. */
  w.confirm = async (email) => { const u = w.byMail(email); u.email_confirmed_at = new Date().toISOString(); w.session = u.id; return workspace.finishOnboarding(client, u); };
  w.accept = () => send("acceptInviteSignedIn", { code: CODE });
  w.login = (identifier) => send("signIn", { identifier, password: "First-pass-1" });
  w.recover = (phone) => send("recoverWithCode", { code: "K", phone, password: "Second-pass-1", confirm: "Second-pass-1" });
  return w;
}

test("which numbers are complete", () => {
  for (const [typed, full] of [["+998 76 000 00 02", B], ["998760000002", B], ["76 000 00 02", B], ["+7 912 345 67 89", "+79123456789"],
    ["+998 76 000 00 0", null], ["+998 76 000 00 022", null], ["+76 000 00 02", null], ["0760000002", null], ["", null]]) assert.equal(fullPhone(typed), full, typed);
  assert.deepEqual(storedForms("76 000 00 02"), ["+760000002", B]);
  assert.deepEqual(storedForms("+99876000000"), ["+99876000000"]);
});

test("a number with a digit missing makes no account and leaves the invitation open", async () => {
  const w = world(), r = await w.join("+998 76 000 00 0");
  assert.match(r.error, /digit is missing/); assert.equal(w.users.size, 0); assert.ok(w.invite.open);
});

test("refused with number A, then joined with number B: one account, with B everywhere", async () => {
  const w = world(); w.refuse = "fetch failed";
  assert.match((await w.join(A)).error, /Try again/);
  assert.equal(w.users.size, 0, "the refused attempt left an account"); assert.equal(w.session, null); assert.ok(w.invite.open);
  w.refuse = null;
  assert.deepEqual(await w.join(B), { to: "/" });
  assert.deepEqual([...w.users.values()].map((u) => u.phone), [B]); assert.equal(w.members.length, 1);
  assert.ok((await w.login("76 000 00 02")).to); assert.ok((await w.login(B)).to); assert.ok((await w.login(A)).error);
  await w.recover("76 000 00 02"); assert.deepEqual(w.claims, [B]);
});

test("the same number works again after a refused attempt; a dead invitation says so", async () => {
  const w = world(); w.refuse = "invalid or used invite code, or it has expired";
  assert.equal((await w.join(A)).gone, true); w.refuse = null;
  assert.deepEqual(await w.join(A), { to: "/" });
});

test("an answer lost after the database said yes keeps the account", async () => {
  const w = world(); w.lost = true;
  assert.deepEqual(await w.join(B), { to: "/" }); assert.equal(w.users.size, 1); assert.equal(w.members.length, 1);
});

test("a number that has an account is refused, however it is typed", async () => {
  const w = world(); await w.join(B); w.invite.open = true;
  for (const p of [B, "76 000 00 02"]) assert.match((await w.join(p)).error, /already has an account/);
  assert.equal(w.users.size, 1);
});

test("recovery sends an unknown number on as typed: only the database decides", async () => {
  const w = world(); await w.join(B); await w.recover("+998 76 000 00 0"); assert.deepEqual(w.claims, ["+998 76 000 00 0"]);
});

test("an older account with a short number still signs in with it", async () => {
  const w = world(); await w.join(B); const u = [...w.users.values()][0]; u.phone = "+99876000000";
  assert.ok((await w.login("+998 76 000 00 0")).to); assert.ok((await w.login("+998 76 000 00 00")).error);
});

test("by email: the number is taken when the email is confirmed, not before", async () => {
  const w = world(); assert.deepEqual(await w.join(A, { email: "a@qa.test" }), { sent: "a@qa.test" });
  assert.equal(w.byMail("a@qa.test").phone, null); assert.ok((await w.login(A)).error);
  assert.equal(await w.confirm("a@qa.test"), null);
  assert.equal(w.byMail("a@qa.test").phone, A); assert.equal(w.byMail("a@qa.test").user_metadata.pending_phone, null); assert.ok((await w.login(A)).to);
});

test("a mistyped email blocks nobody: the person joins again with the same number", async () => {
  const w = world(); await w.join(A, { email: "tpyo@qa.test" });
  assert.deepEqual(await w.join(A), { to: "/" }); assert.equal(w.byMail("p998760000001@phone.linguabc.xyz").phone, A);
  // the first link is opened after all: no role, and the number stays where it is
  assert.equal(await w.confirm("tpyo@qa.test"), notices.NOTICES.badInvite); assert.equal(w.byMail("tpyo@qa.test").phone, null); assert.equal(w.members.length, 1);
});

test("two sign-ups with one number: the first to confirm has it, the other is told and keeps the email login", async () => {
  const w = world(); await w.register(A, "a@qa.test"); await w.register(A, "b@qa.test");
  assert.equal(await w.confirm("b@qa.test"), null); assert.equal(await w.confirm("a@qa.test"), notices.NOTICES.phoneTaken);
  assert.equal(w.byMail("b@qa.test").phone, A); assert.equal(w.byMail("a@qa.test").phone, null); assert.ok((await w.login("a@qa.test")).to);
});

test("an invitation that ran out before the email was confirmed: no role, no number; a new one gives both", async () => {
  const w = world(); await w.join(A, { email: "a@qa.test" }); w.invite.open = false;
  assert.equal(await w.confirm("a@qa.test"), notices.NOTICES.badInvite); assert.equal(w.byMail("a@qa.test").phone, null);
  w.invite.open = true; assert.deepEqual(await w.accept(), { to: "/" }); assert.equal(w.byMail("a@qa.test").phone, A);
});

test("an old sign-up that took its number at once gives it back after a day, and only if it was never finished", async () => {
  const w = world(), put = (email, confirmed, days, role) => { w.users.set(email, { id: email, email, password: "First-pass-1", phone: A, user_metadata: { phone: A }, email_confirmed_at: confirmed ? "x" : null, created_at: "" }); w.old(email, days); if (role) w.members.push({ user: email, role }); };
  for (const [confirmed, days, role] of [[false, 0.5, null], [true, 400, null], [true, 400, "student"], [false, 400, "student"]]) {
    w.users.clear(); w.members.length = 0; put("old@qa.test", confirmed, days, role);
    assert.match((await w.join(A)).error, /already has an account/, `${confirmed} ${days} ${role}`); assert.equal(w.byMail("old@qa.test").phone, A);
  }
  w.users.clear(); w.members.length = 0; put("old@qa.test", false, 2, null);
  assert.deepEqual(await w.join(A), { to: "/" }); assert.equal(w.byMail("old@qa.test").phone, null); assert.ok(w.byMail("old@qa.test"), "the old account itself stays");
});

test("a link sent again starts the day again", async () => {
  const w = world(); await w.register(B, "old@qa.test"); const u = w.byMail("old@qa.test"); u.phone = B; w.old("old@qa.test", 5); u.confirmation_sent_at = new Date().toISOString();
  assert.match((await w.join(B)).error, /already has an account/);
});

test("the number goes to somebody else at the same moment: no account without a login number", async () => {
  const w = world(); w.race = A; assert.match((await w.join(A)).error, /already has an account/);
  assert.deepEqual([...w.users.values()].map((u) => u.email), ["other@qa.test"]); assert.ok(w.invite.open);
});

test("the address of a phone-only account can't be signed up with", async () => {
  const w = world(); for (const r of [await w.join(A, { email: "p998760000002@phone.linguabc.xyz" }), await w.register(A, "p998760000002@phone.linguabc.xyz")]) assert.match(r.error, /valid email/);
  assert.equal(w.users.size, 0);
});
