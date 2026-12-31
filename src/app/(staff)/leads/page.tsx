import Link from "next/link";
import { Inbox } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { monthStartISO, todayISO } from "@/lib/dates";
import { Badge, Card, EmptyState, PageHeader, StatCard, cn } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { siteUrl } from "@/lib/supabase/config";
import { NewLead } from "./lead-forms";
import { LeadLink } from "./lead-link";
import { OPEN_STAGES, SOURCES, STAGE_LABEL, STAGE_TONE, lostLabel, sourceLabel } from "./labels";
import { CardTable } from "@/components/ui/card-table";

export const metadata = { title: "Leads" };

const SHOW = ["open", "enrolled", "lost", "all"] as const;

export default async function LeadsPage({ searchParams }: PageProps<"/leads">) {
  const { supabase, workspace, t, locale } = await requireAccess("/leads");
  const sp = await searchParams;
  const view = sp.view === "list" ? "list" : "board";
  const show = (SHOW as readonly string[]).includes(String(sp.show)) ? (String(sp.show) as (typeof SHOW)[number]) : "open";
  const source = SOURCES.some((s) => s.value === sp.source) ? String(sp.source) : "";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "";
  const center = workspace.centerId;
  const today = todayISO();

  let query = supabase.from("leads")
    .select("id, full_name, contact_name, phone, source, stage, lost_reason, next_follow_up_on, course_id, created_at, updated_at")
    .eq("center_id", center);
  // The board only shows open leads; closed ones are in the list.
  const effectiveShow = view === "board" ? "open" : show;
  if (effectiveShow === "open") query = query.in("stage", [...OPEN_STAGES]);
  else if (effectiveShow !== "all") query = query.eq("stage", effectiveShow);
  if (source) query = query.eq("source", source as (typeof SOURCES)[number]["value"]);
  if (q) {
    const digits = q.replace(/\D/g, "");
    const safe = q.replace(/[%,()*\\":.]/g, " ");
    query = digits.length >= 4 ? query.like("phone_digits", `%${digits.slice(-9)}%`) : query.or(`full_name.ilike.%${safe}%,contact_name.ilike.%${safe}%`);
  }
  query = effectiveShow === "open"
    ? query.order("next_follow_up_on", { ascending: true, nullsFirst: false }).order("created_at")
    : query.order("updated_at", { ascending: false });

  const [leads, courses, branches, openCount, dueCount, trialCount, enrolledMonth, centre, form] = await Promise.all([
    query.limit(1000),
    supabase.from("courses").select("id, name").eq("center_id", center).order("name"),
    supabase.from("branches").select("id, name").eq("center_id", center).eq("status", "active").order("name"),
    supabase.from("leads").select("id", { count: "exact", head: true }).eq("center_id", center).in("stage", [...OPEN_STAGES]),
    supabase.from("leads").select("id", { count: "exact", head: true }).eq("center_id", center).in("stage", [...OPEN_STAGES]).lte("next_follow_up_on", today),
    supabase.from("leads").select("id", { count: "exact", head: true }).eq("center_id", center).eq("stage", "trial_booked"),
    supabase.from("lead_events").select("id", { count: "exact", head: true }).eq("center_id", center).eq("stage", "enrolled").gte("at", `${monthStartISO()}T00:00:00+05:00`),
    supabase.from("centers").select("slug").eq("id", center).single(),
    supabase.from("lead_forms").select("enabled, with_test").eq("center_id", center).maybeSingle(),
  ]);
  if (leads.error) throw new Error(leads.error.message);

  const courseName = new Map((courses.data ?? []).map((c) => [c.id, c.name]));
  const rows = leads.data ?? [];
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "short", timeZone: "UTC" });
  const followUp = (d: string | null) => {
    if (!d) return <span className="text-muted-foreground">{t("No call planned")}</span>;
    if (d < today) return <span className="font-medium text-[#B4483D]">{t("Overdue")} · {fmt(d)}</span>;
    if (d === today) return <span className="font-medium text-[#9A5B1E]">{t("Today")}</span>;
    return <span className="text-[#3B4A42]">{fmt(d)}</span>;
  };
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ view, show, ...(source && { source }), ...(q && { q }), ...patch });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/leads?${p}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("Enquiries")}
        title={t("Leads")}
        description={t("Everyone who asked about a course, from first call to enrolment. Call back the overdue ones first.")}
        actions={<>
          <Link href="/leads/report" className="inline-flex h-10 items-center rounded-[11px] border border-border/80 bg-[#FCF8F4] px-4 text-[13px] font-medium text-[#17211D] hover:bg-white">{t("Report")}</Link>
          {centre.data && <LeadLink url={`${siteUrl()}/c/${centre.data.slug}`} enabled={form.data?.enabled ?? false} withTest={form.data?.with_test ?? true} />}
          <NewLead courses={courses.data ?? []} branches={branches.data ?? []} />
        </>}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label={t("Open leads")} value={openCount.count ?? 0} />
        <StatCard label={t("Calls due")} value={dueCount.count ?? 0} hint={t("today or overdue")} />
        <StatCard label={t("Trials booked")} value={trialCount.count ?? 0} />
        <StatCard label={t("Enrolled this month")} value={enrolledMonth.count ?? 0} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-[11px] border border-border/80 bg-[#FCF8F4] p-0.5 text-[12.5px]">
          {(["board", "list"] as const).map((v) => (
            <Link key={v} href={href({ view: v })} className={cn("rounded-[9px] px-3 py-1.5 max-lg:py-2.5", view === v ? "bg-[#12392B] text-[#FAF5EF]" : "text-[#3B4A42]")}>
              {t(v === "board" ? "Board" : "List")}
            </Link>
          ))}
        </div>
        {view === "list" && (
          <div className="flex flex-wrap rounded-[11px] border border-border/80 bg-[#FCF8F4] p-0.5 text-[12.5px]">
            {SHOW.map((s) => (
              <Link key={s} href={href({ show: s })} className={cn("rounded-[9px] px-3 py-1.5 max-lg:py-2.5", show === s ? "bg-[#EFE6DF] font-medium text-[#17211D]" : "text-[#3B4A42]")}>
                {t(s === "open" ? "Open" : s === "all" ? "All" : STAGE_LABEL[s])}
              </Link>
            ))}
          </div>
        )}
        <form action="/leads" className="flex gap-2 max-sm:w-full max-sm:flex-wrap sm:ml-auto">
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="show" value={show} />
          <select name="source" defaultValue={source} className="h-9 rounded-[10px] border border-border/80 bg-[#FCF8F4] px-2 text-[12.5px] max-lg:h-11 max-sm:w-full">
            <option value="">{t("All sources")}</option>
            {SOURCES.map((s) => <option key={s.value} value={s.value}>{t(s.label)}</option>)}
          </select>
          <input name="q" defaultValue={q} placeholder={t("Search name or phone")} className="h-9 w-48 min-w-0 rounded-[10px] max-lg:h-11 max-sm:w-0 max-sm:flex-1 border border-border/80 bg-[#FCF8F4] px-3 text-[12.5px]" />
          <button className="h-9 rounded-[10px] max-lg:h-11 border border-border/80 bg-[#FCF8F4] px-3 text-[12.5px] font-medium hover:bg-white">{t("Filter")}</button>
        </form>
      </div>

      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={Inbox} title={q || source ? t("No leads match") : t("No leads yet")}
            description={t("Add a lead when someone calls, writes on Instagram or Telegram, or walks in.")} />
        </Card>
      ) : view === "board" ? (
        <div className="grid gap-4 lg:grid-cols-4">
          {OPEN_STAGES.map((stage) => {
            const col = rows.filter((r) => r.stage === stage);
            return (
              <div key={stage} className="min-w-0">
                <div className="mb-2 flex items-center justify-between px-1">
                  <Badge tone={STAGE_TONE[stage]}>{t(STAGE_LABEL[stage])}</Badge>
                  <span className="text-[12px] text-muted-foreground">{col.length}</span>
                </div>
                <div className="space-y-2">
                  {col.slice(0, 100).map((r) => (
                    <Link key={r.id} href={`/leads/${r.id}`} className="block rounded-[14px] border border-border/70 bg-[#FCF8F4] p-3 hover:border-[#12392B]/30 hover:bg-white">
                      <p className="truncate text-[13.5px] font-semibold text-[#17211D]">{r.full_name}</p>
                      <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                        {[r.contact_name, r.phone].filter(Boolean).join(" · ") || "—"}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="truncate text-muted-foreground">{t(sourceLabel(r.source))}{r.course_id ? ` · ${courseName.get(r.course_id) ?? ""}` : ""}</span>
                        <span className="shrink-0">{followUp(r.next_follow_up_on)}</span>
                      </div>
                    </Link>
                  ))}
                  {col.length > 100 && <Link href={href({ view: "list" })} className="block px-1 text-[12px] text-[#12392B] underline">{t("{n} more in the list", { n: col.length - 100 })}</Link>}
                  {col.length === 0 && <p className="rounded-[14px] border border-dashed border-border/80 px-3 py-6 text-center text-[12px] text-muted-foreground">{t("Nobody here")}</p>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <CardTable className="w-full min-w-[760px] text-left text-[13px]">
            <thead className="border-b border-border/60 text-[11px] uppercase tracking-[0.08em] text-[#5F6B66]">
              <tr>
                <th className="px-4 py-3 font-medium">{t("Name")}</th>
                <th className="px-4 py-3 font-medium">{t("Phone")}</th>
                <th className="px-4 py-3 font-medium">{t("Source")}</th>
                <th className="px-4 py-3 font-medium">{t("Course")}</th>
                <th className="px-4 py-3 font-medium">{t("Stage")}</th>
                <th className="px-4 py-3 font-medium">{t("Next call")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/40 last:border-0 hover:bg-white">
                  <td className="px-4 py-2.5">
                    <Link href={`/leads/${r.id}`} className="font-medium text-[#17211D] hover:underline">{r.full_name}</Link>
                    {r.contact_name && <p className="text-[11.5px] text-muted-foreground">{r.contact_name}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-[#3B4A42]">{r.phone ?? "—"}</td>
                  <td className="px-4 py-2.5 text-[#3B4A42]">{t(sourceLabel(r.source))}</td>
                  <td className="px-4 py-2.5 text-[#3B4A42]">{(r.course_id && courseName.get(r.course_id)) || "—"}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone={STAGE_TONE[r.stage]}>{t(STAGE_LABEL[r.stage])}</Badge>
                    {r.stage === "lost" && <p className="mt-0.5 text-[11.5px] text-muted-foreground">{t(lostLabel(r.lost_reason))}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-[12.5px]">{r.stage === "enrolled" || r.stage === "lost" ? "—" : followUp(r.next_follow_up_on)}</td>
                </tr>
              ))}
            </tbody>
          </CardTable>
          {rows.length === 1000 && <p className="border-t border-border/60 px-4 py-2.5 text-[12px] text-muted-foreground">{t("Showing the first 1,000. Narrow the search to see the rest.")}</p>}
        </Card>
      )}
    </div>
  );
}
