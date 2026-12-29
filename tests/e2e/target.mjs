// Where the Library walks may run: the LOCAL stack, or STAGING with all three of app, API and database staging's own. Nowhere else.
//   staging: QA_BASE=https://linguabc-os-staging.vercel.app QA_DB_URL="$STAGING_DB_URL" and staging's three Supabase variables
import { execFileSync } from "node:child_process";
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/, STAGING = "lgpxwpbaygwlaakajofb", PRODUCTION = "qycffcuuavtlojkxrkiz";
export const BASE = process.env.QA_BASE ?? "http://localhost:3100", API = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const DB = process.env.QA_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
export function targetOf(base, api, db) {
  if ([base, api, db].some((x) => x.includes(PRODUCTION))) return null;
  if (LOCAL.test(base) && LOCAL.test(api) && /@127\.0\.0\.1:/.test(db)) return "local";
  return base === "https://linguabc-os-staging.vercel.app" && api === `https://${STAGING}.supabase.co` && db.includes(STAGING) ? "staging" : null;
}
const target = targetOf(BASE, API, DB);
if (!target) throw new Error("the local stack or staging only: app, API and database of the same one");
/** One statement. The address goes through the environment, so an error never prints its password. */
export const sql = (q) => {
  try { return execFileSync("psql", ["-X", "-qtA", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8", env: { ...process.env, ...pg(DB) }, stdio: ["ignore", "pipe", "pipe"] }).trim(); }
  catch (e) { throw new Error(`sql: ${String(e.stderr ?? "failed").slice(0, 300)}`); }
};
function pg(url) { const u = new URL(url); return { PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1) || "postgres" }; }
/** What a walk leaves behind is out of the Library, and its people have no rights at Jamy any more. */
export function tidy(jamy) {
  sql(`delete from platform_admins where user_id = '${jamy}';
    update library_items i set status = 'hidden' where i.status <> 'hidden' and exists (select 1 from library_imports l where l.item_id = i.id and l.imported_by = '${jamy}');
    update library_tests t set status = 'hidden' where t.status <> 'hidden' and exists (select 1 from library_imports l where l.test_id = t.id and l.imported_by = '${jamy}')`);
  if (sql("select to_regclass('public.library_sets') is not null") === "t") sql(`update library_sets s set status = 'hidden' where s.status <> 'hidden' and exists (select 1 from library_imports l where l.set_id = s.id and l.imported_by = '${jamy}')`);
}
