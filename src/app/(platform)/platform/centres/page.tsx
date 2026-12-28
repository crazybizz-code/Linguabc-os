import { getPlatformContext } from "@/lib/auth/platform";
import { Badge, Card, PageHeader, StatCard, formatUZS, inputClass } from "@/components/ui/primitives";
import { FieldLabel } from "@/components/ui/dialog";
import { FormDialog } from "@/components/workspace/form-dialog";
import { switchWorkspace } from "@/lib/auth/switch";
import { getWorkspaces } from "@/lib/auth/workspace";
import { todayISO } from "@/lib/dates";
import { STATE_LABEL, STATE_TONE, type SubState } from "@/lib/subscription";
import { correctSubscriptionPayment, createDemo, deleteDemo, recordSubscriptionPayment, removeSubscription, resetDemo, savePlan, setLibraryAccess, setSubscription } from "./actions";

export const metadata = { title: "Centres" };

type T = (k: string, v?: Record<string, string | number>) => string;
type Plan = { code: string; name: string; monthly_price: number; student_limit: number | null; ai_plan_code: string | null; active: boolean };
type Payment = { id: string; amount: number; months: number; paid_on: string; period_from: string | null; period_to: string | null; plan_code: string; note: string | null; corrects: string | null; corrected: boolean };
type Centre = {
  id: string; name: string; slug: string; created_at: string; is_demo: boolean; owner: string | null; students: number;
  state: SubState | null; plan_code: string | null; is_trial: boolean | null; period_start: string | null; period_end: string | null; student_limit: number | null;
  note: string | null; payments: Payment[];
};
type Data = { plans: Plan[]; centers: Centre[]; totals: Record<"centers" | "students" | "active" | "trial" | "grace" | "expired" | "not_set" | "received", number> };

const TH = ({ t, heads }: { t: T; heads: string[] }) => (
  <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
    {heads.map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h ? t(h) : ""}</th>)}
  </tr></thead>
);

/**
 * Jamy admins: subscription plans, every centre's subscription and payments,
 * and demo workspaces (0087). Demos are not in the totals. Every change is
 * checked again in the database.
 */
export default async function PlatformCentresPage() {
  const { supabase, userId, t } = await getPlatformContext();
  const [{ data, error }, { data: aiPlans }, mine, { data: opened }] = await Promise.all([
    supabase.rpc("platform_centers"),
    supabase.from("ai_plans").select("code, name").order("code"),
    getWorkspaces(supabase, userId),
    supabase.from("center_library_access").select("center_id"),
  ]);
  if (error) throw new Error(error.message);
  const { plans, centers, totals } = data as Data;
  const real = centers.filter((c) => !c.is_demo);
  const demos = centers.filter((c) => c.is_demo);
  /** My owner role in a demo, to open it with. */
  const own = (id: string) => mine.find((w) => w.centerId === id && w.role === "owner")?.membershipId;
  const library = new Set((opened ?? []).map((r) => r.center_id));
  const planName = new Map(plans.map((p) => [p.code, p.name]));

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Jamy platform")} title={t("Centres")}
        description={t("Plans, each centre's subscription and the payments received by hand. A centre without a subscription has no limits.")} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("Centres")} value={totals.centers} hint={t("{n} without a subscription", { n: totals.not_set })} />
        <StatCard label={t("Active")} value={totals.active} hint={t("{n} in trial", { n: totals.trial })} />
        <StatCard label={t("Payment due")} value={totals.grace} hint={t("{n} ended", { n: totals.expired })} />
        <StatCard label={t("Received this month")} value={formatUZS(totals.received)} hint={t("{n} active students", { n: totals.students })} />
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-border/60 px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold">{t("Subscription plans")}</h2>
            <p className="text-[12px] text-muted-foreground">{t("Prices are yours to set. A changed plan applies at once to every centre that has it.")}</p>
          </div>
          <PlanDialog t={t} aiPlans={aiPlans ?? []} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[12.5px]">
            <TH t={t} heads={["Plan", "Price a month", "Student limit", "AI plan", "", ""]} />
            <tbody className="divide-y divide-border/50">
              {plans.length === 0 && <tr><td colSpan={6} className="px-4 py-4 text-muted-foreground">{t("No plans yet. Add the first one with your price.")}</td></tr>}
              {plans.map((p) => (
                <tr key={p.code}>
                  <td className="px-4 py-2.5"><span className="font-medium">{p.name}</span> <span className="text-muted-foreground">{p.code}</span></td>
                  <td className="px-4 py-2.5 tabular-nums">{formatUZS(p.monthly_price)}</td>
                  <td className="px-4 py-2.5 tabular-nums">{p.student_limit ?? t("No limit")}</td>
                  <td className="px-4 py-2.5">{p.ai_plan_code ?? "—"}</td>
                  <td className="px-4 py-2.5">{!p.active && <Badge tone="neutral">{t("Not offered")}</Badge>}</td>
                  <td className="px-4 py-2.5 text-right"><PlanDialog t={t} plan={p} aiPlans={aiPlans ?? []} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-border/60 px-5 py-4"><h2 className="text-[15px] font-semibold">{t("Centres")}</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-[12.5px]">
            <TH t={t} heads={["Centre", "Owner", "Status", "Plan", "Last day", "Active students", ""]} />
            <tbody className="divide-y divide-border/50">
              {real.length === 0 && <tr><td colSpan={7} className="px-4 py-4 text-muted-foreground">{t("No centres yet.")}</td></tr>}
              {real.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="px-4 py-3"><span className="font-medium">{c.name}</span> <span className="text-muted-foreground">{c.slug}</span>
                    {c.note && <span className="block text-[11px] text-muted-foreground">{c.note}</span>}</td>
                  <td className="px-4 py-3">{c.owner ?? "—"}</td>
                  <td className="px-4 py-3">{c.state ? <Badge tone={STATE_TONE[c.state]}>{t(STATE_LABEL[c.state])}</Badge> : <Badge tone="neutral">{t("Not set")}</Badge>}</td>
                  <td className="px-4 py-3">{c.plan_code ? planName.get(c.plan_code) ?? c.plan_code : "—"}</td>
                  <td className="px-4 py-3 tabular-nums">{c.period_end ?? "—"}</td>
                  <td className="px-4 py-3 tabular-nums">{c.students}{c.student_limit ? ` / ${c.student_limit}` : ""}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      <SubscriptionDialog t={t} c={c} plans={plans} />
                      {c.plan_code && <PaymentDialog t={t} c={c} price={plans.find((p) => p.code === c.plan_code)?.monthly_price ?? 0} />}
                      <FormDialog subtle trigger={t(library.has(c.id) ? "Library: open" : "Library: 10 items")} title={t("Jamy library for {name}", { name: c.name })}
                        submitLabel={t(library.has(c.id) ? "Limit to 10 items" : "Open the whole library")} action={setLibraryAccess}>
                        <input type="hidden" name="center_id" value={c.id} />
                        <input type="hidden" name="open" value={library.has(c.id) ? "0" : "1"} />
                        <p className="text-[13px] text-muted-foreground">{t("Open: academic managers and mentors can set every item and see its answers. Not open: the centre can set 10 different items and sees the answers of those only. Homework that is already set stays.")}</p>
                      </FormDialog>
                      {c.state && (
                        <FormDialog subtle trigger={t("Remove")} title={t("Remove the subscription of {name}?", { name: c.name })} submitLabel={t("Remove")} action={removeSubscription}>
                          <input type="hidden" name="center_id" value={c.id} />
                          <p className="text-[13px] text-muted-foreground">{t("The centre goes back to having no limits. Its payments stay in the history, and its AI plan stays as it is on the Jamy AI page.")}</p>
                        </FormDialog>
                      )}
                    </div>
                    {c.payments.length > 0 && <Payments t={t} rows={c.payments} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-border/60 px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold">{t("Demo workspaces")}</h2>
            <p className="text-[12px] text-muted-foreground">{t("A centre with fictional data to show Jamy. You are its owner and can switch to every staff role. It sends no Telegram messages, uses no paid AI and is not in the totals.")}</p>
          </div>
          <FormDialog trigger={t("Create a demo")} title={t("Create a demo workspace")} submitLabel={t("Create")} action={createDemo}>
            <FieldLabel label={t("Name")}><input name="name" defaultValue="Jamy demo" required minLength={2} maxLength={100} className={inputClass} /></FieldLabel>
          </FormDialog>
        </div>
        {demos.length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No demo workspaces.")}</p> : (
          <ul className="divide-y divide-border/50 text-[13px]">
            {demos.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <span><span className="font-medium">{c.name}</span> <span className="text-muted-foreground">{c.slug} · {c.owner ?? "—"}</span></span>
                <span className="flex items-center gap-2">
                  {own(c.id) && (
                    <form action={switchWorkspace.bind(null, own(c.id)!)}>
                      <button className="text-[12.5px] font-medium text-[#12392B] underline-offset-2 hover:underline">{t("Open workspace")}</button>
                    </form>
                  )}
                  <FormDialog subtle trigger={t("Reset")} title={t("Reset {name}?", { name: c.name })} submitLabel={t("Reset")} action={resetDemo}>
                    <input type="hidden" name="center_id" value={c.id} />
                    <p className="text-[13px] text-muted-foreground">{t("Everything changed in this demo is replaced by the first day's fictional data.")}</p>
                  </FormDialog>
                  <FormDialog subtle trigger={t("Delete")} title={t("Delete {name}?", { name: c.name })} submitLabel={t("Delete")} action={deleteDemo}>
                    <input type="hidden" name="center_id" value={c.id} />
                    <p className="text-[13px] text-muted-foreground">{t("The demo and its fictional data are deleted for good. Only a demo workspace can be deleted.")}</p>
                  </FormDialog>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function PlanDialog({ t, plan, aiPlans }: { t: T; plan?: Plan; aiPlans: { code: string; name: string }[] }) {
  return (
    <FormDialog subtle={!!plan} trigger={plan ? t("Edit") : t("Add a plan")} title={plan ? plan.name : t("Add a plan")} submitLabel={t("Save")} action={savePlan}>
      <FieldLabel label={t("Code")} hint={t("Short and permanent: lower-case letters, digits, - or _.")}>
        <input name="code" defaultValue={plan?.code} readOnly={!!plan} required pattern="[a-z0-9_\-]{1,40}" className={inputClass} />
      </FieldLabel>
      <FieldLabel label={t("Name")}><input name="name" defaultValue={plan?.name} required maxLength={80} className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Price a month (UZS)")}><input name="monthly_price" inputMode="numeric" defaultValue={plan?.monthly_price} required className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Student limit")} hint={t("Active students. Empty: no limit.")}><input name="student_limit" inputMode="numeric" defaultValue={plan?.student_limit ?? ""} className={inputClass} /></FieldLabel>
      <FieldLabel label={t("AI plan")} hint={t("Given to the centre with this plan, up to the end of the 7 extra days. Empty: AI is set on the Jamy AI page.")}>
        <select name="ai_plan" defaultValue={plan?.ai_plan_code ?? ""} className={inputClass}>
          <option value="">{t("None")}</option>
          {aiPlans.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
        </select>
      </FieldLabel>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="active" defaultChecked={plan?.active ?? true} /> {t("Offered to new centres")}</label>
    </FormDialog>
  );
}

function SubscriptionDialog({ t, c, plans }: { t: T; c: Centre; plans: Plan[] }) {
  return (
    <FormDialog subtle trigger={c.state ? t("Change") : t("Give a plan or trial")} title={c.name} submitLabel={t("Save")} action={setSubscription}
      description={t("To extend after a payment, use Record payment: it moves the last day by itself.")}>
      <input type="hidden" name="center_id" value={c.id} />
      <FieldLabel label={t("Plan")} hint={t("A trial can have no plan.")}>
        <select name="plan_code" defaultValue={c.plan_code ?? ""} className={inputClass}>
          <option value="">{t("None")}</option>
          {plans.filter((p) => p.active || p.code === c.plan_code).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
        </select>
      </FieldLabel>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="is_trial" defaultChecked={c.is_trial ?? !c.state} /> {t("Trial")}</label>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldLabel label={t("First day")}><input name="period_start" type="date" defaultValue={c.period_start ?? todayISO()} required className={inputClass} /></FieldLabel>
        <FieldLabel label={t("Last day")}><input name="period_end" type="date" defaultValue={c.period_end ?? ""} required className={inputClass} /></FieldLabel>
      </div>
      <FieldLabel label={t("Note")} hint={t("Only Jamy sees it.")}><input name="note" defaultValue={c.note ?? ""} maxLength={500} className={inputClass} /></FieldLabel>
    </FormDialog>
  );
}

function PaymentDialog({ t, c, price }: { t: T; c: Centre; price: number }) {
  return (
    <FormDialog subtle trigger={t("Record payment")} title={c.name} submitLabel={t("Record payment")} action={recordSubscriptionPayment}
      description={t("Money already received. It adds the months after the last day; a subscription that has ended starts again today.")}>
      <input type="hidden" name="center_id" value={c.id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldLabel label={t("Months")}><input name="months" type="number" min={1} max={36} defaultValue={1} required className={inputClass} /></FieldLabel>
        <FieldLabel label={t("Amount received (UZS)")} hint={t("Price a month: {amount}", { amount: formatUZS(price) })}><input name="amount" inputMode="numeric" required className={inputClass} /></FieldLabel>
      </div>
      <FieldLabel label={t("Day it was paid")}><input name="paid_on" type="date" defaultValue={todayISO()} max={todayISO()} required className={inputClass} /></FieldLabel>
      <FieldLabel label={t("Note")} hint={t("Only Jamy sees it.")}><input name="note" maxLength={500} className={inputClass} /></FieldLabel>
    </FormDialog>
  );
}

function Payments({ t, rows }: { t: T; rows: Payment[] }) {
  return (
    <details className="mt-2 text-[12px]">
      <summary className="cursor-pointer text-right text-muted-foreground">{t("Payments ({n})", { n: rows.length })}</summary>
      <ul className="mt-1 divide-y divide-border/50">
        {rows.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-1.5">
            <span className="tabular-nums">{p.paid_on} · {formatUZS(p.amount)} · {p.corrects ? t("Correction") : `${p.period_from} – ${p.period_to}`}{p.note ? ` · ${p.note}` : ""}</span>
            {p.corrected ? <Badge tone="neutral">{t("Corrected")}</Badge> : !p.corrects && (
              <FormDialog subtle trigger={t("Take back")} title={t("Take back this payment?")} submitLabel={t("Take back")} action={correctSubscriptionPayment}
                description={t("Payments are never edited: a second row takes the amount back. Set the last day by hand with Change.")}>
                <input type="hidden" name="payment_id" value={p.id} />
                <FieldLabel label={t("What was wrong")}><input name="reason" required minLength={3} maxLength={500} className={inputClass} /></FieldLabel>
              </FormDialog>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
