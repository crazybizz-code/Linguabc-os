"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileSearch, Loader2, Upload } from "lucide-react";
import { Card, buttonPrimary, buttonSecondary } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { ReportList } from "./report";
import { createClient } from "@/lib/supabase/client";
import { prepareFile, type Prepared } from "@/lib/library/files";
import { importFiles, type ImportResult } from "./actions";

const MAX_FILES = 25, MAX_BYTES = 4_000_000, MAX_MEDIA = 100;
type Media = Prepared & { file: File };

/** Choose files, check them (nothing is saved), then import exactly those files. */
export function ImportForm() {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ImportResult>();
  const [similarOk, setSimilarOk] = useState(false);
  const [pending, start] = useTransition();
  // one number per import, so sending it again after a lost answer does nothing twice
  const batch = useRef("");

  const choose = (all: File[]) => start(async () => {
    const list = all.filter((f) => /\.json$/i.test(f.name)), rest = all.filter((f) => !list.includes(f));
    setSimilarOk(false); setNote(""); setMedia([]); batch.current = crypto.randomUUID();
    const size = list.reduce((n, f) => n + f.size, 0);
    const error = list.length > MAX_FILES ? "At most 25 files at once." : size > MAX_BYTES ? "These files are too large together. 4 MB at once at most."
      : rest.length > MAX_MEDIA ? "At most 100 pictures, documents and recordings at once." : undefined;
    setFiles(error ? [] : list); setResult(error ? { error } : undefined);
    if (error) return;
    // one after the other: a recording can be 50 MB
    const good: Media[] = [], bad: string[] = [];
    for (const f of rest) {
      const p = await f.arrayBuffer().then((b) => prepareFile(f.name, new Uint8Array(b)), () => prepareFile(f.name, new Uint8Array()));
      if ("error" in p) bad.push(`${p.name}: ${p.error}`); else good.push({ ...p, file: f });
    }
    setMedia(good);
    if (bad.length) { setFiles([]); setResult({ error: "Correct these files and choose everything again:" }); setNote(bad.join("\n")); }
  });
  /** Straight from the browser to the Library's storage: a recording is larger than the server takes. */
  const store = async (names: string[]) => {
    for (const m of media.filter((x) => names.includes(x.name))) {
      const { error } = await createClient().storage.from(m.bucket).upload(m.path, new Blob([m.file], { type: m.mime }), { contentType: m.mime, upsert: false });
      // stored under the name of its content: when it is there already, it is the same file
      if (error && !/exist|duplicate/i.test(error.message)) return m.name;
    }
    return null;
  };
  const send = (dryRun: boolean) => start(async () => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    form.set("batch", dryRun ? crypto.randomUUID() : batch.current);
    form.set("dry_run", dryRun ? "yes" : "no");
    if (similarOk) form.set("accept_similar", "yes");
    form.set("media", JSON.stringify(media.map(({ name, path, w, h }) => ({ name, path, w, h }))));
    try {
      if (!dryRun) {
        const failed = await store(result?.needed ?? []);
        if (failed) { setNote(failed); setResult({ ...result, error: "This file could not be stored. Check the connection and press the button again:" }); return; }
      }
      setNote("");
      const r = await importFiles(form);
      setResult(r);
      if (!r.error && !dryRun) {
        batch.current = crypto.randomUUID();
        if (r.outcome === "imported") { setFiles([]); setMedia([]); if (input.current) input.current.value = ""; }
      }
      router.refresh();
    } catch { setResult({ error: "No answer from the server. Press the button again; nothing is imported twice." }); }
  });

  const lines = result?.report ?? [], similar = lines.some((l) => l.similar?.length);
  const ready = result?.dryRun && result.outcome === "checked" && files.length > 0;
  const fresh = lines.filter((l) => l.action === "create" || l.action === "update").length;
  return (
    <Card className="space-y-4 p-6">
      <div>
        <h2 className="text-[16px] font-semibold">{t("Import files")}</h2>
        <p className="mt-1 max-w-[680px] text-[12.5px] text-muted-foreground">
          {t("JSON files in the Jamy Library format, up to 25 at once, together with the pictures, documents and recordings they name. All of them are imported or none. They arrive as drafts, and no centre sees a draft.")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input ref={input} type="file" name="files" multiple accept=".json,application/json,.png,.jpg,.webp,.pdf,.docx,.mp3,.m4a,.wav" disabled={pending} aria-label={t("Library files")}
          onChange={(e) => choose([...(e.target.files ?? [])])} className="max-w-full text-[13px] file:mr-3 file:h-10 file:rounded-[11px] file:border file:border-border/80 file:bg-[#FCF8F4] file:px-4 file:text-[13px] file:font-medium" />
        <button type="button" disabled={pending || !files.length} onClick={() => send(true)} className={ready ? buttonSecondary : buttonPrimary}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />} {t("Check the files")}
        </button>
        {ready && (
          <button type="button" disabled={pending || fresh === 0 || (similar && !similarOk)} onClick={() => send(false)} className={buttonPrimary}>
            <Upload className="h-4 w-4" /> {t("Import {n} as drafts", { n: fresh })}
          </button>
        )}
      </div>
      {ready && similar && (
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" checked={similarOk} onChange={(e) => setSimilarOk(e.target.checked)} className="mt-0.5 accent-[#12392B]" />
          {t("I compared the texts that repeat each other. Import them anyway.")}
        </label>
      )}
      {result?.error && <p role="alert" className="text-[13px] text-[#B4483D]">{t(result.error)}</p>}
      {note && <p className="whitespace-pre-line text-[13px] text-[#B4483D]">{note}</p>}
      {ready && media.some((m) => !result.needed?.includes(m.name)) && (
        <p className="text-[12.5px] text-muted-foreground">{t("Not used by any of these files:")} {media.filter((m) => !result.needed?.includes(m.name)).map((m) => m.name).join(", ")}</p>
      )}
      {result?.outcome && (
        <div className="space-y-3" aria-live="polite">
          <p className={`text-[13.5px] font-medium ${result.outcome === "refused" ? "text-[#B4483D]" : "text-[#2F5A3B]"}`}>
            {t(result.outcome === "refused" ? "Nothing was imported. Correct the files marked below and check again."
              : result.outcome === "checked" ? "The files are correct. Nothing is saved yet." : "Imported as drafts. Review each one before publishing it.")}
          </p>
          <ReportList lines={lines} t={t} />
        </div>
      )}
    </Card>
  );
}
