import type { T } from "@/i18n";
import { BAND_BY_MARKS } from "@/lib/assessment/view";
import { GENERAL_NOTE } from "@/lib/practice-band";

/** What app.test_result returns: right answers of a whole Reading or Listening test, and its estimated band. */
export type TestResultView = { exam: string; course: string; raw: number; total: number; band?: number | null };

export function TestResult({ r, t }: { r: TestResultView; t: T }) {
  return (
    <div className="mt-1 text-[13px]">
      <p className="font-medium">{t("{a} of {b} right", { a: r.raw, b: r.total })}{r.band != null && ` · ${t("Estimated practice band {band}", { band: Number(r.band).toFixed(1) })}`}</p>
      {r.band != null && <p className="mt-0.5 text-[11.5px] text-[#9A5B1E]">{r.exam === "reading" && `${t(r.course === "ielts_general" ? "IELTS General Training" : "IELTS Academic")}. `}{t(BAND_BY_MARKS)}{r.exam === "reading" && r.course === "ielts_general" && ` ${t(GENERAL_NOTE)}`}</p>}
    </div>
  );
}
