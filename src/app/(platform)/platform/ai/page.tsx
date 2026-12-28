import { getPlatformContext } from "@/lib/auth/platform";
import { Badge, buttonSecondary, Card, inputClass } from "@/components/ui/primitives";
import { FieldLabel } from "@/components/ui/dialog";
import { FormDialog } from "@/components/workspace/form-dialog";
import { todayISO } from "@/lib/dates";
import { BetaCard, type Agreement, type Beta } from "./beta-card";
import { addOtherSpend, checkBill, saveAiDefaults, saveAiPlan, saveCenterAiLimits, saveModelPrice, savePlatformBudget, saveSpeakingSwitch, saveTotal } from "./actions";

export const metadata = { title: "Jamy AI" };

type Row = {
  center_id: string; name: string; slug: string; enabled: boolean; policy: string; plan_code: string | null;
  per_day: number | null; per_month: number | null; budget_usd: number | null; no_budget_cap: boolean; auto_release_allowed: boolean;
  effective_plan: string | null; configured: boolean; effective_per_day: number | null; effective_per_month: number | null;
  effective_budget_usd: number | null; reserved_usd: number;
  blocked: string | null; features: string[] | null; effective_features: string[]; valid_until: string | null;
  requests: number; assessment_requests: number; cost: number; unknown_cost_requests: number;
};
type Plan = { code: string; name: string; assessments_per_day: number; assessments_per_month: number; monthly_budget_usd: number | null; no_budget_cap: boolean; features: string[] };
type Costs = {
  budget_usd: number; spent_usd: number; held_usd: number;
  bill: { month_usd: number; limit_usd: number | null; checked_at: string; recorded_usd: number } | null;
  alerts: { message: string; at: string; sent: boolean }[];
};
type Total = { library_on: boolean; /** Missing before 0091 and 0092. */ speaking_on?: boolean; followups_on?: boolean; cap_usd: number; period: "total" | "month"; spent_usd: number; unknown_usd: number; other_usd: number };
type T = (k: string, v?: Record<string, string | number>) => string;

const FEATURE: Record<string, string> = {
  assessment: "AI marking", generate: "Homework drafts", extract: "Worksheet uploads", audio: "Listening audio", test: "Test drafts",
};
/** The plan's last day in Tashkent (valid_until is the first moment after it). */
const lastDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date(Date.parse(iso) - 1)) : "");

function Features({ t, on }: { t: T; on: string[] }) {
  return (
    <fieldset className="grid grid-cols-2 gap-2 text-[12.5px]">
      {Object.entries(FEATURE).map(([k, label]) => (
        <label key={k} className="flex items-center gap-2"><input type="checkbox" name={`feature_${k}`} defaultChecked={on.includes(k)} /> {t(label)}</label>
      ))}
    </fieldset>
  );
}

/**
 * Jamy admins: AI plans (assessments a day and a month, monthly budget),
 * every centre's plan, overrides and AI use over 30 days, whether it may
 * release AI results automatically, and the model prices costs are computed
 * from. A centre with no plan can use no paid AI. Only Jamy
 * admins see this page; the database checks it again on every change.
 */
export default async function PlatformAiPage() {
  const { supabase, t } = await getPlatformContext();
  const today = todayISO();
  const from = new Date(`${today}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 29);
  const [{ data: usage }, { data: defaults }, { data: prices }, { data: planRows }, { data: costData }, { data: totalData }, { data: betaData }, { data: agreementData }] = await Promise.all([
    supabase.rpc("platform_ai_usage", { p_from: from.toISOString().slice(0, 10), p_to: today }),
    supabase.from("ai_limit_defaults").select("*").maybeSingle(),
    supabase.from("ai_model_prices").select("model, effective_from, input_usd_per_mtok, output_usd_per_mtok, reasoning_usd_per_mtok, audio_usd_per_mtok, source")
      .order("model").order("effective_from", { ascending: false }),
    supabase.from("ai_plans").select("code, name, assessments_per_day, assessments_per_month, monthly_budget_usd, no_budget_cap, features").order("code"),
    supabase.rpc("platform_ai_costs"),
    supabase.rpc("ai_total"),
    supabase.rpc("platform_ai_beta"),
    supabase.rpc("platform_ai_agreement"),
  ]);
  const costs = costData as Costs | null;
  const total = totalData as Total | null;
  const plans = (planRows ?? []) as Plan[];
  const rows = (usage ?? []) as Row[];
  const d = defaults as { default_plan_code: string | null; reserve_usd_per_item: number; max_attempts: number;
    audio_retention_days: number | null; text_retention_days: number | null; minutes_per_written_review: number; minutes_per_spoken_review: number } | null;
  const money = (n: number | null | undefined) => (n == null ? "—" : `$${Number(n).toFixed(2)}`);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.03em]">{t("Jamy AI")}</h1>
        <p className="mt-1 max-w-[720px] text-[13.5px] text-muted-foreground">
          {t("AI plans, and each centre's plan, limits and use. A centre without a plan can use no paid AI. Allow automatic release only after a centre's AI marks were checked against its mentors' marks (scripts/assessment-calibration.mjs).")}
        </p>
      </div>

      {total && <TotalCard t={t} c={total} />}
      {betaData && <BetaCard t={t} b={betaData as unknown as Beta} a={agreementData as unknown as Agreement | null} today={today} />}
      {costs && <CostCard t={t} c={costs} />}

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border/60 px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold">{t("AI plans")}</h2>
            <p className="text-[12px] text-muted-foreground">{t("What each plan includes, its assessments a day and a month, and one monthly budget for all AI use.")}</p>
          </div>
          <PlanDialog t={t} />
        </div>
        <table className="w-full text-left text-[12.5px]">
          <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
            {["Plan", "Name", "Features", "A day", "A month", "Budget", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h ? t(h) : ""}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-border/50">
            {plans.length === 0 && <tr><td colSpan={7} className="px-4 py-4 text-muted-foreground">{t("No plans yet. Until a centre has a plan, its work is marked by teachers only.")}</td></tr>}
            {plans.map((p) => (
              <tr key={p.code}>
                <td className="px-4 py-2.5 font-medium">{p.code}{d?.default_plan_code === p.code && <span className="ml-1"><Badge tone="neutral">{t("Default")}</Badge></span>}</td>
                <td className="px-4 py-2.5">{p.name}</td>
                <td className="px-4 py-2.5">{p.features.map((f) => t(FEATURE[f] ?? f)).join(", ") || "—"}</td>
                <td className="px-4 py-2.5 tabular-nums">{p.assessments_per_day}</td>
                <td className="px-4 py-2.5 tabular-nums">{p.assessments_per_month}</td>
                <td className="px-4 py-2.5 tabular-nums">{p.no_budget_cap ? t("No cap") : money(p.monthly_budget_usd)}</td>
                <td className="px-4 py-2.5 text-right"><PlanDialog t={t} plan={p} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {d && (
        <Card className="flex items-start justify-between gap-4 p-5 text-[12.5px]">
          <div>
            <h2 className="text-[15px] font-semibold">{t("Platform defaults")}</h2>
            <p className="mt-2 text-muted-foreground">
              {t("Default plan: {plan}. Reserved per question when a model's price is unknown: {reserve}. {tries} tries per job. Recordings kept {audio} days, AI texts {text} days.", {
                plan: d.default_plan_code ?? t("none"), reserve: `$${Number(d.reserve_usd_per_item).toFixed(2)}`, tries: d.max_attempts,
                audio: d.audio_retention_days ?? "∞", text: d.text_retention_days ?? "∞",
              })}
            </p>
          </div>
          <FormDialog subtle trigger={t("Edit")} title={t("Platform defaults")} submitLabel={t("Save")} action={saveAiDefaults}
            description={t("The default plan applies to every centre without its own plan. Leave it empty so each centre needs a plan.")}>
            <FieldLabel label={t("Default plan")}>
              <select name="default_plan" defaultValue={d.default_plan_code ?? ""} className={inputClass}>
                <option value="">{t("None")}</option>
                {plans.map((p) => <option key={p.code} value={p.code}>{p.code} · {p.name}</option>)}
              </select>
            </FieldLabel>
            <FieldLabel label={t("Reserve per question (USD)")} hint={t("Held from the budget for each question being marked when the model has no price.")}>
              <input name="reserve" type="number" min={0.0001} max={10} step="0.0001" defaultValue={d.reserve_usd_per_item} required className={inputClass} />
            </FieldLabel>
            <input type="hidden" name="max_attempts" value={d.max_attempts} />
            <input type="hidden" name="audio_days" value={d.audio_retention_days ?? ""} />
            <input type="hidden" name="text_days" value={d.text_retention_days ?? ""} />
            <input type="hidden" name="written_minutes" value={d.minutes_per_written_review} />
            <input type="hidden" name="spoken_minutes" value={d.minutes_per_spoken_review} />
          </FormDialog>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="border-b border-border/60 px-5 py-4"><h2 className="text-[15px] font-semibold">{t("Centres (last 30 days)")}</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-[12.5px]">
            <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
              {["Centre", "AI checking", "Plan", "Requests", "Assessments", "Known cost", "Unknown cost", "Limits", "Budget", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h ? t(h) : ""}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-border/50">
              {rows.map((r) => (
                <tr key={r.center_id}>
                  <td className="px-4 py-3"><span className="font-medium">{r.name}</span> <span className="text-muted-foreground">{r.slug}</span></td>
                  <td className="px-4 py-3">
                    {r.enabled ? <Badge tone="green">{t(r.policy === "auto_release" ? "Auto-release" : "Mentor approval")}</Badge> : <Badge tone="neutral">{t("Off")}</Badge>}
                    {r.auto_release_allowed && r.policy !== "auto_release" && <span className="ml-1 text-[11px] text-muted-foreground">{t("auto-release allowed")}</span>}
                  </td>
                  <td className="px-4 py-3">{r.configured ? (r.effective_plan ?? t("Custom")) : <Badge tone="amber">{t("No plan")}</Badge>}
                    {r.blocked === "plan_expired" && <span className="ml-1"><Badge tone="amber">{t("Ended")}</Badge></span>}
                    {r.valid_until && <span className="block text-[11px] text-muted-foreground">{t("until {date}", { date: lastDay(r.valid_until) })}</span>}
                    {r.configured && <span className="block text-[11px] text-muted-foreground">{r.effective_features.map((f) => t(FEATURE[f] ?? f)).join(", ") || "—"}</span>}</td>
                  <td className="px-4 py-3 tabular-nums">{r.requests}</td>
                  <td className="px-4 py-3 tabular-nums">{r.assessment_requests}</td>
                  <td className="px-4 py-3 tabular-nums">{money(r.cost)}</td>
                  <td className="px-4 py-3 tabular-nums">{r.unknown_cost_requests > 0 ? <span className="text-[#9A5B1E]">{r.unknown_cost_requests}</span> : 0}</td>
                  <td className="px-4 py-3 tabular-nums">{r.effective_per_day ?? "—"} / {r.effective_per_month ?? "—"}</td>
                  <td className="px-4 py-3 tabular-nums">{r.configured && r.effective_budget_usd == null ? t("No cap") : money(r.effective_budget_usd)}
                    {Number(r.reserved_usd) > 0 && <span className="ml-1 text-[11px] text-muted-foreground">{t("{n} reserved", { n: money(r.reserved_usd) })}</span>}</td>
                  <td className="px-4 py-3 text-right">
                    <FormDialog subtle trigger={t("Limits")} title={r.name} submitLabel={t("Save")} action={saveCenterAiLimits}
                      description={t("Empty fields come from the plan. Taking back automatic release switches the centre to mentor approval.")}>
                      <input type="hidden" name="center_id" value={r.center_id} />
                      <FieldLabel label={t("Plan")} hint={t("Empty: the default plan, if there is one.")}>
                        <select name="plan_code" defaultValue={r.plan_code ?? ""} className={inputClass}>
                          <option value="">{t("Default plan")}</option>
                          {plans.map((p) => <option key={p.code} value={p.code}>{p.code} · {p.name}</option>)}
                        </select>
                      </FieldLabel>
                      <FieldLabel label={t("Plan's last day")} hint={t("Empty: no end date. After this day all paid AI stops.")}>
                        <input name="valid_until" type="date" defaultValue={lastDay(r.valid_until)} className={inputClass} />
                      </FieldLabel>
                      <label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" name="own_features" defaultChecked={r.features != null} /> {t("Use these features instead of the plan's")}</label>
                      <Features t={t} on={r.effective_features} />
                      <div className="grid grid-cols-2 gap-3">
                        <FieldLabel label={t("Assessments a day")}><input name="per_day" type="number" min={0} defaultValue={r.per_day ?? ""} className={inputClass} /></FieldLabel>
                        <FieldLabel label={t("Assessments a month")}><input name="per_month" type="number" min={0} defaultValue={r.per_month ?? ""} className={inputClass} /></FieldLabel>
                      </div>
                      <FieldLabel label={t("Monthly budget (USD)")}><input name="budget_usd" type="number" min={0} step="0.01" defaultValue={r.budget_usd ?? ""} className={inputClass} /></FieldLabel>
                      <label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" name="no_budget_cap" defaultChecked={r.no_budget_cap} /> {t("No money cap for this centre, whatever the plan says")}</label>
                      <label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" name="auto_release_allowed" defaultChecked={r.auto_release_allowed} /> {t("Allow automatic release (after calibration)")}</label>
                    </FormDialog>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border/60 px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold">{t("Model prices")}</h2>
            <p className="text-[12px] text-muted-foreground">{t("US dollars per million tokens. Without a price, a cost the provider does not report is recorded as unknown, never as zero.")}</p>
          </div>
          <FormDialog trigger={t("Add price")} title={t("Model price")} submitLabel={t("Save")} action={saveModelPrice}>
            <FieldLabel label={t("Model")} hint={t("As the provider names it, e.g. google/gemini-3.7-flash")}><input name="model" required className={inputClass} /></FieldLabel>
            <FieldLabel label={t("From")}><input name="effective_from" type="date" defaultValue={today} className={inputClass} /></FieldLabel>
            <div className="grid grid-cols-2 gap-3">
              {[["input", "Input"], ["output", "Output"], ["reasoning", "Reasoning (if different)"], ["audio", "Audio input"]].map(([k, l]) => (
                <FieldLabel key={k} label={t(l)}><input name={k} type="number" min={0} step="0.0001" required={k === "input" || k === "output"} className={inputClass} /></FieldLabel>
              ))}
            </div>
            <FieldLabel label={t("Source")} hint={t("Where the price comes from, e.g. the provider's price page and date")}><input name="source" maxLength={200} className={inputClass} /></FieldLabel>
          </FormDialog>
        </div>
        <table className="w-full text-left text-[12.5px]">
          <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
            {["Model", "From", "Input", "Output", "Reasoning", "Audio", "Source"].map((h) => <th key={h} className="px-4 py-3 font-medium">{t(h)}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-border/50">
            {(prices ?? []).length === 0 && <tr><td colSpan={7} className="px-4 py-4 text-muted-foreground">{t("No prices yet.")}</td></tr>}
            {(prices ?? []).map((p) => (
              <tr key={`${p.model}-${p.effective_from}`}>
                <td className="px-4 py-2.5 font-medium">{p.model}</td><td className="px-4 py-2.5">{p.effective_from}</td>
                <td className="px-4 py-2.5 tabular-nums">{p.input_usd_per_mtok}</td><td className="px-4 py-2.5 tabular-nums">{p.output_usd_per_mtok}</td>
                <td className="px-4 py-2.5 tabular-nums">{p.reasoning_usd_per_mtok ?? "—"}</td><td className="px-4 py-2.5 tabular-nums">{p.audio_usd_per_mtok ?? "—"}</td>
                <td className="px-4 py-2.5 text-muted-foreground">{p.source ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

/** The limit over every centre, provider and feature together, except Jamy's own library work. */
function TotalCard({ t, c }: { t: T; c: Total }) {
  const usd = (n: number) => `$${Number(n).toFixed(2)}`;
  const near = Number(c.spent_usd) >= Number(c.cap_usd) * 0.8;
  return (
    <Card className="flex items-start justify-between gap-4 p-5 text-[12.5px]">
      <div>
        <h2 className="text-[15px] font-semibold">{t("Overall AI limit")}</h2>
        <p className="mt-1 text-muted-foreground">{t("All AI of all centres together. At the limit every centre's AI stops and marking waits. Jamy's own AI below is not part of it.")}</p>
        <p className={`mt-2 tabular-nums ${near ? "text-[#9A5B1E]" : ""}`}>
          {t(c.period === "month" ? "{spent} of {cap} used this month" : "{spent} of {cap} used in all. It never starts again by itself.", { spent: usd(c.spent_usd), cap: usd(c.cap_usd) })}
        </p>
        <p className="mt-1 text-muted-foreground tabular-nums">{t("Of that, {unknown} is reserved for calls whose cost is not known, and {other} is from outside the app or deleted centres.", { unknown: usd(c.unknown_usd), other: usd(c.other_usd) })}</p>
        <p className="mt-1 text-muted-foreground">{t(c.library_on ? "AI for the Jamy library is on" : "AI for the Jamy library is off: no drafts and no recordings.")}</p>
        {c.speaking_on != null && <SpeakingSwitch t={t} which="marks" on={c.speaking_on} label={c.speaking_on ? "AI marks speaking" : "AI does not mark speaking: teachers do"}
          ask="Before switching it on: which calibration report shows that its marks can be trusted?" />}
        {c.followups_on != null && <SpeakingSwitch t={t} which="followups" on={c.followups_on} label={c.followups_on ? "AI may ask follow-up questions in a speaking test" : "AI asks no follow-up questions: the author's own are asked"}
          ask="Before switching it on: who read its questions, and how many were good?" />}
      </div>
      <div className="flex shrink-0 gap-2">
        <FormDialog subtle trigger={t("Add spending")} title={t("AI spending outside the app")} submitLabel={t("Save")} action={addOtherSpend}>
          <FieldLabel label={t("Amount (USD)")} hint={t("For example a calibration run. A minus corrects a mistake.")}>
            <input name="usd" type="number" step="0.000001" required className={inputClass} />
          </FieldLabel>
          <FieldLabel label={t("What it was for")}><input name="note" required minLength={3} maxLength={200} className={inputClass} /></FieldLabel>
        </FormDialog>
        <FormDialog subtle trigger={t("Edit")} title={t("Overall AI limit")} submitLabel={t("Save")} action={saveTotal}>
          <FieldLabel label={t("Limit (USD)")} hint={t("0 stops all AI of all centres.")}>
            <input name="cap_usd" type="number" min={0} max={1000000} step="0.01" defaultValue={c.cap_usd} required className={inputClass} />
          </FieldLabel>
          <FieldLabel label={t("Counts")}>
            <select name="period" defaultValue={c.period} className={inputClass}>
              <option value="total">{t("Everything, for ever")}</option>
              <option value="month">{t("Each month")}</option>
            </select>
          </FieldLabel>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="library_on" defaultChecked={c.library_on} /> {t("AI for the Jamy library is on")}</label>
        </FormDialog>
      </div>
    </Card>
  );
}

/** One of the two switches of 0091 and 0092. The reason goes to the audit log. */
function SpeakingSwitch({ t, which, on, label, ask }: { t: T; which: "marks" | "followups"; on: boolean; label: string; ask: string }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Badge tone={on ? "green" : "neutral"}>{t(label)}</Badge>
      <FormDialog subtle trigger={t(on ? "Switch off" : "Switch on")} title={t(label)} submitLabel={t(on ? "Switch off" : "Switch on")} action={saveSpeakingSwitch}>
        <input type="hidden" name="which" value={which} /><input type="hidden" name="on" value={String(!on)} />
        <FieldLabel label={t("Reason")} hint={t(on ? "Kept in the audit log." : ask)}><textarea name="reason" required minLength={10} maxLength={500} rows={3} className={`${inputClass} h-auto py-2`} /></FieldLabel>
      </FormDialog>
    </div>
  );
}

/** Jamy's own budget, OpenRouter's figure beside ours, and the alerts of the last week. */
function CostCard({ t, c }: { t: T; c: Costs }) {
  const usd = (n: number) => `$${Number(n).toFixed(2)}`;
  const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  return (
    <Card className="space-y-4 p-5 text-[12.5px]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold">{t("Jamy's own AI")}</h2>
          <p className="mt-1 text-muted-foreground">{t("Tests, podcasts and recordings made on these pages. When the budget is used up they stop until next month.")}</p>
          <p className="mt-2 tabular-nums">{t("{spent} of {budget} used this month, {held} reserved", { spent: usd(c.spent_usd), budget: usd(c.budget_usd), held: usd(c.held_usd) })}</p>
        </div>
        <FormDialog subtle trigger={t("Edit")} title={t("Jamy's own AI")} submitLabel={t("Save")} action={savePlatformBudget}>
          <FieldLabel label={t("Monthly budget (USD)")} hint={t("0 stops Jamy's own AI. Centres are not affected.")}>
            <input name="budget_usd" type="number" min={0} max={100000} step="0.01" defaultValue={c.budget_usd} required className={inputClass} />
          </FieldLabel>
        </FormDialog>
      </div>
      <div className="flex items-start justify-between gap-4 border-t border-border/60 pt-4">
        <div>
          <h3 className="font-semibold">{t("OpenRouter's bill")}</h3>
          {c.bill ? <>
            <p className="mt-1 tabular-nums">{t("OpenRouter counts {theirs} this month, Jamy recorded {ours} ({time}).", { theirs: usd(c.bill.month_usd), ours: usd(c.bill.recorded_usd), time: when(c.bill.checked_at) })}</p>
            {c.bill.limit_usd == null
              ? <p className="mt-1 text-[#9A5B1E]">{t("This OpenRouter key has no spending limit. Set one in OpenRouter.")}</p>
              : <p className="mt-1 text-muted-foreground">{t("Spending limit on the key: {limit}", { limit: usd(c.bill.limit_usd) })}</p>}
          </> : <p className="mt-1 text-muted-foreground">{t("Not read yet. It is read once a day.")}</p>}
          <p className="mt-1 text-muted-foreground">{t("Fish Audio: compare its usage page by hand.")}</p>
        </div>
        <form action={checkBill}><button className={buttonSecondary}>{t("Check now")}</button></form>
      </div>
      {c.alerts.length > 0 && (
        <div className="border-t border-border/60 pt-4">
          <h3 className="font-semibold">{t("Cost alerts (7 days)")}</h3>
          <ul className="mt-2 space-y-1">
            {c.alerts.map((a) => <li key={a.at + a.message} className="text-[#9A5B1E]">{when(a.at)} · {a.message}{!a.sent && <span className="text-muted-foreground"> ({t("not sent to Telegram")})</span>}</li>)}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** Create a plan, or edit one (the code cannot change). */
function PlanDialog({ t, plan }: { t: (k: string, v?: Record<string, string | number>) => string; plan?: Plan }) {
  return (
    <FormDialog subtle={!!plan} trigger={plan ? t("Edit") : t("Add plan")} title={plan ? plan.name : t("AI plan")} submitLabel={t("Save")} action={saveAiPlan}
      description={t("Changes apply to every centre on the plan from their next assessment.")}>
      <div className="grid grid-cols-2 gap-3">
        <FieldLabel label={t("Code")} hint={t("Lower-case, e.g. starter")}>
          <input name="code" required pattern="[a-z0-9_-]{1,40}" defaultValue={plan?.code} readOnly={!!plan} className={inputClass} />
        </FieldLabel>
        <FieldLabel label={t("Name")}><input name="name" required maxLength={80} defaultValue={plan?.name} className={inputClass} /></FieldLabel>
        <FieldLabel label={t("Assessments a day")}><input name="per_day" type="number" min={0} required defaultValue={plan?.assessments_per_day} className={inputClass} /></FieldLabel>
        <FieldLabel label={t("Assessments a month")}><input name="per_month" type="number" min={0} required defaultValue={plan?.assessments_per_month} className={inputClass} /></FieldLabel>
      </div>
      <Features t={t} on={plan?.features ?? ["assessment"]} />
      <FieldLabel label={t("Monthly budget (USD)")} hint={t("Empty only with no money cap.")}>
        <input name="budget_usd" type="number" min={0} step="0.01" defaultValue={plan?.monthly_budget_usd ?? ""} className={inputClass} />
      </FieldLabel>
      <label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" name="no_budget_cap" defaultChecked={plan?.no_budget_cap} /> {t("No money cap")}</label>
    </FormDialog>
  );
}
