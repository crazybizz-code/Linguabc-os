// Logins that Jamy makes for students (0115): how they look, the temporary password, what is open before it is changed,
// and the server's part on a stand-in: an interrupted run, a refusal, and no password in any log.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import * as logins from "../../src/lib/auth/logins.ts";
import { hasOurLogin, whileTemporary } from "../../src/lib/auth/first-password.ts";
import { logins as words } from "../../src/i18n/parts/logins.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";

const { asLogin, credentialText, loginEmail, ownMailbox, passwordProblem, temporaryPassword, SIGNS } = logins;

test("a login is recognised however it is typed; emails, phones and lookalikes are not", () => {
  for (const s of ["jamy-7k3q9x", "JAMY-7K3Q9X", " Jamy 7k3q9x ", "jamy7k3q9x", "jamy–7k3q9x"]) assert.equal(asLogin(s), "jamy-7k3q9x", s);
  for (const s of ["", "jamy", "jamy-7k3q9", "jamy-7k3q9xx", "jamy-7k3q0x", "jamy-7k3qlx", "a@jamy.uz", "+998901234567", "jamila", "jamy-7k3q9x@login.linguabc.xyz"]) assert.equal(asLogin(s), null, s);
});

test("temporary passwords: 59 bits, a letter and a digit, no lookalikes, never twice", () => {
  const made = Array.from({ length: 5000 }, () => temporaryPassword(randomInt));
  assert.equal(new Set(made).size, 5000); assert.ok(SIGNS.length ** 12 > 2 ** 59); assert.doesNotMatch(SIGNS, /[01oil]/);
  for (const p of made) assert.match(p, /^(?=.*\d)(?=.*[a-z])[2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4}-[2-9a-hjkmnp-z]{4}$/);
  const seen = new Set(made.join("")); for (const c of SIGNS) assert.ok(seen.has(c), c);
});

test("only the server's random source makes passwords; nothing in these files logs one", () => {
  const server = readFileSync(new URL("../../src/lib/auth/student-logins.ts", import.meta.url), "utf8");
  assert.match(server, /import \{ randomInt, randomUUID \} from "node:crypto"/);
  for (const f of ["lib/auth/student-logins.ts", "lib/auth/logins.ts", "app/(staff)/students/login-actions.ts", "app/(staff)/students/login-maker.tsx", "app/(staff)/students/credential.tsx"]) {
    const s = readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(s, /Math\.random/); assert.doesNotMatch(s, /(localStorage|sessionStorage|document\.cookie)/); assert.doesNotMatch(s, /console\.\w+\([^)]*password/);
  }
});

test("the student's own password", () => {
  const own = (p, c = p) => passwordProblem(p, c, "jamy-7k3q9x");
  assert.match(own("short"), /8 characters/); assert.match(own("long enough", "other one"), /match/); assert.match(own("Jamy-7K3Q9X"), /login/); assert.equal(own("yaxshi parol 7"), null);
});

test("our own addresses can't be signed up with", () => {
  for (const e of [loginEmail("jamy-7k3q9x"), "X@LOGIN.linguabc.xyz ", "p998@phone.linguabc.xyz"]) assert.equal(ownMailbox(e), false);
  for (const e of ["a@gmail.com", "login.linguabc.xyz@gmail.com"]) assert.equal(ownMailbox(e), true);
});

test("before the password is changed: pages lead to the change, APIs refuse, what is public stays public", () => {
  const open = ["/login", "/learn/login", "/join", "/recover", "/api/health", "/auth"];
  const go = (p) => whileTemporary(p, open);
  for (const p of ["/", "/student", "/student/homework/1", "/parent", "/dashboard", "/exam/1", "/login", "/learn/login", "/reset-password", "/first-passwords"]) assert.equal(go(p), "choose", p);
  for (const p of ["/api/export/students", "/api/new", "/exam/leave", "/student/schedule/join/1"]) assert.equal(go(p), "refuse", p);
  for (const p of ["/first-password", "/join", "/recover", "/api/health", "/auth/callback"]) assert.equal(go(p), "go on", p);
  assert.ok(hasOurLogin({ app_metadata: { student_login: "x" } })); for (const c of [null, {}, { app_metadata: {} }, { user_metadata: { student_login: "x" } }]) assert.ok(!hasOurLogin(c));
});

test("the message for Telegram: the page, the login, the password", () => {
  const text = credentialText({ login: "jamy-7k3q9x", password: "abcd-efgh-2345" }, "https://jamy.test", (s) => words[s].uz);
  assert.deepEqual(text.split("\n").slice(0, 3), ["Jamy Learn: https://jamy.test/learn/login", "Login: jamy-7k3q9x", "Vaqtinchalik parol: abcd-efgh-2345"]);
});

test("every sentence has Uzbek and Russian with the same placeholders", () => {
  const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of Object.entries(words)) { assert.equal(holes(v.uz), holes(k), k); assert.equal(holes(v.ru), holes(k), k); assert.ok(uz[k] && ru[k], k); }
});

// the server's part, on a stand-in of Supabase
const require = createRequire(import.meta.url);
const js = ts.transpileModule(readFileSync(new URL("../../src/lib/auth/student-logins.ts", import.meta.url), "utf8"), { compilerOptions: { module: "CommonJS", target: "ES2022" } }).outputText;
const mod = { exports: {} };
new Function("require", "module", "exports", js)((id) => id === "server-only" ? {} : id === "./logins.ts" ? logins : require(id), mod, mod.exports);
const { makeLogins, replacePassword } = mod.exports;
function auth({ fail = {}, known = {} } = {}) {
  const w = { users: new Map(Object.entries(known)), finished: [], busy: 0, most: 0 };
  w.admin = {
    rpc: async (fn, a) => fn === "student_login_account" ? { data: [...w.users].find(([, u]) => u.login === a.p_login)?.[0] ?? null }
      : fail[fn] ? { error: { code: "XX", message: "no" } } : (w.finished.push([fn, a]), { error: null }),
    auth: { admin: {
      createUser: async (u) => { w.most = Math.max(w.most, ++w.busy); await new Promise((r) => setTimeout(r, 1)); w.busy--; const id = `u${w.users.size + 1}`;
        if (fail.create === u.email) return { data: {}, error: { code: "unexpected_failure" } };
        w.users.set(id, { ...u, login: u.app_metadata.student_login }); return { data: { user: { id } }, error: null }; },
      updateUserById: async (id, c) => { if (fail.update) return { data: {}, error: { code: "x" } }; Object.assign(w.users.get(id), c); return { data: { user: { id } }, error: null }; },
    } } };
  return w;
}
const row = (n, problem = null) => ({ student_id: `s${n}`, login_id: problem ? null : `l${n}`, login: problem ? null : `jamy-aaaaa${n}`, problem });

test("a part of a run: new accounts, one found again, one refused, one that failed; the others go on", async () => {
  const quiet = console.error, said = []; console.error = (...a) => said.push(a.join(" "));
  const w = auth({ known: { old: { login: "l2", password: "before" } }, fail: { create: loginEmail("jamy-aaaaa4") } });
  const made = await makeLogins(w.admin, [row(1), row(2), row(3, "has_login"), row(4), row(5), row(6), row(7)], new Map([["s1", "Ali"]]), "k"); console.error = quiet;
  assert.deepEqual(made.map((m) => m.problem ?? "made"), ["made", "made", "has_login", "failed", "made", "made", "made"]);
  assert.equal(w.users.get("old").password, made[1].password); assert.equal(w.users.size, 5); assert.ok(w.most <= 5);
  const ali = [...w.users.values()].find((u) => u.login === "l1");
  assert.equal(ali.email, "jamy-aaaaa1@login.linguabc.xyz"); assert.equal(ali.password, made[0].password); assert.deepEqual(ali.user_metadata, { full_name: "Ali" });
  assert.ok(!JSON.stringify(w.finished).includes(made[0].password)); assert.ok(said.length === 1 && !made.some((m) => m.password && said[0].includes(m.password)));
});

test("a password is given out only when the database has taken it", async () => {
  const quiet = console.error; console.error = () => {};
  assert.deepEqual(await makeLogins(auth({ fail: { finish_student_login: true } }).admin, [row(1)], new Map(), "k"), [{ id: "s1", problem: "failed" }]);
  assert.equal(await replacePassword(auth({ known: { u: {} }, fail: { finish_login_replacement: true } }).admin, "u", "k"), null);
  assert.equal(await replacePassword(auth({ known: { u: {} }, fail: { update: true } }).admin, "u", "k"), null);
  console.error = quiet;
  const w = auth({ known: { u: {} } }); assert.equal(await replacePassword(w.admin, "u", "k"), w.users.get("u").password);
});
