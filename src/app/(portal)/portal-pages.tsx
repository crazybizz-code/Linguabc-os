import { counts, handedIn, isReturned } from "@/lib/homework/status";
import { TestResult, type TestResultView } from "@/components/assessment/test-result";
import { ExamEstimateView } from "@/components/assessment/exam-estimate";
import { BAND_BY_HAND, ESTIMATE_NOTE } from "@/lib/assessment/view";
import type { ExamEstimate } from "@/lib/exams";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LogOut } from "lucide-react";
import { getPortalContext, pickChild, type PortalKind } from "@/lib/portal/context";
import { loadSummary } from "@/lib/portal/summary";
import { loadProgress } from "@/lib/progress";
import { ProgressView } from "@/components/progress/progress-view";
import { AttendanceView, ChildSwitcher, HomeView, PaymentsView } from "@/components/portal/views";
import { PortalCard } from "@/components/portal/cards";
import { Badge } from "@/components/ui/primitives";
import { ReceiptView } from "@/components/portal/receipt-view";
import { LanguageSwitch } from "@/components/workspace/language-switch";
import { PrintButton } from "../(staff)/payments/receipt/[id]/print-button";
import { signOut } from "../(auth)/actions";
import { SignOutEverywhere } from "@/components/auth/sign-out-everywhere";
import type { LoginState } from "@/lib/auth/first-password";
import { recoveryReady } from "@/lib/auth/recovery";
import { RecoveryForm } from "@/components/portal/recovery-form";
import { setParentLocale } from "./actions";
import { intlLocale } from "@/i18n";
import { nowMs } from "@/lib/dates";
import { JoinButton } from "@/components/portal/join-button";

type SP = Promise<Record<string, string | string[] | undefined>>;

async function setup(kind: PortalKind, searchParams: SP) {
  const ctx = await getPortalContext(kind);
  const child = pickChild(ctx, (await searchParams).child);
  return { ctx, child };
}

function NoChild({ text }: { text: string }) {
  return <PortalCard><p className="text-[13px] text-muted-foreground">{text}</p></PortalCard>;
}

/** Whether this student's Telegram is connected for password recovery; null: they reset by email. */
async function recoveryOf(ctx: Awaited<ReturnType<typeof getPortalContext>>) {
  const { data } = await ctx.supabase.rpc("my_recovery");
  return data as { connected: boolean; username: string | null } | null;
}

export async function PortalHome({ kind, searchParams }: { kind: PortalKind; searchParams: SP }) {
  const { ctx, child } = await setup(kind, searchParams);
  if (!child) return <NoChild text={ctx.t("Your account is not linked to a student yet. Ask the centre to check your invitation.")} />;
  // a student whose online lesson is on, or opens within the hour, sees it first
  const { data: live } = kind === "student" ? await ctx.supabase.rpc("my_live_lessons") : { data: null };
  const unsafe = kind === "student" && (await recoveryOf(ctx))?.connected === false && (await recoveryReady());
  const next = live?.find((l) => Date.parse(l.opens_at) <= nowMs() + 3_600_000);
  return (
    <>
      {next && (
        <PortalCard title={ctx.t("Online lesson")}>
          <p className="text-[16px] font-semibold tracking-[-0.01em]">{next.group_name} · {[next.starts_at, next.ends_at].map((x) => new Date(x).toLocaleTimeString("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit" })).join("–")}</p>
          <div className="mt-3"><JoinButton lessonId={next.lesson_id} opensAt={next.opens_at} endsAt={next.ends_at} now={nowMs()} /></div>
        </PortalCard>
      )}
      {unsafe && <PortalCard><p className="text-[12.5px] leading-relaxed">Forgot your password one day? <Link href="/student/profile" className="font-medium text-[#12392B] underline">Connect your Telegram</Link> now, so you can get back in.</p></PortalCard>}
      <HomeView ctx={ctx} child={child} s={await loadSummary(ctx, child.id)} kind={kind} />
    </>
  );
}

export async function PortalAttendance({ kind, searchParams }: { kind: PortalKind; searchParams: SP }) {
  const { ctx, child } = await setup(kind, searchParams);
  if (!child) return <NoChild text={ctx.t("No attendance marked yet.")} />;
  return (
    <>
      <ChildSwitcher ctx={ctx} current={child.id} base={`/${kind}/attendance`} />
      <AttendanceView ctx={ctx} s={await loadSummary(ctx, child.id)} />
    </>
  );
}

export async function PortalProgress({ kind, searchParams }: { kind: PortalKind; searchParams: SP }) {
  const { ctx, child } = await setup(kind, searchParams);
  if (!child) return <NoChild text={ctx.t("Nothing to show yet.")} />;
  const { data: counts } = await ctx.supabase.rpc("material_counts", { p_student: child.id });
  return (
    <>
      <ChildSwitcher ctx={ctx} current={child.id} base={`/${kind}/progress`} />
      {!!counts?.[0]?.total && (
        <PortalCard title={ctx.t("Learning materials")}>
          <p className="text-[13px]">{ctx.t("{a} of {b} materials done", { a: counts[0].done, b: counts[0].total })}</p>
        </PortalCard>
      )}
      <ProgressView p={await loadProgress(ctx.supabase, child.id)} t={ctx.t} locale={intlLocale(ctx.locale)} familyView />
    </>
  );
}

export async function PortalSchedule({ searchParams }: { searchParams: SP }) {
  const { ctx, child } = await setup("student", searchParams);
  const refused = (await searchParams).join === "closed";
  if (!child) return <NoChild text={ctx.t("No upcoming lessons scheduled.")} />;
  const s = await loadSummary(ctx, child.id);
  const L = intlLocale(ctx.locale);
  const { data: lessons } = s.group
    ? await ctx.supabase.from("lessons").select("id, starts_at, ends_at, rooms(name)").eq("group_id", s.group.id).in("status", ["scheduled", "held"])
        .gt("ends_at", new Date().toISOString()).order("starts_at").limit(14)
    : { data: [] };
  const { data: live } = await ctx.supabase.rpc("my_live_lessons");
  const online = new Map((live ?? []).map((l) => [l.lesson_id, l]));
  // lessons of the student's other groups that are online and open now or soon
  const others = (live ?? []).filter((l) => !lessons?.some((x) => x.id === l.lesson_id) && Date.parse(l.opens_at) <= nowMs() + 86_400_000);
  const join = (l: { lesson_id: string; opens_at: string; ends_at: string }) => <JoinButton lessonId={l.lesson_id} opensAt={l.opens_at} endsAt={l.ends_at} now={nowMs()} />;
  return (
    <>
      {refused && <PortalCard><p role="alert" className="text-[13px] text-[#B4483D]">{ctx.t("You cannot join this lesson now. The button opens 15 minutes before the start and closes when the lesson ends.")}</p></PortalCard>}
      {others.length > 0 && (
        <PortalCard title={ctx.t("Online lessons")}>
          <ul className="divide-y divide-border/60">
            {others.map((l) => (
              <li key={l.lesson_id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                <span>{l.group_name} · {new Date(l.starts_at).toLocaleString(L, { timeZone: "Asia/Tashkent", weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>{join(l)}
              </li>
            ))}
          </ul>
        </PortalCard>
      )}
      <PortalCard title={ctx.t("Upcoming lessons")}>
        {!lessons?.length ? <p className="text-[13px] text-muted-foreground">{ctx.t("No upcoming lessons scheduled.")}</p> : (
          <ul className="divide-y divide-border/60">
            {lessons.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5 text-[13px]">
                <span>{new Date(l.starts_at).toLocaleDateString(L, { timeZone: "Asia/Tashkent", weekday: "long", day: "numeric", month: "short" })}</span>
                <span className="text-muted-foreground">
                  {new Date(l.starts_at).toLocaleTimeString(L, { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit" })}
                  {l.rooms?.name && !online.has(l.id) ? ` · ${ctx.t("Room")} ${l.rooms.name}` : ""}
                </span>
                {online.has(l.id) && <span className="w-full">{join(online.get(l.id)!)}</span>}
              </li>
            ))}
          </ul>
        )}
      </PortalCard>
      <AttendanceView ctx={ctx} s={s} />
    </>
  );
}

export async function PortalPayments({ kind, searchParams }: { kind: PortalKind; searchParams: SP }) {
  const { ctx, child } = await setup(kind, searchParams);
  if (!child) return <NoChild text={ctx.t("No invoices yet.")} />;
  return (
    <>
      <ChildSwitcher ctx={ctx} current={child.id} base={`/${kind}/payments`} />
      <PaymentsView ctx={ctx} s={await loadSummary(ctx, child.id)} base={`/${kind}`} />
    </>
  );
}

export async function PortalReceipt({ kind, id }: { kind: PortalKind; id: string }) {
  const ctx = await getPortalContext(kind);
  const { data: p } = await ctx.supabase.from("payments").select("*, students(full_name), invoices(period)").eq("id", id).maybeSingle();
  if (!p) notFound();
  return (
    <>
      <ReceiptView p={p} centerName={ctx.workspace.centerName} t={ctx.t} locale={ctx.locale} />
      <div className="flex justify-center print:hidden"><PrintButton /></div>
    </>
  );
}

export async function PortalProfile({ kind }: { kind: PortalKind }) {
  const ctx = await getPortalContext(kind);
  const { t } = ctx;
  // a student without an email; nothing before 0097 or for anybody else
  const own = kind === "student" ? await recoveryOf(ctx) : null;
  const canConnect = own ? await recoveryReady() : false;
  // the login that Jamy made for them (0113); null for everybody else
  const login = kind === "student" ? ((await ctx.supabase.rpc("my_login_state")).data as LoginState | null)?.login : null;
  return (
    <>
      <PortalCard title={t("Profile")}>
        <p className="text-[17px] font-semibold">{ctx.workspace.fullName}</p>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">{t(kind === "parent" ? "Parent" : "Student")} · {ctx.workspace.centerName}</p>
        {login && <p className="mt-3 text-[12.5px] text-[#3B4A42]">{t("Login")}: <span className="font-mono">{login}</span></p>}
        {ctx.profile?.phone && <p className="mt-3 text-[12.5px] text-[#3B4A42]">{t("Login phone")}: {ctx.profile.phone}</p>}
        {ctx.children.length > 0 && kind === "parent" && (
          <p className="mt-3 text-[12.5px] text-[#3B4A42]">{t("Children")}: {ctx.children.map((c) => c.full_name).join(", ")}</p>
        )}
      </PortalCard>
      {own && (
        <PortalCard title="If you forget your password">
          <p className="text-[12.5px] leading-relaxed text-[#3B4A42]">{own.connected
            ? <>Your centre can have a link sent to your Telegram{own.username ? <b> @{own.username}</b> : ""}. Is that not yours? Connect your own.</>
            : "Connect your own Telegram. If you forget your password, the link for a new one is sent there. Without it your centre can't help you back in."}</p>
          {canConnect ? <RecoveryForm again={own.connected} /> : <p className="mt-3 text-[12px] text-muted-foreground">Connecting Telegram isn&apos;t available right now.</p>}
        </PortalCard>
      )}
      {kind === "parent" && (
        <PortalCard title={t("Language")}>
          <LanguageSwitch locale={ctx.locale} onChange={setParentLocale} />
        </PortalCard>
      )}
      <form action={signOut}>
        <button className="flex h-11 w-full items-center justify-center gap-2 rounded-[12px] border border-border/80 bg-[#FCF8F4] text-[13px] font-medium text-[#17211D]">
          <LogOut className="h-4 w-4" /> {t("Sign out")}
        </button>
      </form>
      <SignOutEverywhere t={t} />
    </>
  );
}

/** A parent's view of their child's homework: what was set, when it is due, and how it went. */
export async function PortalChildHomework({ searchParams }: { searchParams: SP }) {
  const { ctx, child } = await setup("parent", searchParams);
  const { t, supabase } = ctx;
  if (!child) return <NoChild text={t("No homework yet.")} />;
  const L = intlLocale(ctx.locale);
  const { data: enr } = await supabase.from("enrollments").select("group_id").eq("student_id", child.id);
  const groups = (enr ?? []).map((e) => e.group_id);
  const [{ data: hw }, { data: subs }, { data: tests }] = await Promise.all([
    groups.length ? supabase.from("homework").select("id, due_at, audience, withdrawn_at, exam_title, assignments(title)").in("group_id", groups).order("due_at", { ascending: false }).order("id").limit(400) : Promise.resolve({ data: [] }),
    supabase.from("submissions").select("homework_id, status, score, attempt").eq("student_id", child.id),
    supabase.rpc("child_exam_results", { p_student: child.id }),   // released results only
  ]);
  const results = (tests ?? {}) as unknown as Record<string, Partial<TestResultView> & { estimate?: ExamEstimate | null; by_hand?: boolean }>;
  const sub = new Map((subs ?? []).map((s) => [s.homework_id, s]));
  const list = (hw ?? []).filter((h) => counts(h, sub.get(h.id))).slice(0, 100);   // another child may be in the same group
  const now = new Date();
  const LABEL: Record<string, [string, "green" | "amber" | "red" | "neutral"]> = {
    reviewed: ["Marked", "green"], submitted: ["Submitted", "green"], in_progress: ["Started", "amber"], not_started: ["Not started", "neutral"],
  };
  return (
    <>
      <ChildSwitcher ctx={ctx} current={child.id} base="/parent/homework" />
      <PortalCard title={t("Homework")}>
        {list.length === 0 ? <p className="text-[13px] text-muted-foreground">{t("No homework yet.")}</p> : (
          <ul className="divide-y divide-border/60">
            {list.map((h) => {
              const s = sub.get(h.id);
              const status = s?.status ?? "not_started";
              const late = !handedIn(s) && new Date(h.due_at) < now;
              const [label, tone] = late ? ["Missed", "red" as const] : isReturned(s) ? ["To correct", "amber" as const] : LABEL[status];
              return (
                <li key={h.id} className="py-2.5">
                 <div className="flex items-center justify-between gap-3">
                  <span>
                    <span className="block text-[13.5px] font-medium">{(h.assignments as unknown as { title: string } | null)?.title ?? h.exam_title ?? "—"}</span>
                    <span className="text-[11.5px] text-muted-foreground">{t("due {date}", { date: new Date(h.due_at).toLocaleDateString(L, { timeZone: "Asia/Tashkent", day: "numeric", month: "short" }) })}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {s?.score != null ? <span className="text-[13px] font-semibold">{Math.round(Number(s.score))}%</span>
                      : s?.status === "submitted" && <span className="text-[12px] text-[#9A5B1E]">{t("Waiting for review")}</span>}
                    <Badge tone={tone}>{t(label)}</Badge>
                  </span>
                 </div>
                 {results[h.id]?.raw != null ? <TestResult r={results[h.id] as TestResultView} t={t} />
                  : results[h.id]?.band != null && <p className="mt-1 text-[12.5px] font-medium">{t("Estimated practice band {band}", { band: Number(results[h.id].band).toFixed(1) })}</p>}
                 {results[h.id]?.estimate ? <div className="mt-2"><ExamEstimateView e={results[h.id].estimate!} t={t} /></div>
                   : results[h.id]?.raw == null && results[h.id]?.band != null && <p className="text-[11.5px] text-[#9A5B1E]">{t(results[h.id].by_hand === false ? ESTIMATE_NOTE : BAND_BY_HAND)}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </PortalCard>
    </>
  );
}
