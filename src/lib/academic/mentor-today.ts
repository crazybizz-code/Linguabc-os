import { handedIn } from "@/lib/homework/status";
import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { allRows } from "@/lib/supabase/paging";
import { linkFor } from "@/lib/learning";
import { CENTER_TZ, todayISO } from "@/lib/dates";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * Everything a mentor needs today, for one mentor membership: their groups,
 * today's lessons, homework due, the work waiting for their marking, mock
 * sessions they examine and students who need attention.
 *
 * Every query is narrowed to this membership (mentor_id / examiner_id /
 * created_by) on purpose, not left to RLS: an owner who also teaches holds
 * two memberships, and RLS grants the union of them, so it would show the
 * whole centre. The database remains the security boundary; this only decides
 * what the mentor dashboard shows.
 */
export async function loadMentorToday(supabase: Client, center: string, me: string) {
  const today = todayISO();
  const dayStart = new Date(`${today}T00:00:00+05:00`).toISOString(); // Asia/Tashkent has no DST
  const dayEnd = new Date(Date.parse(dayStart) + 86_400_000).toISOString();
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const inAWeek = new Date(now.getTime() + 7 * 86_400_000).toISOString();
  const twoMonthsAgo = new Date(now.getTime() - 60 * 86_400_000).toISOString();

  const { data: groupRows } = await supabase.from("group_overview")
    .select("id, name, student_count, next_lesson_at").eq("center_id", center).eq("mentor_id", me).eq("status", "active").order("name");
  const groups = (groupRows ?? []).filter((g) => g.id).map((g) => ({ id: g.id!, name: g.name ?? "", students: Number(g.student_count ?? 0), next: g.next_lesson_at }));
  const groupIds = groups.map((g) => g.id);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  // a mentor without groups: filter on an id that matches nothing (an empty "in.()" list is invalid inside or())
  const none = ["00000000-0000-0000-0000-000000000000"];

  const [lessons, homework, drafts, mocks, enrollments] = await Promise.all([
    // today's lessons: their groups, plus lessons they cover as a substitute
    supabase.from("lessons").select("id, group_id, starts_at, ends_at, status, mentor_id, topic").eq("center_id", center)
      .gte("starts_at", dayStart).lt("starts_at", dayEnd).neq("status", "cancelled")
      .or(`mentor_id.eq.${me},group_id.in.(${(groupIds.length ? groupIds : none).join(",")})`).order("starts_at"),
    supabase.from("homework").select("id, group_id, due_at, assigned_at, audience, withdrawn_at, assignments(title, skill, mixed)").eq("center_id", center)
      .in("group_id", groupIds.length ? groupIds : none).gte("due_at", twoMonthsAgo).order("due_at"),
    supabase.from("assignments").select("id, title, status, created_at").eq("center_id", center).eq("created_by", me)
      .in("status", ["draft", "pending_approval"]).order("created_at", { ascending: false }).limit(10),
    supabase.from("mock_sessions").select("id, name, scheduled_at, status, examiner_id, group_id").eq("center_id", center)
      .in("status", ["scheduled", "in_progress"])
      .or(`examiner_id.eq.${me},group_id.in.(${(groupIds.length ? groupIds : none).join(",")})`).order("scheduled_at").limit(20),
    allRows((from, to) => supabase.from("enrollments").select("student_id, group_id").eq("center_id", center).eq("status", "active")
      .in("group_id", groupIds.length ? groupIds : none).order("id").range(from, to)),
  ]);

  const lessonIds = (lessons.data ?? []).map((l) => l.id);
  const hwIds = (homework.data ?? []).map((h) => h.id);
  const studentIds = [...new Set((enrollments.data ?? []).map((e) => e.student_id))];
  const [marks, subs, overview, live] = await Promise.all([
    lessonIds.length ? supabase.from("attendance_records").select("lesson_id").in("lesson_id", lessonIds) : Promise.resolve({ data: [] as { lesson_id: string }[] }),
    hwIds.length
      ? allRows((from, to) => supabase.from("submissions").select("id, homework_id, status, attempt, score, submitted_at, students(full_name)").in("homework_id", hwIds).order("id").range(from, to))
      : Promise.resolve({ data: [] }),
    studentIds.length
      ? allRows((from, to) => supabase.from("student_overview").select("id, full_name, status, attendance_pct, hw_assigned, hw_completed").in("id", studentIds).order("id").range(from, to))
      : Promise.resolve({ data: [] }),
    lessonIds.length
      ? supabase.from("live_links").select("group_id, lesson_id, url").eq("center_id", center).or(`lesson_id.is.null,lesson_id.in.(${lessonIds.join(",")})`)
      : Promise.resolve({ data: [] as { group_id: string; lesson_id: string | null; url: string | null }[] }),
  ]);

  const markedCount = new Map<string, number>();
  (marks.data ?? []).forEach((m) => markedCount.set(m.lesson_id, (markedCount.get(m.lesson_id) ?? 0) + 1));
  const size = new Map<string, number>();
  (enrollments.data ?? []).forEach((e) => size.set(e.group_id, (size.get(e.group_id) ?? 0) + 1));

  const todayLessons = (lessons.data ?? []).map((l) => ({
    id: l.id, group: groupName.get(l.group_id) ?? "", starts: l.starts_at, ends: l.ends_at, topic: l.topic,
    substitute: l.mentor_id === me && !groupName.has(l.group_id),
    marked: markedCount.get(l.id) ?? 0, students: size.get(l.group_id) ?? 0,
    live: Date.parse(l.ends_at) > now.getTime() ? linkFor(live.data ?? [], l) : null,
    open: new Date(l.starts_at).getTime() <= now.getTime() + 3_600_000,
  }));

  // the assessment queue: submitted work with a written or spoken part has no
  // score until the teacher reviews it (0061); oldest first
  const hw = new Map((homework.data ?? []).map((h) => [h.id, h]));
  const allSubs = subs.data ?? [];
  const queue = allSubs.filter((s) => s.status === "submitted" && s.score == null)
    .map((s) => ({ submission: s.id, homework: s.homework_id, student: s.students?.full_name ?? "", submitted: s.submitted_at,
      title: hw.get(s.homework_id)?.assignments?.title ?? "", skill: hw.get(s.homework_id)?.assignments?.mixed ? "mixed" : hw.get(s.homework_id)?.assignments?.skill ?? null,
      group: groupName.get(hw.get(s.homework_id)?.group_id ?? "") ?? "" }))
    .sort((a, b) => String(a.submitted).localeCompare(String(b.submitted)));

  const byHw = new Map<string, { total: number; done: number }>();
  allSubs.forEach((s) => {
    const x = byHw.get(s.homework_id) ?? { total: 0, done: 0 };
    x.total++;
    if (handedIn(s)) x.done++;
    byHw.set(s.homework_id, x);
  });
  const nowIso = now.toISOString();
  const assignments = (homework.data ?? []).filter((h) => !h.withdrawn_at && h.due_at >= weekAgo && h.due_at <= inAWeek)
    .map((h) => ({ id: h.id, title: h.assignments?.title ?? "", group: groupName.get(h.group_id) ?? "", due: h.due_at, past: h.due_at < nowIso,
      done: byHw.get(h.id)?.done ?? 0, total: byHw.get(h.id)?.total ?? size.get(h.group_id) ?? 0 }));

  const mockRows = (mocks.data ?? []).map((m) => ({
    id: m.id, name: m.name, at: m.scheduled_at, status: m.status, examiner: m.examiner_id === me,
    group: m.group_id ? groupName.get(m.group_id) ?? "" : "",
    // a session they examine whose time has passed still needs results entered
    resultsDue: m.examiner_id === me && m.scheduled_at < nowIso,
  }));

  const attention = (overview.data ?? []).filter((s) => s.status === "active").map((s) => {
    const att = s.attendance_pct == null ? null : Number(s.attendance_pct);
    const hwPct = s.hw_assigned ? Math.round((100 * Number(s.hw_completed ?? 0)) / Number(s.hw_assigned)) : null;
    return { id: s.id!, name: s.full_name ?? "", attendance: att, homework: hwPct, atRisk: att != null && att < 75 };
  }).filter((s) => (s.attendance != null && s.attendance < 85) || (s.homework != null && s.homework < 60))
    .sort((a, b) => (a.attendance ?? 100) - (b.attendance ?? 100));

  return { tz: CENTER_TZ, groups, todayLessons, queue, assignments, drafts: drafts.data ?? [], mocks: mockRows, attention, students: studentIds.length };
}
