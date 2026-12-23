"use client";

import { useState, useTransition } from "react";
import { GraduationCap } from "lucide-react";
import { addOwnRole } from "@/lib/auth/switch";
import { buttonSecondary } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";

/**
 * For an owner: teach or lead the academic side from a separate membership
 * (founder decision 2). Shows only the roles the owner does not hold yet.
 */
export function OwnRoles({ missing }: { missing: ("mentor" | "academic_manager")[] }) {
  const t = useT();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (missing.length === 0) return null;
  const label = { mentor: "I teach classes too", academic_manager: "I lead the academic side too" } as const;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {missing.map((r) => (
        <button key={r} type="button" disabled={pending} className={buttonSecondary}
          onClick={() => start(async () => { setError(null); const res = await addOwnRole(r); if (res?.error) setError(t(res.error)); })}>
          <GraduationCap className="h-4 w-4" strokeWidth={1.8} /> {t(label[r])}
        </button>
      ))}
      {error && <span role="alert" className="text-[12px] text-[#B4483D]">{error}</span>}
    </div>
  );
}
