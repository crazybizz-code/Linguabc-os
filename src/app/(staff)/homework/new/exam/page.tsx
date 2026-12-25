import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { cn } from "@/components/ui/primitives";
import { examOf } from "@/lib/exams";
import { aiBlocked } from "../ai-blocked";
import { ExamForm } from "./exam-form";

export const metadata = { title: "Speaking or writing test" };
// AI drafting can take a minute.
export const maxDuration = 120;

export default async function Page({ searchParams }: PageProps<"/homework/new/exam">) {
  const { t, supabase, workspace } = await requireAccess("/homework/new/exam");
  const exam = examOf((await searchParams).kind) ?? "speaking";
  const blocked = await aiBlocked(supabase, workspace.centerId);
  return (
    <div className="space-y-5">
      <Link href="/homework/new" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Create assignment")}</Link>
      <div>
        <h1 className="text-[26px] font-semibold tracking-[-0.03em]">{t("Speaking or writing test")}</h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">{t(exam === "speaking"
          ? "Parts 1, 2 and 3 in the shape of the IELTS interview. The student hears each question and is recorded; every answer is final."
          : "Task 1 and Task 2 together in 60 minutes. The clock is kept by the server and the test is handed in when it ends.")}</p>
      </div>
      <nav className="flex gap-2">
        {([["speaking", "Speaking test"], ["writing", "Writing test"]] as const).map(([k, label]) => (
          <Link key={k} href={`/homework/new/exam?kind=${k}`} aria-current={k === exam ? "page" : undefined}
            className={cn("rounded-[10px] border px-3.5 py-2 text-[13px] font-medium", k === exam ? "border-[#12392B] bg-[#12392B] text-white" : "border-border/80 bg-[#FCF8F4] hover:bg-white")}>{t(label)}</Link>
        ))}
      </nav>
      <ExamForm key={exam} exam={exam} blocked={blocked.generate} />
    </div>
  );
}
