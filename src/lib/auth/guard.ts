import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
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

/**
 * A browser in which somebody has logged in before keeps a cookie that says so,
 * for that account only. There, mistakes are counted for that browser and
 * account alone (ten as well), so nobody else's wrong guesses, on the same
 * Wi-Fi or from anywhere, can close the login for its owner. The cookie opens
 * nothing: the password is still asked for. It names no account.
 */
const KNOWN = "jamy_known", MOST = 6;
const mark = (id: string, account: string) => hash("known", `${id}:${account}`).slice(0, 32);
async function marks() { const [id, ...of] = ((await cookies()).get(KNOWN)?.value ?? "").split("."); return /^[0-9a-f-]{36}$/.test(id) ? { id, of } : { id: randomUUID(), of: [] as string[] }; }

/** This browser belongs to somebody who knew the password, or has just set it with a recovery link. Only in an action: a page can't set cookies. */
export async function remember(email: string) {
  try {
    const { id, of } = await marks(), me = mark(id, email.trim().toLowerCase());
    (await cookies()).set(KNOWN, [id, ...of.filter((m) => m !== me).slice(1 - MOST), me].join("."), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 180 });
  } catch (e) { console.error("login guard: cookie", (e as Error).name); }
}

type Answer = { error: unknown };
/** No answer about the password: too many at once, or the service is away. */
const unchecked = (error: unknown) => { const s = (error as { status?: number } | null)?.status; return isBusy(error) || !s || s >= 500; };

/** "tries": refused without looking at the password. Otherwise the answer of the sign-in. */
export async function guarded<R extends Answer>(account: string, signIn: () => Promise<R>): Promise<R | "tries"> {
  const admin = createAdminClient(), name = account.trim().toLowerCase(), { id: browser, of } = await marks();
  const who = of.includes(mark(browser, name)) ? { p_account: hash("browser", `${browser}:${name}`), p_client: null } : { p_account: hash("account", name), p_client: await client() };
  const started = admin && await admin.rpc("login_attempt_start", who);
  // the counter itself is missing or broken: people can still log in, and Supabase's own limit is still there
  if (started?.error) console.error("login guard:", started.error.code);
  if (started && !started.error && !started.data) return "tries";
  const r = await patiently(signIn), id = started?.data;
  if (admin && id && (!r.error || unchecked(r.error))) await admin.rpc("login_attempt_end", { p_id: id, p_result: r.error ? "unchecked" : "right" });
  if (!r.error) await remember(name);
  return r;
}
