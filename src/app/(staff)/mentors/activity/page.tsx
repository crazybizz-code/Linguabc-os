import Link from "next/link";
import { Activity, ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Card, EmptyState, PageHeader, cn } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { CardTable } from "@/components/ui/card-table";

export const metadata = { title: "Teacher activity" };

const DAYS = [7, 14, 30, 90] as const;
const KIND_LABEL: Record<string, string> = {
  attendance: "Marked attendance", homework_set: "Set homework", homework_reviewed: "Checked homework",
  comment: "Comment for parents", announcement: "Announcement", coins: "Gave coins",
};
const KIND_DOT: Record<string, string> = {
  attendance: "bg-[#3E7C5A]", homework_set: "bg-[#C98B2E]", homework_reviewed: "bg-[#B86A3C]",
  comment: "bg-[#4F6FA8]", announcement: "bg-[#7A5AA6]", coins: "bg-[#C9A227]",
};

/**
 * What each teacher did in a period (migration 0070, staff_activity):
 * attendance, homework set and checked, comments to parents, announcements
 * and coins. Owner, admin and academic manager only; the database checks it.
 */
export default async function TeacherActivityPage({ searchParams }: PageProps<"/mentors/activity">) {
  const { supabase, workspace, t, locale } = await requireAccess("/mentors/activity");
  const sp = await searchParams;
  const days = DAYS.find((d) => String(d) === sp.days) ?? 14;
  const L = intlLocale(locale);
  const { data: staff } = await supabase.from("memberships").select("id, full_name, role").eq("center_id", workspace.centerId)
    .in("role", ["mentor", "admin", "academic_manager", "owner"]).eq("status", "active").order("full_name");
  const people = staff ?? [];
  const who = typeof sp.who === "string" && people.some((p) => p.id === sp.who) ? sp.who : null;
  const { data: rows, error } = await supabase.rpc("staff_activity", { p_center: workspace.centerId, p_mentor: who, p_days: days });
  const list = rows ?? [];
  const href = (q: { days?: number; who?: string | null }) => {
    const d = q.days ?? days; const w = q.who === undefined ? who : q.who;
    return `/mentors/activity?days=${d}${w ? `&who=${w}` : ""}`;
  };
  const when = (s: string) => new Date(s).toLocaleString(L, { timeZone: "Asia/Tashkent", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  // per person totals for the period
  const totals = new Map<string, { name: string; counts: Record<string, number> }>();
  for (const r of list) {
    const e = totals.get(r.member_id) ?? { name: r.member_name, counts: {} };
    e.counts[r.kind] = (e.counts[r.kind] ?? 0) + 1;
    totals.set(r.member_id, e);
  }
  const quiet = people.filter((p) => p.role === "mentor" && !totals.has(p.id));

  return (
    <div className="space-y-6">
      <Link href="/mentors" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Mentors")}</Link>
      <PageHeader eyebrow={t("Performance")} title={t("Teacher activity")}
        description={t("What each teacher did: attendance, homework set and checked, comments to parents, announcements and coins.")} />

      <div className="flex flex-wrap items-center gap-2">
        {DAYS.map((d) => (
          <Link key={d} href={href({ days: d })} className={cn("rounded-full border px-3 py-1 text-[12.5px]", d === days ? "border-[#12392B] bg-[#12392B] text-white" : "border-border/80 hover:bg-white")}>
            {t("Last {n} days", { n: d })}
          </Link>
        ))}
        <span className="mx-1 h-5 w-px bg-border" />
        <Link href={href({ who: null })} className={cn("rounded-full border px-3 py-1 text-[12.5px]", !who ? "border-[#12392B] bg-[#12392B] text-white" : "border-border/80 hover:bg-white")}>{t("Everyone")}</Link>
        {people.map((p) => (
          <Link key={p.id} href={href({ who: p.id })} className={cn("rounded-full border px-3 py-1 text-[12.5px]", who === p.id ? "border-[#12392B] bg-[#12392B] text-white" : "border-border/80 hover:bg-white")}>{p.full_name}</Link>
        ))}
      </div>

      {error ? <Card className="p-6 text-[13px] text-[#B4483D]">{t("Could not load the activity. Try again in a moment.")}</Card> : (
        <>
          {totals.size > 0 && (
            <Card className="overflow-x-auto">
              <CardTable className="w-full text-[12.5px]">
                <thead><tr className="border-b border-border/60 text-left text-muted-foreground">
                  <th className="px-5 py-3 font-medium">{t("Person")}</th>
                  {Object.keys(KIND_LABEL).map((k) => <th key={k} className="px-3 py-3 text-right font-medium">{t(KIND_LABEL[k])}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-border/50">
                  {[...totals.entries()].map(([id, e]) => (
                    <tr key={id}>
                      <td className="px-5 py-2.5 font-medium"><Link href={href({ who: id })} className="hover:underline">{e.name}</Link></td>
                      {Object.keys(KIND_LABEL).map((k) => <td key={k} className="px-3 py-2.5 text-right tabular-nums">{e.counts[k] ?? "—"}</td>)}
                    </tr>
                  ))}
                </tbody>
              </CardTable>
            </Card>
          )}
          {!who && quiet.length > 0 && (
            <p className="text-[12.5px] text-muted-foreground">{t("No activity in this period: {names}", { names: quiet.map((p) => p.full_name).join(", ") })}</p>
          )}
          <Card className="overflow-hidden">
            <h2 className="border-b border-border/60 px-5 py-3.5 text-[14px] font-semibold">{t("Timeline")}{list.length === 300 ? ` · ${t("latest 300")}` : ""}</h2>
            {list.length === 0 ? <EmptyState icon={Activity} title={t("Nothing in this period")} description={t("Try a longer period or another person.")} /> : (
              <ul className="divide-y divide-border/50">
                {list.map((r, i) => (
                  <li key={i} className="flex gap-3 px-5 py-3">
                    <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", KIND_DOT[r.kind] ?? "bg-muted-foreground")} />
                    <div className="min-w-0">
                      <p className="text-[12px] text-muted-foreground">{when(r.at)} · <span className="font-medium text-[#17211D]">{r.member_name}</span> · {t(KIND_LABEL[r.kind] ?? r.kind)}</p>
                      <p className="mt-0.5 text-[13px]">
                        {[r.group_name, r.student].filter(Boolean).join(" · ")}
                        {(r.group_name || r.student) && r.detail ? " — " : ""}
                        <span className={r.kind === "comment" || r.kind === "announcement" ? "whitespace-pre-line" : ""}>{r.kind === "attendance" ? attendanceText(r.detail, t) : r.detail}</span>
                        {r.kind === "homework_reviewed" && r.score != null && <span className="ml-1 font-medium">{Math.round(r.score)}%</span>}
                        {r.kind === "coins" && r.score != null && <span className="ml-1 font-medium">{r.score > 0 ? "+" : ""}{r.score}</span>}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

/** "3 present, 1 absent, 0 late" from the database, in the reader's language. */
function attendanceText(detail: string | null, t: (k: string, v?: Record<string, string | number>) => string): string {
  const m = /^(\d+) present, (\d+) absent, (\d+) late$/.exec(detail ?? "");
  return m ? t("{p} present, {a} absent, {l} late", { p: m[1], a: m[2], l: m[3] }) : (detail ?? "");
}
