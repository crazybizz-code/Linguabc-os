import Link from "next/link";
import { Building2, BookOpen, ShieldCheck, ChevronRight, Check, Minus } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Card, PageHeader } from "@/components/ui/primitives";
import { CentreSettings } from "./centre-name";
import { DiscountRuleForm } from "./discount-rules";
import { WeeklyReportSwitch } from "./weekly-report";
import { YourData } from "./your-data";
import { AssessmentSwitch } from "./ai-assessment";
import { CENTER_TZ, todayISO } from "@/lib/dates";
import { CardTable } from "@/components/ui/card-table";

export const metadata = { title: "Settings" };

const ROLES = ["Owner", "Administrator", "Academic manager", "Mentor"] as const;
// What each role can do; enforced in the database (RLS and checked functions), shown here for reference.
const ACCESS: [string, boolean[]][] = [
  ["Centre settings and owners", [true, false, false, false]],
  ["Invite administrators", [true, false, false, false]],
  ["Invite mentors, students and parents", [true, true, false, false]],
  ["Payments, invoices and reports", [true, true, false, false]],
  ["Add and edit students and parents", [true, true, false, false]],
  ["Groups, courses and schedules", [true, true, true, false]],
  ["Homework, mocks and progress — all groups (owner and administrator read only)", [true, true, true, false]],
  ["Mark work and enter mock scores (mentors: own groups)", [false, false, true, true]],
  ["Approve homework written by mentors", [false, false, true, false]],
  ["AI marking settings", [true, false, true, false]],
  ["Run mocks on the day: attendance and incidents (mentors: own groups)", [false, true, true, true]],
  ["Give or take coins by hand (when the owner allows)", [false, false, true, false]],
  ["Student records, homework and attendance — own groups", [true, true, true, true]],
];

/** Centre identity, roles and the defaults every module inherits. */
export default async function SettingsPage() {
  const { supabase, workspace, isAdmin, can, t } = await requireAccess("/settings");
  const { data: centre } = await supabase.from("centers").select("name, slug, timezone, currency, created_at, weekly_report, phone, address").eq("id", workspace.centerId).single();
  const owner = workspace.role === "owner";
  const adminish = workspace.role === "owner" || workspace.role === "admin";
  const today = todayISO();
  const since = new Date(`${today}T12:00:00Z`);
  since.setUTCDate(since.getUTCDate() - 29);
  const [{ data: aiSettings }, { data: aiStats }] = await Promise.all([
    supabase.rpc("assessment_settings", { p_center: workspace.centerId }),
    supabase.rpc("assessment_stats", { p_center: workspace.centerId, p_from: since.toISOString().slice(0, 10), p_to: today }),
  ]);
  const ai = (aiSettings ?? {}) as { enabled?: boolean; policy?: "mentor_approval" | "auto_release"; auto_release_allowed?: boolean; per_day?: number; per_month?: number;
    budget_usd?: number | null; used_today?: number; used_month?: number; spent_month_usd?: number; unknown_cost_month?: number; held?: number;
    plan_code?: string | null; plan_name?: string | null; configured?: boolean; reserved_usd?: number };
  const st = (aiStats ?? {}) as Record<string, number | null>;
  const { data: discounts } = workspace.role === "owner" || workspace.role === "admin"
    ? await supabase.from("discount_rules").select("id, name, percent, reason, active").eq("center_id", workspace.centerId).order("name")
    : { data: null };


  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Configuration")} title={t("Settings")} description={t("Centre identity, branches, roles and the defaults every module inherits.")} />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("Centre")}</h2>
          <div className="mt-3"><CentreSettings canEdit={owner} c={{ name: centre?.name ?? workspace.centerName, phone: centre?.phone ?? null, address: centre?.address ?? null, timezone: centre?.timezone ?? "Asia/Tashkent" }} /></div>
          <dl className="mt-4 divide-y divide-border/60 text-[12.5px]">
            {[[t("Centre code"), centre?.slug ?? "—"], [t("Time zone"), centre?.timezone ?? "Asia/Tashkent"], [t("Currency"), centre?.currency ?? "UZS"],
              [t("On Jamy since"), centre ? new Date(centre.created_at).toLocaleDateString("en-GB", { timeZone: CENTER_TZ, day: "numeric", month: "short", year: "numeric" }) : "—"]].map(([k, v]) => (
              <div key={k} className="flex justify-between py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
        </Card>
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("Structure")}</h2>
          <ul className="mt-2 divide-y divide-border/60">
            {[["/branches", Building2, t("Branches and rooms"), t("Locations, their rooms and capacity")],
              ["/groups?tab=courses", BookOpen, t("Courses"), t("Programmes, levels and default monthly fees")],
              ["/staff", ShieldCheck, t("Staff and roles"), t("Invite people and choose what they can reach")]].map(([href, Icon, title, hint]) => {
              const I = Icon as typeof Building2;
              return (
                <li key={href as string}><Link href={href as string} className="flex items-center gap-3 py-3 hover:underline">
                  <I className="h-4 w-4 text-[#3B4A42]" /><span className="flex-1"><span className="block text-[13px] font-medium">{title as string}</span><span className="text-[11.5px] text-muted-foreground">{hint as string}</span></span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </Link></li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="text-[15px] font-semibold">{t("AI homework checking")}</h2>
        <p className="mb-3 text-[12px] text-muted-foreground">{t("Written and spoken answers are marked with IELTS-style bands, criteria and corrections. Multiple-choice answers are always marked by the answer key.")}</p>
        <div className="grid gap-5 lg:grid-cols-2">
          <AssessmentSwitch enabled={!!ai.enabled} policy={ai.policy ?? "mentor_approval"} autoAllowed={!!ai.auto_release_allowed} canChange={can("assessment_settings")} />
          <dl className="divide-y divide-border/60 text-[12.5px]">
            {([
              [t("Checked by AI (30 days)"), st.ai_assessed ?? 0],
              [t("Released automatically"), st.released_auto ?? 0],
              [t("Approved by a mentor"), st.released_approved ?? 0],
              [t("Changed by a mentor"), Number(st.released_override ?? 0) + Number(st.overrides_after_release ?? 0)],
              [t("Marked by hand"), st.released_manual ?? 0],
              [t("Sent to a mentor with a warning"), st.ai_flagged ?? 0],
              [t("Average time to a result"), st.processing_seconds_avg != null ? t("{n} min", { n: Math.max(1, Math.round(Number(st.processing_seconds_avg) / 60)) }) : "—"],
              [t("Mentor time saved (estimate)"), t("{n} h", { n: Math.round(Number(st.minutes_saved_estimate ?? 0) / 6) / 10 })],
              ...(adminish ? [
                [t("AI plan"), ai.configured ? (ai.plan_name ?? t("Custom limits")) : t("None yet: written and spoken work goes to teachers. Ask Jamy to choose a plan.")],
                [t("Used today / daily limit"), `${ai.used_today ?? 0} / ${ai.per_day ?? "—"}`],
                [t("Used this month / monthly limit"), `${ai.used_month ?? 0} / ${ai.per_month ?? "—"}`],
                [t("AI spend this month"), `$${Number(ai.spent_month_usd ?? 0).toFixed(2)}${ai.budget_usd != null ? ` / $${Number(ai.budget_usd).toFixed(2)}` : ""}${Number(ai.reserved_usd ?? 0) > 0 ? ` · ${t("{n} reserved for work in progress", { n: `$${Number(ai.reserved_usd).toFixed(2)}` })}` : ""}${ai.unknown_cost_month ? ` · ${t("{n} with unknown cost", { n: ai.unknown_cost_month })}` : ""}`],
                [t("Waiting for a limit"), ai.held ?? 0],
              ] : []),
            ] as [string, string | number][]).map(([k, v]) => (
              <div key={k} className="flex justify-between py-2"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium tabular-nums">{v}</dd></div>
            ))}
          </dl>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-border/60 px-5 py-4">
          <h2 className="text-[15px] font-semibold">{t("Roles and access")}</h2>
          <p className="text-[12px] text-muted-foreground">{t("The database enforces these rules; hiding a page does not grant or remove access.")}</p>
        </div>
        <div className="overflow-x-auto">
          <CardTable className="w-full min-w-[640px] text-left text-[12.5px]">
            <thead><tr className="border-b border-border/60 text-[10.5px] uppercase tracking-[0.1em] text-[#5F6B66]">
              <th className="px-5 py-3 font-medium" />{ROLES.map((r) => <th key={r} className="px-4 py-3 text-center font-medium">{t(r)}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-border/50">
              {ACCESS.map(([what, can]) => (
                <tr key={what}><td className="px-5 py-2.5">{t(what)}</td>
                  {can.map((c, i) => <td key={i} className="px-4 py-2.5 text-center">{c ? <Check className="mx-auto h-4 w-4 text-[#3F6B4A]" /> : <Minus className="mx-auto h-4 w-4 text-muted-foreground/50" />}</td>)}
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-[15px] font-semibold">{t("Automatic messages")}</h2>
        <ul className="mt-2 space-y-1.5 text-[12.5px] text-[#3B4A42]">
          <li>· {t("Payment reminders: 3 days before a fee is due, then weekly while it is overdue, at 09:00 Tashkent time.")}</li>
          <li>· {t("Families hear about new invoices, payments, absences, new homework, mock results and lesson changes as they happen.")}</li>
          <li>· {t("Invitation links work for 14 days; staff can send a new link at any time.")}</li>
        </ul>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
          <div><p className="text-[13px] font-medium">{t("Weekly report to parents")}</p>
            <p className="text-[12px] text-muted-foreground">{t("Saturdays at 10:00: lessons attended, homework handed in, coins and this week's mock result for each child.")}</p></div>
          <WeeklyReportSwitch on={centre?.weekly_report ?? true} canChange={owner} />
        </div>
      </Card>
      {discounts && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border/60 px-5 py-3.5">
            <div><h2 className="text-[15px] font-semibold">{t("Discounts")}</h2>
              <p className="text-[12px] text-muted-foreground">{t("Named discounts staff can pick when changing a student's fee.")}</p></div>
            {owner && <DiscountRuleForm />}
          </div>
          {discounts.length === 0 ? <p className="p-5 text-[12.5px] text-muted-foreground">{owner ? t("No discounts yet. Add the ones your centre gives, for example a second child or a teacher's child.") : t("The owner has not added any discounts yet.")}</p> : (
            <ul className="divide-y divide-border/50">
              {discounts.map((d) => (
                <li key={d.id} className={`flex items-center justify-between gap-3 px-5 py-2.5 ${d.active ? "" : "opacity-60"}`}>
                  <span className="text-[13px]"><span className="font-medium">{d.name}</span> · {Number(d.percent)}%{d.active ? "" : ` · ${t("hidden")}`}</span>
                  {owner && <DiscountRuleForm rule={{ ...d, percent: Number(d.percent) }} />}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {isAdmin && (
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold">{t("Online payments")}</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{t("Coming soon")}</span>
          </div>
          <p className="mt-1 text-[12.5px] text-muted-foreground">{t("Parents will pay invoices with Payme and Click from their portal and the Telegram bot. Jamy connects the payment systems for you: there is nothing to set up.")}</p>
        </Card>
      )}
      {isAdmin && <YourData owner={owner} t={t} />}
    </div>
  );
}
