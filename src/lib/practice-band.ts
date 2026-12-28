/**
 * How a test result is shown everywhere (0104): right answers first, then an
 * estimated practice band. Jamy never shows a band as an IELTS score: only an
 * official IELTS test gives one. Pure.
 */
type T = (k: string, v?: Record<string, string | number>) => string;

export const PRACTICE_BAND = "Practice band";
export const PRACTICE_NOTE = "Practice results of this centre, not official IELTS results. Reading and Listening bands are estimated from the right answers; Writing and Speaking bands are given by the teacher.";
export const GENERAL_NOTE = "General Training Reading: read the right answers first. The band is Jamy's approximation; the real conversion changes with every test and only an official IELTS test gives a score.";

/** "31/40 · ≈6.5"; a band a teacher typed in has no right answers beside it. */
export function rawAndBand(band: number | string | null | undefined, raw?: number | null, total?: number | null): string {
  const b = band == null ? null : Number(band).toFixed(1);
  if (raw == null || !total) return b ?? "—";
  return b == null ? `${raw}/${total}` : `${raw}/${total} · ≈${b}`;
}
export const practiceNotes = (t: T, general?: boolean) => (general ? `${t(PRACTICE_NOTE)} ${t(GENERAL_NOTE)}` : t(PRACTICE_NOTE));
