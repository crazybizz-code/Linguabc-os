// Billing plans (migration 0050). Shared by server pages and client forms.

export type BillingMode = "monthly" | "package" | "course";
export type PackageCounting = "held" | "held_except_excused" | "attended";

export const MODE_LABEL: Record<BillingMode, string> = {
  monthly: "Monthly",
  package: "Lesson package",
  course: "Whole course",
};
export const COUNTING_LABEL: Record<PackageCounting, string> = {
  held: "Every held lesson",
  held_except_excused: "Held lessons, except excused absences",
  attended: "Only lessons the student attended",
};

type T = (key: string, vars?: Record<string, string | number>) => string;
type Inv = { period: string | null; kind?: BillingMode | null; seq?: number | null; of_n?: number | null; lessons?: number | null };

/** "November 2026", "Package 2 · 8 lessons" or "Course · payment 1 of 3". */
export function invoiceLabel(i: Inv, t: T, locale: string): string {
  if (i.kind === "package") return t("Package {n} · {lessons} lessons", { n: i.seq ?? 1, lessons: i.lessons ?? 0 });
  const month = i.period ? new Date(`${i.period}T00:00:00Z`).toLocaleString(locale, { month: "long", year: "numeric", timeZone: "UTC" }) : "—";
  if (i.kind === "course") return (i.of_n ?? 1) > 1 ? t("Course · payment {n} of {of} ({month})", { n: i.seq ?? 1, of: i.of_n ?? 1, month }) : t("Course · {month}", { month });
  return month;
}
