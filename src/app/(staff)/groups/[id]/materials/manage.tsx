"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Loader2, Trash2 } from "lucide-react";
import { Dialog, FieldLabel } from "@/components/ui/dialog";
import { buttonPrimary, cn, inputClass } from "@/components/ui/primitives";
import { FormDialog, FormError } from "@/components/workspace/form-dialog";
import { createClient } from "@/lib/supabase/client";
import { FILE_ACCEPT, FILE_TYPES, fileExt, MATERIALS_BUCKET, MAX_FILE_MB } from "@/lib/learning";
import { useT } from "@/i18n/client";
import { addFile, copyUnit, deleteMaterial, deleteUnit, moveMaterial, moveUnit, publishUnit, saveMaterial, saveUnit, searchLibrary } from "./actions";

const small = "inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-border/80 px-3 text-[12px] font-medium text-[#17211D] hover:bg-white disabled:opacity-50";
const icon = "inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-white hover:text-[#17211D] disabled:opacity-30";
const area = cn(inputClass, "h-auto min-h-[120px] py-2.5");

/** A button that runs one server action and shows its error next to it. */
function Act({ run, ask, className, label, disabled, children }: {
  run: () => Promise<{ error?: string }>; ask?: string; className: string; label?: string; disabled?: boolean; children: ReactNode;
}) {
  const t = useT();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <>
      <button type="button" disabled={disabled || pending} aria-label={label} title={label} className={className}
        onClick={() => { if (ask && !window.confirm(ask)) return; start(async () => { setError((await run()).error); }); }}>
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : children}
      </button>
      {error && <span role="alert" className="text-[12px] text-[#B4483D]">{t(error)}</span>}
    </>
  );
}

function UnitFields({ title, note }: { title?: string; note?: string | null }) {
  const t = useT();
  return (
    <>
      <FieldLabel label={t("Topic")}><input name="title" required minLength={2} maxLength={200} defaultValue={title} placeholder={t("e.g. Unit 3: Travel")} className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Description")} hint={t("Optional")}><textarea name="note" maxLength={2000} defaultValue={note ?? ""} className={area} /></FieldLabel>
    </>
  );
}

export function NewUnit({ groupId }: { groupId: string }) {
  const t = useT();
  return (
    <FormDialog trigger={t("Add topic")} title={t("Add topic")} description={t("Students see a topic only after you publish it.")} submitLabel={t("Save")} action={saveUnit}>
      <input type="hidden" name="group_id" value={groupId} />
      <UnitFields />
    </FormDialog>
  );
}

export type Group = { id: string; name: string };
export type UnitView = { id: string; title: string; note: string | null; published: boolean };

export function UnitActions({ groupId, unit, groups, first, last }: { groupId: string; unit: UnitView; groups: Group[]; first: boolean; last: boolean }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Act className={icon} label={t("Move up")} disabled={first} run={() => moveUnit(groupId, unit.id, true)}><ArrowUp className="h-4 w-4" /></Act>
      <Act className={icon} label={t("Move down")} disabled={last} run={() => moveUnit(groupId, unit.id, false)}><ArrowDown className="h-4 w-4" /></Act>
      <Act className={small} run={() => publishUnit(groupId, unit.id, !unit.published)}>{t(unit.published ? "Hide from students" : "Publish")}</Act>
      <FormDialog subtle trigger={t("Edit")} title={t("Edit topic")} submitLabel={t("Save")} action={saveUnit}>
        <input type="hidden" name="group_id" value={groupId} />
        <input type="hidden" name="unit_id" value={unit.id} />
        <UnitFields title={unit.title} note={unit.note} />
      </FormDialog>
      {groups.length > 0 && (
        <FormDialog subtle trigger={t("Copy")} title={t("Copy to another group")} description={t("The copy is a draft there until you publish it.")} submitLabel={t("Copy")} action={copyUnit}>
          <input type="hidden" name="unit_id" value={unit.id} />
          <FieldLabel label={t("Group")}>
            <select name="to" required defaultValue="" className={inputClass}>
              <option value="" disabled>{t("Choose a group")}</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </FieldLabel>
        </FormDialog>
      )}
      <Act className={icon} label={t("Delete topic")} ask={t("Delete this topic with its materials and the students' done marks?")} run={() => deleteUnit(groupId, unit.id)}><Trash2 className="h-4 w-4" /></Act>
    </div>
  );
}

function LinkFields({ title, url }: { title?: string; url?: string | null }) {
  const t = useT();
  return (
    <>
      <FieldLabel label={t("Title")}><input name="title" required maxLength={200} defaultValue={title} className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Link")}><input name="url" type="url" required maxLength={2000} pattern="[hH][tT][tT][pP][sS]://.+" defaultValue={url ?? ""} placeholder="https://" className={inputClass} /></FieldLabel>
    </>
  );
}
function NoteFields({ title, body }: { title?: string; body?: string | null }) {
  const t = useT();
  return (
    <>
      <FieldLabel label={t("Title")}><input name="title" required maxLength={200} defaultValue={title} className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Text")}><textarea name="body" required maxLength={20000} defaultValue={body ?? ""} className={cn(area, "min-h-[220px]")} /></FieldLabel>
    </>
  );
}

function LibraryPicker() {
  const t = useT();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<{ id: string; title: string; kind: string }[]>();
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => { void searchLibrary(q).then((r) => { if (live) setItems(r); }); }, 300);
    return () => { live = false; clearTimeout(id); };
  }, [q]);
  return (
    <>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search titles")} aria-label={t("Search titles")} className={inputClass} />
      <div className="max-h-[320px] space-y-1 overflow-y-auto">
        {!items ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          : items.length === 0 ? <p className="text-[12.5px] text-muted-foreground">{t("Nothing in the library matches")}</p>
          : items.map((i) => (
            <label key={i.id} className="flex cursor-pointer items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-[13px] hover:bg-white">
              <input type="radio" name="library_item" value={i.id} required /> <span className="min-w-0 flex-1 truncate">{i.title}</span>
              <span className="text-[11.5px] text-muted-foreground">{t(i.kind === "podcast" ? "Podcast" : "Article")}</span>
            </label>
          ))}
      </div>
    </>
  );
}

/** Uploads straight to the private bucket (files are larger than a server action takes), then records the material. */
function FileUpload({ centerId, groupId, unitId }: { centerId: string; groupId: string; unitId: string }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(form: FormData) {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return setError(t("Choose a file."));
    const ext = fileExt(file.name);
    if (!ext) return setError(t("Use a PDF, DOCX, PPTX, image (PNG, JPG, WEBP) or audio file (MP3, M4A, OGG, WAV)."));
    if (file.size > MAX_FILE_MB * 1024 * 1024) return setError(t("The file is larger than {n} MB.", { n: MAX_FILE_MB }));
    setBusy(true); setError(undefined);
    try {
      const path = `${centerId}/${groupId}/${crypto.randomUUID()}.${ext}`;
      const storage = createClient().storage.from(MATERIALS_BUCKET);
      const { error: up } = await storage.upload(path, new Blob([file], { type: FILE_TYPES[ext].mime }), { contentType: FILE_TYPES[ext].mime, upsert: false });
      if (up) return setError(t("The file could not be uploaded. Check your connection and try again."));
      const title = String(form.get("title") ?? "").trim() || file.name.replace(/\.[^.]+$/, "").slice(0, 200);
      const r = await addFile(groupId, unitId, title, path, file.name);
      if (r.error) { void storage.remove([path]); return setError(t(r.error)); }
      setOpen(false);
      router.refresh();
    } catch {
      setError(t("The file could not be uploaded. Check your connection and try again."));
    } finally { setBusy(false); }
  }

  return (
    <>
      <button type="button" className={small} onClick={() => { setError(undefined); setOpen(true); }}>{t("File")}</button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("Add a file")} description={t("PDF, DOCX, PPTX, image or audio, up to {n} MB. Only this group can open it.", { n: MAX_FILE_MB })}>
        <form onSubmit={(e) => { e.preventDefault(); void submit(new FormData(e.currentTarget)); }}>
          <FormError message={error} />
          <div className="space-y-4">
            <FieldLabel label={t("File")}><input type="file" name="file" required accept={FILE_ACCEPT} className="block w-full text-[13px]" /></FieldLabel>
            <FieldLabel label={t("Title")} hint={t("Empty: the file's name is used.")}><input name="title" maxLength={200} className={inputClass} /></FieldLabel>
          </div>
          <div className="mt-6 flex justify-end border-t border-border/60 pt-4">
            <button type="submit" disabled={busy} className={buttonPrimary}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("Upload")}</button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function AddMaterial({ centerId, groupId, unitId }: { centerId: string; groupId: string; unitId: string }) {
  const t = useT();
  const hidden = (kind: string) => (
    <>
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="unit_id" value={unitId} />
      <input type="hidden" name="kind" value={kind} />
    </>
  );
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[12px] text-muted-foreground">{t("Add:")}</span>
      <FileUpload centerId={centerId} groupId={groupId} unitId={unitId} />
      <FormDialog subtle trigger={t("Link")} title={t("Add a link")} submitLabel={t("Save")} action={saveMaterial}>{hidden("link")}<LinkFields /></FormDialog>
      <FormDialog subtle trigger={t("Text")} title={t("Add a text")} submitLabel={t("Save")} action={saveMaterial}>{hidden("note")}<NoteFields /></FormDialog>
      <FormDialog subtle trigger={t("From the library")} title={t("Add from the Jamy library")} submitLabel={t("Save")} action={saveMaterial}>{hidden("library")}<LibraryPicker /></FormDialog>
    </div>
  );
}

export type MaterialRow = { id: string; kind: string; title: string; url: string | null; body: string | null };

export function MaterialActions({ groupId, m, first, last }: { groupId: string; m: MaterialRow; first: boolean; last: boolean }) {
  const t = useT();
  return (
    <span className="flex items-center gap-1">
      <Act className={icon} label={t("Move up")} disabled={first} run={() => moveMaterial(groupId, m.id, true)}><ArrowUp className="h-3.5 w-3.5" /></Act>
      <Act className={icon} label={t("Move down")} disabled={last} run={() => moveMaterial(groupId, m.id, false)}><ArrowDown className="h-3.5 w-3.5" /></Act>
      <FormDialog subtle trigger={t("Edit")} title={t("Edit material")} submitLabel={t("Save")} action={saveMaterial}>
        <input type="hidden" name="group_id" value={groupId} />
        <input type="hidden" name="material_id" value={m.id} />
        <input type="hidden" name="kind" value={m.kind} />
        {m.kind === "link" ? <LinkFields title={m.title} url={m.url} /> : m.kind === "note" ? <NoteFields title={m.title} body={m.body} />
          : <FieldLabel label={t("Title")}><input name="title" required maxLength={200} defaultValue={m.title} className={inputClass} /></FieldLabel>}
      </FormDialog>
      <Act className={icon} label={t("Delete material")} ask={t("Delete this material?")} run={() => deleteMaterial(groupId, m.id)}><Trash2 className="h-3.5 w-3.5" /></Act>
    </span>
  );
}
