import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getStaffContext } from "@/lib/auth/current";
import { PageHeader } from "@/components/ui/primitives";
import { GroupImport } from "./group-import";

export const metadata = { title: "Import groups" };

export default async function ImportGroupsPage() {
  const { supabase, workspace, isAdmin, t } = await getStaffContext();
  if (!isAdmin) redirect("/groups");
  const center = workspace.centerId;
  const [groups, branches, mentors] = await Promise.all([
    supabase.from("groups").select("name").eq("center_id", center),
    supabase.from("branches").select("name").eq("center_id", center).eq("status", "active"),
    supabase.from("memberships").select("full_name, email").eq("center_id", center).eq("role", "mentor").in("status", ["active", "invited"]),
  ]);
  return (
    <div className="space-y-6">
      <Link href="/groups" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-[#17211D]"><ArrowLeft className="h-3.5 w-3.5" /> {t("Groups")}</Link>
      <PageHeader eyebrow={t("Groups")} title={t("Import groups from Excel")}
        description={t("Bring your groups and their weekly timetable into LinguABC. Nothing is saved until you check the rows and press Import. Import students after the groups.")} />
      <GroupImport existingNames={(groups.data ?? []).map((g) => g.name)} branches={(branches.data ?? []).map((b) => b.name)}
        mentors={(mentors.data ?? []).flatMap((m) => [m.full_name, m.email].filter((x): x is string => !!x))} />
    </div>
  );
}
