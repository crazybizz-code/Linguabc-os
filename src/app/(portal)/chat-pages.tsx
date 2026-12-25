import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { getPortalContext, type PortalKind } from "@/lib/portal/context";
import { loadPage, loadThreads } from "@/lib/chat";
import { ThreadList } from "@/components/chat/thread-list";
import { Conversation } from "@/components/chat/conversation";
import { PortalCard } from "@/components/portal/cards";
import { intlLocale } from "@/i18n";

/** The family's conversations: with the centre, and (students) their groups. */
export async function PortalChat({ kind }: { kind: PortalKind }) {
  const ctx = await getPortalContext(kind);
  const threads = await loadThreads(ctx.supabase);
  return (
    <PortalCard icon={MessageCircle} title={ctx.t("Chat")}>
      {threads.length === 0 ? <p className="text-[13px] text-muted-foreground">{ctx.t("No conversations yet.")}</p>
        : <div className="-mx-4 -mb-4"><ThreadList threads={threads} audience={kind} t={ctx.t} locale={intlLocale(ctx.locale)} /></div>}
    </PortalCard>
  );
}

export async function PortalChatThread({ kind, thread }: { kind: PortalKind; thread: string }) {
  const ctx = await getPortalContext(kind);
  const page = await loadPage(ctx.supabase, thread);
  if (!page) notFound();
  const { t } = ctx;
  return (
    <PortalCard title={page.kind === "group" ? page.title : kind === "student" ? t("Your centre") : t("Centre · {name}", { name: page.title })}
      action={<Link href={`/${kind}/chat`} className="text-[12px] font-medium underline underline-offset-2">{t("All conversations")}</Link>}>
      {page.kind === "student" && <p className="mb-2 text-[12px] text-muted-foreground">{t("The student, their parents, the mentor, the administrator and the academic manager read this conversation.")}</p>}
      <div className="-mx-4 -mb-4"><Conversation key={page.thread_id} initial={page} audience={kind} /></div>
    </PortalCard>
  );
}
