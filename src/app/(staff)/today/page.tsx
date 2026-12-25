import Link from "next/link";
import { BookOpen, CalendarCheck, ChevronRight, ClipboardList, Layers, PenLine, Users } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { loadMentorToday } from "@/lib/academic/mentor-today";
import { Avatar, Badge, Card, EmptyState, PageHeader, StatCard, cn } from "@/components/ui/primitives";
import { StartClass } from "@/components/learning/start-class";
import { intlLocale } from "@/i18n";

export const metadata = { title: "Today" };

/**
 * The mentor's own day: only their groups, lessons, homework, the work they
 * have to mark, mocks they examine and students who need attention.
 */
export default async function MentorTodayPage() {
  const { supabase, workspace, t, locale } = await requireAccess("/today");
  const d = await loadMentorToday(supabase, workspace.centerId, workspace.membershipId);
  const L = intlLocale(locale);
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: d.tz, hour: "2-digit", minute: "2-digit" });
  const day = (iso: string) => new Date(iso).toLocaleDateString(L, { timeZone: d.tz, weekday: "short", day: "numeric", month: "short" });
  const unmarked = d.todayLessons.filter((l) => l.open && l.marked === 0).length;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("My teaching")} title={t("Today")}
        description={t("Your lessons, the work waiting for your marking and the students who need you. Only your own groups are shown.")} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t("Lessons today")} value={d.todayLessons.length} hint={unmarked ? t("{n} to mark attendance", { n: unmarked }) : t("attendance up to date")} icon={CalendarCheck} />
        <StatCard label={t("To review")} value={d.queue.length} hint={t("written or spoken work")} icon={PenLine} />
        <StatCard label={t("My groups")} value={d.groups.length} hint={t("{n} students", { n: d.students })} icon={Layers} />
        <StatCard label={t("Need attention")} value={d.attention.length} hint={t("attendance or homework low")} icon={Users} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <h2 className="border-b border-border/60 px-5 py-3.5 text-[15px] font-semibold">{t("Lessons today")}</h2>
          {d.todayLessons.length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No lessons today.")}</p> : (
            <ul className="divide-y divide-border/50">
              {d.todayLessons.map((l) => (
                <li key={l.id} className="flex items-center gap-2">
                  <Link href={l.open ? `/attendance/${l.id}` : "#"} aria-disabled={!l.open}
                    className={cn("flex min-w-0 flex-1 items-center gap-4 px-5 py-3", l.open ? "hover:bg-white/60" : "pointer-events-none opacity-60")}>
                    <span className="w-[92px] text-[13px] font-medium tabular-nums">{time(l.starts)}–{time(l.ends)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{l.group || t("Group")}</span>
                      <span className="text-[11.5px] text-muted-foreground">{[l.substitute && t("Covering"), l.topic].filter(Boolean).join(" · ") || t("{n} students", { n: l.students })}</span>
                    </span>
                    {l.marked > 0 ? <Badge tone="green">{t("Marked")}</Badge> : l.open ? <Badge tone="amber">{t("Mark attendance")}</Badge> : <Badge>{t("Later")}</Badge>}
                  </Link>
                  {l.live && <span className="pr-5"><StartClass url={l.live} t={t} /></span>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden" >
          <div className="flex items-baseline justify-between border-b border-border/60 px-5 py-3.5">
            <h2 id="queue" className="text-[15px] font-semibold">{t("Assessment queue")}</h2>
            <span className="text-[12px] text-muted-foreground">{t("oldest first")}</span>
          </div>
          {d.queue.length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("Nothing waiting for your review.")}</p> : (
            <ul className="divide-y divide-border/50">
              {d.queue.slice(0, 12).map((q) => (
                <li key={q.submission}>
                  <Link href={`/homework/${q.homework}`} className="flex items-center gap-3 px-5 py-3 hover:bg-white/60">
                    <Avatar name={q.student || "?"} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{q.student}</span>
                      <span className="block truncate text-[11.5px] text-muted-foreground">{[q.title, q.group].filter(Boolean).join(" · ")}</span>
                    </span>
                    {q.submitted && <span className="hidden text-[11.5px] text-muted-foreground sm:block">{day(q.submitted)}</span>}
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
              {d.queue.length > 12 && <li className="px-5 py-2.5 text-[12px] text-muted-foreground">{t("{n} more", { n: d.queue.length - 12 })}</li>}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <div className="flex items-baseline justify-between border-b border-border/60 px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">{t("Homework this week")}</h2>
            <Link href="/homework" className="text-[12px] text-muted-foreground hover:underline">{t("All homework")}</Link>
          </div>
          {d.assignments.length === 0 ? (
            <EmptyState icon={BookOpen} title={t("No homework due this week")} description={t("Set work from the library, an upload or AI.")}
              action={<Link href="/homework/new" className="text-[12.5px] font-medium text-[#12392B] hover:underline">{t("Create assignment")}</Link>} />
          ) : (
            <ul className="divide-y divide-border/50">
              {d.assignments.map((h) => (
                <li key={h.id}>
                  <Link href={`/homework/${h.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-white/60">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{h.title}</span>
                      <span className="text-[11.5px] text-muted-foreground">{h.group} · {t(h.past ? "was due {d}" : "due {d}", { d: day(h.due) })}</span>
                    </span>
                    <span className="text-[12.5px] tabular-nums text-muted-foreground">{h.done}/{h.total}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {d.drafts.length > 0 && (
            <div className="border-t border-border/60 px-5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[#5F6B66]">{t("My drafts")}</p>
              <ul className="mt-1.5 space-y-1">
                {d.drafts.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                    <Link href={`/homework/assignments/${a.id}`} className="truncate hover:underline">{a.title}</Link>
                    <Badge tone={a.status === "pending_approval" ? "amber" : "neutral"}>{t(a.status === "pending_approval" ? "Waiting for approval" : "Draft")}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card className="overflow-hidden">
          <h2 className="border-b border-border/60 px-5 py-3.5 text-[15px] font-semibold">{t("Mocks")}</h2>
          {d.mocks.length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("No mock sessions coming up for your groups.")}</p> : (
            <ul className="divide-y divide-border/50">
              {d.mocks.map((m) => (
                <li key={m.id}>
                  <Link href={`/mocks/${m.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-white/60">
                    <ClipboardList className="h-4 w-4 shrink-0 text-[#3B4A42]" strokeWidth={1.8} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{m.name}</span>
                      <span className="text-[11.5px] text-muted-foreground">{[day(m.at), m.group, m.examiner && t("You examine")].filter(Boolean).join(" · ")}</span>
                    </span>
                    {m.resultsDue ? <Badge tone="amber">{t("Enter results")}</Badge> : <Badge tone="blue">{t(m.status === "in_progress" ? "In progress" : "Scheduled")}</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
        <Card className="overflow-hidden">
          <h2 className="border-b border-border/60 px-5 py-3.5 text-[15px] font-semibold">{t("My groups")}</h2>
          {d.groups.length === 0 ? (
            <EmptyState icon={Layers} title={t("No groups yet")} description={t("An administrator assigns you to groups. They will appear here.")} />
          ) : (
            <ul className="divide-y divide-border/50">
              {d.groups.map((g) => (
                <li key={g.id}>
                  <Link href={`/groups/${g.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-white/60">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{g.name}</span>
                      <span className="text-[11.5px] text-muted-foreground">
                        {t("{n} students", { n: g.students })}{g.next ? ` · ${t("next {d}", { d: `${day(g.next)} ${time(g.next)}` })}` : ""}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-border/60 px-5 py-3.5">
            <h2 className="text-[15px] font-semibold">{t("Student progress")}</h2>
            <p className="text-[12px] text-muted-foreground">{t("Your active students with attendance under 85% or less than 60% of homework done.")}</p>
          </div>
          {d.attention.length === 0 ? <p className="px-5 py-4 text-[13px] text-muted-foreground">{t("Nobody needs attention right now.")}</p> : (
            <ul className="divide-y divide-border/50">
              {d.attention.slice(0, 15).map((s) => (
                <li key={s.id}>
                  <Link href={`/students/${s.id}?tab=progress`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 hover:bg-white/60">
                    <span className="flex items-center gap-3"><Avatar name={s.name || "?"} size="sm" /><span className="text-[13px] font-medium">{s.name}</span></span>
                    <span className="flex flex-wrap gap-1">
                      {s.attendance != null && s.attendance < 85 && <Badge tone={s.atRisk ? "red" : "amber"}>{t("Attendance {n}%", { n: Math.round(s.attendance) })}</Badge>}
                      {s.homework != null && s.homework < 60 && <Badge tone="amber">{t("Homework {n}%", { n: s.homework })}</Badge>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
