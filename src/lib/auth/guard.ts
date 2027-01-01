import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { isBusy, patiently } from "./busy.ts";

/**
 * Every password that is checked on our pages goes through here (0114): wrong
 * ones are counted per account and per visitor's address, in the database,
 * because Supabase Auth sees only our server's address (docs/LOGIN-LIMITS.md).
 * The count comes first, then the password. An unknown account is counted like
 * a known one, so the answer never says which accounts exist.
 */
export const TRIES = "Too many wrong passwords. Wait 15 minutes and try again, or choose “Forgot?”.";

const key = () => process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const hash = (kind: string, value: string) => createHmac("sha256", key()).update(`login:${kind}:${value}`).digest("hex");

/** Vercel writes x-real-ip itself; a visitor can't choose it. */
async function client(): Promise<string | null> {
  const h = await headers(), ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return ip ? hash("client", ip) : null;
}

type Answer = { error: unknown };
/** No answer about the password: too many at once, or the service is away. */
const unchecked = (error: unknown) => { const s = (error as { status?: number } | null)?.status; return isBusy(error) || !s || s >= 500; };

/** "tries": refused without looking at the password. Otherwise the answer of the sign-in. */
export async function guarded<R extends Answer>(account: string, signIn: () => Promise<R>): Promise<R | "tries"> {
  const admin = createAdminClient();
  const started = admin && await admin.rpc("login_attempt_start", { p_account: hash("account", account.trim().toLowerCase()), p_client: (await client()) ?? undefined });
  // the counter itself is missing or broken: people can still log in, and Supabase's own limit is still there
  if (started?.error) console.error("login guard:", started.error.code);
  if (started && !started.error && !started.data) return "tries";
  const r = await patiently(signIn), id = started?.data;
  if (admin && id && (!r.error || unchecked(r.error))) await admin.rpc("login_attempt_end", { p_id: id, p_result: r.error ? "unchecked" : "right" });
  return r;
}
