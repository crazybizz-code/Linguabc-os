"use server";

import { revalidatePath } from "next/cache";
import { getPlatformContext } from "@/lib/auth/platform";
import { MAX_BYTES, MAX_FILES, readLibraryFile, type Checked } from "@/lib/library/import";
import { LIBRARY_AUDIO } from "@/lib/audio";
import { publicDbError } from "@/lib/db-error";
import type { Json } from "@/lib/supabase/database.types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EXTERNAL = /^[a-z0-9-]{5,40}$/;
const friendly = (m: string) => (/forbidden|permission/i.test(m) ? "You don't have permission to do that." : publicDbError(m));

export type ReportLine = { external_id?: string; material?: string; course?: string; title?: string; action: "create" | "update" | "unchanged" | "refused"; errors?: string[]; similar?: { title: string; percent: number }[]; file?: string; warnings?: string[] };
export type ImportResult = { outcome?: "checked" | "imported" | "refused"; dryRun?: boolean; report?: ReportLine[]; error?: string };

/** Checks (dry_run) or imports the uploaded files as one batch. The database decides; it checks the person and every entry again. */
export async function importFiles(form: FormData): Promise<ImportResult> {
  const { supabase } = await getPlatformContext();
  const batch = String(form.get("batch") ?? ""), dryRun = form.get("dry_run") !== "no";
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!UUID.test(batch) || files.length === 0) return { error: "Choose the files first." };
  if (files.length > MAX_FILES) return { error: "At most 25 files at once." };
  if (files.reduce((n, f) => n + f.size, 0) > MAX_BYTES) return { error: "These files are too large together. 4 MB at once at most." };
  const checked: Checked[] = [];
  for (const f of files) checked.push(...readLibraryFile(f.name.slice(0, 80), await f.text()));
  if (checked.length > MAX_FILES) return { error: "At most 25 files at once." };
  // the report lists the entries first, then the files that did not become one
  const good = checked.filter((c) => c.entry), bad = checked.filter((c) => !c.entry);
  const { data, error } = await supabase.rpc("import_library_batch", {
    p_batch: batch, p_dry_run: dryRun, p_accept_similar: form.get("accept_similar") === "yes",
    p_items: good.map((c) => c.entry) as unknown as Json,
    p_errors: bad.map((c) => ({ external_id: c.external_id ?? c.file, material: c.material, title: c.title, errors: c.errors })) as unknown as Json,
  });
  if (error) return { error: friendly(error.message) };
  const r = data as unknown as { outcome: ImportResult["outcome"]; report: ReportLine[]; dropped_audio: { bucket: string; path: string }[] };
  // recordings of scripts that this import replaced
  for (const x of r.dropped_audio ?? []) if (["library-podcasts", LIBRARY_AUDIO].includes(x.bucket)) await supabase.storage.from(x.bucket).remove([x.path]);
  revalidatePath("/platform/library", "layout");
  const order = [...good, ...bad];
  return { outcome: r.outcome, dryRun, report: r.report.map((l, i) => ({ ...l, file: order[i]?.file, warnings: order[i]?.warnings })) };
}

export async function reviewImport(externalId: string, fingerprint: string, note: string): Promise<{ error?: string }> {
  const { supabase } = await getPlatformContext();
  const { error } = await supabase.rpc("review_library_import", { p_external_id: String(externalId), p_fingerprint: String(fingerprint), p_note: String(note ?? "").slice(0, 500) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/library", "layout");
  return {};
}

async function find(externalId: string) {
  const { supabase } = await getPlatformContext();
  if (!EXTERNAL.test(String(externalId))) return null;
  const { data } = await supabase.from("library_imports").select("material, item_id, test_id").eq("external_id", externalId).maybeSingle();
  return data && { supabase, ...data };
}

export async function setImportedStatus(externalId: string, status: "draft" | "published" | "hidden"): Promise<{ error?: string }> {
  const x = await find(externalId);
  if (!x) return { error: "This item was not imported." };
  const { error } = x.test_id ? await x.supabase.rpc("set_library_test_status", { p_id: x.test_id, p_status: status })
    : await x.supabase.rpc(x.material === "podcast" ? "set_library_podcast_status" : "set_library_article_status", { p_id: x.item_id!, p_status: status });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform", "layout");
  return {};
}

/** Articles only: podcasts and tests are deleted, with their recordings, on their own pages. */
export async function deleteImportedArticle(externalId: string): Promise<{ error?: string }> {
  const x = await find(externalId);
  if (!x || x.material !== "article") return { error: "This item was not imported." };
  const { error } = await x.supabase.rpc("delete_library_article", { p_id: x.item_id! });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/platform/library", "layout");
  return {};
}
