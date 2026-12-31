import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { TestPreview, testSections } from "@/components/library/test-preview";
import { Badge } from "@/components/ui/primitives";
import { COURSE_LABEL, type Course } from "@/lib/ai/draft";
import { todayISO } from "@/lib/dates";
import { testMinutes } from "@/lib/exams";
import { groupsToAssign } from "@/lib/homework/groups";
import { assignLibraryTest } from "../../../../actions";
import { AssignDialog } from "../../[id]/assign";

export const metadata = { title: "Library test" };

/** A whole Reading or Listening test: set all of it as a timed test, or one part as ordinary homework (0101). */
export default async function LibraryTestPage({ params }: PageProps<"/homework/library/tests/[id]">) {
  const { id } = await params;
  const { supabase, workspace, can, t } = await requireAccess("/homework/library/tests/[id]");
  const [{ data: test }, groups] = await Promise.all([
    supabase.from("library_tests").select("id, title, skill, level, course, sections").eq("id", id).eq("status", "published").maybeSingle(),
    can("author") ? groupsToAssign(supabase, workspace.centerId) : [],
  ]);
  if (!test) notFound();
  const listening = test.skill === "listening";
  const due = new Date(`${todayISO()}T12:00:00Z`);
  due.setUTCDate(due.getUTCDate() + 3);
  const set = (section: string, trigger: string) => can("author") && (
    <AssignDialog itemId={`${test.id}|${section}`} field="test_part" action={assignLibraryTest} groups={groups} defaultDue={due.toISOString().slice(0, 10)} trigger={trigger}
      about={section ? undefined : listening ? "The students take it in the test screen, {n} minutes on the clock. Each part is played once." : "The students take it in the test screen, {n} minutes on the clock."}
      aboutVars={{ n: testMinutes(listening ? "listening" : "reading", null) }} />
  );
  return (
    <div className="space-y-5">
      <Link href="/homework/library?kind=test" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Library")}</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
            {test.level && <Badge tone="neutral" dot={false}>{test.level}</Badge>}
            {t(listening ? "Listening test" : "Reading test")}{!listening && ` · ${t(COURSE_LABEL[test.course as Course])}`}
          </div>
          <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.03em]">{test.title}</h1>
          <p className="mt-2 text-[13px] text-muted-foreground">{t("Set the whole test, or one part for practice. Students see the correct answers after they hand it in, so keep tests for your mocks out of homework.")}</p>
        </div>
        {set("", "Set the whole test")}
      </div>
      <TestPreview supabase={supabase} sections={testSections(test.sections)} t={t} action={(s) => set(s.id, "Set this part")} />
    </div>
  );
}
