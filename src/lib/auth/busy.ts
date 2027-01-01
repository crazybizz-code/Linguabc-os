/**
 * Supabase Auth counts sign-ins per address, and every student reaches it
 * through our server: a whole class at once can be more than it takes in one
 * moment (docs/LOGIN-LIMITS.md). Then it says 429, which is
 * no answer about the password: we wait a little and ask again, and if it is
 * still too busy we say so. Never "wrong password".
 */
export const BUSY = "Too many people are logging in at this moment. Your password was not checked. Wait a minute and try again.";
export const LATER = "Too many people are doing this at the same moment. Nothing was changed. Wait a minute and try again.";

export const WEAK = "This password is too easy to guess. Choose another one.";

/** Supabase Auth refuses a password that is too short for its settings or known from a leak (docs/LOGIN-LIMITS.md). */
export const isWeak = (error: unknown): boolean => (error as { code?: string } | null)?.code === "weak_password";
export const isBusy = (error: unknown): boolean => (error as { status?: number } | null)?.status === 429;

/** Waits between the tries, each up to half as long again, so that a class doesn't come back at the same moment. */
const WAITS = [1000, 2000, 4000, 5000];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** For calls that changed nothing when they are refused as too many (Supabase Auth looks at the limit first). */
export async function patiently<R extends { error: unknown }>(call: () => Promise<R>, waits: readonly number[] = WAITS): Promise<R> {
  let r = await call();
  for (const ms of waits) {
    if (!isBusy(r.error)) break;
    await sleep(ms * (1 + Math.random() / 2));
    r = await call();
  }
  return r;
}
