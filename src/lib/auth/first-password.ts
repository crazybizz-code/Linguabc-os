/**
 * Accounts with a login made by Jamy (0113) must choose their own password
 * first. The database lets them do nothing before that (app.aal_ok); this only
 * brings them to the page where they do it. Every other account is not asked.
 */
export const FIRST_PASSWORD = "/first-password";
export type LoginState = { login: string; must_change: boolean; expired: boolean };

type Claims = { app_metadata?: Record<string, unknown> } | null | undefined;
/** The mark is in the signed token and only our server can write it. */
export const hasOurLogin = (claims: Claims) => typeof claims?.app_metadata?.student_login === "string";

/** What the proxy does with a request of such an account. */
export function whileTemporary(path: string, publicPaths: readonly string[]): "go on" | "refuse" | "choose" {
  const under = (p: string) => path === p || path.startsWith(p + "/");
  if (under(FIRST_PASSWORD)) return "go on";
  // what works without signing in, apart from the landing page and the login pages, which would send them into the app
  if (path !== "/" && !/(^|\/)(login|signin)$/.test(path) && publicPaths.some(under)) return "go on";
  return under("/api") || under("/exam/leave") || under("/student/schedule/join") ? "refuse" : "choose";
}
