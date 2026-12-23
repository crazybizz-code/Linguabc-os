"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { homeworkStatus } from "@/app/(portal)/actions";
import { assessmentStates } from "@/app/(staff)/homework/[id]/assessment-actions";

const FIRST_MS = 10_000;
const MAX_MS = 60_000;
const STOP_AFTER_MS = 30 * 60_000;

/**
 * Keeps a waiting homework result fresh without a manual reload: asks the
 * server where the work stands (10 s, then backing off to a minute, only
 * while the tab is visible, and at once when the student comes back to it)
 * and refreshes the page when the status, score or AI state changes. It
 * keeps watching after a refresh: if that render was already out of date
 * (the work changed again a moment later), the next check refreshes again.
 * Once the page shows a new state it mounts this afresh, or not at all once
 * the result is out. Stops after 30 minutes; a reload starts it again.
 */
function useLiveRefresh(ask: (homeworkId: string) => Promise<string | null>, homeworkId: string, fingerprint: string) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    let delay = FIRST_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let done = false;
    let refreshedFor = "";   // the state a refresh was last asked for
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
        const now = await ask(homeworkId);
        if (now && now !== fingerprint) {
          // ask once per new state; the same state seen again means the
          // refreshed page did not catch up, so ask again
          if (now === refreshedFor) delay = FIRST_MS;
          refreshedFor = now;
          router.refresh();
        }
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
  }, [ask, homeworkId, fingerprint, router]);
}

/** The student's waiting result. */
export function LiveStatus({ homeworkId, fingerprint, label }: { homeworkId: string; fingerprint: string; label: string }) {
  useLiveRefresh(homeworkStatus, homeworkId, fingerprint);
  return <p aria-live="polite" className="mt-3 text-[11.5px] text-muted-foreground">{label}</p>;
}

/** The staff homework page, while an AI check of any submission waits or runs. */
export function LiveAssessments({ homeworkId, fingerprint }: { homeworkId: string; fingerprint: string }) {
  useLiveRefresh(assessmentStates, homeworkId, fingerprint);
  return null;
}
