import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { voiceOptions } from "@/lib/ai/voice";
import { openInEditor, type Opened } from "@/lib/homework/open";
import type { Draft } from "@/lib/ai/draft";
import { studioOf } from "../ai-blocked";
import { WriteFlow } from "../drafting";

export const metadata = { title: "Write it yourself" };
// Audio generation can take a minute or two.
export const maxDuration = 300;

export default async function Page({ searchParams }: PageProps<"/homework/new/write">) {
  const { t, supabase, workspace } = await requireAccess("/homework/new/write");
  const opened = await openInEditor(supabase, workspace.centerId, await searchParams);
  if (opened === null || (opened && "exam" in opened.draft)) notFound();
  if (opened && (await searchParams).copy) opened.draft.title = `${opened.draft.title.slice(0, 180)} (${t("copy")})`;
  return (
    <div className="space-y-5">
      <Link href="/homework/new" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Create assignment")}</Link>
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.03em]">{t(opened?.edit ? "Edit assignment" : "Write it yourself")}</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{t("Type or paste your own text and questions. No AI is used.")}</p>
      </div>
      <WriteFlow studio={await studioOf(supabase, workspace.centerId)} voices={await voiceOptions("centre")} opened={opened as Opened<Draft> | undefined} />
    </div>
  );
}
