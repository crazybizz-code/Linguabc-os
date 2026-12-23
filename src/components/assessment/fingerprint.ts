/** What the student's result page watches: it reloads when this changes. */
export const statusFingerprint = (r: { status?: string; score?: number | null; assessment_state?: string }) =>
  `${r.status ?? ""}|${r.score ?? ""}|${r.assessment_state ?? ""}`;
