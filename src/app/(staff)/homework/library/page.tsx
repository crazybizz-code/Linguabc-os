import Link from "next/link";
import { BookA, BookOpenText, ChevronLeft, ChevronRight, ClipboardList, Headphones, Layers, Library, Mic, Newspaper, PenLine, Search, SpellCheck, type LucideIcon } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Badge, Card, cn, EmptyState, inputClass, PageHeader } from "@/components/ui/primitives";
import { LEVELS, levelRange } from "@/lib/library/render";
import { COURSE_LABEL, type Course, type Level } from "@/lib/ai/draft";
import { COURSES, MATERIAL_LABEL, materialLabels, SET_KINDS } from "@/lib/library/labels";

export const metadata = { title: "Library" };
const PAGE = 24, FEW = 12;
const ICON: Record<string, LucideIcon> = { grammar_set: SpellCheck, vocabulary_set: BookA, mixed_set: Layers, reading_passage: BookOpenText, listening_section: Headphones, writing_task: PenLine, speaking_task: Mic };
const filterClass = "h-10 rounded-[10px] border border-border/80 bg-[#FCF8F4] pl-3 pr-8 text-[13px] text-[#17211D] focus:outline-none";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function LibraryPage({ searchParams }: PageProps<"/homework/library">) {
  const sp = await searchParams;
  const q = one(sp.q).trim().slice(0, 80);
  const kind = ["article", "podcast", "test", "set", ...SET_KINDS].includes(one(sp.kind)) ? one(sp.kind) : "";
  const course = COURSES.includes(one(sp.course)) ? one(sp.course) : "";
  const ofSets = kind === "set" || SET_KINDS.includes(kind);
  const level = (LEVELS as readonly string[]).includes(one(sp.level)) ? one(sp.level) : "";
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const { supabase, t } = await requireAccess("/homework/library");

  let query = supabase.from("library_items")
    .select("id, kind, title, summary, description, level_min, level_max, topics, minutes, duration_seconds, source_name, questions", { count: "exact" })
    .eq("status", "published");
  if (kind) query = query.eq("kind", kind);
  if (level) query = query.lte("level_min", level).gte("level_max", level);
  if (q) query = query.ilike("title", `%${q.replace(/[%_\\]/g, "")}%`);
  // whole tests come first, on the first page of an unnarrowed list or by themselves
  let testQuery = supabase.from("library_tests").select("id, title, skill, level, course, question_count").eq("status", "published");
  if (level) testQuery = testQuery.eq("level", level as Level);
  if (q) testQuery = testQuery.ilike("title", `%${q.replace(/[%_\\]/g, "")}%`);
  // a Listening test is the same for both kinds of IELTS
  if (course) testQuery = testQuery.or(`course.eq.${course},skill.eq.listening`);
  // sets (0109): a few on the first page, all of them by themselves; the search also knows their topics
  let setQuery = supabase.from("library_sets").select("id, kind, title, description, topics, level, course, question_count", { count: "exact" }).eq("status", "published");
  if (SET_KINDS.includes(kind)) setQuery = setQuery.eq("kind", kind);
  if (level) setQuery = setQuery.eq("level", level as Level);
  if (course) setQuery = setQuery.eq("course", course);
  const find = q.replace(/[^\p{L}\p{N} -]/gu, " ").replace(/\s+/g, " ").trim();
  if (q) setQuery = find ? setQuery.or(`title.ilike."%${find}%",topics.cs.{"${find.toLowerCase()}"}`) : setQuery.ilike("title", `%${q.replace(/[%_\\]/g, "")}%`);
  const first = kind === "" && page === 1, none = { data: [], count: 0 };
  const [{ data: tests }, { data: sets, count: setCount }, { data: items, count }] = await Promise.all([
    (first || kind === "test") && course !== "general" ? testQuery.order("created_at", { ascending: false }).limit(200) : none,
    ofSets ? setQuery.order("created_at", { ascending: false }).order("id").range((page - 1) * PAGE, page * PAGE - 1) : first ? setQuery.order("created_at", { ascending: false }).order("id").limit(FEW) : none,
    // articles and podcasts are General English
    kind === "test" || ofSets || (course && course !== "general") ? none : query.order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
  ]);
  const pages = Math.max(1, Math.ceil(((ofSets ? setCount : count) ?? 0) / PAGE));
  const href = (p: Record<string, string | number>) => {
    const u = new URLSearchParams({ ...(q && { q }), ...(kind && { kind }), ...(level && { level }), ...(course && { course }) });
    Object.entries(p).forEach(([k, v]) => (v ? u.set(k, String(v)) : u.delete(k)));
    const s = u.toString();
    return `/homework/library${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <Link href="/homework" className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground max-lg:-my-2 max-lg:min-h-11 hover:text-[#17211D]"><ChevronLeft className="h-4 w-4" /> {t("Homework")}</Link>
      <PageHeader eyebrow={t("Jamy library")} title={t("Library")}
        description={t("Grammar, vocabulary, reading, listening, writing and speaking work from A1 to C2, articles, podcasts and whole IELTS tests. Open one to preview it and set it for a group.")} />

      <form className="flex flex-wrap items-center gap-2" action="/homework/library">
        <label className="relative w-full sm:w-auto sm:min-w-[280px] sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input name="q" defaultValue={q} placeholder={t("Search titles")} className={cn(inputClass, "pl-9")} />
        </label>
        <select name="kind" defaultValue={kind} className={filterClass}>
          <option value="">{t("All types")}</option>
          <option value="article">{t("Articles")}</option>
          <option value="podcast">{t("Podcasts")}</option>
          <option value="test">{t("IELTS tests")}</option>
          <option value="set">{t("All practice sets")}</option>
          {SET_KINDS.map((k) => <option key={k} value={k}>{t(MATERIAL_LABEL[k])}</option>)}
        </select>
        <select name="level" defaultValue={level} className={filterClass}>
          <option value="">{t("All levels")}</option>
          {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <select name="course" defaultValue={course} aria-label={t("Course")} className={filterClass}>
          <option value="">{t("All courses")}</option>
          {COURSES.map((c) => <option key={c} value={c}>{t(COURSE_LABEL[c as Course])}</option>)}
        </select>
        <button className="h-10 rounded-[10px] border border-border/80 bg-[#FCF8F4] px-4 text-[13px] font-medium">{t("Filter")}</button>
        <span className="ml-auto text-[12px] text-muted-foreground">{t("{n} items", { n: (count ?? 0) + (tests?.length ?? 0) + (setCount ?? 0) })}</span>
      </form>

      {!!tests?.length && (
        <section className="space-y-3">
          <h2 className="text-[15px] font-semibold">{t("IELTS tests")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tests.map((x) => (
              <Link key={x.id} href={`/homework/library/tests/${x.id}`} className="flex flex-col rounded-[16px] border border-border/70 bg-[#FCF8F4] p-4 transition-colors hover:bg-white/70">
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  <ClipboardList className="h-3.5 w-3.5" /> {t(x.skill === "listening" ? "Listening test" : "Reading test")}{x.skill === "reading" && ` · ${t(COURSE_LABEL[x.course as Course])}`}
                  {x.level && <span className="ml-auto"><Badge tone="neutral" dot={false}>{x.level}</Badge></span>}
                </div>
                <p className="mt-2 line-clamp-2 text-[14px] font-medium leading-snug">{x.title}</p>
                <p className="mt-auto pt-3 text-[11px] text-muted-foreground">{t("{n} questions", { n: x.question_count })} · {t("the whole test or one part")}</p>
              </Link>
            ))}
          </div>
        </section>
      )}
      {!!sets?.length && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[15px] font-semibold">{t(SET_KINDS.includes(kind) ? MATERIAL_LABEL[kind] : "Practice sets")}</h2>
            {first && (setCount ?? 0) > FEW && <Link href={href({ kind: "set" })} className="text-[12.5px] font-medium text-[#12392B] underline">{t("All {n} sets", { n: setCount ?? 0 })}</Link>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {sets.map((s) => {
              const Icon = ICON[s.kind] ?? Layers;
              return (
                <Link key={s.id} href={`/homework/library/sets/${s.id}`} className="flex flex-col rounded-[16px] border border-border/70 bg-[#FCF8F4] p-4 transition-colors hover:bg-white/70">
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <Icon className="h-3.5 w-3.5 shrink-0" /> {materialLabels(s.kind, s.course).map((l) => t(l)).join(" · ")}
                    <span className="ml-auto"><Badge tone="neutral" dot={false}>{s.level}</Badge></span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-[14px] font-medium leading-snug">{s.title}</p>
                  <p className="mt-1 line-clamp-2 text-[12px] text-muted-foreground">{s.description}</p>
                  <p className="mt-auto pt-3 text-[11px] text-muted-foreground">{[t("{n} questions", { n: s.question_count }), ...s.topics.slice(0, 2)].join(" · ")}</p>
                </Link>
              );
            })}
          </div>
        </section>
      )}
      {!items?.length ? !tests?.length && !sets?.length && (
        <Card><EmptyState icon={Library} title={t("Nothing in the library matches")} description={t("Try another level or clear the search.")} /></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((i) => {
            const Icon = i.kind === "podcast" ? Headphones : Newspaper;
            const mins = i.kind === "podcast" && i.duration_seconds ? Math.round(i.duration_seconds / 60) : i.minutes;
            return (
              <Link key={i.id} href={`/homework/library/${i.id}`} className="flex flex-col rounded-[16px] border border-border/70 bg-[#FCF8F4] p-4 transition-colors hover:bg-white/70">
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Icon className="h-3.5 w-3.5" /> {t(i.kind === "podcast" ? "Podcast" : "Article")}
                  {mins ? <>· {t("{n} min", { n: mins })}</> : null}
                  <span className="ml-auto"><Badge tone="neutral" dot={false}>{levelRange(i.level_min, i.level_max)}</Badge></span>
                </div>
                <p className="mt-2 line-clamp-2 text-[14px] font-medium leading-snug">{i.title}</p>
                {(i.summary || i.description) && <p className="mt-1 line-clamp-2 text-[12px] text-muted-foreground">{i.summary || i.description}</p>}
                <p className="mt-auto pt-3 text-[11px] text-muted-foreground">
                  {[i.source_name, t("{n} questions", { n: Array.isArray(i.questions) ? i.questions.length : 0 }), ...(i.topics ?? []).slice(0, 2)].filter(Boolean).join(" · ")}
                </p>
              </Link>
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-[12.5px]">
          {page > 1 ? <Link href={href({ page: page - 1 })} className="flex items-center gap-1 rounded-[9px] border border-border/80 px-3 py-1.5"><ChevronLeft className="h-4 w-4" />{t("Previous")}</Link> : <span />}
          <span className="text-muted-foreground">{t("Page {a} of {b}", { a: page, b: pages })}</span>
          {page < pages ? <Link href={href({ page: page + 1 })} className="flex items-center gap-1 rounded-[9px] border border-border/80 px-3 py-1.5">{t("Next")}<ChevronRight className="h-4 w-4" /></Link> : <span />}
        </div>
      )}
    </div>
  );
}
