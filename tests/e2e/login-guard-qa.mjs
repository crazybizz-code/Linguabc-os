// Guessing passwords through our own pages (0114, docs/LOGIN-LIMITS.md), and past them at the sign-in service itself. Plain forms. LOCAL only.
//   node --no-warnings tests/e2e/login-guard-qa.mjs
import { createClient } from "@supabase/supabase-js";
import { API, BASE, sql, target } from "./target.mjs";
import { uz } from "../../src/i18n/uz.ts"; import { ru } from "../../src/i18n/ru.ts";
if (target !== "local") throw new Error("local stack only");
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, RUN = String(Date.now()).slice(-7), o = { auth: { persistSession: false } }, service = createClient(API, process.env.SUPABASE_SECRET_KEY, o);
const must = async (q) => { const r = await q; if (r.error) throw r.error; return r.data; }, mail = (w) => `qa.guard.${RUN}.${w}@linguabc.test`, PASS = crypto.randomUUID();
const un = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const TRIES = "Too many wrong passwords. Wait 15 minutes and try again, or choose “Forgot?”.";
const forms = {};
async function enter(identifier, password, ip, path = "/learn/login?lang=en", jar) {
  if (!forms[path]) { const page = await (await fetch(`${BASE}${path}`)).text(); forms[path] = [...[...page.matchAll(/<form[\s\S]*?<\/form>/g)].map((m) => m[0]).find((f) => f.includes('name="identifier"')).matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map((m) => [m[0].match(/name="([^"]*)"/), m[0].match(/value="([^"]*)"/)]).filter(([n]) => n).map(([n, v]) => [un(n[1]), v ? un(v[1]) : ""]); }
  const d = new FormData(); for (const [k, v] of forms[path]) d.append(k, v); d.append("identifier", identifier); d.append("password", password);
  const r = await fetch(`${BASE}${path}`, { method: "POST", body: d, redirect: "manual", headers: { origin: BASE, "x-real-ip": ip, ...(jar?.known && { cookie: `jamy_known=${jar.known}` }) } }), set = r.headers.getSetCookie().find((c) => c.startsWith("jamy_known=")); if (jar && set) { jar.known = set.split(";")[0].slice(11); jar.set = set; } const text = un((await r.text()).replace(/<script[\s\S]*?<\/script>/g, ""));   // what is on the page, not its list of texts
  return r.status === 303 ? "in" : text.includes(TRIES) || text.includes(uz[TRIES]) || text.includes(ru[TRIES]) ? "refused" : text.includes("Invalid email/phone or password.") ? "wrong" : text.includes("Too many people") ? "busy" : `other ${r.status}`;
}
const tally = (xs) => JSON.stringify(Object.fromEntries([...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())].sort())), is = (a, b, what) => { if (a !== b) throw new Error(`${what}: ${a}, expected ${b}`); };
let bad = 0, n = 0; const step = async (name, f) => { n++; try { const note = await f(); console.log(`PASS  ${name}${note ? `: ${note}` : ""}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message).slice(0, 400)}`); } };
const person = async (w) => { const { user } = await must(service.auth.admin.createUser({ email: mail(w), password: PASS, email_confirm: true })); return user.id; };
await person("ann"); await person("bob"); await person("cara");
const seq = async (who, ip, times) => { const r = []; for (let i = 0; i < times; i++) r.push(await enter(who, `wrong-${i}`, ip)); return r; };
await step("ten wrong passwords, then the eleventh is not looked at, and the right one isn't either", async () => {
  is(tally(await seq(mail("ann"), "198.51.100.1", 13)), '{"refused":3,"wrong":10}', "answers"); is(await enter(mail("ann"), PASS, "198.51.100.1"), "refused", "the right one after that");
});
await step("the owner of the account logs in from another address, and a brother from the same one", async () => { is(await enter(mail("ann"), PASS, "198.51.100.2"), "in", "elsewhere"); is(await enter(mail("bob"), PASS, "198.51.100.1"), "in", "a brother"); });
await step("somebody without an account gets the same answers", async () => { is(tally(await seq(mail("nobody"), "198.51.100.3", 13)), '{"refused":3,"wrong":10}', "email"); is(tally(await seq("+998 90 000 00 01", "198.51.100.3", 13)), '{"refused":3,"wrong":10}', "phone"); });
await step("forty guesses at the same moment: ten are looked at", async () => { const r = await Promise.all(Array.from({ length: 40 }, (_, i) => enter(mail("bob"), `w${i}`, "198.51.100.4"))); is(tally(r), '{"refused":30,"wrong":10}', "answers"); });
await step("one account from many addresses: fifty, then closed for 15 minutes", async () => { const r = await Promise.all(Array.from({ length: 70 }, (_, i) => enter(mail("cara"), `w${i}`, `203.0.113.${i + 1}`))); is(tally(r), '{"refused":20,"wrong":50}', "answers"); });
await step("many accounts from one address: three hundred, and nobody else pays for it", async () => {
  const r = []; for (let i = 0; i < 320; i += 40) r.push(...await Promise.all(Array.from({ length: 40 }, (_, j) => enter(mail(`x${i + j}`), "Password1", "198.51.100.9")))); is(tally(r), '{"refused":20,"wrong":300}', "answers"); is(await enter(mail("bob"), PASS, "198.51.100.10"), "in", "another visitor");
});
await step("after 15 minutes it is open again; nine mistakes and the right one start from nothing", async () => {
  sql("update app.login_attempts set at = at - interval '15 minutes'"); is(await enter(mail("ann"), PASS, "198.51.100.1"), "in", "after 15 minutes");
  for (let k = 0; k < 2; k++) { is(tally(await seq(mail("ann"), "198.51.100.1", 9)), '{"wrong":9}', "mistakes"); is(await enter(mail("ann"), PASS, "198.51.100.1"), "in", "the right one"); }
});
await step("the answer is there in Uzbek and Russian", async () => { await seq(mail("ann"), "198.51.100.12", 10); for (const l of ["uz", "ru"]) is(await enter(mail("ann"), "x", "198.51.100.12", `/learn/login?lang=${l}`), "refused", l); });
const own = {}, page = "/learn/login?lang=en", at = (who, pw, ip, jar) => enter(who, pw, ip, page, jar);
await person("dan"); await person("eve");
await step("a classmate on the same Wi-Fi can't close Dan's login where Dan has logged in before; on a new device it is closed for 15 minutes", async () => {
  is(await at(mail("dan"), PASS, "198.51.100.20", own), "in", "the first time"); if (!/HttpOnly/i.test(own.set) || !/SameSite=lax/i.test(own.set) || own.known.includes("qa.guard")) throw new Error("the cookie");
  is(tally(await seq(mail("dan"), "198.51.100.20", 12)), '{"refused":2,"wrong":10}', "the classmate"); is(await at(mail("dan"), PASS, "198.51.100.20", own), "in", "Dan's own phone"); is(await at(mail("dan"), PASS, "198.51.100.20", {}), "refused", "a new device on that Wi-Fi");
});
await step("nor with fifty from everywhere, nor with three hundred from the whole Wi-Fi", async () => {
  await Promise.all(Array.from({ length: 60 }, (_, i) => at(mail("dan"), `w${i}`, `192.0.2.${i + 1}`))); is(await at(mail("dan"), PASS, "192.0.2.200", {}), "refused", "a new device anywhere"); is(await at(mail("dan"), PASS, "198.51.100.20", own), "in", "after the fifty");
  for (let i = 0; i < 320; i += 40) await Promise.all(Array.from({ length: 40 }, (_, j) => at(mail(`y${i + j}`), "Password1", "198.51.100.20"))); is(await at(mail("eve"), PASS, "198.51.100.20", {}), "refused", "Eve, for the first time there"); is(await at(mail("dan"), PASS, "198.51.100.20", own), "in", "after the three hundred");
});
await step("that cookie gives no more guesses than ten, and none for anybody else", async () => {
  const thief = () => ({ known: own.known }); is(tally(await Promise.all(Array.from({ length: 30 }, (_, i) => at(mail("dan"), `t${i}`, `192.0.2.${i + 1}`, thief())))), '{"refused":20,"wrong":10}', "a copied cookie, from thirty addresses");
  await person("finn"); is(tally(await Promise.all(Array.from({ length: 70 }, (_, i) => at(mail("finn"), `t${i}`, `203.0.113.${i + 101}`, thief())))), '{"refused":20,"wrong":50}', "another account with it");
});
await step("no account, address or password is kept in the clear", async () => { const rows = sql("select string_agg(a::text, ' ') from app.login_attempts a"); if (!rows || /linguabc|198\.51|203\.0|192\.0|wrong/.test(rows)) throw new Error("in the clear"); });
await step("NOT covered by this: an account that is closed on our pages is still open at the sign-in service itself", async () => {
  is(await enter(mail("finn"), PASS, "198.51.100.30"), "refused", "our pages"); const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: KEY, "content-type": "application/json" }, body: JSON.stringify({ email: mail("finn"), password: PASS }) }); is(r.status, 200, "straight to the service"); return "the right password still opens it there";
});
await step("NOT covered by this: guesses sent straight to the sign-in service, with the public key every browser has", async () => {
  const t = Date.now(), r = await Promise.all(Array.from({ length: 200 }, (_, i) => fetch(`${API}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: KEY, "content-type": "application/json" }, body: JSON.stringify({ email: mail("bob"), password: `w${i}` }) }).then((x) => x.status)));
  return `200 in ${((Date.now() - t) / 1000).toFixed(1)} s: ${tally(r)} (400: looked at, 429: refused by the service's own limit)`;
});
console.log(`${n - bad}/${n} passed`); process.exit(bad ? 1 : 0);
