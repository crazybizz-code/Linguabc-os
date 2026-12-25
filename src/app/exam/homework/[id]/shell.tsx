"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Clock } from "lucide-react";
import { buttonPrimary, cn } from "@/components/ui/primitives";
import { useT } from "@/i18n/client";
import { clock } from "@/lib/recorder";

/** Seconds until `until` (this device's clock), ticking. */
export function useCountdown(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until == null) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [until]);
  return until == null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
}

/** Asks before the page is closed or reloaded in the middle of a test. */
export function useLeaveWarning(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [on]);
}

export function Shell({ title, deadline, status, wide, children }: { title: string; deadline?: number | null; status?: string; wide?: boolean; children: ReactNode }) {
  const t = useT();
  const left = useCountdown(deadline ?? null);
  return (
    <div className="min-h-screen bg-[#F7F1EC] text-[#17211D]">
      <header className="sticky top-0 z-10 border-b border-border/70 bg-[#FCF8F4]/95 backdrop-blur">
        <div className={cn("mx-auto flex h-14 items-center justify-between gap-3 px-4", wide ? "max-w-6xl" : "max-w-2xl")}>
          <p className="min-w-0 truncate text-[14px] font-semibold">{title}</p>
          <span className="flex shrink-0 items-center gap-3 text-[12px] text-muted-foreground">
            {status}
            {deadline != null && (
              <span role="timer" aria-label={t("Time left")} className={cn("flex items-center gap-1.5 text-[15px] font-semibold tabular-nums", left <= 300 ? "text-[#B4483D]" : "text-[#17211D]")}>
                <Clock className="h-4 w-4" aria-hidden /> {clock(left)}
              </span>
            )}
          </span>
        </div>
      </header>
      <main className={cn("mx-auto px-4 py-6", wide ? "max-w-6xl" : "max-w-2xl")}>{children}</main>
    </div>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return <section className="space-y-4 rounded-[18px] border border-border/70 bg-[#FCF8F4] p-5">{children}</section>;
}

export function Finished({ homeworkId, title, late }: { homeworkId: string; title: string; late?: boolean }) {
  const t = useT();
  return (
    <Shell title={title}>
      <Panel>
        <h1 className="text-[20px] font-semibold">{t("Your test is handed in")}</h1>
        <p className="text-[13.5px] text-muted-foreground">
          {late && <>{t("The time ended, so the answers saved by then were handed in.")} </>}
          {t("Your teacher releases the result. You will see it on the homework page.")}
        </p>
        <a href={`/student/homework/${homeworkId}`} className={buttonPrimary}>{t("Back to homework")}</a>
      </Panel>
    </Shell>
  );
}

/** The deadline by this device's clock, whatever the clock says. */
export const localDeadline = (deadlineAt: string, serverNow: string) => Date.now() + (Date.parse(deadlineAt) - Date.parse(serverNow));
