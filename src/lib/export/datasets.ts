/**
 * What a centre can download as Excel. Every query runs with the signed-in
 * user's own Supabase client, so RLS decides what comes back: an export never
 * shows more than the same person sees on the pages. IDs are turned into names.
 */
import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/supabase/paging";
import type { Cell, SheetData } from "./xlsx";
import { LOST_REASONS, SOURCES, STAGE_LABEL } from "@/app/(staff)/leads/labels";
import { CATEGORY_LABEL } from "@/app/(staff)/finance/categories";
import { ROLE_LABEL } from "@/lib/auth/workspace";
import { PAY_KIND_LABEL } from "@/lib/payroll";

/** Status words as the pages show them (English labels are i18n keys). */
const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, " ");
const LABELS: Record<string, Record<string, string>> = {
  student: { lead: "Lead", active: "Active", paused: "Paused", graduated: "Graduated", left: "Left" },
  record: { active: "Active", archived: "Archived" },
  invoice: { pending: "Pending", partial: "Partial", overdue: "Overdue", paid: "Paid", void: "Void" },
  kind: { monthly: "Monthly", package: "Package", course: "Course" },
  payKind: { payment: "Payment", refund: "Refund" },
  method: { cash: "Cash", card: "Card", bank_transfer: "Bank transfer", click: "Click", payme: "Payme", uzum: "Uzum" },
  attendance: { present: "Present", late: "Late", absent: "Absent", excused: "Excused" },
  category: CATEGORY_LABEL,
  source: Object.fromEntries(SOURCES.map((x) => [x.value, x.label])),
  stage: STAGE_LABEL,
  lost: Object.fromEntries(LOST_REASONS.map((x) => [x.value, x.label])),
  role: ROLE_LABEL,
  member: { invited: "Invited", active: "Active", suspended: "Suspended" },
  payRule: PAY_KIND_LABEL,
};
type Tr = (s: string) => string;

type Db = Awaited<ReturnType<typeof createClient>>;
type Row = Record<string, unknown>;

export const DATASETS = ["students", "groups", "invoices", "payments", "attendance", "expenses", "payroll", "leads", "staff"] as const;
export type Dataset = (typeof DATASETS)[number];
export const isDataset = (v: string): v is Dataset => (DATASETS as readonly string[]).includes(v);

export const DATASET_TITLES: Record<Dataset, string> = {
  students: "Students and parents",
  groups: "Groups",
  invoices: "Invoices",
  payments: "Payments",
  attendance: "Attendance",
  expenses: "Expenses",
  payroll: "Payroll",
  leads: "Leads",
  staff: "Staff",
};

const s = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const n = (v: unknown): Cell => (v === null || v === undefined || v === "" ? null : Number(v));
/** Dates and times in the centre's time zone, as Excel-friendly text (2026-12-10 14:30). */
function when(v: unknown, tz: string): string {
  if (!v) return "";
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return s(v);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

async function all(db: Db, table: string, cols: string, center: string, order = "id", key = "id"): Promise<Row[]> {
  return fetchAllPages<Row>((from, to) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db.from(table as any) as any).select(cols).eq("center_id", center).order(order).order(key).range(from, to));
}

/** Names for the ids other sheets refer to; loaded once per export. */
async function lookups(db: Db, center: string) {
  const [students, groups, members, courses, branches, rooms] = await Promise.all([
    all(db, "students", "id, full_name", center),
    all(db, "groups", "id, name", center),
    all(db, "memberships", "id, full_name, email", center),
    all(db, "courses", "id, name", center),
    all(db, "branches", "id, name", center),
    all(db, "rooms", "id, name", center),
  ]);
  const map = (rows: Row[], f = (r: Row) => s(r.full_name ?? r.name)) => new Map(rows.map((r) => [s(r.id), f(r)]));
  return {
    student: map(students), group: map(groups), member: map(members, (r) => s(r.full_name) || s(r.email)),
    course: map(courses), branch: map(branches), room: map(rooms),
  };
}
type Names = Awaited<ReturnType<typeof lookups>>;

const builders: Record<Dataset, (db: Db, center: string, tz: string, nm: Names, L: (kind: string, v: unknown) => string) => Promise<Omit<SheetData, "name">>> = {
  async students(db, center, tz, nm, L) {
    const [students, guardians, enrolments] = await Promise.all([
      all(db, "students", "id, full_name, phone, email, date_of_birth, status, branch_id, joined_on, notes, created_at", center, "full_name"),
      all(db, "guardians", "student_id, full_name, phone, relationship, is_primary", center),
      all(db, "enrollments", "student_id, group_id, status", center),
    ]);
    const parents = new Map<string, Row[]>();
    for (const g of guardians) parents.set(s(g.student_id), [...(parents.get(s(g.student_id)) ?? []), g]);
    const groups = new Map<string, string[]>();
    for (const e of enrolments) if (e.status === "active") groups.set(s(e.student_id), [...(groups.get(s(e.student_id)) ?? []), nm.group.get(s(e.group_id)) ?? ""]);
    return {
      header: ["Student", "Phone", "Email", "Date of birth", "Status", "Branch", "Active groups", "Joined", "Parent", "Parent phone", "Relationship", "Other parents", "Notes", "Added"],
      rows: students.map((r) => {
        const ps = (parents.get(s(r.id)) ?? []).sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
        const [p, ...rest] = ps;
        return [s(r.full_name), s(r.phone), s(r.email), s(r.date_of_birth), L("student", r.status), nm.branch.get(s(r.branch_id)) ?? "",
          (groups.get(s(r.id)) ?? []).join(", "), s(r.joined_on), s(p?.full_name), s(p?.phone), s(p?.relationship),
          rest.map((x) => `${s(x.full_name)} ${s(x.phone)}`.trim()).join("; "), s(r.notes), when(r.created_at, tz)];
      }),
    };
  },

  async groups(db, center, _tz, nm, L) {
    const groups = await all(db, "groups", "id, name, course_id, branch_id, mentor_id, room_id, capacity, status, start_date, end_date", center, "name");
    const enrolments = await all(db, "enrollments", "group_id, status", center);
    const size = new Map<string, number>();
    for (const e of enrolments) if (e.status === "active") size.set(s(e.group_id), (size.get(s(e.group_id)) ?? 0) + 1);
    return {
      header: ["Group", "Course", "Branch", "Mentor", "Room", "Active students", "Capacity", "Status", "Start", "End"],
      rows: groups.map((r) => [s(r.name), nm.course.get(s(r.course_id)) ?? "", nm.branch.get(s(r.branch_id)) ?? "", nm.member.get(s(r.mentor_id)) ?? "",
        nm.room.get(s(r.room_id)) ?? "", size.get(s(r.id)) ?? 0, n(r.capacity), L("record", r.status), s(r.start_date), s(r.end_date)]),
    };
  },

  async invoices(db, center, _tz, nm, L) {
    const [rows, enrolments] = await Promise.all([
      all(db, "invoice_balances", "id, student_id, enrollment_id, period, due_date, amount, paid, credited, balance, payment_status, kind, seq, of_n, lessons", center, "due_date"),
      all(db, "enrollments", "id, group_id", center),
    ]);
    const groupOf = new Map(enrolments.map((e) => [s(e.id), nm.group.get(s(e.group_id)) ?? ""]));
    return {
      header: ["Student", "Group", "Period", "Due date", "Amount (UZS)", "Paid (UZS)", "Credited (UZS)", "Balance (UZS)", "Status", "Kind", "Part"],
      rows: rows.map((r) => [nm.student.get(s(r.student_id)) ?? "", groupOf.get(s(r.enrollment_id)) ?? "", s(r.period), s(r.due_date),
        n(r.amount), n(r.paid), n(r.credited), n(r.balance), L("invoice", r.payment_status), L("kind", r.kind), r.of_n ? `${s(r.seq)}/${s(r.of_n)}` : ""]),
    };
  },

  async payments(db, center, tz, nm, L) {
    const [rows, invoices] = await Promise.all([
      all(db, "payments", "id, receipt_no, paid_at, student_id, invoice_id, kind, amount, method, provider_txn_id, received_by, note", center, "paid_at"),
      all(db, "invoices", "id, period", center),
    ]);
    const period = new Map(invoices.map((i) => [s(i.id), s(i.period)]));
    return {
      header: ["Receipt", "Paid at", "Student", "Invoice period", "Kind", "Amount (UZS)", "Method", "Provider transaction", "Received by", "Note"],
      rows: rows.map((r) => [s(r.receipt_no), when(r.paid_at, tz), nm.student.get(s(r.student_id)) ?? "", period.get(s(r.invoice_id)) ?? "", L("payKind", r.kind),
        r.kind === "refund" ? -Math.abs(Number(r.amount)) : n(r.amount), L("method", r.method), s(r.provider_txn_id), nm.member.get(s(r.received_by)) ?? "", s(r.note)]),
    };
  },

  async attendance(db, center, tz, nm, L) {
    const [records, lessons] = await Promise.all([
      all(db, "attendance_records", "id, lesson_id, student_id, status, note, marked_by, marked_at", center),
      all(db, "lessons", "id, group_id, starts_at", center),
    ]);
    const lesson = new Map(lessons.map((l) => [s(l.id), l]));
    const rows = records.map((r) => ({ r, l: lesson.get(s(r.lesson_id)) }))
      .sort((a, b) => s(a.l?.starts_at).localeCompare(s(b.l?.starts_at)));
    return {
      header: ["Lesson", "Group", "Student", "Status", "Note", "Marked by", "Marked at"],
      rows: rows.map(({ r, l }) => [when(l?.starts_at, tz), nm.group.get(s(l?.group_id)) ?? "", nm.student.get(s(r.student_id)) ?? "", L("attendance", r.status), s(r.note),
        nm.member.get(s(r.marked_by)) ?? "", when(r.marked_at, tz)]),
    };
  },

  async expenses(db, center, tz, nm, L) {
    const rows = await all(db, "expenses", "id, spent_on, category, amount, description, created_by, created_at, voided_at, void_reason", center, "spent_on");
    return {
      header: ["Date", "Category", "Amount (UZS)", "Description", "Added by", "Added at", "Voided", "Void reason"],
      rows: rows.map((r) => [s(r.spent_on), L("category", r.category), n(r.amount), s(r.description), nm.member.get(s(r.created_by)) ?? "", when(r.created_at, tz),
        r.voided_at ? when(r.voided_at, tz) : "", s(r.void_reason)]),
    };
  },

  async payroll(db, center, tz, _nm, L) {
    const [slips, months] = await Promise.all([
      all(db, "payslips", "id, month, full_name, rule, lessons_held, student_units, fee_base, rule_amount, adjustments, amount", center, "month"),
      all(db, "payroll_months", "month, approved_at", center, "month", "month"),
    ]);
    const approved = new Map(months.map((m) => [s(m.month), when(m.approved_at, tz)]));
    return {
      header: ["Month", "Person", "Pay rule", "Lessons held", "Student units", "Fee base (UZS)", "By rule (UZS)", "Adjustments (UZS)", "Total (UZS)", "Approved at"],
      rows: slips.map((r) => [s(r.month).slice(0, 7), s(r.full_name), L("payRule", r.rule && typeof r.rule === "object" ? (r.rule as Row).kind : r.rule), n(r.lessons_held), n(r.student_units),
        n(r.fee_base), n(r.rule_amount), n(r.adjustments), n(r.amount), approved.get(s(r.month)) ?? ""]),
    };
  },

  async leads(db, center, tz, nm, L) {
    const rows = await all(db, "leads", "id, full_name, phone, contact_name, source, source_note, stage, lost_reason, lost_note, course_id, level, branch_id, next_follow_up_on, assigned_to, created_at", center, "created_at");
    return {
      header: ["Name", "Phone", "Contact person", "Source", "Source note", "Stage", "Lost reason", "Lost note", "Course", "Level", "Branch", "Next follow-up", "Assigned to", "Added"],
      rows: rows.map((r) => [s(r.full_name), s(r.phone), s(r.contact_name), L("source", r.source), s(r.source_note), L("stage", r.stage), L("lost", r.lost_reason), s(r.lost_note),
        nm.course.get(s(r.course_id)) ?? "", s(r.level), nm.branch.get(s(r.branch_id)) ?? "", s(r.next_follow_up_on), nm.member.get(s(r.assigned_to)) ?? "", when(r.created_at, tz)]),
    };
  },

  async staff(db, center, tz, nm, L) {
    const rows = await all(db, "memberships", "id, full_name, email, phone, role, status, branch_id, created_at", center, "role");
    return {
      header: ["Name", "Role", "Email", "Phone", "Status", "Branch", "Added"],
      rows: rows.filter((r) => r.role !== "student" && r.role !== "parent")
        .map((r) => [s(r.full_name), L("role", r.role), s(r.email), s(r.phone), L("member", r.status), nm.branch.get(s(r.branch_id)) ?? "", when(r.created_at, tz)]),
    };
  },
};

export async function buildSheets(db: Db, center: string, tz: string, which: Dataset[], t: Tr): Promise<SheetData[]> {
  const nm = await lookups(db, center);
  const L = (kind: string, v: unknown) => (v == null || v === "" ? "" : t(LABELS[kind]?.[String(v)] ?? cap(String(v))));
  const out: SheetData[] = [];
  for (const d of which) out.push({ name: t(DATASET_TITLES[d]), ...(await builders[d](db, center, tz, nm, L)) });
  return out;
}
