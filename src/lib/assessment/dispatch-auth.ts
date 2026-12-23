import { sameSecret } from "../telegram/api.ts";

/**
 * The dispatch route's own check: `Authorization: Bearer <ASSESSMENT_DISPATCH_SECRET>`,
 * 32+ characters, compared in constant time. Always required.
 *
 * On a protected staging deployment the scheduler also sends Vercel's
 * `x-vercel-protection-bypass` header (migration 0078, optional). That header
 * only gets the request past Vercel's login screen; it is never accepted here
 * in place of the dispatch secret.
 */
export function dispatchAuthorized(headers: Headers, secret: string | undefined): boolean {
  if (!secret || secret.length < 32) return false;
  const auth = headers.get("authorization") ?? "";
  return sameSecret(auth.startsWith("Bearer ") ? auth.slice(7) : null, secret);
}
