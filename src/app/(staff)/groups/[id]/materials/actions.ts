"use server";

import { revalidatePath } from "next/cache";
import { ROLE_CANNOT, staffWith } from "@/lib/auth/current";
import { explain, httpsUrl, MATERIALS_BUCKET } from "@/lib/learning";
import type { ActionState } from "../../../actions";

type Result = { error?: string };
type Client = NonNullable<Awaited<ReturnType<typeof staffWith>>>["supabase"];
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

/** Every change: the active role must author academic work; the database decides about the group. */
async function run(groupId: string, fn: (supabase: Client) => PromiseLike<{ error: { message: string } | null }>): Promise<Result> {
  const ctx = await staffWith("author");
  if (!ctx) return { error: ROLE_CANNOT };
  const { error } = await fn(ctx.supabase);
  if (error) return { error: explain(error.message) };
  revalidatePath(`/groups/${groupId}/materials`);
  return {};
}
const done = (r: Result): ActionState => (r.error ? { error: r.error } : { ok: true });

/** Files nothing uses any more. A failure only leaves an unreachable file behind. */
async function removeFiles(supabase: Client, paths: string[] | null) {
  if (paths?.length) await supabase.storage.from(MATERIALS_BUCKET).remove(paths);
}

export async function saveUnit(_: ActionState, form: FormData): Promise<ActionState> {
  const group = str(form.get("group_id"));
  return done(await run(group, (s) => s.rpc("save_learning_unit", {
    p_group: group, p_unit: str(form.get("unit_id")) || null, p_title: str(form.get("title")), p_note: str(form.get("note")) || null })));
}

export async function copyUnit(_: ActionState, form: FormData): Promise<ActionState> {
  const to = str(form.get("to"));
  if (!to) return { error: "Choose a group." };
  return done(await run(to, (s) => s.rpc("copy_learning_unit", { p_unit: str(form.get("unit_id")), p_group: to })));
}

/** Adds a link, a note or a library item, or changes a material's title, link or text. */
export async function saveMaterial(_: ActionState, form: FormData): Promise<ActionState> {
  const kind = str(form.get("kind"));
  const url = kind === "link" ? httpsUrl(str(form.get("url"))) : null;
  if (kind === "link" && !url) return { error: "Enter a full link that starts with https://" };
  if (kind === "library" && !str(form.get("material_id")) && !str(form.get("library_item"))) return { error: "Choose a library item." };
  return done(await run(str(form.get("group_id")), (s) => s.rpc("save_learning_material", {
    p_unit: str(form.get("unit_id")) || null, p_material: str(form.get("material_id")) || null, p_kind: kind, p_title: str(form.get("title")),
    p_url: url, p_body: kind === "note" ? str(form.get("body")) : null, p_library_item: str(form.get("library_item")) || null })));
}

/** Records a file the browser has just uploaded to the group's folder. */
export async function addFile(groupId: string, unitId: string, title: string, path: string, name: string): Promise<Result> {
  return run(groupId, (s) => s.rpc("save_learning_material", {
    p_unit: unitId, p_material: null, p_kind: "file", p_title: title, p_file_path: path, p_file_name: name }));
}

export async function publishUnit(groupId: string, unitId: string, publish: boolean): Promise<Result> {
  return run(groupId, (s) => s.rpc("publish_learning_unit", { p_unit: unitId, p_publish: publish }));
}
export async function moveUnit(groupId: string, unitId: string, up: boolean): Promise<Result> {
  return run(groupId, (s) => s.rpc("move_learning_unit", { p_unit: unitId, p_up: up }));
}
export async function moveMaterial(groupId: string, materialId: string, up: boolean): Promise<Result> {
  return run(groupId, (s) => s.rpc("move_learning_material", { p_material: materialId, p_up: up }));
}
export async function deleteUnit(groupId: string, unitId: string): Promise<Result> {
  return run(groupId, async (s) => {
    const { data, error } = await s.rpc("delete_learning_unit", { p_unit: unitId });
    await removeFiles(s, data);
    return { error };
  });
}
export async function deleteMaterial(groupId: string, materialId: string): Promise<Result> {
  return run(groupId, async (s) => {
    const { data, error } = await s.rpc("delete_learning_material", { p_material: materialId });
    await removeFiles(s, data);
    return { error };
  });
}

/** Published library items whose title matches, for the picker. */
export async function searchLibrary(query: string): Promise<{ id: string; title: string; kind: string }[]> {
  const ctx = await staffWith("author");
  if (!ctx) return [];
  const q = String(query).slice(0, 80).replace(/[%_\\]/g, "").trim();
  let r = ctx.supabase.from("library_items").select("id, title, kind").eq("status", "published");
  if (q) r = r.ilike("title", `%${q}%`);
  const { data } = await r.order("created_at", { ascending: false }).limit(20);
  return data ?? [];
}
