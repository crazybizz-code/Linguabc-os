/**
 * What the mentor's screen shows about automatic assessment, built from the
 * rows RLS lets the mentor read (assessment_jobs, submission_assessments,
 * assessment_releases). Pure: no server imports.
 */
import { readStamp, type StampInfo } from "./release.ts";
import type { ExamEstimate } from "../exams.ts";
import { bandPercent } from "./score.ts";

export type AssessmentItem = {
  type?: "open" | "speak"; band?: number; percent?: number;
  /** Marked by the level (levels.ts): criteria have `mark`, out of 5. */
  scale?: "level"; level?: string;
  /** Bands for an IELTS task, percentages for anything else (app.shown_items; asScores for staff). */
  criteria?: { name: string; band?: number; mark?: number; percent?: number; comment?: string; /** In a mentor's marks: left as the AI gave it (0111). */ from?: "ai" }[];
  corrections?: { original: string; better?: string; why?: string }[];
  feedback?: string; words?: number; transcript?: string;
  /** What the AI read in the task's picture (0103). Staff only: app.shown_items leaves it out. */
  visual?: { shows: string; facts: string[]; wrong: { quote: string; picture: string }[] };
};
export type AssessmentVersion = {
  id: string; version: number; source: "ai" | "mentor"; band: number | null; final: number | null;
  flags: string[]; feedback: string | null; items: Record<string, AssessmentItem>; at: string; redacted: boolean;
  /** The rubric, prompt and task types that made it (release.ts). */
  made: StampInfo;
  /** A speaking or writing test: the estimate for the whole of it. */
  exam: ExamEstimate | null;
};
export type AssessmentView = {
  job: { status: string; hold: string | null; error: string | null; byMentor: boolean } | null;
  ai: AssessmentVersion | null;               // the latest AI version
  release: { id: string; kind: string; assessmentId: string; band: number | null; at: string } | null;   // the current release
  /** The criteria a mentor gave by hand, when that is the current release (0101). */
  mine?: Record<string, AssessmentItem> | null;
  /** The AI version `mine` corrects. */
  mineOf?: string | null;
  /** The items of the current release, when it is a mentor's version: their notes on each task are kept from it. */
  notes?: Record<string, AssessmentItem> | null;
  /** What the student has now, the same for everybody who sees it. */
  final?: { band: number | null; score: number | null; byMentor: boolean } | null;
  history: { version: number; source: string; final: number | null; band: number | null; at: string; released?: string }[];
};

/** Shown wherever an AI band is (translated in the UI). True until a rubric passes docs/CALIBRATION.md. */
export const ESTIMATE_NOTE = "AI estimate, not calibrated against examiner marks. Not an official IELTS score.";

/** The same for a band a teacher gave without an AI result. */
export const BAND_BY_HAND = "A band given by the teacher. Not an official IELTS score.";

/** The same for the marks of a whole Reading or Listening test (0101). */
export const BAND_BY_MARKS = "An estimate from the number of right answers. Not an official IELTS score.";

/** What marks out of 5 mean. */
export const LEVEL_NOTE = "Marks are out of 5 for level {level}: 3 is what the level asks for.";

/** The same for work that has no band. */
export const SCORE_NOTE = "An estimate by the AI. Your teacher's mark is the one that counts.";

/** 6.0, 6.5, and 6.25 for the mean of several answers: never rounded to another half. */
export const bandText = (n: number) => (Number.isInteger(n * 2) ? n.toFixed(1) : n.toFixed(2));
const pct = (n: number | undefined) => (n == null ? "—" : `${Math.round(n)}%`);
export const criterionMark = (c: { band?: number; mark?: number; percent?: number }) => (c.mark != null ? `${c.mark}/5` : c.band != null ? bandText(c.band) : pct(c.percent));
export const itemMark = (it: AssessmentItem, t: (k: string, v?: Record<string, string | number>) => string) =>
  (it.band != null ? t(it.type === "speak" ? "practice estimate {band}" : "estimated band {band}", { band: it.band.toFixed(1) }) : it.percent != null ? pct(it.percent) : "");
/** What a result that is not an IELTS task shows, also to staff: the same judgement, without a band. */
export const asScores = (it: AssessmentItem): AssessmentItem => ({ ...it, band: undefined, percent: it.percent ?? (it.band != null ? bandPercent(it.band) : undefined),
  criteria: it.criteria?.map((c) => ({ name: c.name, comment: c.comment, mark: c.mark, percent: c.percent ?? (c.band != null ? bandPercent(c.band) : undefined) })) });

/** Plain-English labels (translated in the UI) for the flags that send work to a mentor. */
export const FLAG_LABEL: Record<string, string> = {
  too_short: "Shorter than asked",
  off_topic: "May be off topic",
  not_english: "Mostly not in English",
  suspected_injection: "Tries to instruct the marker",
  unverified_quotes: "Some corrections did not match the answer",
  inconsistent: "Bands look inconsistent",
  outlier: "Unusually high for the length",
  unassessable: "Could not be marked fairly",
  no_audio: "A recording could not be opened",
  audio_too_long: "Recordings too long for AI",
  visual_missing: "The AI did not have the chart or picture: mark this answer yourself",
  visual_unreadable: "The AI could not read the chart or picture: mark this answer yourself",
  incomplete: "Something is missing, so there is no band for the whole test",
};

const HOLD: Record<string, string> = {
  limit_day: "The centre's daily AI limit is reached. It continues tomorrow.",
  limit_month: "The centre's monthly AI limit is reached.",
  budget: "The centre's monthly AI budget is spent.",
  budget_reserved: "Waiting: the rest of this month's AI budget is held by work in progress.",
  no_plan: "The centre has no AI plan yet. Mark this work yourself.",
  plan_expired: "The centre's AI plan has ended. Mark this work yourself.",
  not_in_plan: "AI marking is not in the centre's plan. Mark this work yourself.",
  price_unknown: "Waiting: the AI model's price is not set.",
  ai_unconfigured: "AI is not configured yet.",
  ai_total: "AI is paused: Jamy's overall AI limit is reached. Mark this work yourself, or wait.",
  ai_credits: "The AI account is out of credit.",
};

export type AssessmentState = "none" | "waiting" | "held" | "retrying" | "running" | "ready" | "unscored" | "failed" | "cancelled";

/**
 * What the mentor is told, for every state of the latest job (translated in
 * the UI). `note`: a newer request that ended without a result, so the
 * result on screen is the earlier one.
 */
export function assessmentStatus(v: AssessmentView): { state: AssessmentState; live: boolean; text: string; note?: string } {
  const j = v.job;
  if (j?.status === "processing") return { state: "running", live: true, text: "The AI is checking this work." };
  if (j?.status === "pending") {
    if (j.hold) return { state: "held", live: true, text: HOLD[j.hold] ?? "AI assessment is waiting." };
    if (j.error) return { state: "retrying", live: true, text: "The last AI try did not work. It tries again by itself in a few minutes." };
    return { state: "waiting", live: true, text: "Waiting for the AI to start." };
  }
  const ended = j?.status === "failed" ? "failed" : j?.status === "cancelled" ? "cancelled" : null;
  if (v.ai) {
    const note = ended === "failed" ? "The new AI check failed. This is the earlier result."
      : ended === "cancelled" ? "The new AI check was stopped. This is the earlier result." : undefined;
    return v.ai.final == null
      ? { state: "unscored", live: false, text: "The AI could not mark every answer (see the warnings). Give the score yourself.", note }
      : { state: "ready", live: false, text: v.ai.band == null ? "AI estimate (uncalibrated) · {score}%" : "AI estimate (uncalibrated) · band {band} · {score}%", note };
  }
  if (ended === "failed") return { state: "failed", live: false, text: j!.error === "calls_lost" ? "The AI was asked twice and its answer did not arrive. Mark it yourself or ask again." : "The AI could not check this work. Mark it yourself or ask again." };
  if (ended === "cancelled") return { state: "cancelled", live: false, text: j!.error === "already_reviewed" ? "The AI check was stopped: this work was already marked."
    : j!.error === "speaking_off" ? "The AI does not mark speaking for now. Listen to the recordings and mark it yourself."
    : j!.error === "beta_off" ? "The AI does not mark this kind of work in your centre for now. Mark it yourself."
    : j!.error === "disabled" ? "The AI check was stopped: automatic assessment was switched off."
    : j!.error === "answers_changed" ? "The AI check was stopped: the answers changed. Ask again to check the new ones."
    : "The AI check was stopped. Mark it yourself or ask again." };
  return { state: "none", live: false, text: "No AI assessment." };
}

type JobRow = { submission_id: string; status: string; hold_reason: string | null; last_error: string | null; created_at: string };

/** Changes whenever the latest AI check of any submission does; the open page compares it to know when to reload. */
export function jobsFingerprint(jobs: JobRow[]): string {
  const last = new Map<string, JobRow>();
  for (const j of jobs) { const p = last.get(j.submission_id); if (!p || p.created_at.localeCompare(j.created_at) <= 0) last.set(j.submission_id, j); }
  return [...last.values()].map((j) => [j.submission_id, j.created_at, j.status, j.hold_reason ?? "", j.last_error ?? ""].join("|")).sort().join(";");
}

/** The row badge: where the automatic assessment of this submission stands. */
export function assessmentBadge(status: string, v: AssessmentView | undefined): { label: string; tone: "blue" | "amber" | "green" | "neutral" } | null {
  if (!v) return null;
  if (status === "reviewed") return v.release?.kind === "auto" ? { label: "Released by AI", tone: "neutral" } : null;
  if (status !== "submitted") return null;
  const live = v.job && (v.job.status === "pending" || v.job.status === "processing");
  if (live && v.job!.hold) return { label: "AI on hold", tone: "amber" };
  if (live) return { label: "AI checking", tone: "blue" };
  if (v.ai) return v.ai.flags.length ? { label: "Needs your check", tone: "amber" } : { label: "AI result ready", tone: "green" };
  if (v.job?.status === "failed") return { label: "AI could not check", tone: "amber" };
  if (v.job?.status === "cancelled") return { label: "AI check stopped", tone: "neutral" };
  return null;
}

export function buildViews(
  jobs: { submission_id: string; status: string; hold_reason: string | null; last_error: string | null; requested_by: string | null; created_at: string }[],
  versions: { id: string; submission_id: string; version: number; source: string; band: number | string | null; final_score: number | string | null;
    flags: string[] | null; feedback: string | null; items: unknown; created_at: string; redacted_at: string | null; prompt_version?: string | null; exam?: unknown; by_criteria?: boolean | null; based_on?: string | null }[],
  releases: { id: string; submission_id: string; kind: string; assessment_id: string; supersedes: string | null; created_at: string }[],
  /** When each submission was last returned for correction (0099): what was made before that is about the earlier answers. */
  returned: Map<string, string | null> = new Map(),
): Map<string, AssessmentView> {
  const out = new Map<string, AssessmentView>();
  const view = (id: string) => out.get(id) ?? (out.set(id, { job: null, ai: null, release: null, history: [] }), out.get(id)!);
  const num = (x: number | string | null) => (x == null ? null : Number(x));
  const current = (r: { submission_id: string; created_at: string }) => { const at = returned.get(r.submission_id); return !at || Date.parse(r.created_at) > Date.parse(at); };
  for (const j of jobs.filter(current).sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    view(j.submission_id).job = { status: j.status, hold: j.hold_reason, error: j.last_error, byMentor: j.requested_by != null };
  }
  const superseded = new Set(releases.map((r) => r.supersedes).filter(Boolean));
  const bandOf = new Map(versions.map((a) => [a.id, num(a.band)]));
  const releasedAs = new Map(releases.map((r) => [r.assessment_id, r.kind]));
  for (const r of releases) if (!superseded.has(r.id) && current(r)) view(r.submission_id).release = { id: r.id, kind: r.kind, assessmentId: r.assessment_id, band: bandOf.get(r.assessment_id) ?? null, at: r.created_at };
  for (const a of [...versions].sort((x, y) => x.version - y.version)) {
    const v = view(a.submission_id);
    v.history.push({ version: a.version, source: a.source, final: num(a.final_score), band: num(a.band), at: a.created_at, released: releasedAs.get(a.id) });
    if (v.release?.assessmentId === a.id) v.final = { band: num(a.band), score: num(a.final_score), byMentor: a.source === "mentor" };
    if (a.source === "mentor" && v.release?.assessmentId === a.id && Object.keys((a.items ?? {}) as object).length) {
      v.notes = a.items as Record<string, AssessmentItem>;
      if (a.by_criteria || !a.based_on) { v.mine = v.notes; v.mineOf = a.based_on ?? null; }   // otherwise the marks in it are the AI's, or nobody's
    }
    if (a.source === "ai" && current(a)) v.ai = {
      id: a.id, version: a.version, source: "ai", band: num(a.band), final: num(a.final_score), flags: a.flags ?? [],
      feedback: a.feedback, items: (a.items ?? {}) as Record<string, AssessmentItem>, at: a.created_at, redacted: a.redacted_at != null, made: readStamp(a.prompt_version),
      exam: (a.exam ?? null) as ExamEstimate | null,
    };
  }
  return out;
}
