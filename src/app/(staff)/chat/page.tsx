import { MessageCircle } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { loadThreads } from "@/lib/chat";
import { ThreadList } from "@/components/chat/thread-list";
import { Card, EmptyState, PageHeader, buttonSecondary, inputClass } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";

export const metadata = { title: "Chat" };

/**
 * Conversations of the active role (chat_list, 0086): a mentor's groups and
 * students, every group and student for the academic manager, students'
 * conversations for the admin. Search starts one with any student.
 */
export default async function ChatPage({ searchParams }: PageProps<"/chat">) {
  const { supabase, t, locale } = await requireAccess("/chat");
  const q = (await searchParams).q;
  const search = typeof q === "string" ? q.trim() : "";
  const threads = await loadThreads(supabase, search);
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Messages")} title={t("Chat")} description={t("Group conversations, and one conversation with each student and their parents. Search by name to write to a student.")} />
      <Card className="max-w-[760px] overflow-hidden">
        <form className="flex gap-2 border-b border-border/60 p-3">
          <input name="q" defaultValue={search} placeholder={t("Student or group name")} aria-label={t("Student or group name")} className={inputClass} />
          <button className={buttonSecondary}>{t("Search")}</button>
        </form>
        {threads.length === 0
          ? <EmptyState icon={MessageCircle} title={search ? t("Nothing found") : t("No messages yet")} description={search ? t("Check the spelling of the name.") : t("Search for a student to write the first message.")} />
          : <ThreadList threads={threads} audience="staff" t={t} locale={intlLocale(locale)} />}
      </Card>
    </div>
  );
}
