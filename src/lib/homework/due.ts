import { publicDbError } from "../db-error.ts";

const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

/** The deadline of the assign and change forms, in Tashkent time; null when it is not a date and a time. */
export function dueAt(form: FormData): string | null {
  const date = text(form.get("due_date")), time = text(form.get("due_time")) || "23:59";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? `${date}T${time}:00+05:00` : null;
}

/** What the page says for a refused homework action. */
export function homeworkError(message: string): string {
  if (/due date must be in the future/i.test(message)) return "The due date must be in the future.";
  if (/approved first/i.test(message)) return "A manager needs to approve this assignment first.";
  if (/forbidden|permission/i.test(message)) return "You don't have permission to do that.";
  return publicDbError(message);
}
