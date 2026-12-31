import { practiceNotes } from "@/lib/practice-band";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Badge, Card } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { INCIDENT_LABEL, MOCK_LABEL, MOCK_TONE } from "../labels";
import { ResultsSheet } from "./results-sheet";
import { OnlineTests, ReleaseBar } from "./online-tests";
import { Invigilation } from "./invigilation";

export const metadata = { title: "Mock session" };
const TZ = "Asia/Tashkent";
const ORDER = ["reading", "listening", "writing", "speaking"] as const;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default async function MockSessionPage({ params }: PageProps<"/mocks/[id]">) {
  const { id } = await params;
  const { supabase, workspace, can, t, locale } = await requireAccess("/mocks/[id]");
  const { data: s } = await supabase.from("mock_sessions")
    .select("id, name, version, status, scheduled_at, modules, exam, examiner_id, group_id, reading_test_id, listening_test_id, groups(name, mentor_id), rooms(name)").eq("id", id).maybeSingle();
  if (!s) notFound();
  // Scores: the academic manager, or the mentor who is the session's examiner
  // (migration 0079). Owners and admins read them; an admin examiner invigilates.
  const role = workspace.role;
  const canRun = s.status !== "cancelled" && (role === "academic_manager" || (role === "mentor" && s.examiner_id === workspace.membershipId));
  // Invigilation: attendance at the mock and incidents, never scores.
  const canInvigilate = s.status !== "cancelled" && can("invigilate")
    && (role !== "mentor" || s.examiner_id === workspace.membershipId || s.groups?.mentor_id === workspace.membershipId);
  // Mark any online attempt whose time ran out before showing results.
  if (canRun || canInvigilate) await supabase.rpc("close_expired_attempts", { p_session: id });

  const [results, examiner, attempts, tests] = await Promise.all([
    supabase.from("mock_result_scores").select("student_id, status, reading_band, listening_band, writing_band, speaking_band, overall_band, reading_score, listening_score, writing_score, speaking_score, released_at, students(full_name)").eq("mock_session_id", id),
    s.examiner_id ? supabase.from("memberships").select("full_name").eq("id", s.examiner_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("mock_attempts").select("student_id, skill, raw_score, total, band, submitted_at, deadline_at, focus_lost, disqualify_reason").eq("mock_session_id", id),
    supabase.from("library_tests").select("id, title, skill, level, course").eq("status", "published").order("title"),
  ]);
  const incidents = canInvigilate || role === "owner" || role === "admin" || role === "academic_manager"
    ? (await supabase.from("mock_incidents").select("id, kind, note, created_at, students(full_name), memberships(full_name)").eq("mock_session_id", id).order("created_at")).data ?? []
    : [];
  const online = new Map<string, string[]>();
  (attempts.data ?? []).forEach((a) => {
    const label = a.skill === "listening" ? "L" : "R";
    const text = a.disqualify_reason ? `${label} ${t("removed: left the test screen")}`
      : a.submitted_at ? `${label} ${a.raw_score}/${a.total}` : `${label} ${t("in progress")}`;
    online.set(a.student_id, [...(online.get(a.student_id) ?? []), text + (a.focus_lost ? ` · ${t("left the screen {n}×", { n: a.focus_lost })}` : "")]);
  });
  const modules = ORDER.filter((m) => s.modules.includes(m));
  const num = (v: unknown) => (v == null ? null : Number(v));
  const rows = (results.data ?? [])
    .map((r) => ({
      student_id: r.student_id!, name: r.students?.full_name ?? "—", absent: r.status === "absent",
      released: r.released_at != null, online: online.get(r.student_id!)?.join(" · "),
      reading: num(r.reading_band ?? r.reading_score), listening: num(r.listening_band ?? r.listening_score), writing: num(r.writing_band ?? r.writing_score), speaking: num(r.speaking_band ?? r.speaking_score),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const overalls = (results.data ?? []).map((r) => num(r.overall_band)).filter((v): v is number => v != null);
  const avg = overalls.length ? (overalls.reduce((a, b) => a + b, 0) / overalls.length).toFixed(1) : null;
  const canEdit = canRun;

  const L = intlLocale(locale);
  const when = new Date(s.scheduled_at);
  const detail: [string, string][] = [
    [t("Date"), when.toLocaleDateString(L, { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" })],
    [t("Time"), when.toLocaleTimeString(L, { timeZone: TZ, hour: "2-digit", minute: "2-digit" })],
    [t("Group"), s.groups?.name ?? "—"],
    [t("Version"), s.version ?? "—"],
    [t("Examiner"), examiner.data?.full_name ?? t("Not assigned")],
    [t("Room"), s.rooms?.name ?? "—"],
    [t("Exam"), s.exam === "multilevel" ? t("Multilevel (0–75)") : "IELTS"],
    [t("Modules"), modules.map((m) => t(cap(m))).join(", ")],
  ];

  return (
    <div className="space-y-5">
      <Link href="/mocks" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Mocks")}</Link>
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[26px] font-semibold tracking-[-0.03em]">{s.name}</h1>
          <Badge tone={MOCK_TONE[s.status]}>{t(MOCK_LABEL[s.status])}</Badge>
        </div>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {[s.groups?.name, when.toLocaleDateString(L, { timeZone: TZ, day: "numeric", month: "short" }), s.version, t("{n} participants", { n: rows.length })].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Card className="overflow-hidden">
          <div className="px-5 pb-1 pt-4">
            <h2 className="text-[15px] font-semibold">{t("Results")}</h2>
            <p className="text-[12px] text-muted-foreground">{canEdit ? t("Online reading and listening fill in by themselves. Add writing and speaking, save, then send the results — families see nothing until you do.") : t("Only the academic manager and the session's mentor examiner can enter results.")}</p>
          </div>
          {s.exam !== "multilevel" && <p className="px-5 pb-1 text-[11.5px] text-[#9A5B1E]">{practiceNotes(t, (tests.data ?? []).some((x) => x.id === s.reading_test_id && x.course === "ielts_general"))}</p>}
          {/* keyed on what is released, so the sheet picks up the refresh after "Send results" */}
          <ResultsSheet key={rows.filter((r) => r.released).length} sessionId={s.id} modules={[...modules]} initial={rows} canEdit={canEdit} exam={s.exam === "multilevel" ? "multilevel" : "ielts"} />
          {canRun && rows.some((r) => !r.released) && <ReleaseBar sessionId={s.id} ready={rows.filter((r) => !r.released && (r.absent || modules.every((m) => r[m] != null))).length} />}
        </Card>
        <div className="space-y-5">
          {s.exam !== "multilevel" && (modules.includes("reading") || modules.includes("listening")) && (
            <OnlineTests sessionId={s.id} canEdit={canRun && s.status !== "completed" && (attempts.data ?? []).length === 0}
              reading={modules.includes("reading") ? { value: s.reading_test_id, options: (tests.data ?? []).filter((x) => x.skill === "reading") } : null}
              listening={modules.includes("listening") ? { value: s.listening_test_id, options: (tests.data ?? []).filter((x) => x.skill === "listening") } : null}
              started={(attempts.data ?? []).length} />
          )}
          {(canInvigilate || incidents.length > 0) && (
            canInvigilate ? (
              <Invigilation sessionId={s.id} showAttendance={!canRun}
                students={rows.map((r) => ({ student_id: r.student_id, name: r.name, absent: r.absent,
                  locked: r.released || (!r.absent && modules.some((m) => r[m] != null)) }))}
                incidents={incidents.map((i) => ({ id: i.id, kind: i.kind, note: i.note, student: i.students?.full_name ?? null,
                  by: i.memberships?.full_name ?? "—", at: new Date(i.created_at).toLocaleString(L, { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }))} />
            ) : (
              <Card className="p-5">
                <h2 className="mb-2 text-[15px] font-semibold">{t("Incidents")}</h2>
                <ul className="space-y-2 text-[12.5px]">
                  {incidents.map((i) => <li key={i.id}><span className="font-medium">{t(INCIDENT_LABEL[i.kind] ?? "Other")}</span>{i.students?.full_name ? ` · ${i.students.full_name}` : ""} — {i.note}</li>)}
                </ul>
              </Card>
            )
          )}
          <Card className="p-5">
            <h2 className="mb-2 text-[15px] font-semibold">{t("Session detail")}</h2>
            <dl className="divide-y divide-border/60 text-[13px]">
              {detail.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
              ))}
            </dl>
          </Card>
          {avg && (
            <Card className="p-5">
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t("Group average")}</p>
              <p className="mt-1 text-[28px] font-semibold tracking-[-0.03em]">{avg}</p>
              <p className="text-[12px] text-muted-foreground">{t("Practice band across {n} completed results", { n: overalls.length })}</p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
