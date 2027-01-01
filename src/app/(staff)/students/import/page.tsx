import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { allRows } from "@/lib/supabase/paging";
import { PageHeader } from "@/components/ui/primitives";
import { siteUrl } from "@/lib/supabase/config";
import { normalise, phoneKey } from "@/lib/import/student-rows";
import { ImportWizard } from "./import-wizard";

export const metadata = { title: "Import students" };

export default async function ImportStudentsPage() {
  const { supabase, workspace, t } = await requireAccess("/students/import");
  const center = workspace.centerId;

  const [groups, branches, students] = await Promise.all([
    supabase.from("group_overview").select("id, name, branch_id, capacity, student_count").eq("center_id", center).eq("status", "active").order("name"),
    supabase.from("branches").select("id, name").eq("center_id", center).eq("status", "active").order("name"),
    allRows((from, to) => supabase.from("students").select("full_name, phone").eq("center_id", center).order("id").range(from, to)),
  ]);
  if (groups.error) throw new Error(groups.error.message);

  // Only what the duplicate check needs (the same as import_students): last nine digits of each phone with the names, and names.
  const byPhone = new Map<string, string[]>();
  const names: string[] = [];
  for (const s of students.data) {
    const k = phoneKey(s.phone);
    if (k && k.length === 9) byPhone.set(k, [...(byPhone.get(k) ?? []), normalise(s.full_name)]);
    names.push(normalise(s.full_name));
  }

  return (
    <div className="space-y-6">
      <Link href="/students" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-[#17211D]">
        <ArrowLeft className="h-3.5 w-3.5" /> {t("Students")}
      </Link>
      <PageHeader
        eyebrow={t("Students")}
        title={t("Import from Excel")}
        description={t("Bring your current student list into Jamy. Nothing is saved until you check the rows and press Import.")}
      />
      <ImportWizard
        groups={(groups.data ?? []).map((g) => ({
          id: g.id!, name: g.name!, branch_id: g.branch_id, seatsLeft: g.capacity == null ? null : Math.max(0, g.capacity - (g.student_count ?? 0)),
        }))}
        branches={branches.data ?? []}
        existingPhones={[...byPhone]}
        site={siteUrl()}
        existingNames={names}
      />
    </div>
  );
}
