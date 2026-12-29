"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, Trash2, Undo2 } from "lucide-react";
import { buttonPrimary, buttonSecondary, inputClass } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { deleteImportedArticle, reviewImport, setImportedStatus } from "../actions";

export function ReviewControls({ id, status, reviewed, fingerprint, problem, article, reading }: {
  id: string; status: string; reviewed: boolean; fingerprint: string; problem: string | null; article: boolean; reading?: "academic" | "general";
}) {
  const t = useT();
  const router = useRouter();
  const [note, setNote] = useState("");
  const [read, setRead] = useState(false), [kind, setKind] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const run = (job: () => Promise<{ error?: string }>, to?: string) => start(async () => {
    setError(undefined);
    const r = await job();
    if (r.error) setError(t(r.error)); else if (to) router.push(to); else router.refresh();
  });
  return (
    <div className="space-y-3">
      {problem && status !== "published" && <p className="text-[13px] text-[#9A5B1E]">{t("Before it can be published:")} {t(problem)}</p>}
      {status !== "published" && !reviewed && !problem && (
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} className="mt-0.5 accent-[#12392B]" />
            {t("I read the whole text, every question and every answer, and listened to the recording where there is one.")}
          </label>
          {reading && (
            <div className="space-y-2 rounded-[12px] border border-border/60 p-3 text-[13px]">
              <p>{t(reading === "general" ? "This is an IELTS General Training Reading test. 30 right answers of 40 are band 6.0." : "This is an IELTS Academic Reading test. 30 right answers of 40 are band 7.0.")}</p>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={kind} onChange={(e) => setKind(e.target.checked)} className="mt-0.5 accent-[#12392B]" />
                {t(reading === "general" ? "Yes, it is General Training: short everyday and work texts, then one long text." : "Yes, it is Academic: three long passages.")}
              </label>
              <p className="text-[12px] text-muted-foreground">{t("If it is not, change the kind of test under “Edit or record”.")}</p>
            </div>
          )}
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t("Note (optional)")} aria-label={t("Note (optional)")} className={inputClass} />
          <button type="button" disabled={pending || !read || (!!reading && !kind)} className={buttonPrimary} onClick={() => run(() => reviewImport(id, fingerprint, note))}><Check className="h-4 w-4" /> {t("Mark as reviewed")}</button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {status !== "published" && reviewed && (
          <button type="button" disabled={pending} className={buttonPrimary}
            onClick={() => { if (confirm(t("Publish this for every centre?"))) run(() => setImportedStatus(id, "published")); }}><Eye className="h-4 w-4" /> {t("Publish")}</button>
        )}
        {status === "published" && (
          <>
            <button type="button" disabled={pending} className={buttonSecondary} onClick={() => run(() => setImportedStatus(id, "hidden"))}><EyeOff className="h-4 w-4" /> {t("Hide")}</button>
            <button type="button" disabled={pending} className={buttonSecondary} onClick={() => run(() => setImportedStatus(id, "draft"))}><Undo2 className="h-4 w-4" /> {t("Back to draft")}</button>
          </>
        )}
        {article && status === "draft" && (
          <button type="button" disabled={pending} className={buttonSecondary}
            onClick={() => { if (confirm(t("Delete this draft?"))) run(() => deleteImportedArticle(id), "/platform/library"); }}><Trash2 className="h-4 w-4" /> {t("Delete")}</button>
        )}
      </div>
      {status === "published" && <p className="text-[12px] text-muted-foreground">{t("Hiding it takes it out of the library. Homework already set with it stays as it is.")}</p>}
      {error && <p role="alert" className="text-[13px] text-[#B4483D]">{error}</p>}
    </div>
  );
}
