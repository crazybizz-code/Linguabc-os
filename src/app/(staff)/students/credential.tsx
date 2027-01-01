"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { credentialText } from "@/lib/auth/logins";

/** One student's login and temporary password, with the button that copies both for a Telegram message. Kept only in this page. */
export function Credential({ name, group, login, password, site, onCopied }: { name: string; group?: string | null; login: string; password: string; site: string; onCopied?: () => void }) {
  const t = useT();
  const [state, setState] = useState<"" | "copied" | "blocked">("");
  const copy = async () => {
    try { await navigator.clipboard.writeText(credentialText({ login, password }, site, t)); setState("copied"); onCopied?.(); }
    catch { setState("blocked"); }
  };
  return (
    <div className="rounded-[12px] border border-border/70 bg-white/70 p-3" data-login={login}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{name}{group && <span className="font-normal text-muted-foreground"> · {group}</span>}</p>
          <p className="mt-1 text-[12px] text-muted-foreground">{t("Login")}: <span className="select-all font-mono text-[13px] text-[#17211D]">{login}</span></p>
          <p className="text-[12px] text-muted-foreground">{t("Temporary password")}: <span className="select-all font-mono text-[13px] text-[#17211D]">{password}</span></p>
        </div>
        <button type="button" onClick={copy} aria-label={t("Copy the login of {name}", { name })}
          className={cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[9px] px-3 text-[12px] font-medium max-lg:h-11", state === "copied" ? "bg-[#E7EFE4] text-[#3F6B4A]" : "bg-[#12392B] text-[#FAF5EF]")}>
          {state === "copied" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {state === "copied" ? t("Copied") : t("Copy")}
        </button>
      </div>
      {state === "blocked" && <p role="alert" className="mt-2 text-[11.5px] text-[#B4483D]">{t("The browser didn't allow copying. Select the text and copy it.")}</p>}
    </div>
  );
}
