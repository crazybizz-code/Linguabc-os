import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/auth/current";
import { loadPage } from "@/lib/chat";
import { Conversation } from "@/components/chat/conversation";
import { Card, PageHeader, buttonSecondary } from "@/components/ui/primitives";

export const metadata = { title: "Chat" };

export default async function ChatThreadPage({ params }: PageProps<"/chat/[thread]">) {
  const { supabase, t } = await requireAccess("/chat/[thread]");
  const page = await loadPage(supabase, (await params).thread);
  if (!page) notFound();
  return (
    <div className="space-y-5">
      <PageHeader eyebrow={page.kind === "group" ? t("Group conversation") : t("Student and parents")} title={page.title}
        actions={<>
          <Link href={page.kind === "group" ? `/groups/${page.group_id}` : `/students/${page.student_id}`} className={buttonSecondary}>{page.kind === "group" ? t("Group") : t("Student profile")}</Link>
          <Link href="/chat" className={buttonSecondary}>{t("All conversations")}</Link>
        </>} />
      <Card className="max-w-[760px] overflow-hidden"><Conversation key={page.thread_id} initial={page} audience="staff" /></Card>
    </div>
  );
}
