import { notFound, redirect } from "next/navigation";
import { I18nProvider } from "@/i18n/client";
import { getPortalContext } from "@/lib/portal/context";
import { isObjective, testMinutes, testOf } from "@/lib/exams";
import { ObjectiveTest } from "./objective-test";
import { SpeakingTest } from "./speaking-test";
import { WritingTest } from "./writing-test";

export const metadata = { title: "Test" };

/** The test screen: outside the portal's navigation. The questions come from start_exam, not from this page. */
export default async function TestPage({ params }: PageProps<"/exam/homework/[id]">) {
  const { id } = await params;
  const ctx = await getPortalContext("student");
  const me = ctx.children[0];
  const { data: h } = await ctx.supabase.from("homework").select("id, center_id, exam, exam_title, exam_parts").eq("id", id).maybeSingle();
  const exam = testOf(h?.exam);
  if (!h || !exam || !me) notFound();
  const { data: sub } = await ctx.supabase.from("submissions").select("status").eq("homework_id", id).eq("student_id", me.id).maybeSingle();
  if (sub?.status === "submitted" || sub?.status === "reviewed") redirect(`/student/homework/${id}`);
  const props = { homeworkId: h.id, title: h.exam_title ?? "", started: sub?.status === "in_progress" };
  return (
    <I18nProvider locale={ctx.locale}>
      {isObjective(exam) ? <ObjectiveTest {...props} exam={exam} minutes={testMinutes(exam, null)} /> : exam === "speaking" ? <SpeakingTest {...props} folder={`${h.center_id}/${h.id}/${me.id}`} parts={h.exam_parts} /> : <WritingTest {...props} parts={h.exam_parts} />}
    </I18nProvider>
  );
}
