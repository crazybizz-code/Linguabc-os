"use client";

import { useTransition } from "react";
import { Repeat } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";

export type SwitchOption = { membershipId: string; label: string; centre: string };

/**
 * Shown only to people with more than one membership (an owner who also
 * teaches, a mentor in two centres). Picking one asks the server to switch;
 * the server accepts only the person's own active memberships.
 */
export function RoleSwitcher({ current, options, onSwitch }: {
  current: string; options: SwitchOption[]; onSwitch: (membershipId: string) => Promise<void>;
}) {
  const t = useT();
  const [pending, start] = useTransition();
  if (options.length < 2) return null;
  const centres = new Set(options.map((o) => o.centre)).size;
  return (
    <label className={cn("flex h-9 items-center gap-1.5 rounded-[10px] border border-border/80 bg-[#FCF8F4] pl-2.5 pr-1 text-[12px]", pending && "opacity-60")}>
      <Repeat className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.9} aria-hidden />
      <span className="sr-only">{t("Switch role")}</span>
      <select
        value={current}
        disabled={pending}
        aria-label={t("Switch role")}
        onChange={(e) => { const id = e.target.value; start(() => onSwitch(id)); }}
        className="h-7 max-w-[220px] cursor-pointer truncate rounded-[8px] bg-transparent pr-1 font-medium text-[#17211D] outline-none"
      >
        {options.map((o) => (
          <option key={o.membershipId} value={o.membershipId}>
            {centres > 1 ? `${o.label} · ${o.centre}` : o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
