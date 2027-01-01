import "server-only";
import { randomInt, randomUUID } from "node:crypto";
import type { createAdminClient } from "@/lib/supabase/admin";
import { loginEmail, temporaryPassword, type MadeLogin } from "./logins.ts";

/**
 * The part of a login that needs the server's key (0113). The database says
 * who gets one and keeps the record; here the password is made, given to
 * Supabase Auth, which stores a hash, and returned once. It is never written
 * to a table, a log or an error.
 */
type Admin = NonNullable<ReturnType<typeof createAdminClient>>;
type Reserved = { student_id: string; login_id: string | null; login: string | null; problem: string | null };

const fresh = () => temporaryPassword(randomInt);

async function make(admin: Admin, r: Reserved, name: string, request: string): Promise<MadeLogin> {
  const id = r.student_id;
  if (r.problem || !r.login_id || !r.login) return { id, problem: r.problem === "has_login" || r.problem === "busy" ? r.problem : "failed" };
  const password = fresh();
  // an interrupted run may have made the account already: the same one goes on
  const { data: known, error: unread } = await admin.rpc("student_login_account", { p_login: r.login_id });
  if (unread) { console.error("logins: account", unread.code); return { id, problem: "failed" }; }
  const { data, error } = known
    ? await admin.auth.admin.updateUserById(known, { password })
    : await admin.auth.admin.createUser({ email: loginEmail(r.login), password, email_confirm: true, user_metadata: { full_name: name }, app_metadata: { student_login: r.login_id } });
  if (error || !data.user) { console.error("logins: not made", error?.code ?? error?.status); return { id, problem: "failed" }; }
  const { error: unfinished } = await admin.rpc("finish_student_login", { p_login: r.login_id, p_user: data.user.id, p_request: request });
  if (unfinished) { console.error("logins: not finished", unfinished.code); return { id, problem: "failed" }; }
  return { id, login: r.login, password };
}

/** In small groups: Supabase Auth hashes every password, which takes it a moment. */
export async function makeLogins(admin: Admin, reserved: Reserved[], names: Map<string, string>, request: string): Promise<MadeLogin[]> {
  const out: MadeLogin[] = [];
  for (let i = 0; i < reserved.length; i += 5) {
    out.push(...await Promise.all(reserved.slice(i, i + 5).map((r) => make(admin, r, names.get(r.student_id) ?? "", request).catch((): MadeLogin => ({ id: r.student_id, problem: "failed" })))));
  }
  return out;
}

/** After start_login_replacement: the account is closed already. Null: it stays closed, without a known password. */
export async function replacePassword(admin: Admin, user: string, request: string): Promise<string | null> {
  const password = fresh();
  const { error } = await admin.auth.admin.updateUserById(user, { password });
  if (error) { console.error("logins: not replaced", error.code ?? error.status); return null; }
  const finish = () => admin.rpc("finish_login_replacement", { p_user: user, p_request: request });
  let { error: unfinished } = await finish();
  if (unfinished) ({ error: unfinished } = await finish());
  if (unfinished) { console.error("logins: replacement not finished", unfinished.code); return null; }
  return password;
}

/** Makes whatever password was just set useless (the owner made another one at the same moment). */
export const scramble = (admin: Admin, user: string) => admin.auth.admin.updateUserById(user, { password: `${randomUUID()}${randomUUID()}`.slice(0, 64) });
