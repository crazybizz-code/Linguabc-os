import { Megaphone } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { AnnounceForm } from "./announce-form";

export const metadata = { title: "Announcements" };

/**
 * Announcements (migration 0069). Staff write to the whole centre or a
 * group; a mentor to their own groups. send_announcement checks every role,
 * and RLS decides which past announcements each person sees.
 */
export default async function AnnouncementsPage() {
  const { supabase, workspace, isStaff, t, locale } = await requireAccess("/announcements");
  const L = intlLocale(locale);
  let groupsQ = supabase.from("groups").select("id, name").eq("center_id", workspace.centerId).eq("status", "active").order("name");
  if (!isStaff) groupsQ = groupsQ.eq("mentor_id", workspace.membershipId);
  const [groups, past] = await Promise.all([
    groupsQ,
    supabase.from("announcements").select("id, body, recipients, created_at, group_id, groups(name), memberships(full_name)")
      .eq("center_id", workspace.centerId).order("created_at", { ascending: false }).limit(30),
  ]);
  const groupList = groups.data ?? [];
  const when = (s: string) => new Date(s).toLocaleString(L, { timeZone: "Asia/Tashkent", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Parents")} title={t("Announcements")}
        description={t("Tell students and parents about holidays, room changes or events. Up to 20 a day per centre.")} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,560px)_1fr]">
        <Card className="p-5">
          {isStaff || groupList.length > 0
            ? <AnnounceForm groups={groupList} canCentre={isStaff} />
            : <p className="text-[13px] text-muted-foreground">{t("You have no active groups to write to.")}</p>}
        </Card>
        <Card className="overflow-hidden">
          <h2 className="border-b border-border/60 px-5 py-3.5 text-[14px] font-semibold">{t("Sent")}</h2>
          {(past.data ?? []).length === 0
            ? <EmptyState icon={Megaphone} title={t("Nothing sent yet")} description={t("Messages you send appear here.")} />
            : (
              <ul className="divide-y divide-border/50">
                {(past.data ?? []).map((a) => (
                  <li key={a.id} className="px-5 py-3.5">
                    <p className="text-[12px] text-muted-foreground">
                      {a.group_id ? t("Group: {name}", { name: a.groups?.name ?? "—" }) : t("Whole centre")} · {when(a.created_at)} · {a.memberships?.full_name ?? ""} · {t("{n} people", { n: a.recipients })}
                    </p>
                    <p className="mt-1 whitespace-pre-line text-[13px]">{a.body}</p>
                  </li>
                ))}
              </ul>
            )}
        </Card>
      </div>
    </div>
  );
}
