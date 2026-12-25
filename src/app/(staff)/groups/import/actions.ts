"use server";

import { revalidatePath } from "next/cache";
import { getStaffContext } from "@/lib/auth/current";
import { MAX_BYTES, readSpreadsheet } from "@/lib/import/spreadsheet";
import { findGroupHeader, type GroupRow } from "@/lib/import/group-rows";
import { publicDbError } from "@/lib/db-error";

export type GroupReadResult = { header: string[]; rows: { n: number; cells: string[] }[]; error?: undefined } | { error: string };
export type GroupImportResult = { done: { row: number; id: string }[]; failed: { row: number; error: string }[] } | { error: string };

/** Read the uploaded file. Nothing is saved here. */
export async function readGroupFile(form: FormData): Promise<GroupReadResult> {
  const { isAdmin } = await getStaffContext();
  if (!isAdmin) return { error: "You don't have permission to do that." };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file." };
  if (file.size > MAX_BYTES) return { error: "The file is larger than 4 MB." };
  try {
    const sheet = readSpreadsheet(file.name, new Uint8Array(await file.arrayBuffer()));
    const h = findGroupHeader(sheet);
    if (h < 0) return { error: "No header found. The first rows should name the columns, for example Group name, Course, Lesson days." };
    const rows = sheet.slice(h + 1).map((cells, i) => ({ n: h + 2 + i, cells })).filter((r) => r.cells.some((c) => c.trim()));
    if (rows.length === 0) return { error: "The file has no rows under the header." };
    if (rows.length > 500) return { error: "Import at most 500 groups at a time." };
    return { header: sheet[h], rows };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "This file could not be read." };
  }
}

function rowError(m: string): string {
  if (/already a group/i.test(m)) return "Already a group with this name.";
  if (/branch not found/i.test(m)) return "Branch not found.";
  if (/choose the branch/i.test(m)) return "Choose the branch: the centre has more than one.";
  if (/teacher not found/i.test(m)) return "Teacher not found. Invite them in Staff first, or leave the cell empty.";
  if (/course is missing/i.test(m)) return "Course is missing.";
  if (/schedule conflict/i.test(m)) return m.replace(/^.*schedule conflict/i, "Schedule conflict");
  if (/start and end time/i.test(m)) return "Add the lesson time for these days.";
  return publicDbError(m);
}

export async function importGroups(rows: GroupRow[]): Promise<GroupImportResult> {
  const { supabase, workspace, isAdmin } = await getStaffContext();
  if (!isAdmin) return { error: "You don't have permission to do that." };
  if (!Array.isArray(rows) || rows.length === 0) return { error: "There are no rows to import." };
  if (rows.length > 500) return { error: "Import at most 500 groups at a time." };
  const { data, error } = await supabase.rpc("import_groups", { p_center: workspace.centerId, p_rows: rows });
  if (error) return { error: rowError(error.message) };
  revalidatePath("/groups");
  const done: { row: number; id: string }[] = [];
  const failed: { row: number; error: string }[] = [];
  for (const r of data ?? []) {
    if (r.error) failed.push({ row: r.row_no, error: rowError(r.error) });
    else done.push({ row: r.row_no, id: r.group_id });
  }
  return { done, failed };
}
