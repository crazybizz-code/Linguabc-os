import { Cpu, Gauge, Receipt, Sparkles } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { allRows } from "@/lib/supabase/paging";
import { CENTER_TZ, daysAgoISO, todayISO } from "@/lib/dates";
import { Card, PageHeader, StatCard, cn } from "@/components/ui/primitives";

export const metadata = { title: "AI usage & plan" };

// Drafting limits the database enforces in claim_ai_request (migrations 0014/0015).
// The AI plan, its features and the monthly budget cover drafting and marking together (0078, 0081).
const PER_USER_HOUR = 20;
const PER_CENTRE_DAY = 200;

const KIND: Record<string, string> = {
  generate: "Homework drafts", extract: "Worksheet uploads", audio: "Listening audio", test: "Test drafts",
  feedback: "Writing feedback", speaking: "Speaking feedback", assessment: "Automatic assessment",
};
const usd = (n: number) => `$${n.toFixed(n >= 10 ? 0 : 2)}`;
const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: CENTER_TZ }).format(new Date(iso));

/**
 * The owner's AI budget: requests, cost and who used AI over the last 30 days,
 * against the limits the database enforces. Costs are what the AI provider
 * reported for each request (ai_requests.cost_usd).
 */
export default async function AiUsagePage() {
  const { supabase, workspace, t } = await requireAccess("/ai-usage");
  const center = workspace.centerId;
  const since = daysAgoISO(30);
  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;

  const [rows, people, centre, plan] = await Promise.all([
    allRows((from, to) => supabase.from("ai_requests").select("id, user_id, kind, created_at, model, cost_usd, cost_status, ok")
      .eq("center_id", center).gte("created_at", since).order("id").range(from, to)),
    supabase.from("memberships").select("user_id, full_name, role").eq("center_id", center).not("user_id", "is", null),
    supabase.from("centers").select("name, created_at").eq("id", center).maybeSingle(),
    supabase.rpc("assessment_settings", { p_center: center }),
  ]);
  const a = (plan.data ?? null) as null | {
    enabled: boolean; policy: string; plan_name: string | null; configured: boolean; blocked?: string | null; features?: string[]; valid_until?: string | null; per_day: number | null; per_month: number | null;
    budget_usd: number | null; reserved_usd: number | null; used_today: number; used_month: number; spent_month_usd: number | null; unknown_cost_month: number;
  };
  const list = rows.data ?? [];
  const cost = (xs: typeof list) => xs.reduce((a, r) => a + Number(r.cost_usd ?? 0), 0);
  const month = list.filter((r) => dayOf(r.created_at) >= monthStart);
  const todays = list.filter((r) => dayOf(r.created_at) === today);
  const failed = list.filter((r) => r.ok === false).length;
  const unknownCost = list.filter((r) => r.cost_status === "unknown").length;

  const name = new Map<string, string>();
  (people.data ?? []).forEach((p) => { if (p.user_id && !name.has(p.user_id)) name.set(p.user_id, p.full_name); });
  const group = <K extends string>(key: (r: (typeof list)[number]) => K) => {
    const m = new Map<K, { n: number; cost: number }>();
    list.forEach((r) => { const k = key(r); const x = m.get(k) ?? { n: 0, cost: 0 }; x.n++; x.cost += Number(r.cost_usd ?? 0); m.set(k, x); });
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  };
  const byKind = group((r) => r.kind);
  // automatic assessments run as the system, without a person
  const byPerson = group((r) => r.user_id ?? "system");
  const byModel = group((r) => r.model || "—");

  // last 30 days, one bar per day
  const days = Array.from({ length: 30 }, (_, i) => dayOf(daysAgoISO(29 - i)));
  const perDay = new Map<string, number>();
  list.forEach((r) => perDay.set(dayOf(r.created_at), (perDay.get(dayOf(r.created_at)) ?? 0) + 1));
  const peak = Math.max(1, ...days.map((d) => perDay.get(d) ?? 0));
  const todayShare = Math.min(100, Math.round((100 * todays.length) / PER_CENTRE_DAY));

  const table = (title: string, rowsIn: [string, { n: number; cost: number }][], label: (k: string) => string) => (
    <Card className="overflow-hidden">
      <h2 className="border-b border-border/60 px-5 py-3.5 text-[15px] font-semibold">{title}</h2>
      {rowsIn.length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No AI requests in the last 30 days.")}</p> : (
        <ul className="divide-y divide-border/50 text-[12.5px]">
          {rowsIn.map(([k, v]) => (
            <li key={k} className="flex items-center justify-between gap-3 px-5 py-2.5">
              <span className="truncate">{label(k)}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{v.n} · {usd(v.cost)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Owner")} title={t("AI usage & plan")}
        description={t("What AI drafting, feedback and audio cost your centre, who uses it, and the limits that apply.")} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t("This month")} value={usd(cost(month))} hint={t("{n} requests", { n: month.length })} icon={Receipt} />
        <StatCard label={t("Last 30 days")} value={usd(cost(list))} hint={unknownCost ? t("{n} requests · {u} with unknown cost", { n: list.length, u: unknownCost }) : t("{n} requests · {f} failed", { n: list.length, f: failed })} icon={Sparkles} />
        <StatCard label={t("Today")} value={`${todays.length}/${PER_CENTRE_DAY}`} hint={t("of the centre's daily limit")} icon={Gauge} />
        <StatCard label={t("Per person")} value={`${PER_USER_HOUR}/h`} hint={t("requests per hour, each user")} icon={Cpu} />
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">{t("Requests per day")}</h2>
          <span className="text-[12px] text-muted-foreground">{t("Last 30 days · Tashkent time")}</span>
        </div>
        <div className="mt-4 flex h-28 items-end gap-[3px]" role="img" aria-label={t("Requests per day")}>
          {days.map((d) => {
            const n = perDay.get(d) ?? 0;
            return <div key={d} title={`${d}: ${n}`} className={cn("flex-1 rounded-t-[3px]", n ? "bg-[#2E7D4F]" : "bg-[#EFE6DF]")} style={{ height: `${Math.max(3, (100 * n) / peak)}%` }} />;
          })}
        </div>
        <div className="mt-4">
          <div className="flex justify-between text-[12px]"><span className="text-muted-foreground">{t("Today's use of the daily limit")}</span><span className="font-medium">{todayShare}%</span></div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#F5ECE8]"><div className={cn("h-full rounded-full", todayShare >= 80 ? "bg-[#B4483D]" : "bg-[#12392B]")} style={{ width: `${todayShare}%` }} /></div>
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-3">
        {table(t("By feature"), byKind, (k) => t(KIND[k] ?? k))}
        {table(t("By person"), byPerson, (k) => (k === "system" ? t("Automatic assessment") : name.get(k) ?? t("Former member")))}
        {table(t("By model"), byModel, (k) => k)}
      </div>

      <Card className="p-5">
        <h2 className="text-[15px] font-semibold">{t("Plan")}</h2>
        <dl className="mt-3 divide-y divide-border/60 text-[12.5px]">
          {[
            [t("Centre"), centre.data?.name ?? workspace.centerName],
            [t("Subscription"), t("Not set up yet: Jamy agrees the plan with each centre directly.")],
            [t("AI limit per person"), t("{n} requests per hour", { n: PER_USER_HOUR })],
            [t("AI limit for the centre"), t("{n} requests per day", { n: PER_CENTRE_DAY })],
            [t("AI plan"), a?.configured ? `${a.plan_name ?? "—"}${a.blocked === "plan_expired" ? ` · ${t("ended")}` : a.valid_until ? ` · ${t("until {date}", { date: dayOf(new Date(Date.parse(a.valid_until) - 1).toISOString()) })}` : ""}` : t("None yet: ask Jamy to choose a plan.")],
            [t("AI features in the plan"), a?.configured && a.features?.length ? a.features.map((f) => t(KIND[f] ?? f)).join(", ") : "—"],
            [t("AI marking limits"), a?.configured ? `${a.used_today}/${a.per_day ?? "∞"} ${t("today")} · ${a.used_month}/${a.per_month ?? "∞"} ${t("this month")}` : "—"],
            [t("AI budget this month"), a?.configured ? `${usd(Number(a.spent_month_usd ?? 0))} / ${a.budget_usd == null ? t("no cap") : usd(Number(a.budget_usd))} · ${t("reserved")} ${usd(Number(a.reserved_usd ?? 0))}` : "—"],
            [t("AI marking"), a ? (a.enabled ? t(a.policy === "auto_release" ? "On: released automatically" : "On: a mentor approves each result") : t("Off")) : "—"],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-wrap justify-between gap-2 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
        </dl>
        <p className="mt-3 text-[11.5px] text-muted-foreground">{t("Costs are what the AI provider reported for each request, in US dollars. Limits are enforced by the database; ask Jamy to change them.")}</p>
      </Card>
    </div>
  );
}
