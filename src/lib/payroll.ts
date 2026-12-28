// Teacher payroll (migration 0049). Shared by the server page and the client
// forms, so it must not live in a "use client" file.

export const PAY_KINDS = ["fixed", "per_lesson", "per_student", "fee_share", "none"] as const;
export type PayKind = (typeof PAY_KINDS)[number];
export const STUDENT_COUNTS = ["on_first", "by_days", "by_lessons"] as const;
export type StudentCount = (typeof STUDENT_COUNTS)[number];

export const PAY_KIND_LABEL: Record<PayKind, string> = {
  fixed: "Fixed monthly",
  per_lesson: "Per lesson held",
  per_student: "Per student",
  fee_share: "Share of fees paid",
  none: "Not paid",
};
export const STUDENT_COUNT_LABEL: Record<StudentCount, string> = {
  on_first: "Students in the group on the 1st",
  by_days: "By days in the group",
  by_lessons: "By share of lessons attended",
};

export type PayRule = {
  id: string; kind: PayKind; base: number; rate: number | null; percent: number | null;
  student_count: StudentCount | null; starts_on: string;
};
export type PayGroup = {
  group_id: string; group_name: string; own_rule: boolean; rule: Omit<PayRule, "starts_on"> | null;
  lessons_held: number; student_units: number; fee_base: number; amount: number;
};
/** The late_* fields are set on what the database added by itself for a lesson of an approved month (0096; absent before it). */
export type PayAdjustment = {
  id: string; amount: number; reason: string; created_at: string;
  late_month?: string | null; late_days?: string[] | null; late_cause?: "marked" | "corrected" | "undone" | null; late_group?: string | null;
};
export type PayLine = {
  member_id: string; full_name: string; role?: string; rule: PayRule | null; groups: PayGroup[];
  lessons_held: number; student_units: number; fee_base: number;
  rule_amount: number; adjustments: number; amount: number; expense_id?: string | null;
  adjustment_list: PayAdjustment[];
};
export type PayMonth = {
  enabled: boolean; month: string; current_month: string; approved: boolean; approved_at: string | null; approved_by: string | null;
  can_manage: boolean; can_approve: boolean; lines: PayLine[]; total: number;
};

/** "YYYY-MM-01" from a "YYYY-MM" query value, or null. */
export function parseMonth(v: unknown): string | null {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? `${v}-01` : null;
}

/** Shift a "YYYY-MM-01" month by n months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

type T = (key: string, vars?: Record<string, string | number>) => string;
const uzs = (n: number) => `${Math.round(n).toLocaleString("en-US")} UZS`;

/** One line explaining how a teacher's pay is worked out, e.g. "50,000 UZS × 26 lessons". */
export function explainLine(line: PayLine, t: T): string {
  const r = line.rule;
  if (!r) return t("No pay rule");
  const base = r.base > 0 ? `${uzs(r.base)} + ` : "";
  switch (r.kind) {
    case "fixed": return uzs(r.base);
    case "per_lesson": return `${base}${uzs(r.rate ?? 0)} × ${t("{n} lessons", { n: line.lessons_held })}`;
    case "per_student": return `${base}${uzs(r.rate ?? 0)} × ${t("{n} students", { n: Number(line.student_units) })}`;
    case "fee_share": return `${base}${r.percent}% × ${uzs(line.fee_base)}`;
    default: return t("Not paid");
  }
}

/** How one group's share of a teacher's pay is worked out (no base: the general base is shown once). */
export function explainGroup(g: PayGroup, t: T): string {
  const r = g.rule;
  if (!r || r.kind === "none") return t("Not paid");
  const base = g.own_rule && r.base > 0 ? `${uzs(r.base)} + ` : "";
  switch (r.kind) {
    case "fixed": return g.own_rule ? uzs(r.base) : t("Included in the fixed amount");
    case "per_lesson": return `${base}${uzs(r.rate ?? 0)} × ${t("{n} lessons", { n: g.lessons_held })}`;
    case "per_student": return `${base}${uzs(r.rate ?? 0)} × ${t("{n} students", { n: Number(g.student_units) })}`;
    case "fee_share": return `${base}${r.percent}% × ${uzs(g.fee_base)}`;
  }
}

const LATE_WHY = {
  marked: "Attendance was marked after the payroll for {month} was approved.",
  corrected: "Attendance was corrected after the payroll for {month} was approved.",
  undone: "The lesson was taken back after the payroll for {month} was approved.",
} as const;

/** What an automatic adjustment is for and why it is in this month; null for one a person added. */
export function explainLate(a: PayAdjustment, t: T, day: (iso: string) => string, month: (iso: string) => string): { title: string; why: string } | null {
  if (!a.late_month || !a.late_cause) return null;
  const days = a.late_days ?? [];
  const title = days.length === 1
    ? t("Lesson of {date} · {group}", { date: day(days[0]), group: a.late_group ?? "" })
    : t("Lessons of {dates} · {group}", { dates: days.map(day).join(", "), group: a.late_group ?? "" });
  return { title, why: t(LATE_WHY[a.late_cause], { month: month(a.late_month) }) };
}

/** True when the line is best shown group by group. */
export function byGroup(line: PayLine): boolean {
  return (line.groups ?? []).some((g) => g.own_rule) || (line.groups ?? []).length > 1;
}
