import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, PageHeader } from "@/components/ui/primitives";
import { requireAccess } from "@/lib/auth/current";
import { allRows } from "@/lib/supabase/paging";
import { siteUrl } from "@/lib/supabase/config";
import { LoginMaker, type LoginStudent } from "../login-maker";

export const metadata = { title: "Student logins" };

/** Everybody who can't log in yet. ?student=…: only this one (after "Add student"). */
export default async function StudentLoginsPage({ searchParams }: PageProps<"/students/logins">) {
  const { supabase, workspace, t } = await requireAccess("/students/logins");
  const only = (await searchParams).student, center = workspace.centerId;
  const [students, enrolled, groups, started] = await Promise.all([
    allRows((from, to) => supabase.from("students").select("id, full_name, membership_id, memberships!students_membership_id_center_id_fkey(status)").eq("center_id", center).in("status", ["lead", "active", "paused"]).order("full_name").order("id").range(from, to)),
    allRows((from, to) => supabase.from("enrollments").select("student_id, group_id").eq("center_id", center).eq("status", "active").order("id").range(from, to)),
    supabase.from("groups").select("id, name").eq("center_id", center),
    allRows((from, to) => supabase.from("student_logins").select("student_id, delivered_at").eq("center_id", center).order("id").range(from, to)),
  ]);
  const name = new Map(groups.data?.map((g) => [g.id, g.name]));
  const groupOf = new Map(enrolled.data.map((e) => [e.student_id, name.get(e.group_id) ?? null]));
  // a run that broke off: the password was made and never shown
  const unseen = new Set(started.data.filter((l) => !l.delivered_at).map((l) => l.student_id));
  const list: LoginStudent[] = students.data
    .filter((s) => (!s.membership_id || s.memberships?.status === "invited" || unseen.has(s.id)) && (typeof only !== "string" || s.id === only))
    .map((s) => ({ id: s.id, name: s.full_name, group: groupOf.get(s.id) ?? null }));
  return (
    <div className="space-y-6">
      <Link href="/students" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground max-lg:min-h-11 hover:text-[#17211D]"><ArrowLeft className="h-3.5 w-3.5" /> {t("Students")}</Link>
      <PageHeader eyebrow={t("Students")} title={t("Student logins")} description={t("Students who can't log in yet.")} />
      <Card className="p-5">
        {list.length ? <LoginMaker key={list.map((s) => s.id).join()} students={list} site={siteUrl()} all={typeof only === "string"} /> : <p className="text-[13px] text-muted-foreground">{t("Every student can log in.")}</p>}
      </Card>
    </div>
  );
}
