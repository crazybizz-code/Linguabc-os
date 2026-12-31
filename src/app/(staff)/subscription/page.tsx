import { CalendarClock, Users, Wallet } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Badge, Card, PageHeader, StatCard, formatUZS } from "@/components/ui/primitives";
import { STATE_LABEL, STATE_TONE, type SubscriptionView } from "@/lib/subscription";
import { CardTable } from "@/components/ui/card-table";

export const metadata = { title: "Subscription" };

/** The owner's subscription to Jamy: plan, price, period, use and payments. Read-only: Jamy sets it (0087). */
export default async function SubscriptionPage() {
  const { supabase, workspace, t } = await requireAccess("/subscription");
  const { data, error } = await supabase.rpc("subscription_view", { p_center: workspace.centerId });
  if (error) throw new Error(error.message);
  const v = data as SubscriptionView;
  const payments = v.payments ?? [];

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={workspace.centerName} title={t("Subscription")}
        description={t("Your centre's plan with Jamy. To choose or change a plan, or to pay, contact Jamy.")} />

      {!v.state ? (
        <Card className="p-5 text-[13.5px]">
          <p className="font-medium">{t("No plan is set yet.")}</p>
          <p className="mt-1 text-muted-foreground">{t("Everything works without limits until Jamy agrees a plan with you.")}</p>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <StatCard label={t("Plan")} value={v.plan?.name ?? t("Trial")} icon={Wallet}
              hint={v.plan ? t("{amount} a month", { amount: formatUZS(v.plan.monthly_price) }) : t("No payment during the trial")} />
            <StatCard label={t("Last day")} value={v.period_end ?? "—"} icon={CalendarClock}
              hint={t("Period: {from} to {to}", { from: v.period_start ?? "—", to: v.period_end ?? "—" })} />
            <StatCard label={t("Active students")} value={v.student_limit ? `${v.students} / ${v.student_limit}` : v.students} icon={Users}
              hint={v.student_limit ? t("the plan's limit") : t("no limit")} />
          </div>
          <Card className="flex flex-wrap items-center gap-3 p-5 text-[13px]">
            <Badge tone={STATE_TONE[v.state]}>{t(STATE_LABEL[v.state])}</Badge>
            <span className="text-muted-foreground">
              {t("After the last day there are 7 more days to pay. Then new students, groups and invitations are paused until you renew. Signing in, attendance, payments, reports and exports always keep working, and no data is deleted.")}
            </span>
          </Card>
        </>
      )}

      <Card className="overflow-hidden">
        <div className="border-b border-border/60 px-5 py-4"><h2 className="text-[15px] font-semibold">{t("Payments to Jamy")}</h2></div>
        {payments.length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No payments yet.")}</p> : (
          <div className="overflow-x-auto">
            <CardTable className="w-full min-w-[520px] text-left text-[12.5px]">
              <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
                {["Date", "Plan", "Amount", "Period"].map((h) => <th key={h} className="px-5 py-3 font-medium">{t(h)}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-border/50">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-5 py-3 tabular-nums">{p.paid_on}</td>
                    <td className="px-5 py-3">{p.plan}</td>
                    <td className="px-5 py-3 tabular-nums">{formatUZS(p.amount)}</td>
                    <td className="px-5 py-3 tabular-nums">{p.correction ? t("Correction") : `${p.period_from} – ${p.period_to}`}</td>
                  </tr>
                ))}
              </tbody>
            </CardTable>
          </div>
        )}
      </Card>
    </div>
  );
}
