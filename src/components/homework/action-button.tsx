"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { buttonSecondary } from "@/components/ui/primitives";
import type { ActionState } from "@/app/(staff)/actions";
import { useT } from "@/i18n/client";

/** Runs one server action, shows its error next to the button and reloads the page after it. With `sure`, it asks first. */
export function ActionButton({ label, sure, run }: { label: string; sure?: string; run: () => Promise<ActionState> }) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const go = () => start(async () => { const r = await run(); setAsking(false); if (r?.error) setError(t(r.error)); else router.refresh(); });
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {asking && sure && <span className="text-[12.5px] text-[#9A5B1E]">{sure}</span>}
      <button type="button" disabled={pending} className={buttonSecondary} onClick={() => { setError(undefined); if (sure && !asking) setAsking(true); else go(); }}>
        {pending && <Loader2 className="h-4 w-4 animate-spin" />} {asking ? t("Yes") : label}
      </button>
      {asking && !pending && <button type="button" className={buttonSecondary} onClick={() => setAsking(false)}>{t("Cancel")}</button>}
      {error && <span role="alert" className="text-[12.5px] text-[#B4483D]">{error}</span>}
    </span>
  );
}
