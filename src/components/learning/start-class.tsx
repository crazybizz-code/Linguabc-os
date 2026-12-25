import { Video } from "lucide-react";
import type { T } from "@/i18n";

/** Staff open the meeting directly; nothing is logged. */
export function StartClass({ url, t, label = "Start class" }: { url: string; t: T; label?: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer"
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] bg-[#12392B] px-3 text-[12px] font-medium text-[#FAF5EF] hover:bg-[#0D3024]">
      <Video className="h-3.5 w-3.5" /> {t(label)}
    </a>
  );
}
