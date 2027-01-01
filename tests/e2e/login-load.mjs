// A class logs in at once: N students sign in at the real pages, choose a new password, and come back an hour later,
// all from ONE address, as the sign-in service sees them behind our server. Plain forms, no browser.
//   N=110 OVER=20 node --no-warnings tests/e2e/login-load.mjs     OVER: seconds in which they arrive; PASSWORDS=no: without the new passwords
// Where: the LOCAL stack, or STAGING's own app and API (target.mjs refuses anything else), with the three Supabase
// variables of the same place. Locally limits per address work only when the service was started with
// GOTRUE_RATE_LIMIT_HEADER. On staging only with written approval: docs/LOGIN-LIMITS.md, "Load test on staging".
// It makes one centre (qa-load-...) with N students (qa.load....@linguabc.test, nothing is mailed) and prints how to remove them.
import { createClient } from "@supabase/supabase-js";
import { API, BASE, target } from "./target.mjs";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (target === "staging" && process.env.LOAD_APPROVED !== "yes") throw new Error("staging: only with written approval, then LOAD_APPROVED=yes");
const N = Number(process.env.N ?? 110), OVER = Number(process.env.OVER ?? 0), RUN = String(Date.now()).slice(-7), o = { auth: { persistSession: false } };
if (!(N >= 1 && N <= 120)) throw new Error("1 to 120 students");
const service = createClient(API, process.env.SUPABASE_SECRET_KEY, o), must = async (q) => { const r = await q; if (r.error) throw r.error; return r.data; }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mail = (w) => `qa.load.${RUN}.${w}@linguabc.test`, pass = crypto.randomUUID(), owner = createClient(API, KEY, o);
await must(service.auth.admin.createUser({ email: mail("owner"), password: pass, email_confirm: true })); await must(owner.auth.signInWithPassword({ email: mail("owner"), password: pass }));
const center = await must(owner.rpc("create_center", { p_name: `QA LOAD ${RUN}`, p_slug: `qa-load-${RUN}`, p_owner_name: "QA" }));
const people = [];
for (let i = 0; i < N; i += 20) await Promise.all(Array.from({ length: Math.min(20, N - i) }, async (_, j) => {
  const login = mail(i + j), password = crypto.randomUUID(), { user } = await must(service.auth.admin.createUser({ email: login, password, email_confirm: true }));
  const m = await must(service.from("memberships").insert({ center_id: center, user_id: user.id, role: "student", full_name: `Load ${i + j}`, status: "active" }).select("id").single());
  await must(service.from("students").insert({ center_id: center, full_name: `Load ${i + j}`, membership_id: m.id })); people.push({ login, password, jar: new Map() });
}));
const cookie = (p) => [...p.jar].map(([k, v]) => `${k}=${v}`).join("; ");
async function http(p, path, body) {
  const r = await fetch(`${BASE}${path}`, { method: body ? "POST" : "GET", body, redirect: "manual", headers: { cookie: cookie(p), ...(body ? { origin: BASE } : {}) } });
  for (const c of r.headers.getSetCookie()) { const [kv, ...rest] = c.split(";"), i = kv.indexOf("="); if (/max-age=0|1970/i.test(rest.join())) p.jar.delete(kv.slice(0, i)); else p.jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  return { status: r.status, to: r.headers.get("location") ?? "", text: (await r.text()).replace(/<script[\s\S]*?<\/script>/g, "") };   // what is on the page, not its list of texts
}
async function send(p, path, field, values) {   // the form as a browser without scripts sends it
  const page = (await http(p, path)).text, form = [...page.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => f.includes(`name="${field}"`)); if (!form) return { status: 0, to: "", text: page };
  const d = new FormData(), un = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) { const n = m[0].match(/name="([^"]*)"/), v = m[0].match(/value="([^"]*)"/); if (n) d.append(un(n[1]), v ? un(v[1]) : ""); }
  for (const [k, v] of Object.entries(values)) d.append(k, v); return http(p, path, d);
}
const count = (xs) => JSON.stringify(Object.fromEntries([...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())]));
const max = (xs) => (Math.max(...xs) / 1000).toFixed(1), all = (f) => Promise.all(people.map(async (p, i) => { await sleep((OVER * 1000 * i) / N); return f(p); }));
const said = (r, good) => good.test(r.to) ? "in" : /Too many people/i.test(r.text) ? "told to wait" : /Invalid email/i.test(r.text) ? "told WRONG PASSWORD" : `other ${r.status} ${r.to}`;
let bad = 0;
async function stage(name, path, field, values, good) {
  const first = await all(async (p) => { const t = Date.now(); let s = said(await send(p, path, field, values(p)), good); const one = { s, t: Date.now() - t }; let tries = 1; while (s !== "in" && tries < 12) { await sleep(15_000 + Math.random() * 5000); s = said(await send(p, path, field, values(p)), good); tries++; } return { ...one, end: s, all: Date.now() - t }; });
  const lost = first.filter((x) => x.end !== "in").length, lied = first.filter((x) => /WRONG|other/.test(x.s)).length; bad += lost + lied;
  console.log(`${name}: first answer ${count(first.map((x) => x.s))}, slowest first answer ${max(first.map((x) => x.t))} s; everybody in after ${max(first.map((x) => x.all))} s${lost ? `; NEVER IN: ${lost}` : ""}`);
}
console.log(`${N} students from one address, arriving over ${OVER} s`);
await stage("sign in        ", "/learn/login?lang=en", "identifier", (p) => ({ identifier: p.login, password: p.password }), /\/student|\/$/);
if (process.env.PASSWORDS !== "no") await stage("own password   ", "/reset-password", "confirm", (p) => ({ password: `own-${p.password}`, confirm: `own-${p.password}` }), /\/$|\/student/);
// an hour later the short token has run out, and everybody opens the app again
for (const p of people) {
  const name = [...p.jar.keys()].find((k) => /auth-token(\.0)?$/.test(k)).replace(/\.0$/, ""), raw = p.jar.get(name) ?? [0, 1, 2, 3, 4].map((i) => p.jar.get(`${name}.${i}`) ?? "").join("");
  const s = JSON.parse(Buffer.from(decodeURIComponent(raw).replace(/^base64-/, ""), "base64url").toString()); s.expires_at = Math.floor(Date.now() / 1000) - 60; s.expires_in = 0;
  for (const k of [...p.jar.keys()]) if (k.startsWith(name)) p.jar.delete(k); const v = "base64-" + Buffer.from(JSON.stringify(s)).toString("base64url"); for (let i = 0; i * 3000 < v.length; i++) p.jar.set(v.length > 3000 ? `${name}.${i}` : name, v.slice(i * 3000, (i + 1) * 3000));
}
const back = await all(async (p) => { const t = Date.now(); let r, first; for (let i = 0; i < 90; i++) { r = await http(p, "/student"); first ??= r.status === 200 ? "in" : r.status === 503 ? "page that waits" : /login/.test(r.to) ? "LOGGED OUT" : `other ${r.status}`; if (r.status !== 503) break; await sleep(5000); } return { first, end: r.status === 200, t: Date.now() - t }; });
const out = back.filter((x) => !x.end).length; bad += out; console.log(`back after 1 h  : first answer ${count(back.map((x) => x.first))}; everybody in after ${max(back.map((x) => x.t))} s${out ? `; LOGGED OUT FOR GOOD: ${out}` : ""}`);
console.log(`to remove (docs/SECURITY.md, "How to delete a QA centre"): centre qa-load-${RUN}, accounts qa.load.${RUN}.%@linguabc.test`);
console.log(bad ? `FAIL ${bad}` : "PASS"); process.exit(bad ? 1 : 0);
