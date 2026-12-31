"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { buttonPrimary, buttonSecondary } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import type { Draft } from "@/lib/ai/draft";
import type { ExamDraft } from "@/lib/exams";
import type { Opened } from "@/lib/homework/open";
import { keepDraft, type Saving } from "./actions";

/** Save, save as a copy (when changing an assignment) and keep as a draft, for both editors. */
export function SaveBar<D extends Draft | ExamDraft>({ draft, source, opened, problem, ready, busy, label, save }: {
  draft: D; source: "upload" | "ai"; opened?: Opened<D>; problem: string | null; ready: boolean; busy?: boolean; label: string;
  save: (to: Saving) => Promise<{ id?: string; error?: string }>;
}) {
  const t = useT();
  const router = useRouter();
  const [draftId, setDraftId] = useState(opened?.draftId);
  const [error, setError] = useState<string>();
  const [kept, setKept] = useState<D>();
  const [pending, start] = useTransition();
  const store = (edit: Saving["edit"]) => start(async () => {
    setError(undefined);
    const r = await save({ edit, draftId });
    if (r.error) setError(t(r.error)); else router.push(`/homework/assignments/${r.id}`);
  });
  const keep = () => start(async () => {
    setError(undefined);
    const r = await keepDraft(draft, source, draftId);
    if (r.error) setError(t(r.error)); else { setDraftId(r.id); setKept(draft); }
  });
  const off = pending || busy || !ready;
  return (
    <div className="sticky bottom-[calc(var(--tabbar)+0.75rem)] z-[5] flex flex-wrap items-center justify-end gap-3 rounded-[16px] border border-border/70 bg-[#FCF8F4]/95 p-3 backdrop-blur">
      {error ? <span role="alert" className="mr-auto text-[12.5px] text-[#B4483D]">{error}</span>
        : kept === draft ? <span role="status" className="mr-auto flex items-center gap-1 text-[12.5px] text-[#3F6B4A]"><Check className="h-3.5 w-3.5" /> {t("Draft saved. Only you see it, under Homework → Assignments.")}</span>
        : problem && <span className="mr-auto text-[12.5px] text-[#9A5B1E]">{problem}</span>}
      {!opened?.edit && <button type="button" disabled={pending || busy} className={buttonSecondary} onClick={keep}>{t("Save draft")}</button>}
      {opened?.edit && <button type="button" disabled={off} className={buttonSecondary} onClick={() => store(undefined)}>{t("Save as a copy")}</button>}
      <button type="button" disabled={off} className={buttonPrimary} onClick={() => store(opened?.edit)}>
        {pending && <Loader2 className="h-4 w-4 animate-spin" />} {opened?.edit ? t("Save changes") : label}
      </button>
    </div>
  );
}
