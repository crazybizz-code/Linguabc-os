"use client";

import { useState, useTransition } from "react";
import { Check, Loader2 } from "lucide-react";
import { buttonPrimary, buttonSecondary } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { setDone } from "./actions";

export function DoneButton({ id, done }: { id: string; done: boolean }) {
  const t = useT();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div>
      <button type="button" disabled={pending} className={`${done ? buttonSecondary : buttonPrimary} w-full`}
        onClick={() => start(async () => { setError((await setDone(id, !done)).error); })}>
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {t(done ? "Done. Tap to undo" : "Mark as done")}
      </button>
      {error && <p role="alert" className="mt-2 text-[12.5px] text-[#B4483D]">{t(error)}</p>}
    </div>
  );
}
