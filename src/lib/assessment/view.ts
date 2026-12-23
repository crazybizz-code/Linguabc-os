/**
 * What the mentor's screen shows about automatic assessment, built from the
 * rows RLS lets the mentor read (assessment_jobs, submission_assessments,
 * assessment_releases). Pure: no server imports.
 */
import { readStamp, type StampInfo } from "./release.ts";

export type AssessmentItem = {
  type?: "open" | "speak"; band?: number; percent?: number;
  criteria?: { name: string; band: number; comment?: string }[];
  corrections?: { original: string; better?: string; why?: string }[];
  feedback?: string; words?: number; transcript?: string;
};
export type AssessmentVersion = {
  id: string; version: number; source: "ai" | "mentor"; band: number | null; final: number | null;
  flags: string[]; feedback: string | null; items: Record<string, AssessmentItem>; at: string; redacted: boolean;
  /** The rubric, prompt and task types that made it (release.ts). */
  made: StampInfo;
};
export type AssessmentView = {
  job: { status: string; hold: string | null; error: string | null; byMentor: boolean } | null;
  ai: AssessmentVersion | null;               // the latest AI version
  release: { id: string; kind: string; assessmentId: string; at: string } | null;   // the current release
  history: { version: number; source: string; final: number | null; band: number | null; at: string; released?: string }[];
};

/** Shown wherever an AI band is (translated in the UI). True until a rubric passes docs/CALIBRATION.md. */
export const ESTIMATE_NOTE = "AI estimate, not calibrated against examiner marks. Not an official IELTS score.";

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
};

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
  return null;
}

export function buildViews(
  jobs: { submission_id: string; status: string; hold_reason: string | null; last_error: string | null; requested_by: string | null; created_at: string }[],
  versions: { id: string; submission_id: string; version: number; source: string; band: number | string | null; final_score: number | string | null;
    flags: string[] | null; feedback: string | null; items: unknown; created_at: string; redacted_at: string | null; prompt_version?: string | null }[],
  releases: { id: string; submission_id: string; kind: string; assessment_id: string; supersedes: string | null; created_at: string }[],
): Map<string, AssessmentView> {
  const out = new Map<string, AssessmentView>();
  const view = (id: string) => out.get(id) ?? (out.set(id, { job: null, ai: null, release: null, history: [] }), out.get(id)!);
  const num = (x: number | string | null) => (x == null ? null : Number(x));
  for (const j of [...jobs].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    view(j.submission_id).job = { status: j.status, hold: j.hold_reason, error: j.last_error, byMentor: j.requested_by != null };
  }
  const superseded = new Set(releases.map((r) => r.supersedes).filter(Boolean));
  const releasedAs = new Map(releases.map((r) => [r.assessment_id, r.kind]));
  for (const r of releases) if (!superseded.has(r.id)) view(r.submission_id).release = { id: r.id, kind: r.kind, assessmentId: r.assessment_id, at: r.created_at };
  for (const a of [...versions].sort((x, y) => x.version - y.version)) {
    const v = view(a.submission_id);
    v.history.push({ version: a.version, source: a.source, final: num(a.final_score), band: num(a.band), at: a.created_at, released: releasedAs.get(a.id) });
    if (a.source === "ai") v.ai = {
      id: a.id, version: a.version, source: "ai", band: num(a.band), final: num(a.final_score), flags: a.flags ?? [],
      feedback: a.feedback, items: (a.items ?? {}) as Record<string, AssessmentItem>, at: a.created_at, redacted: a.redacted_at != null, made: readStamp(a.prompt_version),
    };
  }
  return out;
}
