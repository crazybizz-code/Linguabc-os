// Staying signed in: an installed app is a browser profile on disk that is
// closed completely and opened again at "/" (the manifest's start_url).
//   set -a; . $WORK/env.e2e; set +a; node --no-warnings tests/e2e/session-qa.mjs
// Local stack only (tests/e2e/local-stack.sh, the app on :3100); it stops the
// local sign-in service for some seconds, so run it alone. Chromium: a real
// iPhone's own storage is checked by hand (C9). No AI.
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.QA_BASE ?? "http://localhost:3100";
const API=process.env.NEXT_PUBLIC_SUPABASE_URL, KEY=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, PASS=`Qa-${crypto.randomUUID()}`, TMP=mkdtempSync(`${tmpdir()}/jamy-session-`), o={auth:{persistSession:false}};
for (const x of [BASE, API]) if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(x ?? "")) throw new Error("local stack only");
const svc=createClient(API,process.env.SUPABASE_SECRET_KEY,o);
async function user(){const email=`qa.ses.${crypto.randomUUID().slice(0,8)}@linguabc.test`;const r=await svc.auth.admin.createUser({email,password:PASS,email_confirm:true,user_metadata:{full_name:"QA"}});if(r.error)throw r.error;const c=createClient(API,KEY,o);await c.auth.signInWithPassword({email,password:PASS});const x=await c.rpc("create_center",{p_name:"QA SES",p_slug:`qa-ses-${crypto.randomUUID().slice(0,8)}`,p_owner_name:"QA"});if(x.error)throw x.error;return email;}
const open=(dir)=>chromium.launchPersistentContext(dir,{viewport:{width:390,height:844}});
const login=async(c,e)=>{const p=c.pages()[0]??await c.newPage();await p.goto(BASE+"/login");await p.fill('[name="identifier"]',e);await p.fill('[name="password"]',PASS);await p.click('button[type="submit"]');await p.waitForURL(/dashboard/);await p.waitForTimeout(800);return p;};
const dec=(cs)=>{const parts=cs.filter(c=>/auth-token(\.\d+)?$/.test(c.name)).sort((a,b)=>a.name.localeCompare(b.name));return{parts,s:JSON.parse(Buffer.from(parts.map(c=>c.value).join("").replace("base64-",""),"base64url"))}};
const expire=async(c)=>{const {parts,s}=dec(await c.cookies());s.expires_at=Math.floor(Date.now()/1000)-100;const v="base64-"+Buffer.from(JSON.stringify(s)).toString("base64url");const L=Math.ceil(v.length/parts.length);await c.addCookies(parts.map((p,i)=>({name:p.name,value:v.slice(i*L,(i+1)*L),domain:p.domain,path:p.path,expires:p.expires,httpOnly:p.httpOnly,sameSite:p.sameSite,secure:p.secure})));};
const cold=async(dir,at="/")=>{const c=await open(dir);const p=c.pages()[0]??await c.newPage();await p.goto(BASE+at);await p.waitForTimeout(500);return{c,p,where:new URL(p.url()).pathname}};

const dir = () => mkdtempSync(`${TMP}/p-`);
const same = (a, b, what) => { if (a !== b) throw new Error(`${what}: got ${a}, expected ${b}`); };
let bad = 0;
const step = async (name, fn) => { try { await fn(); console.log(`PASS  ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}: ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 300)}`); } };
/** An installed app, signed in and closed. */
const installed = async (email, { expired = false } = {}) => { const d = dir(), c = await open(d), p = await login(c, email); await p.goto("about:blank"); if (expired) await expire(c); await c.close(); return d; };
const reopens = async (d, at, what, path = "/") => { const r = await cold(d, path); await r.c.close(); same(r.where, at, what); };
const press = async (p, name) => { await p.goto(`${BASE}/profile`); await p.locator("main button:visible", { hasText: name }).click(); await p.waitForURL(/login/); };
const signOutHere = async (p) => { await p.setViewportSize({ width: 1280, height: 900 }); await p.goto(`${BASE}/dashboard`); await p.locator("header button:visible", { hasText: /Sign out|Chiqish/ }).click(); await p.waitForURL(/login/); };

await Promise.all([
  step("closed and opened again: still signed in, with a lasting cookie that carries no more rights", async () => {
    const d = dir(), c = await open(d); await login(c, await user());
    for (const k of dec(await c.cookies()).parts) { same(k.sameSite, "Lax", "SameSite"); if (k.expires < Date.now() / 1000 + 30 * 86400) throw new Error("the cookie ends with the browser"); }
    await c.close(); await reopens(d, "/dashboard", "reopened"); await reopens(d, "/dashboard", "reopened twice");
  }),
  step("opened after the access token ran out: renewed, and the new one is kept", async () => {
    const d = await installed(await user(), { expired: true }), r = await cold(d), left = dec(await r.c.cookies()).s.expires_at - Date.now() / 1000; await r.c.close();
    same(r.where, "/dashboard", "reopened"); same(left > 3000, true, "a new token was stored"); await reopens(d, "/dashboard", "and again");
  }),
  step("many requests at once with an expired token don't end the session", async () => {
    const d = await installed(await user(), { expired: true }), c = await open(d);
    const got = await Promise.all(Array.from({ length: 8 }, () => c.request.get(`${BASE}/dashboard`, { maxRedirects: 0 }))); await c.close();
    same(got.map((x) => x.status()).join(), Array(8).fill(200).join(), "every request"); await reopens(d, "/dashboard", "reopened");
  }),
  step("signing out of a computer leaves the phone signed in, and ends the computer's session", async () => {
    const e = await user(), fresh = await installed(e), old = await installed(e, { expired: true }), c = await open(dir()), p = await login(c, e), before = await c.cookies();
    await signOutHere(p); await reopens(fresh, "/dashboard", "the phone"); await reopens(old, "/dashboard", "the phone, token expired");
    await c.addCookies(before); await p.goto(`${BASE}/dashboard`); same(/dashboard/.test(p.url()) && await p.getByText(/QA SES/).count() > 0, false, "the computer's old cookie still opens the centre"); await c.close();
  }),
  step("signing out in the app itself stays signed out after reopening", async () => {
    const d = dir(), c = await open(d); await signOutHere(await login(c, await user())); same((await c.cookies()).some((k) => /auth-token/.test(k.name)), false, "a session cookie is left"); await c.close();
    await reopens(d, "/login", "reopened", "/dashboard");
  }),
  step("\"Sign out on all devices\" ends the phone too", async () => {
    const e = await user(), fresh = await installed(e), old = await installed(e, { expired: true }), c = await open(dir());
    await press(await login(c, e), /all devices|Barcha qurilmalardan/); await c.close();
    const r = await cold(old, "/dashboard"); same(r.where, "/login", "the phone, token expired"); same((await r.c.cookies()).some((k) => /auth-token/.test(k.name)), false, "the ended cookie is left"); await r.c.close();
    await reopens(fresh, "/", "the phone, token not yet expired", "/dashboard");
  }),
  step("a new password ends the sessions of other devices", async () => {
    const e = await user(), d = await installed(e, { expired: true }), c = createClient(API, KEY, o); await c.auth.signInWithPassword({ email: e, password: PASS });
    const { error } = await c.auth.updateUser({ password: `New-${PASS}` }); if (error) throw error; await reopens(d, "/login", "the phone", "/dashboard");
  }),
  step("a second centre's session is never touched", async () => {
    const [a, b] = [await user(), await user()], d = await installed(b), c = await open(dir()); await press(await login(c, a), /all devices|Barcha qurilmalardan/); await c.close(); await reopens(d, "/dashboard", "somebody else's phone");
  }),
]);
await step("the sign-in service is away for a moment: no login page, no lost session, back by itself", async () => {
  const d = await installed(await user(), { expired: true }); let r;
  execSync("docker stop -t 1 supabase_auth_sb", { stdio: "ignore" });
  try { r = await cold(d, "/"); same(await r.p.getByText("No connection").count(), 1, `the waiting page (at ${r.where})`); same((await fetch(`${BASE}/login`)).status, 200, "the login page itself"); }
  finally { execSync("docker start supabase_auth_sb", { stdio: "ignore" }); }
  await r.p.waitForURL(/dashboard/, { timeout: 40_000 }); await r.c.close(); await reopens(d, "/dashboard", "reopened");
});
rmSync(TMP, { recursive: true, force: true });
console.log(bad ? `${bad} FAILED` : "ALL 9 PASSED"); process.exit(bad ? 1 : 0);
