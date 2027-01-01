/**
 * Logins that Jamy makes for students (0113): jamy-7k3q9x and a temporary
 * password. Pure, for the tests and for the browser.
 */

/** No 0 o 1 l i: these get mixed up when somebody types them from a message. */
export const SIGNS = "23456789abcdefghjkmnpqrstuvwxyz";
const DOMAIN = "@login.linguabc.xyz";

/** "Jamy 7K3Q9X", "jamy-7k3q9x" → "jamy-7k3q9x"; anything else: null (an email or a phone number). */
export function asLogin(typed: string): string | null {
  const m = /^jamy([2-9a-hjkmnp-z]{6})$/.exec(typed.toLowerCase().replace(/[\s\-‐-―_.]/g, ""));
  return m && `jamy-${m[1]}`;
}

/** The address Supabase Auth keeps for a login (app.login_email). It is never mailed. */
export const loginEmail = (login: string) => login + DOMAIN;

/** Our own addresses, of logins and of accounts with a phone only: nobody signs up with one, and nothing is mailed there. */
export const ownMailbox = (email: string) => !/@(phone|login)\.linguabc\.xyz$/i.test(email.trim());

/**
 * xxxx-xxxx-xxxx, 59 bits, with at least one letter and one digit. `below(n)`
 * must be a cryptographic source: the server gives crypto.randomInt.
 */
export function temporaryPassword(below: (n: number) => number): string {
  for (;;) {
    const s = Array.from({ length: 12 }, () => SIGNS[below(SIGNS.length)]).join("");
    if (/\d/.test(s) && /[a-z]/.test(s)) return s.replace(/(.{4})(?=.)/g, "$1-");
  }
}

/** Why this can't be the student's own password; null: it can. */
export function passwordProblem(password: string, confirm: string, login: string): string | null {
  if (password.length < 8) return "Use at least 8 characters for your password.";
  if (password !== confirm) return "Passwords do not match.";
  if (asLogin(password) === login) return "Your login can't be your password.";
  return null;
}

/** What the centre sends the student. Nothing else in Jamy ever holds these words together. */
export const credentialText = (c: { login: string; password: string }, site: string, t: (s: string) => string) =>
  [`Jamy Learn: ${site}/learn/login`, `${t("Login")}: ${c.login}`, `${t("Temporary password")}: ${c.password}`, t("You choose your own password when you log in for the first time.")].join("\n");

/** Students per request, and the order they are made in. */
export const PER_REQUEST = 10;

export type MadeLogin = { id: string; login: string; password: string } | { id: string; problem: "has_login" | "busy" | "failed" };
