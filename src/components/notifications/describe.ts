/**
 * Turns a stored notification into text in the reader's language and a
 * link. The database keeps an English title/body as a fallback plus
 * data.kind and the values used here.
 */
import type { T } from "@/i18n";

export type Note = { id: string; title: string; body: string | null; created_at: string; read: boolean; data: Record<string, unknown> };
export type Audience = "staff" | "student" | "parent";

const TZ = "Asia/Tashkent";

export function describe(n: Note, t: T, locale: string, audience: Audience): { title: string; body: string; who?: string; href: string | null } {
  const r = describeRaw(n, t, locale, audience);
  // A date like "5 дек." already ends in a dot.
  return { ...r, body: r.body.replace(/\.\.$/, ".") };
}

function describeRaw(n: Note, t: T, locale: string, audience: Audience): { title: string; body: string; who?: string; href: string | null } {
  const d = n.data;
  const s = (k: string) => (d[k] == null ? "" : String(d[k]));
  const when = (k: string) => (d[k] ? new Date(String(d[k])).toLocaleString(locale, { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
  const day = (k: string) => (d[k] ? new Date(`${String(d[k]).slice(0, 10)}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short" }) : "");
  const month = (k: string) => (d[k] ? new Date(`${String(d[k]).slice(0, 10)}T12:00:00Z`).toLocaleDateString(locale, { month: "long", year: "numeric" }) : "");
  const money = (k: string) => Number(d[k] ?? 0).toLocaleString("ru-RU").replace(/ /g, " ");
  const base = audience === "staff" ? "" : `/${audience}`;
  const child = audience === "parent" && d.student_id ? `?child=${s("student_id")}` : "";

  switch (s("kind")) {
    case "mock_left":
      return { title: t("A student left a mock test"), who: [s("student_name"), s("group_name")].filter(Boolean).join(" · ") || undefined,
        body: t("Left the {skill} test of \"{session}\" ({reason}). That part ended with a score of 0.", {
          skill: t(s("skill") === "reading" ? "Reading" : "Listening"), session: s("session_name"),
          reason: t(s("reason") === "left_fullscreen" ? "left full screen" : "left the page") }),
        href: d.session_id ? `/mocks/${s("session_id")}` : null };
    case "attendance":
      return { title: t("Attendance"), body: t("{student} was marked {status} for the {group} lesson on {date}.", {
        student: s("student"), status: t(s("status")), group: s("group"), date: when("at") }), href: `${base}/attendance${child}` };
    case "invoice":
      return { title: t("New invoice"), body: t("{student}: {amount} UZS for {month}, due {date}.", {
        student: s("student"), amount: money("amount"), month: month("period"), date: day("due") }), href: `${base}/payments${child}` };
    case "payment_due":
      return { title: t("Payment due soon"), body: t("{student}: {amount} UZS for {month} is due on {date}.", {
        student: s("student"), amount: money("amount"), month: month("period"), date: day("due") }), href: `${base}/payments${child}` };
    case "payment_overdue":
      return { title: t("Payment overdue"), body: t("{student}: {amount} UZS for {month} was due on {date}. Please pay at the centre.", {
        student: s("student"), amount: money("amount"), month: month("period"), date: day("due") }), href: `${base}/payments${child}` };
    case "payment":
      return { title: t("Payment received"), body: t("{amount} UZS received for {student}.", { amount: money("amount"), student: s("student") }), href: `${base}/payments${child}` };
    case "homework_new":
      return { title: t("New homework"), body: t("{title}, due {date}.", { title: s("title"), date: when("due") }),
        href: audience === "student" ? `/student/homework/${s("homework_id")}` : null };
    case "homework_moved":
      return { title: t("New deadline"), body: t("{title}, due {date}.", { title: s("title"), date: when("due") }),
        href: audience === "student" ? `/student/homework/${s("homework_id")}` : null };
    case "homework_withdrawn":
      return { title: t("Homework withdrawn"), body: [t("{title}: you don't have to do it any more.", { title: s("title") }), s("reason")].filter(Boolean).join(" "), href: null };
    case "homework_returned":
      return { title: t("Correct your homework"), body: `${s("title")}: ${s("note")}`,
        href: audience === "student" ? `/student/homework/${s("homework_id")}` : null };
    case "homework_reviewed":
      return { title: t("Homework reviewed"), who: audience === "parent" ? s("student") || undefined : undefined,
        body: t("{title}: {score}%.", { title: s("title"), score: s("score") || "—" }) + (d.feedback ? ` ${s("feedback")}` : ""),
        href: audience === "student" ? `/student/homework/${s("homework_id")}` : audience === "parent" ? `/parent/homework${child}` : null };
    case "teacher_comment":
      return { title: t("Comment from the teacher"), who: [s("student"), s("author")].filter(Boolean).join(" · ") || undefined,
        body: s("body") || (n.body ?? ""), href: audience === "parent" ? `/parent/progress${child}` : null };
    case "chat":
      return { title: t("New message"), body: t("{sender} wrote about {student}.", { sender: s("sender"), student: s("student") }), href: `${base}/chat/${s("thread_id")}` };
    case "announcement":
      // the centre's own words, shown as written
      return { title: t("Announcement"), who: [s("centre"), s("group")].filter(Boolean).join(" · ") || undefined, body: s("body") || (n.body ?? ""), href: null };
    case "mock_scheduled":
      return { title: t("Mock scheduled"), body: t("{name} on {date}.", { name: s("name"), date: when("at") }), href: audience === "student" ? "/student/mocks" : null };
    case "mock_released":
      return { title: t("Mock results"), body: d.score != null || d.level != null
          ? t("{name}: {score} ({level}).", { name: s("name"), score: d.score == null ? "—" : String(d.score), level: s("level") || "—" })
          : t("{name}: practice band {band} (not an official IELTS result).", { name: s("name"), band: d.overall == null ? "—" : Number(d.overall).toFixed(1) }),
        href: `${base}/progress${child}` };
    case "lesson_cancelled":
      return { title: t("Lesson cancelled"), body: t("The {group} lesson on {date} is cancelled.", { group: s("group"), date: when("at") }),
        href: audience === "student" ? "/student/schedule" : null };
    case "lesson_moved":
      return { title: t("Lesson moved"), body: t("The {group} lesson on {from} moved to {date}.", { group: s("group"), from: when("from"), date: when("at") }),
        href: audience === "student" ? "/student/schedule" : null };
    case "lessons_skipped": {
      // Days the job could not fill because the room or mentor was already booked.
      const days = Array.isArray(d.days) ? (d.days as string[]).map((x) => new Date(`${x}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short" })).join(", ") : "";
      return { title: t("Lessons not created"), body: t("{group}: {count} lesson(s) were not created because the room or mentor was already booked ({days}). Add them on the timetable.", {
        group: s("group"), count: s("count"), days }), href: audience === "staff" && d.group_id ? `/groups/${s("group_id")}` : null };
    }
    case "at_risk":
      return { title: t("Students who may leave"), body: t("{n} student(s) missed lessons, homework or payments in the last four weeks.", { n: s("count") }),
        href: audience === "staff" ? "/progress#at-risk" : null };
    case "lead_form":
      return { title: t("New lead from your link"), body: t("{name} left a phone number. Call today.", { name: s("name") }),
        href: audience === "staff" && d.lead_id ? `/leads/${s("lead_id")}` : null };
    case "lead_followups":
      return { title: t("Leads to call back"), body: t("{today} call-back(s) due today, {overdue} overdue.", { today: s("due_today"), overdue: s("overdue") }),
        href: audience === "staff" ? "/leads?view=list" : null };
    case "weekly_report": {
      const parts = [
        Number(d.lessons) > 0 ? t("Lessons: {a} of {b}", { a: s("attended"), b: s("lessons") }) : "",
        Number(d.hw_due) > 0 ? t("Homework: {a} of {b}", { a: s("hw_done"), b: s("hw_due") }) : "",
        d.coins != null && Number(d.coins) !== 0 ? t("Coins: {n}", { n: s("coins") }) : "",
        d.band != null ? `${s("mock")}: ${t("practice band {b}", { b: Number(d.band).toFixed(1) })}` : d.score != null ? `${s("mock")}: ${s("score")} (${t(s("level"))})` : "",
      ].filter(Boolean);
      return { title: t("Week report: {student}", { student: s("student") }), body: parts.join(" · "), href: audience === "parent" ? `/parent/progress${child}` : null };
    }
    case "prize_requested":
      return { title: t("Prize requested"), body: t("{item} for {price} coins.", { item: s("item"), price: s("price") }), href: audience === "staff" ? "/coins" : null };
    case "payslip":
      return { title: t("Payslip ready"), body: t("Your pay for {month}: {amount} UZS.", { month: month("month"), amount: money("amount") }),
        href: audience === "staff" && d.month ? `/payroll?month=${s("month").slice(0, 7)}` : null };
    case "materials_new":
      return { title: t("New learning materials"), body: `${s("group")}: ${s("title")}`, href: audience === "student" ? "/student/materials" : null };
    case "live_link_changed":
      return { title: t(d.online ? "Online lesson link changed" : "Lesson in the classroom"),
        body: t(d.online ? "The {group} lesson on {date} has a new link. Join from Jamy." : "The {group} lesson on {date} is in the classroom.", { group: s("group"), date: when("at") }),
        href: audience === "student" ? "/student/schedule" : null };
    case "schedule_changed":
      return { title: t("Timetable changed"), body: t("The {group} timetable changes from {date}: {time}.", { group: s("group"), date: String(d.from ?? ""), time: `${s("start")}–${s("end")}` }),
        href: audience === "student" ? "/student/schedule" : null };
    case "recovery_connected":   // 0097: to the student and the parents
      return { title: t("Telegram connected for password recovery"), body: t("Codes for a new Jamy password now go to the Telegram the student connected. If the student did not do this, tell the centre."), href: audience === "student" ? "/student/profile" : null };
    case "password_reset":   // 0095: to the student and the parents
      return { title: t("Password changed"), body: t("The student's Jamy password was changed with a link sent to the student's own Telegram. If nobody in the family asked for it, tell the centre."), href: null };
    default:
      return { title: t(n.title), body: n.body ?? "", href: null };
  }
}
