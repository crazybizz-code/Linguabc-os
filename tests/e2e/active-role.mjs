// Active role through real Supabase Auth and PostgREST (migration 0079), local stack only.
// Proves what the SQL suite cannot: that a signed-in session's JWT carries a
// session_id the database uses, so a role switch in one session does not
// change another session of the same person, and a forged id is refused.
//   set -a; . /tmp/jamy-e2e/env.e2e; set +a; node --no-warnings tests/e2e/active-role.mjs
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url ?? "")) throw new Error("local stack only");
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const anon = () => createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const ok = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
const step = (s) => console.log("ok -", s);

const stamp = Date.now().toString(36);
const email = `qa.owner.${stamp}@linguabc.test`, other = `qa.other.${stamp}@linguabc.test`, password = `Qa-${stamp}-pass!`;
ok(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "QA Owner" } }), "create owner");
ok(await admin.auth.admin.createUser({ email: other, password, email_confirm: true }), "create other");

const signIn = async (e) => { const c = anon(); ok(await c.auth.signInWithPassword({ email: e, password }), "sign in"); return c; };
const a = await signIn(email);
const claims = (await a.auth.getClaims()).data?.claims;
assert.match(String(claims?.session_id), /^[0-9a-f-]{36}$/, "the access token carries a session_id");
step("Supabase Auth puts session_id in the access token");

const centre = ok(await a.rpc("create_center", { p_name: `QA Active Role ${stamp}`, p_slug: `qa-ar-${stamp}`, p_owner_name: "QA Owner" }), "create centre");
const invite = ok(await a.rpc("invite_member", { p_center: centre, p_role: "mentor", p_full_name: "QA Owner", p_email: email }), "invite self")[0];
const mentorId = ok(await a.rpc("accept_invite", { p_code: invite.invite_code }), "accept");
ok(await a.rpc("invite_member", { p_center: centre, p_role: "admin", p_full_name: "QA Pending Admin" }), "a pending invite");
const memberships = ok(await a.from("memberships").select("id, role").eq("center_id", centre), "list");
const ownerId = memberships.find((m) => m.role === "owner").id;
assert.equal(memberships.length, 3, "as owner (default): every membership of the centre");
step("no choice yet: the most senior role (owner)");

const b = await signIn(email);   // a second session of the same person
assert.notEqual((await b.auth.getClaims()).data.claims.session_id, claims.session_id, "two sessions");

ok(await a.rpc("set_active_membership", { p_membership: mentorId }), "switch A to mentor");
assert.equal(ok(await a.from("memberships").select("id").eq("center_id", centre), "A").length, 2, "A as mentor: only their own memberships");
assert.equal(ok(await b.from("memberships").select("id").eq("center_id", centre), "B").length, 3, "B is still the owner");
step("a switch applies to that session only");

// refreshing the token keeps the session and so the choice
ok(await a.auth.refreshSession(), "refresh");
assert.equal(ok(await a.from("memberships").select("id").eq("center_id", centre), "A after refresh").length, 2, "choice survives a token refresh");
step("the choice survives a token refresh");

const o = await signIn(other);
const forged = await o.rpc("set_active_membership", { p_membership: ownerId });
assert.ok(forged.error && /forbidden/.test(forged.error.message), "someone else's membership is refused");
const direct = await o.from("active_roles").insert({ user_id: claims.sub, session_id: claims.session_id, membership_id: ownerId });
assert.ok(direct.error, "active_roles cannot be written directly");
const unauth = await anon().rpc("set_active_membership", { p_membership: ownerId });
assert.ok(unauth.error, "signed out: refused");
step("forged and direct choices are refused");

ok(await a.rpc("set_active_membership", { p_membership: ownerId }), "back to owner");
assert.equal(ok(await a.from("memberships").select("id").eq("center_id", centre), "A owner").length, 3, "owner again");
step("switching back restores the owner's view");

// clean up the throwaway centre and users
await admin.from("memberships").delete().eq("center_id", centre);
await admin.from("centers").delete().eq("id", centre);
for (const c of [a, o]) await admin.auth.admin.deleteUser((await c.auth.getClaims()).data.claims.sub).catch(() => {});
console.log("ALL ACTIVE-ROLE CHECKS PASSED");
