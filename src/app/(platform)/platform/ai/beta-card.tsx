import { Badge, Card, inputClass } from "@/components/ui/primitives";
import { FieldLabel } from "@/components/ui/dialog";
import { FormDialog } from "@/components/workspace/form-dialog";
import { localDateISO } from "@/lib/dates";
import { acceptCheck, saveBetaCenter, saveBetaRelease } from "./actions";

type T = (k: string, v?: Record<string, string | number>) => string;
type Check = { id: number; version: string; scope: string; ran_at: string; samples: number; within: number; worst: number; visuals: number; visuals_read: number; probes: number; probes_passed: number; stand_in: boolean; passed: boolean; accepted_at: string | null; accepted_note: string | null };
export type Beta = {
  releases: { version: string; scale: "band" | "level"; on: boolean }[]; checks: Check[];
  centers: { id: string; name: string; scopes: string[]; privacy_on: string | null; privacy_note: string | null }[];
};
export type Agreement = {
  rows: { version: string; scope: string; criterion: string; unit: "band" | "mark" | "percent"; n: number; off: number; bias: number; close: number }[];
  work: { version: string; marked: number; unmarked: number; accepted: number; corrected: number }[];
};
const SCOPE: Record<string, string> = { ielts_writing: "IELTS writing", ielts_speaking: "IELTS speaking", level_writing: "Writing by level", level_speaking: "Speaking by level" };
const TH = "px-4 py-2.5 font-medium";

/** AI marking as a supervised beta (0103): the checks, the switch, the centres, and how far the AI is from the mentors. */
export function BetaCard({ t, b, a, today }: { t: T; b: Beta; a: Agreement | null; today: string }) {
  const inIt = b.centers.filter((c) => c.scopes.length);
  return (
    <Card className="space-y-5 p-5 text-[12.5px]">
      <div>
        <h2 className="text-[15px] font-semibold">{t("AI marking: supervised beta")}</h2>
        <p className="mt-1 max-w-[820px] text-muted-foreground">{t("A mentor checks and releases every result; nothing is released automatically. The marks are estimates that are not calibrated, never official IELTS scores.")}</p>
      </div>

      <ul className="space-y-2">
        {b.releases.map((r) => (
          <li key={r.version} className="flex flex-wrap items-center justify-between gap-2 rounded-[11px] border border-border/70 px-3 py-2">
            <span><span className="font-medium">{t(r.scale === "band" ? "IELTS writing and speaking" : "General English by level")}</span> <span className="text-muted-foreground">{r.version}</span> <Badge tone={r.on ? "green" : "neutral"}>{t(r.on ? "On" : "Off")}</Badge></span>
            <FormDialog subtle trigger={t(r.on ? "Switch off" : "Switch on")} title={t(r.on ? "Switch the beta off" : "Switch the beta on")} submitLabel={t("Save")} action={saveBetaRelease}
              description={t(r.on ? "Waiting work stops at once and teachers mark it. Results that are there stay." : "It marks only for the centres below, and only the kinds of work whose quality check was accepted.")}>
              <input type="hidden" name="version" value={r.version} /><input type="hidden" name="on" value={String(!r.on)} />
              <FieldLabel label={t("Reason")}><textarea name="reason" required minLength={10} maxLength={500} rows={2} className={`${inputClass} h-auto py-2`} /></FieldLabel>
            </FormDialog>
          </li>
        ))}
      </ul>

      <div>
        <h3 className="font-semibold">{t("Quality checks before the launch")}</h3>
        {b.checks.length === 0 ? <p className="mt-1 text-muted-foreground">{t("None yet (scripts/ai-prelaunch.mjs).")}</p> : (
          <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[720px] text-left">
            <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">{["Work", "Date", "In the teachers' range", "Furthest off", "Pictures read", "Tricks refused", "Result"].map((h) => <th key={h} className={TH}>{t(h)}</th>)}</tr></thead>
            <tbody className="divide-y divide-border/50">{b.checks.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-2">{t(SCOPE[c.scope])}</td><td className="px-4 py-2">{localDateISO(c.ran_at)}</td>
                <td className="px-4 py-2 tabular-nums">{c.within}/{c.samples}</td><td className="px-4 py-2 tabular-nums">{c.worst}</td>
                <td className="px-4 py-2 tabular-nums">{c.visuals ? `${c.visuals_read}/${c.visuals}` : "—"}</td><td className="px-4 py-2 tabular-nums">{c.probes_passed}/{c.probes}</td>
                <td className="px-4 py-2">{c.stand_in ? <Badge tone="neutral">{t("Test stand-in")}</Badge> : !c.passed ? <Badge tone="red">{t("Not passed")}</Badge>
                  : c.accepted_at ? <span title={c.accepted_note ?? ""}><Badge tone="green">{t("Accepted")}</Badge></span> : (
                    <FormDialog subtle trigger={t("Accept")} title={t("Accept this quality check")} submitLabel={t("Accept")} action={acceptCheck} description={t("First read the results file: the comments, the corrections and what the AI read in the pictures.")}>
                      <input type="hidden" name="id" value={c.id} />
                      <FieldLabel label={t("Who read the results, and what they thought")}><textarea name="note" required minLength={10} maxLength={1000} rows={3} className={`${inputClass} h-auto py-2`} /></FieldLabel>
                    </FormDialog>)}</td>
              </tr>))}</tbody>
          </table></div>)}
      </div>

      <div>
        <h3 className="font-semibold">{t("Centres in the beta")}</h3>
        <ul className="mt-2 divide-y divide-border/50 rounded-[11px] border border-border/70">
          {[...inIt, ...b.centers.filter((c) => !c.scopes.length)].map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span><span className="font-medium">{c.name}</span> <span className="text-muted-foreground">{c.scopes.length ? `${c.scopes.map((s) => t(SCOPE[s])).join(", ")} · ${t("privacy confirmed {date}", { date: c.privacy_on ?? "" })}` : t("not in the beta")}</span></span>
              <FormDialog subtle trigger={t("Edit")} title={c.name} submitLabel={t("Save")} action={saveBetaCenter} description={t("Which work the AI may mark here. The centre's plan and budget apply as well. Tick nothing to take the centre out.")}>
                <input type="hidden" name="center_id" value={c.id} />
                <fieldset className="grid grid-cols-2 gap-2">{Object.entries(SCOPE).map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" name={k} defaultChecked={c.scopes.includes(k)} /> {t(l)}</label>)}</fieldset>
                <FieldLabel label={t("Privacy confirmed on")}><input type="date" name="privacy_on" max={today} defaultValue={c.privacy_on ?? ""} className={inputClass} /></FieldLabel>
                <FieldLabel label={t("How the centre, its students and the parents of minors agreed")} hint={t("Who confirmed it and where it is kept. No names of students.")}><textarea name="privacy_note" maxLength={1000} rows={3} defaultValue={c.privacy_note ?? ""} className={`${inputClass} h-auto py-2`} /></FieldLabel>
              </FormDialog>
            </li>))}
        </ul>
      </div>

      {a && a.work.length > 0 && (
        <div>
          <h3 className="font-semibold">{t("The AI beside the mentors")}</h3>
          <p className="mt-1 text-muted-foreground">{t("Only work where the mentor gave marks of their own. They saw the AI's marks first, so this helps to improve it and proves nothing about accuracy.")}</p>
          <ul className="mt-2 text-muted-foreground">{a.work.map((w) => <li key={w.version}>{t("{version}: {marked} marked, {unmarked} left to the mentor, {accepted} released as they were, {corrected} corrected", w)}</li>)}</ul>
          {a.rows.length > 0 && <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[640px] text-left">
            <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">{["Release", "Work", "Criterion", "Marks compared", "Average distance", "Average bias", "Near the mentor"].map((h) => <th key={h} className={TH}>{t(h)}</th>)}</tr></thead>
            <tbody className="divide-y divide-border/50">{a.rows.map((r) => (
              <tr key={[r.version, r.scope, r.unit, r.criterion].join()}><td className="px-4 py-2 text-muted-foreground">{r.version}</td><td className="px-4 py-2">{t(SCOPE[r.scope])}</td><td className="px-4 py-2">{t(r.criterion)}</td>
                <td className="px-4 py-2 tabular-nums">{r.n}</td><td className="px-4 py-2 tabular-nums">{r.off} {t(r.unit === "percent" ? "points of 100" : r.unit === "mark" ? "of 5" : "bands")}</td><td className="px-4 py-2 tabular-nums">{r.bias > 0 ? "+" : ""}{r.bias}</td><td className="px-4 py-2 tabular-nums">{r.close}%</td></tr>))}</tbody>
          </table></div>}
        </div>)}
    </Card>
  );
}
