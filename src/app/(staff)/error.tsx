"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { Card, buttonPrimary } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";

/**
 * Shown when a staff page fails to load, for example a database query error.
 * Pages throw instead of rendering empty lists, so a failure never looks like
 * "no debtors" or "no students".
 */
export default function StaffError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  useEffect(() => { console.error(error); }, [error]);
  return (
    <Card className="mx-auto mt-10 max-w-[480px] p-6 text-center">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#FBEEDC]">
        <AlertTriangle className="h-5 w-5 text-[#9A5B1E]" strokeWidth={2} />
      </div>
      <h2 className="mt-4 text-[16px] font-semibold">{t("This page could not be loaded")}</h2>
      <p className="mt-1.5 text-[13px] text-muted-foreground">{t("Nothing was changed. Try again in a moment; if it keeps happening, tell the LinguABC team.")}</p>
      <button type="button" onClick={() => retry()} className={`${buttonPrimary} mt-5`}>
        <RotateCw className="h-4 w-4" /> {t("Try again")}
      </button>
    </Card>
  );
}
