// Joining with a phone only: a short number is stopped, a refused invitation leaves no account behind,
// and login and recovery use the number the account was made with. The real server actions, on a small stand-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import { fullPhone, storedForms } from "../../src/lib/auth/phone.ts";
import * as notices from "../../src/lib/auth/notices.ts";
import * as phones from "../../src/lib/auth/phone.ts";

const require = createRequire(import.meta.url);
const A = "+998760000001", B = "+998760000002", CODE = "0123456789AB";

function world() {
  const w = { users: new Map(), members: [], invite: { code: CODE, open: true }, refuse: null, lost: false, claims: [], session: null, n: 0 };
  const byPhone = (p) => [...w.users.values()].find((u) => u.phone === p);
  const admin = {
    from: (table) => ({ select: () => ({ eq: (_, v) => table === "profiles"
      ? { maybeSingle: async () => ({ data: byPhone(v) ? { id: byPhone(v).id } : null }) }
      : Promise.resolve({ count: w.members.filter((m) => m.user === v).length, error: null }) }) }),
    rpc: async (_, a) => { w.claims.push(a.p_phone); return { data: [], error: null }; },
    auth: { admin: {
      createUser: async (u) => { const user = { id: `u${++w.n}`, email: u.email, password: u.password, phone: u.user_metadata.phone }; w.users.set(user.id, user); return { data: { user }, error: null }; },
      deleteUser: async (id) => { w.users.delete(id); return { error: null }; },
      getUserById: async (id) => ({ data: { user: w.users.get(id) } }),
    } },
  };
  const client = {
    rpc: async (fn, a) => {
      if (fn === "invite_preview") return { data: w.invite.open && a.p_code === w.invite.code ? [{}] : [], error: null };
      if (w.refuse) return { error: { message: w.refuse } };
      w.members.push({ user: w.session, role: "student" }); w.invite.open = false;
      return { error: w.lost ? { message: "fetch failed" } : null };
    },
    auth: {
      signInWithPassword: async ({ email, password }) => { const user = [...w.users.values()].find((u) => u.email === email && u.password === password); w.session = user?.id ?? null; return user ? { data: { user }, error: null } : { data: {}, error: { message: "no" } }; },
      signOut: async () => { w.session = null; }, updateUser: async () => ({}),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: null }) },
    },
  };
  const js = ts.transpileModule(readFileSync(new URL("../../src/app/(auth)/actions.ts", import.meta.url), "utf8"), { compilerOptions: { module: "CommonJS", target: "ES2022", esModuleInterop: true } }).outputText;
  const stubs = {
    "next/headers": { cookies: async () => ({ get: () => undefined, set() {}, delete() {} }) },
    "next/navigation": { redirect: (to) => { throw Object.assign(new Error("redirect"), { to }); } },
    "@/lib/safe-next": { safeNext: () => "/" }, "@/lib/supabase/server": { createClient: async () => client }, "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/auth/workspace": { finishOnboarding: async () => null, getWorkspaces: async () => [] },
    "@/lib/auth/portals": { isPortal: () => false }, "@/lib/auth/access": {}, "@/lib/auth/notices": notices, "@/lib/auth/phone": phones,
    "@/lib/supabase/config": { siteUrl: () => "https://qa.test" },
  };
  const m = { exports: {} };
  new Function("require", "module", "exports", js)((id) => stubs[id] ?? require(id), m, m.exports);
  const send = async (action, fields) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); try { return await m.exports[action](undefined, f); } catch (e) { if (e.to) return { to: e.to }; throw e; } };
  w.join = (phone, more = {}) => send("joinWithInvite", { code: CODE, full_name: "Aziz QA", phone, email: "", password: "First-pass-1", confirm: "First-pass-1", ...more });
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
