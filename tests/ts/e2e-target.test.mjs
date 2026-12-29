import test from "node:test";
import assert from "node:assert/strict";
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"; delete process.env.QA_BASE; delete process.env.QA_DB_URL;
const { targetOf } = await import("../e2e/target.mjs");
test("the Library walks run on the local stack or on staging, never on production or a mix", () => {
  const L = ["http://localhost:3100", "http://127.0.0.1:54321", "postgresql://postgres:postgres@127.0.0.1:54322/postgres"];
  const S = ["https://linguabc-os-staging.vercel.app", "https://lgpxwpbaygwlaakajofb.supabase.co", "postgresql://postgres.lgpxwpbaygwlaakajofb:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"];
  const P = ["https://linguabc-os.vercel.app", "https://qycffcuuavtlojkxrkiz.supabase.co", "postgresql://postgres.qycffcuuavtlojkxrkiz:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"];
  assert.equal(targetOf(...L), "local"); assert.equal(targetOf(...S), "staging"); assert.equal(targetOf(...P), null);
  for (const a of [L, S, P]) for (const b of [L, S, P]) for (const c of [L, S, P]) if (!(a === b && b === c)) assert.equal(targetOf(a[0], b[1], c[2]), null);
});
