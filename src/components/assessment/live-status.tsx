"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { homeworkStatus } from "@/app/(portal)/actions";

const FIRST_MS = 10_000;
const MAX_MS = 60_000;
const STOP_AFTER_MS = 30 * 60_000;

/**
 * Keeps a waiting homework result fresh without a manual reload: asks the
 * server where the work stands (10 s, then backing off to a minute, only
 * while the tab is visible, and at once when the student comes back to it)
 * and refreshes the page when the status, score or AI state changes. Stops
 * after 30 minutes; a reload starts it again.
 */
export function LiveStatus({ homeworkId, fingerprint, label }: { homeworkId: string; fingerprint: string; label: string }) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    let delay = FIRST_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let done = false;
    const schedule = () => {
      if (done || Date.now() - started > STOP_AFTER_MS) return;
      timer = setTimeout(check, delay);
      delay = Math.min(Math.round(delay * 1.5), MAX_MS);
    };
    const check = async () => {
      if (done || busy) return;
      if (document.visibilityState !== "visible") return schedule();
      busy = true;
      try {
        const now = await homeworkStatus(homeworkId);
        if (now && now !== fingerprint) { done = true; router.refresh(); return; }
      } catch { /* offline for a moment: try again later */ } finally { busy = false; }
      schedule();
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible" || done) return;
      clearTimeout(timer);
      delay = FIRST_MS;
      void check();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => { done = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [homeworkId, fingerprint, router]);
  return <p aria-live="polite" className="mt-3 text-[11.5px] text-muted-foreground">{label}</p>;
}
