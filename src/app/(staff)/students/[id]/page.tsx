import { practiceNotes, rawAndBand } from "@/lib/practice-band";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowUpRight, ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { siteUrl } from "@/lib/supabase/config";
import { inviteCodes } from "@/lib/invite-codes";
import { Avatar, Badge, Card, Progress, buttonPrimary, buttonSecondary, cn, formatUZS, prettyNumbers, type Tone } from "@/components/ui/primitives";
import { InviteLink } from "../../staff/invite-staff";
import { RecordPayment } from "../../payments/record-payment";
import { RefundPayment } from "../../payments/refund-payment";
import { VoidInvoice } from "../../payments/void-invoice";
import { CreditInvoice, UndoCredit } from "../../payments/credit-invoice";
import { CREDIT_REASONS } from "@/lib/credits";
import { EnrollExisting } from "./enroll-existing";
import type { GroupOption } from "../add-student";
import { inviteParentLogin, inviteStudentLogin } from "../../actions";
import { LoginInvite } from "./login-invite";
import { createAdminClient } from "@/lib/supabase/admin";
import { ReplacePassword } from "./replace-password";
import { LoginMaker } from "../login-maker";
import { ResetPassword } from "./reset-password";
import { ChangeFee } from "./change-fee";
import { BillingPlan } from "./billing-plan";
import { EndEnrollment } from "./end-enrollment";
import { invoiceLabel } from "@/lib/billing";
import { localDateISO, nowMs, todayISO } from "@/lib/dates";
import { EditStudent, GuardianForm, MoveGroup } from "./manage";
import { ParentComment } from "./parent-comment";
import { intlLocale } from "@/i18n";
import { loadProgress } from "@/lib/progress";
import { ProgressView } from "@/components/progress/progress-view";
import { ScrollTabs } from "@/components/ui/scroll-tabs";

export const metadata = { title: "Student" };
const TZ = "Asia/Tashkent";
const TABS = ["overview", "progress", "attendance", "payments", "parent"] as const;
const PAY_TONE: Record<string, Tone> = { paid: "green", partial: "amber", pending: "amber", overdue: "red", void: "neutral" };
const ATT_TONE: Record<string, Tone> = { present: "green", late: "amber", absent: "red", excused: "neutral" };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const METHOD_LABEL: Record<string, string> = { cash: "Cash", card: "Card", bank_transfer: "Bank transfer", click: "Click", payme: "Payme", uzum: "Uzum" };

export default async function StudentPage({ params, searchParams }: PageProps<"/students/[id]">) {
  const { id } = await params;
  const { tab: rawTab } = await searchParams;
  const { supabase, isAdmin, workspace, t, locale } = await requireAccess("/students/[id]");
  const isOwner = workspace.role === "owner";
  const L = intlLocale(locale);
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(L, { timeZone: TZ, day: "numeric", month: "short", year: "numeric" });
  const fmtDT = (iso: string) => new Date(iso).toLocaleString(L, { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const { data: student } = await supabase.from("students").select("*, branches(name), memberships!students_membership_id_center_id_fkey(id, status, invite_expires_at, user_id)").eq("id", id).maybeSingle();
  if (!student) notFound();
  const tabs = TABS.filter((t) => t !== "payments" || isAdmin);
  const tab = (tabs as readonly string[]).includes(String(rawTab)) ? (rawTab as (typeof TABS)[number]) : "overview";

  const comments = tab === "parent"
    ? await supabase.from("student_comments").select("id, body, created_at, memberships(full_name)").eq("student_id", id).order("created_at", { ascending: false }).limit(30)
    : { data: [] as { id: string; body: string; created_at: string; memberships: { full_name: string } | null }[] };
  const [overview, enrollments, guardians, attendance, activities, mock, invoices, payments, voided, credits, groupsList, branchList, codes] = await Promise.all([
    supabase.from("student_overview").select("*").eq("id", id).maybeSingle(),
    supabase.from("enrollments").select("id, group_id, start_date, monthly_fee, discount_percent, due_day, status, billing_mode, plan_price, package_lessons, instalments, groups(name, mentor_id, course_id, courses(name))").eq("student_id", id).order("start_date", { ascending: false }),
    supabase.from("guardians").select("id, full_name, phone, relationship, is_primary, membership_id, memberships!guardians_membership_id_center_id_fkey(id, status, invite_expires_at)").eq("student_id", id),
    supabase.from("attendance_records").select("id, status, note, lessons(starts_at, groups(name))").eq("student_id", id).order("marked_at", { ascending: false }).limit(60),
    supabase.from("activities").select("id, type, title, detail, occurred_at").eq("student_id", id).order("occurred_at", { ascending: false }).limit(20),
    supabase.from("mock_result_scores").select("reading_band, listening_band, writing_band, speaking_band, overall_band, overall_score, cefr_level, reading_raw, reading_total, reading_course, listening_raw, listening_total, reading_score, listening_score, writing_score, speaking_score").eq("student_id", id).eq("status", "completed").order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    isAdmin ? supabase.from("invoice_balances").select("*").eq("student_id", id).order("period", { ascending: false }) : Promise.resolve({ data: null }),
    isAdmin ? supabase.from("payments").select("id, kind, amount, method, receipt_no, paid_at, invoice_id, refund_of, note").eq("student_id", id).order("paid_at", { ascending: false }) : Promise.resolve({ data: null }),
    isAdmin ? supabase.from("invoices").select("id, void_reason").eq("student_id", id).eq("status", "void") : Promise.resolve({ data: null }),
    isAdmin ? supabase.from("invoice_credits").select("id, invoice_id, amount, reason, note, reverses, at").eq("student_id", id).order("at") : Promise.resolve({ data: null }),
    isAdmin ? supabase.from("groups").select("id, name").eq("center_id", student.center_id).eq("status", "active").order("name") : Promise.resolve({ data: null }),
    isAdmin ? supabase.from("branches").select("id, name").eq("center_id", student.center_id).order("name") : Promise.resolve({ data: null }),
    isAdmin ? inviteCodes(supabase, student.center_id) : new Map<string, string>(),
  ]);
  // the conversation with this student and their parents, when this role is in it (0086)
  const chat = await supabase.from("chat_threads").select("id").eq("student_id", id).maybeSingle();
  const voidReason = new Map((voided.data ?? []).map((v) => [v.id, v.void_reason]));
  const undone = new Set((credits.data ?? []).filter((c) => c.reverses).map((c) => c.reverses!));
  const creditsOf = new Map<string, NonNullable<typeof credits.data>>();
  (credits.data ?? []).forEach((c) => !c.reverses && creditsOf.set(c.invoice_id, [...(creditsOf.get(c.invoice_id) ?? []), c]));
  const creditReason = new Map<string, string>(CREDIT_REASONS);
  const refundedOf = new Map<string, number>();
  (payments.data ?? []).forEach((p) => p.kind === "refund" && p.refund_of && refundedOf.set(p.refund_of, (refundedOf.get(p.refund_of) ?? 0) + Number(p.amount)));

  const active = (enrollments.data ?? []).find((e) => e.status === "active");
  const [presets, siblings] = isAdmin ? await Promise.all([
    supabase.from("discount_rules").select("id, name, percent, reason").eq("active", true).order("name"),
    supabase.rpc("student_siblings", { p_student: id }),
  ]) : [{ data: [] }, { data: [] }];
  // lessons left on each active package (owner and admin only)
  const packageLeft = new Map<string, { used: number; covered: number; lessons_left: number }>();
  if (isAdmin) {
    await Promise.all((enrollments.data ?? []).filter((e) => e.status === "active" && e.billing_mode === "package").map(async (e) => {
      const { data } = await supabase.rpc("package_balance", { p_enrollment: e.id });
      if (data?.[0]) packageLeft.set(e.id, data[0]);
    }));
  }
  const planText = (e: NonNullable<typeof active>) => e.billing_mode === "package"
    ? t("{lessons} lessons for {price}", { lessons: e.package_lessons ?? 0, price: formatUZS(Number(e.plan_price)) })
      + (packageLeft.get(e.id) ? ` · ${t("{n} left", { n: packageLeft.get(e.id)!.lessons_left })}` : "")
    : e.billing_mode === "course"
      ? t("course {price} in {n} payment(s)", { price: formatUZS(Number(e.plan_price)), n: e.instalments ?? 1 })
      : formatUZS(e.monthly_fee);
  // Groups this student could join: active, and not already theirs.
  let joinable: GroupOption[] = [];
  if (isAdmin) {
    const [gs, cs] = await Promise.all([
      supabase.from("group_overview").select("id, name, course_id, capacity, student_count").eq("center_id", student.center_id).eq("status", "active").order("name"),
      supabase.from("courses").select("id, name, default_monthly_fee").eq("center_id", student.center_id),
    ]);
    const mine = new Set((enrollments.data ?? []).filter((e) => e.status === "active").map((e) => e.group_id));
    const course = new Map((cs.data ?? []).map((c) => [c.id, c]));
    joinable = (gs.data ?? []).filter((g) => !mine.has(g.id!)).map((g) => ({
      id: g.id!, name: g.name!, courseName: course.get(g.course_id!)?.name ?? "",
      fee: Number(course.get(g.course_id!)?.default_monthly_fee ?? 0),
      seatsLeft: g.capacity == null ? null : Math.max(0, g.capacity - (g.student_count ?? 0)),
    }));
  }
  const todayLocal = new Date().toLocaleDateString("en-CA", { timeZone: TZ });
  const groupId = active?.group_id;
  const [mentor, nextLesson] = await Promise.all([
    active?.groups?.mentor_id ? supabase.from("memberships").select("full_name").eq("id", active.groups.mentor_id).maybeSingle() : Promise.resolve({ data: null }),
    groupId ? supabase.from("lessons").select("starts_at").eq("group_id", groupId).eq("status", "scheduled").gt("starts_at", new Date().toISOString()).order("starts_at").limit(1).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  const o = overview.data;
  const att = o?.attendance_pct == null ? null : Number(o.attendance_pct);
  const academic = att == null ? ["New", "neutral"] : att < 75 ? ["At risk", "red"] : att < 85 ? ["Needs attention", "amber"] : ["On track", "green"];
  const latestInvoice = (invoices.data ?? [])[0];
  const primary = (guardians.data ?? []).find((g) => g.is_primary) ?? (guardians.data ?? [])[0];
  const studentLogin = student.memberships;
  // The number they typed when they joined. "Contact phone" is the centre's own contact number, and
  // stays so: staff call it to make sure who is asking for a new password.
  const loginPhone = isAdmin && studentLogin?.status === "active" && studentLogin.user_id
    ? (await createAdminClient()?.from("profiles").select("phone").eq("id", studentLogin.user_id).maybeSingle())?.data?.phone ?? null : null;
  // a login that Jamy made (0115): what it is called, and whether its password is still the temporary one
  const { data: made } = isAdmin ? await supabase.from("student_logins").select("login, must_change, temp_expires_at, user_id, delivered_at").eq("student_id", id).maybeSingle() : { data: null };
  const ours = made?.user_id ? made : null;
  const course = active?.groups?.courses?.name;

  return (
    <div className="space-y-5">
      <Link href="/students" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Students")}</Link>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="scale-[1.6] origin-left pr-6"><Avatar name={student.full_name} /></span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[24px] font-semibold tracking-[-0.03em]">{student.full_name}</h1>
                <Badge tone={student.status === "active" ? "green" : "neutral"}>{t(cap(student.status))}</Badge>
                <Badge tone={academic[1] as Tone}>{t(academic[0])}</Badge>
              </div>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                {[course, active?.groups?.name, mentor.data?.full_name, student.branches?.name && t("{name} branch", { name: student.branches.name })].filter(Boolean).join(" · ") || t("Not in a group yet")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {studentLogin && codes.has(studentLogin.id) && (
              <div className="w-[300px] max-w-full">
                <p className="mb-1 text-[11.5px] font-medium text-[#8A5A26]">{t("Student invited")}</p>
                <InviteLink membershipId={studentLogin.id} link={`${siteUrl()}/join?code=${codes.get(studentLogin.id)}`} expiresAt={studentLogin.invite_expires_at} canReissue />
              </div>
            )}
            {isAdmin && (!studentLogin || studentLogin.status === "invited" || (ours && !ours.delivered_at)) && <LoginMaker students={[{ id: student.id, name: student.full_name, group: active?.groups?.name ?? null }]} site={siteUrl()} single />}
            {isAdmin && !studentLogin && <LoginInvite label={t("Invite student")} field="student_id" value={student.id} action={inviteStudentLogin} who={student.full_name} />}
            {isAdmin && studentLogin?.status === "active" && !ours?.must_change && <ResetPassword studentId={student.id} student={student.full_name} />}
            {isOwner && studentLogin?.status === "active" && ours?.delivered_at && <ReplacePassword studentId={student.id} student={student.full_name} site={siteUrl()} />}
            {isAdmin && primary && !primary.membership_id && <LoginInvite label={t("Invite parent")} field="guardian_id" value={primary.id} action={inviteParentLogin} who={primary.full_name} />}
            {isAdmin && <EnrollExisting studentId={student.id} student={student.full_name} groups={joinable} today={todayLocal} />}
            {isAdmin && <EditStudent s={student} branches={branchList.data ?? []} />}
            {isAdmin && active && <MoveGroup studentId={student.id} enrollmentId={active.id} groups={(groupsList.data ?? []).filter((g) => g.id !== active.group_id)} />}
            {chat.data && <Link href={`/chat/${chat.data.id}`} className={`${buttonSecondary} h-9 text-[12.5px]`}>{t("Chat")}</Link>}
            {groupId && <Link href={`/groups/${groupId}`} className={`${buttonPrimary} h-9 text-[12.5px]`}>{t("Open group")} <ArrowUpRight className="h-4 w-4" /></Link>}
          </div>
        </div>
        <ScrollTabs className="flex gap-1 border-t border-border/60 px-4 max-sm:gap-0 max-sm:px-2">
          {tabs.map((tb) => (
            <Link key={tb} href={`/students/${id}${tb === "overview" ? "" : `?tab=${tb}`}`}
              aria-current={tab === tb ? "page" : undefined}
              className={cn("shrink-0 border-b-2 px-3 py-3 text-[13px] max-sm:px-2.5", tab === tb ? "border-[#12392B] font-medium text-[#17211D]" : "border-transparent text-muted-foreground hover:text-[#17211D]")}>
              {t(cap(tb))}
            </Link>
          ))}
        </ScrollTabs>
      </Card>

      {tab === "overview" && (
        <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
          <div className="space-y-5">
            <Card className="grid grid-cols-2 divide-border/60 md:grid-cols-4 md:divide-x">
              {[
                [t("Attendance"), att == null ? "—" : `${att}%`, active?.groups?.name ?? "", att != null && att < 85],
                [t("Homework"), `${o?.hw_completed ?? 0} / ${o?.hw_assigned ?? 0}`, t("completed"), false],
                ...(isAdmin ? [[t("Payment"), latestInvoice ? t(cap(latestInvoice.payment_status ?? "")) : "—", latestInvoice ? t("due {date}", { date: latestInvoice.due_date }) : t("no invoices"), latestInvoice?.payment_status === "overdue"]] : []),
                [t("Next lesson"), nextLesson.data ? new Date(nextLesson.data.starts_at).toLocaleTimeString(L, { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "—",
                  nextLesson.data ? new Date(nextLesson.data.starts_at).toLocaleDateString(L, { timeZone: TZ, weekday: "long", day: "numeric", month: "short" }) : t("none scheduled"), false],
              ].map(([label, value, hint, warn]) => (
                <div key={label as string} className="p-5">
                  <p className="text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{label}</p>
                  <p className={cn("mt-2 text-[24px] font-semibold tracking-[-0.03em]", warn && "text-[#9A5B1E]")}>{value}</p>
                  <p className="mt-1 text-[11.5px] text-muted-foreground">{hint}</p>
                </div>
              ))}
            </Card>
            <Card className="p-5">
              <div className="flex items-baseline justify-between">
                <h2 className="text-[15px] font-semibold">{t("Recent activity")}</h2>
                <span className="text-[11.5px] text-muted-foreground">{t("{n} events", { n: (activities.data ?? []).length })}</span>
              </div>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t("Everything that happened on this record, newest first.")}</p>
              {(activities.data ?? []).length === 0 ? (
                <p className="py-8 text-center text-[12.5px] text-muted-foreground">{t("No activity recorded yet.")}</p>
              ) : (
                <ul className="mt-4 divide-y divide-border/60">
                  {(activities.data ?? []).map((a) => (
                    <li key={a.id} className="flex justify-between gap-4 py-2.5">
                      <div className="flex gap-3">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#5F6B66]" />
                        <div><p className="text-[13px] font-medium">{t(a.title)}</p>{a.detail && <p className="text-[12px] text-muted-foreground">{prettyNumbers(a.detail)}</p>}</div>
                      </div>
                      <span className="shrink-0 text-[11.5px] text-muted-foreground">{fmtDate(a.occurred_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          <div className="space-y-5">
            {att != null && att < 85 && (
              <Card className="flex gap-3 border-[#F0C9C2] bg-[#FBEDEA] p-4">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B4483D]" />
                <div><p className="text-[13px] font-semibold text-[#B4483D]">{t("Needs attention")}</p><p className="mt-0.5 text-[12px] text-[#8F3B32]">{t("Attendance is {p}%. Talk to the student or parent before it affects progress.", { p: att })}</p></div>
              </Card>
            )}
            <Card className="p-5">
              <h2 className="text-[15px] font-semibold">{t(mock.data?.overall_score != null ? "Current scores" : "Practice bands")}</h2>
              <p className="mt-0.5 text-[12.5px] text-muted-foreground">{mock.data ? t("Latest mock · overall {band}", { band: mock.data.overall_band ?? (mock.data.overall_score != null ? `${mock.data.overall_score} (${mock.data.cefr_level ?? "—"})` : "—") }) : t("No mock results yet")}</p>
              {mock.data && (
                <div className="mt-4 space-y-3">
                  {(["reading", "listening", "writing", "speaking"] as const).map((s) => {
                    // IELTS band out of 9, or Multilevel score out of 75
                    const band = mock.data![`${s}_band`];
                    const v = band ?? mock.data![`${s}_score`];
                    const max = band != null ? 9 : 75;
                    return (
                      <div key={s}>
                        <div className="flex justify-between text-[12.5px]"><span className="text-muted-foreground">{t(cap(s))}</span><span className="font-semibold">{band != null && (s === "reading" || s === "listening") ? rawAndBand(band, mock.data![`${s}_raw`], mock.data![`${s}_total`]) : v ?? "—"}</span></div>
                        <div className="mt-1.5"><Progress value={v == null ? 0 : (Number(v) / max) * 100} /></div>
                      </div>
                    );
                  })}
                  {mock.data.overall_score == null && <p className="text-[11.5px] text-[#9A5B1E]">{practiceNotes(t, mock.data.reading_course === "ielts_general")}</p>}
                </div>
              )}
            </Card>
            <Card className="p-5">
              <h2 className="text-[15px] font-semibold">{t("Record")}</h2>
              <dl className="mt-3 divide-y divide-border/60 text-[12.5px]">
                {[
                  [t("Branch"), student.branches?.name],
                  [t("Course"), course],
                  [t("Group"), active?.groups?.name],
                  [t("Mentor"), mentor.data?.full_name],
                  [t("Enrolled"), active?.start_date],
                  ...(isAdmin ? [[active && active.billing_mode !== "monthly" ? t("Billing plan") : t("Monthly fee"), active ? `${planText(active)}${Number(active.discount_percent) ? ` · −${Number(active.discount_percent)}%` : ""}` : null]] : []),
                  [t("Contact phone"), student.phone],
                  ...(isAdmin && studentLogin?.status === "active" ? [ours ? [t("Login"), ours.login] : [t("Login phone"), loginPhone]] : []),
                  ...(ours?.must_change ? [[t("Password"), new Date(ours.temp_expires_at!).getTime() <= nowMs() ? t("temporary, has run out") : t("temporary until {date}", { date: fmtDate(ours.temp_expires_at!) })]] : []),
                  [t("Parent"), primary?.full_name],
                  [t("Parent phone"), primary?.phone],
                ].map(([k, v]) => (
                  <div key={k as string} className="flex justify-between gap-4 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v || "—"}</dd></div>
                ))}
              </dl>
              {isAdmin && (siblings.data ?? []).length > 0 && (
                <p className="mt-3 text-[12px] text-[#3B4A42]">{t("Brothers and sisters at the centre:")}{" "}
                  {(siblings.data ?? []).map((b, i) => (
                    <span key={b.student_id}>{i > 0 && ", "}<Link href={`/students/${b.student_id}`} className="font-medium hover:underline">{b.full_name}</Link>
                      {b.discount_percent ? ` (−${Number(b.discount_percent)}%)` : ""}</span>
                  ))}
                </p>
              )}
              {isAdmin && (enrollments.data ?? []).filter((e) => e.status === "active").map((e, _, all) => (
                <div key={e.id}>
                  {all.length > 1 && <p className="mt-3 text-[12px] text-muted-foreground">{e.groups?.name} · {planText(e)}{Number(e.discount_percent) ? ` · −${Number(e.discount_percent)}%` : ""}</p>}
                  <div className="flex flex-wrap gap-x-4">
                    {e.billing_mode === "monthly" && <ChangeFee enrollmentId={e.id} group={e.groups?.name ?? ""} fee={Number(e.monthly_fee)} discount={Number(e.discount_percent)}
                      presets={(presets.data ?? []).map((p) => ({ ...p, percent: Number(p.percent) }))} />}
                    <BillingPlan enrollmentId={e.id} group={e.groups?.name ?? ""} today={todayISO()}
                      plan={{ mode: e.billing_mode, monthlyFee: Number(e.monthly_fee), price: e.plan_price == null ? null : Number(e.plan_price), lessons: e.package_lessons, instalments: e.instalments }} />
                    <EndEnrollment enrollmentId={e.id} group={e.groups?.name ?? ""} today={todayISO()} />
                  </div>
                </div>
              ))}
            </Card>
          </div>
        </div>
      )}

      {tab === "progress" && <ProgressView p={await loadProgress(supabase, id)} t={t} locale={L} />}

      {tab === "attendance" && (
        <Card className="overflow-hidden">
          {(attendance.data ?? []).length === 0 ? (
            <p className="p-8 text-center text-[12.5px] text-muted-foreground">{t("No attendance marked yet.")}</p>
          ) : (
            <ul className="divide-y divide-border/60">
              {(attendance.data ?? []).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <div><p className="text-[13px] font-medium">{r.lessons ? fmtDT(r.lessons.starts_at) : "—"}</p><p className="text-[12px] text-muted-foreground">{r.lessons?.groups?.name}{r.note ? ` · ${r.note}` : ""}</p></div>
                  <Badge tone={ATT_TONE[r.status]}>{t(cap(r.status))}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === "payments" && isAdmin && (
        <div className="grid gap-5 xl:grid-cols-2">
          <Card className="overflow-hidden">
            <h2 className="border-b border-border/60 px-5 py-3.5 text-[14px] font-semibold">{t("Invoices")}</h2>
            {(invoices.data ?? []).length === 0 ? <p className="p-6 text-[12.5px] text-muted-foreground">{t("No invoices yet.")}</p> : (
              <ul className="divide-y divide-border/60">
                {(invoices.data ?? []).map((i) => (
                  <li key={i.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-5 py-3">
                    <div className="min-w-[180px] flex-1">
                      <p className="text-[13px] font-medium">{invoiceLabel(i, t, L)}</p>
                      <p className="text-[12px] text-muted-foreground">{formatUZS(Number(i.amount))} · {t("due {date}", { date: i.due_date })}{Number(i.balance) > 0 && i.payment_status !== "void" ? ` · ${t("{amount} left", { amount: formatUZS(Number(i.balance)) })}` : ""}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Badge tone={PAY_TONE[i.payment_status ?? "pending"]}>{t(cap(i.payment_status ?? ""))}</Badge>
                        {Number(i.balance) > 0 && i.payment_status !== "void" && <RecordPayment compact invoiceId={i.id!} student={student.full_name} balance={Number(i.balance)} period={i.period!.slice(0, 7)} />}
                        {Number(i.balance) > 0 && i.payment_status !== "void" && <CreditInvoice invoiceId={i.id!} student={student.full_name} balance={Number(i.balance)} period={i.period!.slice(0, 7)} />}
                        {i.payment_status !== "void" && Number(i.paid) === 0 && <VoidInvoice invoiceId={i.id!} student={student.full_name} period={i.period!.slice(0, 7)} amount={Number(i.amount)} />}
                      </div>
                      {i.payment_status === "void" && voidReason.get(i.id!) && <p className="max-w-[220px] text-right text-[11px] text-muted-foreground">{voidReason.get(i.id!)}</p>}
                      {(creditsOf.get(i.id!) ?? []).map((c) => (
                        <div key={c.id} className="flex items-center gap-1 text-[11px] text-muted-foreground">
                          <span className={undone.has(c.id) ? "line-through" : ""}>
                            {t("Credit")} − {formatUZS(Number(c.amount))} · {t(creditReason.get(c.reason) ?? c.reason)}{c.note ? ` · ${c.note}` : ""}
                          </span>
                          {undone.has(c.id) ? <span>· {t("undone")}</span>
                            : i.payment_status !== "void" && <UndoCredit creditId={c.id} label={`${formatUZS(Number(c.amount))} · ${t(creditReason.get(c.reason) ?? c.reason)}`} />}
                        </div>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="overflow-hidden">
            <h2 className="border-b border-border/60 px-5 py-3.5 text-[14px] font-semibold">{t("Payments & receipts")}</h2>
            {(payments.data ?? []).length === 0 ? <p className="p-6 text-[12.5px] text-muted-foreground">{t("No payments recorded yet.")}</p> : (
              <ul className="divide-y divide-border/60">
                {(payments.data ?? []).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <p className="text-[13px] font-medium">{p.kind === "refund" ? `− ${formatUZS(p.amount)} · ${t("Refund")}` : formatUZS(p.amount)}</p>
                      <p className="text-[12px] text-muted-foreground">{fmtDate(p.paid_at)} · {t(METHOD_LABEL[p.method] ?? p.method)}{p.kind === "refund" && p.note ? ` · ${p.note}` : ""}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isOwner && p.kind === "payment" && (
                        <RefundPayment compact student={student.full_name}
                          payments={Number(p.amount) - (refundedOf.get(p.id) ?? 0) > 0
                            ? [{ id: p.id, receiptNo: p.receipt_no, date: localDateISO(p.paid_at), refundable: Number(p.amount) - (refundedOf.get(p.id) ?? 0) }]
                            : []} />
                      )}
                      <Link href={`/payments/receipt/${p.id}`} target="_blank" className="font-mono text-[12px] text-[#12392B] hover:underline">{p.receipt_no}</Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === "parent" && (
        <Card className="mb-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5">
            <div>
              <h2 className="text-[14px] font-semibold">{t("Comments for parents")}</h2>
              <p className="text-[12px] text-muted-foreground">{t("Optional notes from teachers. Parents get them in the app and on Telegram.")}</p>
            </div>
            <ParentComment studentId={student.id} name={student.full_name} />
          </div>
          {(comments.data ?? []).length === 0 ? <p className="px-5 py-6 text-[12.5px] text-muted-foreground">{t("No comments yet.")}</p> : (
            <ul className="divide-y divide-border/50">
              {(comments.data ?? []).map((c) => (
                <li key={c.id} className="px-5 py-3.5">
                  <p className="text-[12px] text-muted-foreground">{c.memberships?.full_name ?? ""} · {fmtDT(c.created_at)}</p>
                  <p className="mt-1 whitespace-pre-line text-[13px]">{c.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {tab === "parent" && (
        <Card className="overflow-hidden">
          {isAdmin && <div className="flex justify-end border-b border-border/60 px-5 py-3"><GuardianForm studentId={student.id} /></div>}
          {(guardians.data ?? []).length === 0 ? <p className="p-8 text-center text-[12.5px] text-muted-foreground">{t("No parent recorded.")}</p> : (
            <ul className="divide-y divide-border/60">
              {(guardians.data ?? []).map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={g.full_name} />
                    <div><p className="text-[13.5px] font-medium">{g.full_name}{g.is_primary && <span className="ml-2 text-[11px] text-muted-foreground">{t("primary")}</span>}</p><p className="text-[12px] text-muted-foreground">{[g.relationship && t(cap(g.relationship)), g.phone].filter(Boolean).join(" · ")}</p></div>
                  </div>
                  <div className="flex min-w-[260px] flex-wrap items-center gap-2">
                    {isAdmin && <GuardianForm studentId={student.id} g={g} />}
                    {g.memberships?.status === "active" ? <Badge tone="green">{t("Parent portal active")}</Badge>
                      : g.memberships?.status === "invited" && g.memberships.invite_expires_at ? (codes.has(g.memberships.id) ? <InviteLink membershipId={g.memberships.id} link={`${siteUrl()}/join?code=${codes.get(g.memberships.id)}`} expiresAt={g.memberships.invite_expires_at} canReissue /> : <Badge tone="amber">{t("Invited")}</Badge>)
                      : isAdmin ? <LoginInvite label={t("Invite to parent portal")} field="guardian_id" value={g.id} action={inviteParentLogin} who={g.full_name} /> : <Badge tone="neutral">{t("No portal access")}</Badge>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
