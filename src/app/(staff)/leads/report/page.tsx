import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { monthStartISO } from "@/lib/dates";
import { Card, PageHeader, Progress, cn } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { LOST_REASONS, SOURCES } from "../labels";
import { CardTable } from "@/components/ui/card-table";

export const metadata = { title: "Leads report" };

const RANGES = [3, 6, 12] as const;

export default async function LeadsReportPage({ searchParams }: PageProps<"/leads/report">) {
  const { supabase, workspace, t, locale } = await requireAccess("/leads/report");
  const sp = await searchParams;
  const months = RANGES.find((r) => String(r) === sp.months) ?? 6;
  const start = new Date(`${monthStartISO()}T00:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() - (months - 1));
  const from = start.toISOString().slice(0, 10);
  const center = workspace.centerId;

  const [conv, losses] = await Promise.all([
    supabase.from("lead_conversion").select("month, source, leads, enrolled, ever_lost, open").eq("center_id", center).gte("month", from),
    supabase.from("lead_losses").select("month, lost_reason, lost").eq("center_id", center).gte("month", from),
  ]);
  if (conv.error) throw new Error(conv.error.message);
  if (losses.error) throw new Error(losses.error.message);

  type Tot = { leads: number; enrolled: number; lost: number; open: number };
  const zero = (): Tot => ({ leads: 0, enrolled: 0, lost: 0, open: 0 });
  const add = (a: Tot, r: { leads: number | null; enrolled: number | null; ever_lost: number | null; open: number | null }) => {
    a.leads += Number(r.leads ?? 0); a.enrolled += Number(r.enrolled ?? 0); a.lost += Number(r.ever_lost ?? 0); a.open += Number(r.open ?? 0);
  };
  const bySource = new Map<string, Tot>();
  const byMonth = new Map<string, Tot>();
  const total = zero();
  for (const r of conv.data ?? []) {
    const s = bySource.get(r.source ?? "other") ?? zero(); add(s, r); bySource.set(r.source ?? "other", s);
    const m = byMonth.get(r.month ?? "") ?? zero(); add(m, r); byMonth.set(r.month ?? "", m);
    add(total, r);
  }
  const lostBy = new Map<string, number>();
  for (const r of losses.data ?? []) lostBy.set(r.lost_reason ?? "other", (lostBy.get(r.lost_reason ?? "other") ?? 0) + Number(r.lost ?? 0));
  const lostTotal = [...lostBy.values()].reduce((a, b) => a + b, 0);

  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const monthLabel = (m: string) => new Date(`${m}T00:00:00Z`).toLocaleDateString(intlLocale(locale), { month: "long", year: "numeric", timeZone: "UTC" });
  const monthList: string[] = [];
  for (let d = new Date(start); d.toISOString().slice(0, 10) <= monthStartISO(); d.setUTCMonth(d.getUTCMonth() + 1)) monthList.push(d.toISOString().slice(0, 10));

  const head = (first: string) => (
    <thead className="border-b border-border/60 text-[11px] uppercase tracking-[0.08em] text-[#5F6B66]">
      <tr>
        <th className="px-4 py-3 font-medium">{first}</th>
        <th className="px-4 py-3 text-right font-medium">{t("Leads")}</th>
        <th className="px-4 py-3 text-right font-medium">{t("Enrolled")}</th>
        <th className="px-4 py-3 font-medium">{t("Conversion")}</th>
        <th className="px-4 py-3 text-right font-medium">{t("Lost")}</th>
        <th className="px-4 py-3 text-right font-medium">{t("Still open")}</th>
      </tr>
    </thead>
  );
  const row = (key: string, label: string, v: Tot, bold = false) => (
    <tr key={key} className={cn("border-b border-border/40 last:border-0", bold && "bg-[#F7F0EA] font-semibold")}>
      <td className="px-4 py-2.5">{label}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{v.leads}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{v.enrolled}</td>
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-2"><div className="w-24"><Progress value={pct(v.enrolled, v.leads)} /></div><span className="tabular-nums">{pct(v.enrolled, v.leads)}%</span></div>
      </td>
      <td className="px-4 py-2.5 text-right tabular-nums">{v.lost}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{v.open}</td>
    </tr>
  );

  return (
    <div className="space-y-6">
      <Link href="/leads" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-[#17211D]">
        <ArrowLeft className="h-3.5 w-3.5" /> {t("Leads")}
      </Link>
      <PageHeader
        eyebrow={t("Leads")}
        title={t("Where students come from")}
        description={t("Leads are counted in the month they first asked. Enrolled and lost count everyone who ever reached that stage, so a later change does not rewrite the past.")}
        actions={
          <div className="flex flex-wrap rounded-[11px] border border-border/80 bg-[#FCF8F4] p-0.5 text-[12.5px]">
            {RANGES.map((r) => (
              <Link key={r} href={`/leads/report?months=${r}`} className={cn("rounded-[9px] px-3 py-1.5 max-lg:py-2.5", months === r ? "bg-[#12392B] text-[#FAF5EF]" : "text-[#3B4A42]")}>
                {t("{n} months", { n: r })}
              </Link>
            ))}
          </div>
        }
      />

      <Card className="overflow-x-auto">
        <p className="px-4 pt-4 text-[13.5px] font-semibold">{t("By source")}</p>
        <CardTable className="mt-2 w-full min-w-[640px] text-left text-[13px]">
          {head(t("Source"))}
          <tbody>
            {SOURCES.filter((s) => bySource.has(s.value)).map((s) => row(s.value, t(s.label), bySource.get(s.value)!))}
            {row("total", t("Total"), total, true)}
          </tbody>
        </CardTable>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="overflow-x-auto">
          <p className="px-4 pt-4 text-[13.5px] font-semibold">{t("By month")}</p>
          <CardTable className="mt-2 w-full min-w-[640px] text-left text-[13px]">
            {head(t("Month"))}
            <tbody>
              {monthList.slice().reverse().map((m) => row(m, monthLabel(m), byMonth.get(m) ?? zero()))}
            </tbody>
          </CardTable>
        </Card>

        <Card className="p-4">
          <p className="text-[13.5px] font-semibold">{t("Why leads were lost")}</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{t("{n} marked lost in this period", { n: lostTotal })}</p>
          <ul className="mt-4 space-y-3">
            {LOST_REASONS.map((r) => {
              const n = lostBy.get(r.value) ?? 0;
              return (
                <li key={r.value}>
                  <div className="mb-1 flex justify-between text-[12.5px]"><span>{t(r.label)}</span><span className="tabular-nums text-muted-foreground">{n} · {pct(n, lostTotal)}%</span></div>
                  <Progress value={pct(n, lostTotal)} tone="amber" />
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </div>
  );
}
