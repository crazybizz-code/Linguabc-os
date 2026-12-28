import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/auth/current";
import { TestPreview, testSections } from "@/components/library/test-preview";
import { COURSE_LABEL, type Course } from "@/lib/ai/draft";

export const metadata = { title: "Test preview" };

/** A published Jamy test as staff choose it for a mock: content only, never the key. */
export default async function TestPreviewPage({ params }: PageProps<"/mocks/tests/[id]">) {
  const { id } = await params;
  const { supabase, t } = await requireAccess("/mocks/tests/[id]");
  const { data: test } = await supabase.from("library_tests").select("title, skill, level, course, sections").eq("id", id).maybeSingle();
  if (!test) notFound();
  return (
    <div className="space-y-5">
      <div>
        <p className="text-[12px] text-muted-foreground">{t(test.skill === "listening" ? "Listening" : "Reading")}{test.skill === "reading" ? ` · ${t(COURSE_LABEL[test.course as Course])}` : ""}{test.level ? ` · ${test.level}` : ""} · {t("Answers are hidden: marking happens on the server.")}</p>
        <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.03em]">{test.title}</h1>
      </div>
      <TestPreview supabase={supabase} sections={testSections(test.sections)} t={t} />
    </div>
  );
}
