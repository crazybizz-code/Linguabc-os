"use server";

import { getStaffContext } from "@/lib/auth/current";
import { PER_REQUEST, type MadeLogin } from "@/lib/auth/logins";
import { makeLogins, replacePassword } from "@/lib/auth/student-logins";
import { publicDbError } from "@/lib/db-error";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionState } from "../actions";

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const ids = (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= PER_REQUEST && v.every((x) => typeof x === "string" && UUID.test(x)) ? v as string[] : null;
const DENIED = "You don't have permission to do that.";
const NOT_YET = "Logins aren't available yet.";   // app released before 0115
const say = (e: { code?: string; message: string }) => e.code === "PGRST202" ? NOT_YET : /forbidden|only the owner|permission/i.test(e.message) ? DENIED : publicDbError(e.message);

/**
 * Logins for up to ten students of this centre (0115). The answer is the only
 * place where the temporary passwords are ever seen. The same `request` may be
 * sent again after a lost connection: nobody gets a second account.
 */
export async function makeStudentLogins(request: string, students: string[]): Promise<{ made: MadeLogin[] } | { error: string }> {
  const { supabase, workspace, isAdmin } = await getStaffContext();
  const list = ids(students);
  if (!isAdmin) return { error: DENIED };
  if (!list || !UUID.test(String(request))) return { error: "Something went wrong. Try again." };
  const admin = createAdminClient();
  if (!admin) return { error: NOT_YET };
  // as the person who is signed in: the database decides whether these are their students
  const { data, error } = await supabase.rpc("prepare_student_logins", { p_center: workspace.centerId, p_students: list, p_request: request });
  if (error) return { error: say(error) };
  const { data: people } = await supabase.from("students").select("id, full_name").in("id", list);
  return { made: await makeLogins(admin, data ?? [], new Map(people?.map((p) => [p.id, p.full_name])), request) };
}

/** The screen shows these passwords now. */
export async function shownStudentLogins(request: string, students: string[]): Promise<boolean> {
  const { supabase, workspace } = await getStaffContext();
  const list = ids(students);
  if (!list || !UUID.test(String(request))) return false;
  const { error } = await supabase.rpc("confirm_student_logins", { p_center: workspace.centerId, p_request: request, p_students: list });
  return !error;
}

/** Another temporary password. The database lets only the owner, closes the account first, and tells the family afterwards. */
export async function replaceStudentPassword(_: ActionState, form: FormData): Promise<ActionState> {
  const { supabase } = await getStaffContext();
  const admin = createAdminClient();
  if (!admin) return { error: NOT_YET };
  const { data, error } = await supabase.rpc("start_login_replacement", {
    p_student: String(form.get("student_id") ?? ""), p_checked_by: String(form.get("checked_by") ?? ""), p_telegram_lost: form.get("telegram_lost") === "1",
  });
  if (error) return { error: say(error) };
  const started = data?.[0];
  const password = started && await replacePassword(admin, started.user_id, started.request_key);
  if (!password) return { error: "The password was not made. The login stays closed until you try again." };
  return { ok: true, made: { login: started.login, password } };
}
