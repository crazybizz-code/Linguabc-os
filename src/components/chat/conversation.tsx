"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Loader2, Megaphone, Send, Trash2 } from "lucide-react";
import { cn } from "@/components/ui/primitives";
import { useLocale, useT } from "@/i18n/client";
import { intlLocale } from "@/i18n";
import { createClient } from "@/lib/supabase/client";
import { chatPage, deleteChat, readChat, sendChat, setAnnouncementsOnly } from "./actions";
import { CHAT_READ } from "./unread";
import { mergeMessages, type ChatAudience, type ChatMessage, type ChatPage } from "./types";
import { localDate } from "@/i18n/dates";

const ROLE: Record<string, string> = { admin: "Administrator", academic_manager: "Academic manager", mentor: "Mentor", student: "Student", parent: "Parent", owner: "Owner" };
const MAX = 2000;

/** One conversation: live messages, older pages, writing and deleting. The database decides every one of them (0086). */
export function Conversation({ initial, audience }: { initial: ChatPage; audience: ChatAudience }) {
  const t = useT();
  const locale = intlLocale(useLocale());
  const thread = initial.thread_id;
  const [info, setInfo] = useState(initial);
  const [messages, setMessages] = useState(initial.messages);
  const [more, setMore] = useState(initial.more);
  const [gone, setGone] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const read = useRef(0);
  const last = messages.at(-1)?.seq ?? 0;

  const refresh = useCallback(async () => {
    // asked in the background: no answer (signed out in another tab, offline) is not "no longer in the group"
    const p = await chatPage(audience, thread).catch(() => undefined);
    if (p === undefined) return;
    // no longer in the group: nothing of it stays on the screen
    if (!p) { setGone(true); setMessages([]); return; }
    setInfo(p);
    setMessages((m) => mergeMessages(m, p.messages));
  }, [audience, thread]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase.channel(`chat-${thread}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter: `thread_id=eq.${thread}` }, (e) => {
        const row = e.new as { id?: string; deleted_at?: string | null };
        // a message of an older page: refresh only reads the newest one
        if (e.eventType === "UPDATE" && row.deleted_at) {
          setMessages((m) => m.map((x) => (x.id === row.id ? { ...x, body: null, deleted: true, can_delete: false } : x)));
        }
        void refresh();
      })
      .subscribe();
    const id = setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    const onBack = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", onBack);
    return () => { void supabase.removeChannel(channel); clearInterval(id); document.removeEventListener("visibilitychange", onBack); };
  }, [refresh, thread]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
    if (last <= read.current || document.hidden) return;
    read.current = last;
    void readChat(audience, thread, last).then(() => window.dispatchEvent(new Event(CHAT_READ)), () => { /* said again with the next message */ });
  }, [last, audience, thread]);

  const older = () => start(async () => {
    const p = await chatPage(audience, thread, messages[0]?.seq);
    if (!p) return setGone(true);
    setMessages((m) => mergeMessages(p.messages, m));
    setMore(p.more);
  });
  const send = () => {
    const body = text.trim();
    if (!body || pending) return;
    start(async () => {
      const r = await sendChat(audience, thread, body);
      setError(r.error);
      if (!r.error) setText("");
      await refresh();
    });
  };
  const remove = (m: ChatMessage) => {
    if (!window.confirm(t("Delete this message for everyone?"))) return;
    start(async () => {
      const r = await deleteChat(audience, m.id);
      setError(r.error);
      if (!r.error) setMessages((all) => all.map((x) => (x.id === m.id ? { ...x, body: null, deleted: true, can_delete: false } : x)));
    });
  };
  const toggle = () => start(async () => { setError((await setAnnouncementsOnly(thread, !info.announcements_only)).error); await refresh(); });

  if (gone) return <p className="p-5 text-[13px] text-muted-foreground">{t("You can no longer open this conversation.")}</p>;
  const when = (iso: string) => localDate(iso, locale, { day: true, month: "short", time: true });

  return (
    <div className="flex h-[calc(100dvh-260px)] min-h-[360px] flex-col max-lg:h-[calc(100dvh-var(--tabbar)-215px)] max-lg:min-h-[260px]">
      {(info.can_close || info.announcements_only) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5 text-[12px]">
          <span className="flex items-center gap-1.5 text-muted-foreground"><Megaphone className="h-3.5 w-3.5" />
            {info.announcements_only ? t("Announcements only: students read, staff write.") : t("Everyone in the group can write.")}</span>
          {info.can_close && <button type="button" onClick={toggle} disabled={pending} className="font-medium text-[#12392B] underline underline-offset-2 disabled:opacity-50 max-lg:min-h-9">
            {info.announcements_only ? t("Let students write") : t("Announcements only")}</button>}
        </div>
      )}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-4" role="log" aria-live="polite">
        {more && <div className="text-center"><button type="button" onClick={older} disabled={pending} className="text-[12px] font-medium underline underline-offset-2 disabled:opacity-50 max-lg:min-h-9">{t("Show older messages")}</button></div>}
        {messages.length === 0 && <p className="py-10 text-center text-[13px] text-muted-foreground">{t("No messages yet")}</p>}
        {messages.map((m) => (
          <div key={m.id} className={cn("group flex", m.mine && "justify-end")}>
            <div className={cn("max-w-[82%] rounded-[14px] px-3.5 py-2.5", m.mine ? "bg-[#12392B] text-[#FAF5EF]" : "border border-border/60 bg-white")}>
              {!m.mine && <p className="text-[11.5px] font-semibold text-[#3F6B4A]">{m.name} <span className="font-normal text-muted-foreground">· {t(ROLE[m.role] ?? m.role)}</span></p>}
              {m.deleted ? <p className="text-[12.5px] italic opacity-70">{t("Message deleted")}</p>
                : <p className="whitespace-pre-wrap break-words text-[13.5px] leading-snug">{m.body}</p>}
              <p className={cn("mt-1 flex items-center gap-2 text-[10.5px]", m.mine ? "text-[#C9DACF]" : "text-muted-foreground")}>
                {when(m.at)}
                {m.can_delete && <button type="button" onClick={() => remove(m)} disabled={pending} aria-label={t("Delete message")} className="opacity-60 hover:opacity-100 max-lg:-my-2.5 max-lg:p-2.5"><Trash2 className="h-3 w-3 max-lg:h-4 max-lg:w-4" /></button>}
              </p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {error && <p role="alert" className="mx-4 mb-2 rounded-[10px] bg-[#F8E1DE] px-3 py-2 text-[12.5px] text-[#B4483D]">{t(error)}</p>}
      {info.can_post ? (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-end gap-2 border-t border-border/60 p-3">
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX} rows={2} aria-label={t("Message")} placeholder={t("Write a message…")}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            className="min-h-[44px] flex-1 resize-none rounded-[10px] border border-border/80 bg-white px-3 py-2 text-[13.5px] focus:border-[#12392B]/35 focus:outline-none focus:ring-2 focus:ring-[#12392B]/10" />
          <button type="submit" disabled={pending || !text.trim()} aria-label={t("Send")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[11px] bg-[#12392B] text-[#FAF5EF] disabled:opacity-50">
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      ) : <p className="border-t border-border/60 px-4 py-3 text-center text-[12.5px] text-muted-foreground">{info.announcements_only ? t("Only staff can write in this conversation.") : t("This conversation is closed.")}</p>}
    </div>
  );
}
