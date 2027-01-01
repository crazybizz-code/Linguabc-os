import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { SetView, TeacherNotes, type SetKey } from "@/components/library/set-view";
import { Badge } from "@/components/ui/primitives";
import { todayISO } from "@/lib/dates";
import { groupsToAssign } from "@/lib/homework/groups";
import { materialLabels } from "@/lib/library/labels";
import { assignLibrarySet } from "../../../../actions";
import { AssignDialog } from "../../[id]/assign";

export const metadata = { title: "Library set" };

/** A grammar, vocabulary, mixed, reading, listening, writing or speaking set (0109): read it, then set it for a group or some students. */
export default async function LibrarySetPage({ params }: PageProps<"/homework/library/sets/[id]">) {
  const { id } = await params;
  const { supabase, workspace, can, t } = await requireAccess("/homework/library/sets/[id]");
  const [{ data: set }, { data: key }, groups] = await Promise.all([
    supabase.from("library_sets").select("id, kind, title, description, topics, level, course, content").eq("id", id).eq("status", "published").maybeSingle(),
    // null when Jamy has not opened the Library for this centre (0098)
    supabase.rpc("library_set_key", { p_center: workspace.centerId, p_set: id }),
    can("author") ? groupsToAssign(supabase, workspace.centerId) : [],
  ]);
  if (!set) notFound();
  const k = key as SetKey | null;
  const due = new Date(`${todayISO()}T12:00:00Z`);
  due.setUTCDate(due.getUTCDate() + 3);
  return (
    <div className="space-y-5">
      <Link href={`/homework/library?kind=${set.kind}`} className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Library")}</Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
            <Badge tone="neutral" dot={false}>{set.level}</Badge>{materialLabels(set.kind, set.course).map((l) => t(l)).join(" · ")}
          </div>
          <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.03em]">{set.title}</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">{set.description}</p>
        </div>
        {can("author") && <AssignDialog itemId={set.id} field="set_id" action={assignLibrarySet} groups={groups} defaultDue={due.toISOString().slice(0, 10)} />}
      </div>
      <div className="max-w-4xl space-y-5">
        <SetView content={set.content} answers={k?.answers ?? {}} transcript={k?.transcript} t={t}
          hint={k ? "Correct answers are shown to staff only." : "You see the correct answers once you set this for a group. Answers are still marked automatically."} />
        <TeacherNotes notes={k?.staff_notes} content={set.content} t={t} />
      </div>
    </div>
  );
}
