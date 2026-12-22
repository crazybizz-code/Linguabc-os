// Supabase configuration: no production fallback, the key matches the URL,
// and only a deployment labelled production may use the production project.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  PRODUCTION_PROJECT_REF, PRODUCTION_PUBLISHABLE_KEY, SupabaseConfigError, checkSecretKey, resolveSupabaseConfig,
} from "../../src/lib/supabase/config-check.ts";

const PROD_URL = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const STAGING_REF = "abcdefghijklmnopqrst";
const STAGING_URL = `https://${STAGING_REF}.supabase.co`;
const STAGING_KEY = "sb_publishable_stagingStagingStaging123";
const LOCAL_URL = "http://127.0.0.1:54321";
// Unsigned JWT-shaped keys: only the payload is read.
const jwt = (payload) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;
const LOCAL_ANON = jwt({ iss: "supabase-demo", role: "anon" });

const fails = (env, pattern) =>
  assert.throws(() => resolveSupabaseConfig(env), (e) => e instanceof SupabaseConfigError && pattern.test(e.message));

// ---- missing configuration ------------------------------------------------
test("a missing URL stops with a configuration error, never a production default", () => {
  fails({ publicKey: STAGING_KEY }, /NEXT_PUBLIC_SUPABASE_URL is not set.*no longer falls back to production/);
  fails({ url: "   ", publicKey: STAGING_KEY }, /NEXT_PUBLIC_SUPABASE_URL is not set/);
});

test("a missing public key stops with a configuration error", () => {
  fails({ url: STAGING_URL }, /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set/);
  fails({ url: STAGING_URL, publicKey: "" }, /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set/);
});

test("nothing at all set is an error, also on a production label", () => {
  fails({}, /NEXT_PUBLIC_SUPABASE_URL is not set/);
  fails({ stage: "production", vercelEnv: "production" }, /NEXT_PUBLIC_SUPABASE_URL is not set/);
});

// ---- preview / staging pointed at production -------------------------------
test("a Vercel Preview pointed at production is refused", () => {
  fails({ url: PROD_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY, vercelEnv: "preview" }, /\(preview\) points at the production project/);
  fails({ url: PROD_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY, vercelEnv: "preview", stage: "preview" }, /points at the production project/);
});

test("a Vercel Preview cannot label itself production (e.g. a variable shared across scopes)", () => {
  fails({ url: PROD_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY, vercelEnv: "preview", stage: "production" }, /Preview deployment cannot be labelled/);
});

test("a separate staging project (Vercel 'production' scope) pointed at production is refused", () => {
  // Labelled staging
  fails({ url: PROD_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY, vercelEnv: "production", stage: "staging" }, /\(staging\) points at the production project/);
  // Not labelled at all: VERCEL_ENV=production alone is not enough
  fails({ url: PROD_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY, vercelEnv: "production" }, /\(Vercel production, unlabelled\) points at the production project/);
});

test("a local run pointed at production is refused unless deliberately labelled production", () => {
  fails({ url: PROD_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY }, /\(unlabelled\) points at the production project/);
  fails({ url: PROD_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY, stage: "local" }, /\(local\) points at the production project/);
});

// ---- the key must match the URL -------------------------------------------
test("the production key with a staging URL is refused", () => {
  fails({ url: STAGING_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY, stage: "staging" }, /production project's, but NEXT_PUBLIC_SUPABASE_URL points elsewhere/);
  fails({ url: LOCAL_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY }, /points elsewhere/);
});

test("a JWT anon key for another project is refused", () => {
  fails({ url: STAGING_URL, publicKey: jwt({ role: "anon", ref: PRODUCTION_PROJECT_REF }), stage: "staging" }, new RegExp(`belongs to project ${PRODUCTION_PROJECT_REF}`));
  fails({ url: PROD_URL, publicKey: jwt({ role: "anon", ref: STAGING_REF }), stage: "production", vercelEnv: "production" }, /belongs to project abcdefghijklmnopqrst/);
});

test("a secret key in the public slot is refused", () => {
  fails({ url: STAGING_URL, publicKey: "sb_secret_abc123" }, /secret key/);
  fails({ url: STAGING_URL, publicKey: jwt({ role: "service_role", ref: STAGING_REF }) }, /not an anon key/);
  fails({ url: STAGING_URL, publicKey: "hello" }, /does not look like/);
});

test("production label with a non-production URL, unknown labels and plain http are refused", () => {
  fails({ url: STAGING_URL, publicKey: STAGING_KEY, stage: "production", vercelEnv: "production" }, /APP_STAGE=production, but .* not the production project/);
  fails({ url: STAGING_URL, publicKey: STAGING_KEY, stage: "prod" }, /must be one of production, staging, preview, local/);
  fails({ url: `http://${STAGING_REF}.supabase.co`, publicKey: STAGING_KEY }, /must use https/);
  fails({ url: "not a url", publicKey: STAGING_KEY }, /not a valid URL/);
});

// ---- valid configurations ---------------------------------------------------
test("valid local configuration (local stack, demo anon key)", () => {
  const c = resolveSupabaseConfig({ url: LOCAL_URL, publicKey: LOCAL_ANON });
  assert.deepEqual(c, { url: LOCAL_URL, publishableKey: LOCAL_ANON, projectRef: null, production: false });
  assert.equal(resolveSupabaseConfig({ url: "http://localhost:54321", publicKey: LOCAL_ANON, stage: "local" }).production, false);
});

test("valid staging configuration, in a separate Vercel project's Production scope", () => {
  const c = resolveSupabaseConfig({ url: STAGING_URL, publicKey: STAGING_KEY, stage: "staging", vercelEnv: "production" });
  assert.deepEqual(c, { url: STAGING_URL, publishableKey: STAGING_KEY, projectRef: STAGING_REF, production: false });
  // a JWT anon key carrying the staging ref also matches
  assert.equal(resolveSupabaseConfig({ url: STAGING_URL, publicKey: jwt({ role: "anon", ref: STAGING_REF }) }).projectRef, STAGING_REF);
});

test("valid preview configuration pointed at staging", () => {
  const c = resolveSupabaseConfig({ url: STAGING_URL, publicKey: STAGING_KEY, vercelEnv: "preview", stage: "preview" });
  assert.equal(c.production, false);
  assert.equal(resolveSupabaseConfig({ url: STAGING_URL, publicKey: STAGING_KEY, vercelEnv: "preview" }).production, false);
});

test("valid production configuration keeps working when set explicitly", () => {
  const c = resolveSupabaseConfig({ url: PROD_URL, publicKey: PRODUCTION_PUBLISHABLE_KEY, stage: "production", vercelEnv: "production" });
  assert.deepEqual(c, { url: PROD_URL, publishableKey: PRODUCTION_PUBLISHABLE_KEY, projectRef: PRODUCTION_PROJECT_REF, production: true });
  // whitespace and case in the label are tolerated; a rotated publishable key is accepted
  assert.equal(resolveSupabaseConfig({ url: PROD_URL, publicKey: "sb_publishable_rotatedKey", stage: " Production ", vercelEnv: "production" }).production, true);
  // a production JWT anon key carrying the production ref
  assert.equal(resolveSupabaseConfig({ url: PROD_URL, publicKey: jwt({ role: "anon", ref: PRODUCTION_PROJECT_REF }), stage: "production" }).production, true);
});

// ---- the server's secret key -------------------------------------------------
test("the secret key must be a secret key for the same project", () => {
  assert.doesNotThrow(() => checkSecretKey("sb_secret_abc", { projectRef: STAGING_REF }));
  assert.doesNotThrow(() => checkSecretKey(jwt({ role: "service_role", iss: "supabase-demo" }), { projectRef: null }));
  assert.doesNotThrow(() => checkSecretKey(jwt({ role: "service_role", ref: STAGING_REF }), { projectRef: STAGING_REF }));
  assert.throws(() => checkSecretKey(jwt({ role: "service_role", ref: PRODUCTION_PROJECT_REF }), { projectRef: STAGING_REF }), /belongs to project qycff/);
  assert.throws(() => checkSecretKey(STAGING_KEY, { projectRef: STAGING_REF }), /is a publishable key/);
  assert.throws(() => checkSecretKey(jwt({ role: "anon", ref: STAGING_REF }), { projectRef: STAGING_REF }), /not a service-role key/);
  assert.throws(() => checkSecretKey("whatever", { projectRef: STAGING_REF }), /does not look like/);
});

// ---- wiring ----------------------------------------------------------------------
const ROOT = join(import.meta.dirname, "../..");
function files(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

test("no source file other than the check itself names the production project", () => {
  const hits = files(join(ROOT, "src"))
    .filter((f) => !f.endsWith("database.types.ts"))
    .filter((f) => { const s = readFileSync(f, "utf8"); return s.includes(PRODUCTION_PROJECT_REF) || s.includes(PRODUCTION_PUBLISHABLE_KEY); })
    .map((f) => f.slice(ROOT.length + 1).split(String.fromCharCode(92)).join("/"));
  assert.deepEqual(hits, ["src/lib/supabase/config-check.ts"]);
});

test("every Supabase client goes through the checked config, and the build runs the check", () => {
  const config = readFileSync(join(ROOT, "src/lib/supabase/config.ts"), "utf8");
  assert.match(config, /resolveSupabaseConfig\(\{/);
  assert.doesNotMatch(config, /\?\?\s*"https:/);
  for (const f of ["src/proxy.ts", "src/lib/supabase/server.ts", "src/lib/supabase/client.ts", "src/lib/supabase/admin.ts"]) {
    assert.match(readFileSync(join(ROOT, f), "utf8"), /supabaseConfig\(\)/, f);
  }
  assert.match(readFileSync(join(ROOT, "src/lib/supabase/admin.ts"), "utf8"), /checkSecretKey\(key, config\)/);
  const next = readFileSync(join(ROOT, "next.config.ts"), "utf8");
  assert.match(next, /phase === PHASE_PRODUCTION_BUILD \|\| phase === PHASE_DEVELOPMENT_SERVER/);
  assert.match(next, /&& !typegen\)/);
  assert.match(next, /resolveSupabaseConfig\(\{/);
});
