"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Volume2 } from "lucide-react";
import { useOnce } from "@/components/ai/use-once";
import { useT } from "@/i18n/client";
import { recordVoice } from "./examiner-actions";

/** The examiner's voice for a speaking test: how much is recorded, and the button that records the rest. */
export function ExaminerVoice({ assignmentId, made, of, blocked }: { assignmentId: string; made: number; of: number; blocked: string | null }) {
  const t = useT();
  const router = useRouter();
  const once = useOnce();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const all = made >= of;
  return (
    <div className="mt-4 space-y-2 border-t border-border/60 pt-4 text-[13px]">
      <h3 className="font-semibold">{t("The examiner's voice")}</h3>
      <p className="text-muted-foreground">{all ? t("Every question is recorded. All students hear the same voice.")
        : t("{made} of {of} questions are recorded. For the others the student's device reads the text aloud, or shows it.", { made, of })}</p>
      {!all && (blocked ? <p className="text-[12.5px] text-muted-foreground">{t(blocked)}</p> : (
        <button type="button" disabled={pending} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border/80 bg-white/60 px-3 text-[12.5px] font-medium disabled:opacity-50"
          onClick={() => start(async () => { setError(undefined); const r = await once((id) => recordVoice(assignmentId, id)); if (r.error) setError(t(r.error)); router.refresh(); })}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Volume2 className="h-4 w-4" />} {t(pending ? "Recording…" : "Record the examiner's voice")}
        </button>
      ))}
      {error && <p role="alert" className="text-[12.5px] text-[#B4483D]">{error}</p>}
    </div>
  );
}
