"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { useT } from "@/i18n/client";
import { requestPrize } from "../../actions";

export function RequestPrize({ itemId, disabled, fee }: { itemId: string; disabled: boolean; fee?: boolean }) {
  const t = useT();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; ok: boolean }>();
  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" disabled={disabled || pending}
        onClick={() => start(async () => {
          const r = await requestPrize(itemId);
          setMsg(r.ok ? { text: t(fee ? "Requested. Once staff approve it, the discount appears on your invoice." : "Requested. Collect it at the front desk."), ok: true } : { text: t(r.error ?? "", r.vars), ok: false });
        })}
        className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[#12392B] px-3 text-[12px] font-medium text-[#FAF5EF] disabled:opacity-40">
        {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{t("Get it")}
      </button>
      {msg && <span className={msg.ok ? "text-[11px] text-[#3F6B4A]" : "text-[11px] text-[#B4483D]"}>{msg.text}</span>}
    </span>
  );
}
