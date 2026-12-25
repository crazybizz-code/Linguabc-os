import Link from "next/link";
import { Megaphone, MessageCircle, Users } from "lucide-react";
import { Badge } from "@/components/ui/primitives";
import type { T } from "@/i18n";
import { chatBase, type ChatAudience, type ChatThread } from "./types";

export function ThreadList({ threads, audience, t, locale }: { threads: ChatThread[]; audience: ChatAudience; t: T; locale: string }) {
  return (
    <ul className="divide-y divide-border/50">
      {threads.map((c) => {
        const Icon = c.kind === "group" ? Users : MessageCircle;
        // for the family it is the centre they write to; the child's name tells siblings apart
        const title = c.kind === "student" && audience === "student" ? t("Your centre") : c.kind === "student" && audience === "parent" ? t("Centre · {name}", { name: c.title }) : c.title;
        return (
          <li key={c.thread_id}>
            <Link href={`${chatBase(audience)}/${c.thread_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-white">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EBDDCB]"><Icon className="h-4 w-4 text-[#3B4A42]" strokeWidth={1.8} /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[13.5px] font-medium"><span className="truncate">{title}</span>
                  {c.announcements_only && <Megaphone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={t("Announcements only")} />}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{c.preview ?? t(c.last_message_at ? "Message deleted" : "No messages yet")}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                {c.last_message_at && <span className="text-[11px] text-muted-foreground">{new Date(c.last_message_at).toLocaleDateString(locale, { timeZone: "Asia/Tashkent", day: "numeric", month: "short" })}</span>}
                {c.unread > 0 && <Badge tone="red" dot={false}>{c.unread >= 99 ? "99+" : c.unread}</Badge>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
