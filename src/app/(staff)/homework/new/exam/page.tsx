import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { cn } from "@/components/ui/primitives";
import { examOf, type ExamDraft } from "@/lib/exams";
import { openInEditor, type Opened } from "@/lib/homework/open";
import { aiBlocked, studioOf } from "../ai-blocked";
import { ExamForm } from "./exam-form";

export const metadata = { title: "Speaking or writing test" };
// AI drafting can take a minute.
export const maxDuration = 120;

export default async function Page({ searchParams }: PageProps<"/homework/new/exam">) {
  const { t, supabase, workspace } = await requireAccess("/homework/new/exam");
  const params = await searchParams;
  const opened = await openInEditor(supabase, workspace.centerId, params);
  if (opened === null || (opened && !("exam" in opened.draft))) notFound();
  if (opened && params.copy) opened.draft.title = `${opened.draft.title.slice(0, 180)} (${t("copy")})`;
  const exam = opened ? (opened.draft as ExamDraft).exam : examOf(params.kind) ?? "speaking";
  const blocked = await aiBlocked(supabase, workspace.centerId);
  return (
    <div className="space-y-5">
      <Link href="/homework/new" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Create assignment")}</Link>
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.03em]">{t(opened?.edit ? "Edit assignment" : "Speaking or writing test")}</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{t(exam === "speaking"
          ? "Parts 1, 2 and 3 in the shape of the IELTS interview, or some of them. The student hears each question and is recorded; every answer is final."
          : "Task 1 and Task 2 together in 60 minutes, or one of them. The clock is kept by the server and the test is handed in when it ends.")}</p>
      </div>
      {!opened && <nav className="flex gap-2">
        {([["speaking", "Speaking test"], ["writing", "Writing test"]] as const).map(([k, label]) => (
          <Link key={k} href={`/homework/new/exam?kind=${k}`} aria-current={k === exam ? "page" : undefined}
            className={cn("rounded-[10px] border px-3.5 py-2 text-[13px] font-medium", k === exam ? "border-[#12392B] bg-[#12392B] text-white" : "border-border/80 bg-[#FCF8F4] hover:bg-white")}>{t(label)}</Link>
        ))}
      </nav>}
      <ExamForm studio={await studioOf(supabase, workspace.centerId, blocked)} key={exam} exam={exam} opened={opened as Opened<ExamDraft> | undefined} blocked={blocked.generate} />
    </div>
  );
}
