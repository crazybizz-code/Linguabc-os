"use client";

import { useEffect, useState } from "react";
import { Video } from "lucide-react";
import { buttonPrimary } from "@/components/ui/primitives";
import { joinState } from "@/lib/learning";
import { useT } from "@/i18n/client";

/**
 * Join an online lesson: from 15 minutes before the start until the end. The
 * page does not hold the link; the form asks the server, and join_lesson
 * decides. `now` is the server's time, so a page left open turns by itself
 * even when the phone's clock is wrong.
 */
export function JoinButton({ lessonId, opensAt, endsAt, now }: { lessonId: string; opensAt: string; endsAt: string; now: number }) {
  const t = useT();
  const [at, setAt] = useState(now);
  useEffect(() => {
    const started = performance.now();
    const id = setInterval(() => setAt(now + performance.now() - started), 15_000);
    return () => clearInterval(id);
  }, [now]);
  const state = joinState(at, opensAt, endsAt);
  if (state === "over") return null;
  if (state === "early") {
    const time = new Date(opensAt).toLocaleTimeString("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit" });
    return <span className="inline-flex items-center gap-1.5 text-[12px] text-[#5F6B66]"><Video className="h-3.5 w-3.5" /> {t("Online · opens at {time}", { time })}</span>;
  }
  return (
    <form method="post" action={`/student/schedule/join/${lessonId}`} target="_blank" rel="noopener noreferrer">
      <button className={buttonPrimary}><Video className="h-4 w-4" /> {t("Join")}</button>
    </form>
  );
}
