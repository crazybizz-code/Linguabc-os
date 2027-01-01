"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/i18n/client";
import { chatUnread } from "./actions";
import type { ChatAudience } from "./types";

const Unread = createContext(0);
export const CHAT_READ = "jamy:chat-read";

/**
 * How many chat messages wait, for the badge in the menu. New ones arrive
 * through Supabase Realtime (the policy of chat_messages decides who hears
 * them), with a slow poll for a dropped connection, like the bell.
 */
export function ChatUnreadProvider({ initial, audience, children }: { initial: number; audience: ChatAudience; children: ReactNode }) {
  const [n, setN] = useState(initial);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // a burst of messages asks once
    const soon = () => { clearTimeout(timer); timer = setTimeout(async () => { const now = await chatUnread(audience).catch(() => null); if (now !== null) setN(now); }, 800); };
    const supabase = createClient();
    const channel = supabase.channel(`chat-unread-${audience}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, soon)
      .subscribe();
    const id = setInterval(() => { if (!document.hidden) soon(); }, 60_000);
    window.addEventListener("focus", soon);
    window.addEventListener(CHAT_READ, soon);
    return () => {
      clearTimeout(timer);
      clearInterval(id);
      void supabase.removeChannel(channel);
      window.removeEventListener("focus", soon);
      window.removeEventListener(CHAT_READ, soon);
    };
  }, [audience]);
  return <Unread.Provider value={n}>{children}</Unread.Provider>;
}

export function ChatBadge({ className = "" }: { className?: string }) {
  const n = useContext(Unread);
  const t = useT();
  if (n < 1) return null;
  return (
    <span aria-label={t("{n} unread messages", { n })}
      className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#B4483D] px-1 text-[10.5px] font-semibold text-white ${className}`}>
      {n >= 99 ? "99+" : n}
    </span>
  );
}
