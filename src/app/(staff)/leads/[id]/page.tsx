import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { todayISO } from "@/lib/dates";
import { Badge, Card, cn } from "@/components/ui/primitives";
import { intlLocale } from "@/i18n";
import { AddNote, BookTrial, ConvertLead, MarkLost, MoveStage, type GroupChoice, type LessonChoice } from "../lead-forms";
import { STAGE_LABEL, STAGE_TONE, lostLabel, sourceLabel } from "../labels";

export const metadata = { title: "Lead" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeadPage({ params }: PageProps<"/leads/[id]">) {
  const { supabase, workspace, t, locale } = await requireAccess("/leads/[id]");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const center = workspace.centerId;

  const { data: lead } = await supabase.from("leads").select("*").eq("id", id).eq("center_id", center).maybeSingle();
  if (!lead) notFound();
  const closed = lead.stage === "enrolled" || lead.stage === "lost";
  const now = new Date();
  const in3weeks = new Date(now.getTime() + 21 * 864e5);

  const [events, members, course, branch, trial, groups, courses, lessons] = await Promise.all([
    supabase.from("lead_events").select("id, kind, stage, lost_reason, note, actor_id, at").eq("lead_id", id).order("at", { ascending: false }).order("kind", { ascending: false }),
    supabase.from("memberships").select("id, full_name").eq("center_id", center),
    lead.course_id ? supabase.from("courses").select("name").eq("id", lead.course_id).maybeSingle() : Promise.resolve({ data: null }),
    lead.branch_id ? supabase.from("branches").select("name").eq("id", lead.branch_id).maybeSingle() : Promise.resolve({ data: null }),
    lead.trial_lesson_id ? supabase.from("lessons").select("starts_at, group_id").eq("id", lead.trial_lesson_id).maybeSingle() : Promise.resolve({ data: null }),
    closed ? Promise.resolve({ data: [] }) : supabase.from("group_overview").select("id, name, course_id, capacity, student_count").eq("center_id", center).eq("status", "active").order("name"),
    supabase.from("courses").select("id, name, default_monthly_fee").eq("center_id", center),
    closed ? Promise.resolve({ data: [] }) : supabase.from("lessons").select("id, starts_at, group_id").eq("center_id", center).eq("status", "scheduled")
      .gt("starts_at", now.toISOString()).lt("starts_at", in3weeks.toISOString()).order("starts_at").limit(300),
  ]);

  const memberName = new Map((members.data ?? []).map((m) => [m.id, m.full_name]));
  const courseMap = new Map((courses.data ?? []).map((c) => [c.id, c]));
  const allGroups = groups.data ?? [];
  const groupName = new Map(allGroups.map((g) => [g.id!, g.name!]));
  if (trial.data?.group_id && !groupName.has(trial.data.group_id)) {
    const { data } = await supabase.from("groups").select("name").eq("id", trial.data.group_id).maybeSingle();
    if (data) groupName.set(trial.data.group_id, data.name);
  }

  const dateTime = (iso: string) => new Date(iso).toLocaleString(intlLocale(locale), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tashkent" });
  const dateOnly = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "long", timeZone: "UTC" });

  // Lessons of groups teaching the course they asked about come first.
  const lessonChoices: LessonChoice[] = (lessons.data ?? [])
    .filter((l) => groupName.has(l.group_id))
    .map((l) => {
      const g = allGroups.find((x) => x.id === l.group_id);
      const match = !!lead.course_id && g?.course_id === lead.course_id;
      return { id: l.id, match, label: `${dateTime(l.starts_at)} · ${groupName.get(l.group_id)}${g?.course_id ? ` · ${courseMap.get(g.course_id)?.name ?? ""}` : ""}` };
    })
    .sort((a, b) => Number(b.match) - Number(a.match))
    .map(({ id, label }) => ({ id, label }));

  const askedFor = (courseId: string | null) => Number(!!lead.course_id && courseId === lead.course_id);
  const groupChoices: GroupChoice[] = [...allGroups]
    .sort((a, b) => askedFor(b.course_id) - askedFor(a.course_id))
    .map((g) => ({
      id: g.id!, name: g.name!, courseName: courseMap.get(g.course_id!)?.name ?? "",
      fee: Number(courseMap.get(g.course_id!)?.default_monthly_fee ?? 0),
      seatsLeft: g.capacity == null ? null : Math.max(0, g.capacity - (g.student_count ?? 0)),
    }));

  const eventText = (e: NonNullable<typeof events.data>[number]) => {
    if (e.kind === "created") return t("Lead added");
    if (e.kind === "note") return t("Note");
    if (e.kind === "form") return t("Sent the online form");
    if (e.kind === "test") return t("Level test finished");
    if (e.kind === "trial") return t("Trial booked for {when}", { when: e.note ?? "" });
    if (e.kind === "converted") return t("Enrolled");
    if (e.stage === "lost") return t("Marked lost: {reason}", { reason: t(lostLabel(e.lost_reason)) });
    return t("Moved to {stage}", { stage: t(STAGE_LABEL[e.stage ?? "new"]) });
  };
  const today = todayISO();

  const facts: [string, React.ReactNode][] = [
    [t("Phone"), lead.phone ?? "—"],
    [t("Who called"), lead.contact_name ?? "—"],
    [t("Source"), `${t(sourceLabel(lead.source))}${lead.source_note ? ` · ${lead.source_note}` : ""}`],
    [t("Course"), [course.data?.name, lead.level].filter(Boolean).join(" · ") || "—"],
    ...(lead.test_level ? [[t("Level test"), t("{correct} of {total} · {level}", { correct: lead.test_correct, total: lead.test_total, level: lead.test_level === "A0" ? t("Beginner") : lead.test_level })] as [string, string]] : []),
    ...(branch.data ? [[t("Branch"), branch.data.name] as [string, string]] : []),
    [t("Added"), `${new Date(lead.created_at).toLocaleDateString(intlLocale(locale), { day: "numeric", month: "long", timeZone: "Asia/Tashkent" })}${lead.assigned_to ? ` · ${memberName.get(lead.assigned_to) ?? ""}` : ""}`],
  ];

  return (
    <div className="space-y-6">
      <Link href="/leads" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground hover:text-[#17211D]">
        <ArrowLeft className="h-3.5 w-3.5" /> {t("Leads")}
      </Link>

      <div className="flex flex-col gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-[#17211D]">{lead.full_name}</h1>
            <Badge tone={STAGE_TONE[lead.stage]}>{t(STAGE_LABEL[lead.stage])}</Badge>
          </div>
          {lead.stage === "lost" && (
            <p className="mt-1 text-[13px] text-[#B4483D]">{t(lostLabel(lead.lost_reason))}{lead.lost_note ? ` · ${lead.lost_note}` : ""}</p>
          )}
          {!closed && (
            <p className={cn("mt-1 text-[13px]", lead.next_follow_up_on && lead.next_follow_up_on <= today ? "font-medium text-[#B4483D]" : "text-muted-foreground")}>
              {lead.next_follow_up_on ? t("Next call: {date}", { date: dateOnly(lead.next_follow_up_on) }) : t("No call planned")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {lead.stage === "enrolled" && lead.student_id && (
            <Link href={`/students/${lead.student_id}`} className="inline-flex h-10 items-center rounded-[11px] bg-[#12392B] px-4 text-[13px] font-medium text-[#FAF5EF]">{t("Open student")}</Link>
          )}
          {lead.stage === "lost" && <MoveStage leadId={lead.id} stage={lead.stage} hasTrial={!!lead.trial_lesson_id} />}
          {!closed && (
            <>
              <MoveStage leadId={lead.id} stage={lead.stage} hasTrial={!!lead.trial_lesson_id} />
              <BookTrial leadId={lead.id} lessons={lessonChoices} rebook={!!lead.trial_lesson_id} />
              <MarkLost leadId={lead.id} />
              <ConvertLead leadId={lead.id} groups={groupChoices} imported={!!lead.student_id} hasContact={!!lead.contact_name} today={today} />
            </>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <Card className="p-5">
            <dl className="space-y-3 text-[13px]">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] uppercase tracking-[0.08em] text-[#5F6B66]">{k}</dt>
                  <dd className="mt-0.5 text-[#17211D]">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
          {trial.data && (
            <Card className="p-5">
              <p className="text-[11px] uppercase tracking-[0.08em] text-[#5F6B66]">{t("Trial lesson")}</p>
              <p className="mt-1 text-[13.5px] font-medium">{dateTime(trial.data.starts_at)}</p>
              <p className="text-[12.5px] text-muted-foreground">{groupName.get(trial.data.group_id) ?? ""}</p>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {lead.stage !== "enrolled" && (
            <Card className="p-5">
              <p className="mb-3 text-[13.5px] font-semibold">{t("Log a call or message")}</p>
              <AddNote leadId={lead.id} />
            </Card>
          )}
          <Card className="p-5">
            <p className="mb-3 text-[13.5px] font-semibold">{t("History")}</p>
            <ol className="space-y-4">
              {(events.data ?? []).map((e) => (
                <li key={e.id} className="relative border-l-2 border-[#E6DCD3] pl-4">
                  <p className="text-[13px] font-medium text-[#17211D]">{eventText(e)}</p>
                  {e.note && e.kind !== "trial" && e.kind !== "test" && <p className="mt-0.5 whitespace-pre-wrap text-[13px] text-[#3B4A42]">{e.note}</p>}
                  <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                    {dateTime(e.at)}{e.actor_id ? ` · ${memberName.get(e.actor_id) ?? ""}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
