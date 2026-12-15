import { getPlatformContext } from "@/lib/auth/platform";
import { Badge, Card, inputClass } from "@/components/ui/primitives";
import { FieldLabel } from "@/components/ui/dialog";
import { FormDialog } from "@/components/workspace/form-dialog";
import { todayISO } from "@/lib/dates";
import { saveCenterAiLimits, saveModelPrice } from "./actions";

export const metadata = { title: "Jamy AI" };

type Row = {
  center_id: string; name: string; slug: string; enabled: boolean; policy: string; plan_code: string | null;
  per_day: number | null; per_month: number | null; budget_usd: number | null; no_budget_cap: boolean; auto_release_allowed: boolean;
  requests: number; assessment_requests: number; cost: number; unknown_cost_requests: number;
};

/**
 * Jamy admins: every centre's AI use over 30 days, its limits and budget
 * (empty = the platform default), whether it may release AI results
 * automatically, and the model prices costs are computed from. Only Jamy
 * admins see this page; the database checks it again on every change.
 */
export default async function PlatformAiPage() {
  const { supabase, t } = await getPlatformContext();
  const today = todayISO();
  const from = new Date(`${today}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 29);
  const [{ data: usage }, { data: defaults }, { data: prices }] = await Promise.all([
    supabase.rpc("platform_ai_usage", { p_from: from.toISOString().slice(0, 10), p_to: today }),
    supabase.from("ai_limit_defaults").select("*").maybeSingle(),
    supabase.from("ai_model_prices").select("model, effective_from, input_usd_per_mtok, output_usd_per_mtok, reasoning_usd_per_mtok, audio_usd_per_mtok, source")
      .order("model").order("effective_from", { ascending: false }),
  ]);
  const rows = (usage ?? []) as Row[];
  const d = defaults as { assessments_per_day: number; assessments_per_month: number; monthly_budget_usd: number | null; max_attempts: number;
    audio_retention_days: number; text_retention_days: number } | null;
  const money = (n: number | null | undefined) => (n == null ? "—" : `$${Number(n).toFixed(2)}`);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.03em]">{t("Jamy AI")}</h1>
        <p className="mt-1 max-w-[720px] text-[13.5px] text-muted-foreground">
          {t("AI use and limits per centre. Empty limits use the platform defaults. Allow automatic release only after a centre's AI marks were checked against its mentors' marks (scripts/assessment-calibration.mjs).")}
        </p>
      </div>

      {d && (
        <Card className="p-5 text-[12.5px]">
          <h2 className="text-[15px] font-semibold">{t("Platform defaults")}</h2>
          <p className="mt-2 text-muted-foreground">
            {t("{day} assessments a day, {month} a month, budget {budget} a month, {tries} tries per job. Recordings kept {audio} days, AI texts {text} days.", {
              day: d.assessments_per_day, month: d.assessments_per_month, budget: money(d.monthly_budget_usd), tries: d.max_attempts,
              audio: d.audio_retention_days, text: d.text_retention_days,
            })}
          </p>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="border-b border-border/60 px-5 py-4"><h2 className="text-[15px] font-semibold">{t("Centres (last 30 days)")}</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-[12.5px]">
            <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
              {["Centre", "AI checking", "Requests", "Assessments", "Known cost", "Unknown cost", "Limits", "Budget", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h ? t(h) : ""}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-border/50">
              {rows.map((r) => (
                <tr key={r.center_id}>
                  <td className="px-4 py-3"><span className="font-medium">{r.name}</span> <span className="text-muted-foreground">{r.slug}</span>{r.plan_code && <span className="ml-1 text-muted-foreground">· {r.plan_code}</span>}</td>
                  <td className="px-4 py-3">
                    {r.enabled ? <Badge tone="green">{t(r.policy === "auto_release" ? "Auto-release" : "Mentor approval")}</Badge> : <Badge tone="neutral">{t("Off")}</Badge>}
                    {r.auto_release_allowed && r.policy !== "auto_release" && <span className="ml-1 text-[11px] text-muted-foreground">{t("auto-release allowed")}</span>}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{r.requests}</td>
                  <td className="px-4 py-3 tabular-nums">{r.assessment_requests}</td>
                  <td className="px-4 py-3 tabular-nums">{money(r.cost)}</td>
                  <td className="px-4 py-3 tabular-nums">{r.unknown_cost_requests > 0 ? <span className="text-[#9A5B1E]">{r.unknown_cost_requests}</span> : 0}</td>
                  <td className="px-4 py-3 tabular-nums">{r.per_day ?? "—"} / {r.per_month ?? "—"}</td>
                  <td className="px-4 py-3 tabular-nums">{r.no_budget_cap ? t("No cap") : money(r.budget_usd)}</td>
                  <td className="px-4 py-3 text-right">
                    <FormDialog subtle trigger={t("Limits")} title={r.name} submitLabel={t("Save")} action={saveCenterAiLimits}
                      description={t("Empty fields use the platform defaults. Taking back automatic release switches the centre to mentor approval.")}>
                      <input type="hidden" name="center_id" value={r.center_id} />
                      <FieldLabel label={t("Plan")} hint={t("For the future subscription tiers, e.g. starter, pro.")}><input name="plan_code" defaultValue={r.plan_code ?? ""} maxLength={40} className={inputClass} /></FieldLabel>
                      <div className="grid grid-cols-2 gap-3">
                        <FieldLabel label={t("Assessments a day")}><input name="per_day" type="number" min={0} defaultValue={r.per_day ?? ""} className={inputClass} /></FieldLabel>
                        <FieldLabel label={t("Assessments a month")}><input name="per_month" type="number" min={0} defaultValue={r.per_month ?? ""} className={inputClass} /></FieldLabel>
                      </div>
                      <FieldLabel label={t("Monthly budget (USD)")}><input name="budget_usd" type="number" min={0} step="0.01" defaultValue={r.budget_usd ?? ""} className={inputClass} /></FieldLabel>
                      <label className="flex items-center gap-2 text-[12.5px]"><input type="checkbox" name="no_budget_cap" defaultChecked={r.no_budget_cap} /> {t("No money cap for this centre")}</label>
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
