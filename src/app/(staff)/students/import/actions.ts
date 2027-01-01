"use server";

import { revalidatePath } from "next/cache";
import { getStaffContext } from "@/lib/auth/current";
import { MAX_BYTES, readSpreadsheet } from "@/lib/import/spreadsheet";
import { dataRows, findHeader, type ImportRow } from "@/lib/import/student-rows";
import { publicDbError } from "@/lib/db-error";

export type ReadResult = { header: string[]; rows: { n: number; cells: string[] }[]; error?: undefined } | { error: string };
export type ImportResult = { done: { row: number; id: string }[]; failed: { row: number; error: string }[] } | { error: string };

/** Read the uploaded file. Nothing is saved here. */
export async function readStudentFile(form: FormData): Promise<ReadResult> {
  const { isAdmin } = await getStaffContext();
  if (!isAdmin) return { error: "You don't have permission to do that." };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file." };
  if (file.size > MAX_BYTES) return { error: "The file is larger than 4 MB." };
  try {
    const sheet = readSpreadsheet(file.name, new Uint8Array(await file.arrayBuffer()));
    const header = findHeader(sheet);
    const rows = header < 0 ? [] : dataRows(sheet, header);
    if (rows.length === 0) return { error: "The file has no rows under the header." };
    if (rows.length > 2000) return { error: "Import at most 2,000 rows at a time." };
    return { header: sheet[header], rows };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "This file could not be read." };
  }
}

/** Database messages for a row, in words the page translates. */
function rowError(message: string): string {
  if (/already a student with this (phone|name and phone)/i.test(message)) return "Already a student with this name and phone number. Somebody else? Give both a date of birth.";
  if (/already a student with this name/i.test(message)) return "Already a student with this name. Somebody else? Add a phone number, or give both a date of birth.";
  if (/group is full/i.test(message)) return "The group is full.";
  if (/group is archived/i.test(message)) return "That group is archived.";
  if (/group not found/i.test(message)) return "Group not found.";
  if (/name is missing/i.test(message)) return "Name is missing.";
  if (/discount/i.test(message)) return "Discount must be between 0 and 100.";
  if (/due day/i.test(message)) return "Due day must be between 1 and 28.";
  if (/date of birth/i.test(message)) return "Date of birth is not a date.";
  if (/branch not found/i.test(message)) return "Branch not found.";
  if (/monthly fee/i.test(message)) return "Monthly fee is not a whole number.";
  if (/already enrolled/i.test(message)) return "This student is already in that group.";
  if (/statement timeout|canceling statement/i.test(message)) return "The database took too long. Try again.";
  return publicDbError(message);
}

export async function importStudents(rows: ImportRow[], thisMonth: "owed" | "paid"): Promise<ImportResult> {
  const { supabase, workspace, isAdmin } = await getStaffContext();
  if (!isAdmin) return { error: "You don't have permission to do that." };
  if (!Array.isArray(rows) || rows.length === 0) return { error: "There are no rows to import." };
  if (rows.length > 2000) return { error: "Import at most 2,000 rows at a time." };
  const { data, error } = await supabase.rpc("import_students", {
    p_center: workspace.centerId,
    p_rows: rows,
    p_this_month: thisMonth === "paid" ? "paid" : "owed",
  });
  if (error) return { error: /forbidden|permission/i.test(error.message) ? "You don't have permission to do that." : rowError(error.message) };
  revalidatePath("/", "layout");
  const done: { row: number; id: string }[] = [];
  const failed: { row: number; error: string }[] = [];
  for (const r of data ?? []) {
    if (r.error || !r.student_id) failed.push({ row: r.row_no, error: rowError(r.error ?? "") });
    else done.push({ row: r.row_no, id: r.student_id });
  }
  return { done, failed };
}
