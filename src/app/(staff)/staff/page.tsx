import { ShieldCheck } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { ROLE_LABEL } from "@/lib/auth/workspace";
import { siteUrl } from "@/lib/supabase/config";
import { inviteCodes } from "@/lib/invite-codes";
import { Avatar, Badge, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { InviteLink, InviteStaff } from "./invite-staff";
import { OwnRoles } from "./own-roles";
import { CoinRight } from "./coin-right";
import { CardTable } from "@/components/ui/card-table";

export const metadata = { title: "Staff" };

export default async function StaffPage() {
  const { supabase, workspace, workspaces, isAdmin, can, t } = await requireAccess("/staff");
  const missingOwnRoles = can("teach_self")
    ? (["mentor", "academic_manager"] as const).filter((r) => !workspaces.some((w) => w.centerId === workspace.centerId && w.role === r))
    : [];
  const center = workspace.centerId;
  const isOwner = workspace.role === "owner";
  const [members, groups, branches, adjusters, codes] = await Promise.all([
    supabase.from("memberships").select("id, full_name, email, phone, role, status, invite_expires_at, branch_id").eq("center_id", center)
      .in("role", ["owner", "admin", "academic_manager", "mentor"]).order("created_at"),
    supabase.from("group_overview").select("mentor_id, student_count").eq("center_id", center).eq("status", "active"),
    supabase.from("branches").select("id, name").eq("center_id", center).order("name"),
    // academic managers the owner allowed to adjust coins by hand (0079 C1)
    supabase.from("coin_adjusters").select("membership_id").eq("center_id", center),
    isAdmin ? inviteCodes(supabase, center) : new Map<string, string>(),
  ]);
  const coinRight = new Set((adjusters.data ?? []).map((a) => a.membership_id));
  const branchName = new Map((branches.data ?? []).map((b) => [b.id, b.name]));
  const gr = groups.data ?? [];
  const rows = members.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("Team")}
        title={t("Staff")}
        description={t("Who runs the centre, what each role can reach, and which groups they own.")}
        actions={isAdmin && <InviteStaff isOwner={workspace.role === "owner"} branches={branches.data ?? []} />}
      />
      {missingOwnRoles.length > 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="max-w-[560px] text-[12.5px] text-muted-foreground">{t("Do you teach or run the academic side yourself? Add that role to your account; you then switch between Owner and it at the top of the page.")}</p>
          <OwnRoles missing={[...missingOwnRoles]} />
        </Card>
      )}
      <Card className="overflow-hidden">
        {rows.length <= 1 && (
          <EmptyState icon={ShieldCheck} title={t("Only you so far")} description={t("Invite administrators, academic managers and mentors. Each gets a personal link and lands in their own workspace.")} />
        )}
        <div className="overflow-x-auto">
          <CardTable className="w-full min-w-[760px] text-left">
            <thead>
              <tr className="border-b border-border/60 text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">
                <th className="px-5 py-3 font-medium">{t("Name")}</th>
                <th className="px-3 py-3 font-medium">{t("Role")}</th>
                <th className="px-3 py-3 font-medium">{t("Branch")}</th>
                <th className="px-3 py-3 font-medium">{t("Groups")}</th>
                <th className="px-3 py-3 font-medium">{t("Students")}</th>
                <th className="px-5 py-3 font-medium">{t("Status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {rows.map((m) => {
                const mg = gr.filter((g) => g.mentor_id === m.id);
                const students = mg.reduce((a, g) => a + (g.student_count ?? 0), 0);
                return (
                  <tr key={m.id} className="align-middle">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={m.full_name} />
                        <div>
                          <p className="text-[13px] font-medium">{m.full_name}</p>
                          <p className="text-[11.5px] text-muted-foreground">{m.email ?? m.phone ?? "—"}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone="neutral" dot={false}>{t(ROLE_LABEL[m.role])}</Badge>
                      {m.role === "academic_manager" && (coinRight.has(m.id) || (isOwner && m.status === "active")) && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
                          {coinRight.has(m.id) && <span>{t("May adjust coins")}</span>}
                          {isOwner && m.status === "active" && <CoinRight membershipId={m.id} name={m.full_name ?? ""} allowed={coinRight.has(m.id)} />}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-[12.5px] text-muted-foreground">{m.branch_id ? branchName.get(m.branch_id) : t("All branches")}</td>
                    <td className="px-3 py-3 text-[13px]">{mg.length}</td>
                    <td className="px-3 py-3 text-[13px]">{m.role === "mentor" ? students : "—"}</td>
                    <td className="px-5 py-3">
                      {m.status === "active" && <Badge tone="green">{t("Active")}</Badge>}
                      {m.status === "suspended" && <Badge tone="red">{t("Suspended")}</Badge>}
                      {m.status === "invited" && (
                        <div className="max-w-[300px] space-y-1.5">
                          <Badge tone="amber">{t("Invited")}</Badge>
                          {codes.has(m.id) && <InviteLink membershipId={m.id} link={`${siteUrl()}/join?code=${codes.get(m.id)}`} expiresAt={m.invite_expires_at} canReissue={workspace.role === "owner" || !["owner", "admin"].includes(m.role)} />}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </CardTable>
        </div>
      </Card>
    </div>
  );
}
