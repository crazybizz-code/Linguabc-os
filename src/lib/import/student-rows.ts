/**
 * Turns spreadsheet rows into students to import: guesses which column is
 * which from the header (English, Uzbek or Russian), then checks each row
 * the way import_students (0046) will, so problems show before anything is
 * saved. The database checks everything again.
 *
 * The fee parsers are passed in (from src/lib/fees.ts); the only import is by
 * file name, so this runs under node --test as it is.
 */
import { todayISO } from "../dates.ts";

export const FIELDS = [
  "full_name", "phone", "date_of_birth", "parent_name", "parent_phone", "parent_relationship",
  "group", "monthly_fee", "discount_percent", "due_day", "branch",
] as const;
export type Field = (typeof FIELDS)[number];
export type Mapping = Partial<Record<Field, number>>;

export const FIELD_LABEL: Record<Field, string> = {
  full_name: "Full name",
  phone: "Phone",
  date_of_birth: "Date of birth",
  parent_name: "Parent name",
  parent_phone: "Parent phone",
  parent_relationship: "Relationship",
  group: "Group",
  monthly_fee: "Monthly fee",
  discount_percent: "Discount %",
  due_day: "Due day",
  branch: "Branch",
};

/** Header names people use, compared after normalise(). */
const SYNONYMS: Record<Field, string[]> = {
  full_name: ["full name", "name", "student", "student name", "fio", "fish", "ism", "ism familiya", "familiya ism", "oquvchi", "oquvchi ismi", "фио", "имя", "ученик", "студент", "имя ученика"],
  phone: ["phone", "phone number", "mobile", "telefon", "telefon raqami", "tel", "телефон", "номер", "номер телефона", "телефон ученика", "oquvchi telefoni"],
  date_of_birth: ["date of birth", "birthday", "birth date", "dob", "tugilgan sana", "tugilgan kun", "дата рождения", "день рождения"],
  parent_name: ["parent", "parent name", "guardian", "ota ona", "ota ona ismi", "otaona", "родитель", "имя родителя", "фио родителя"],
  parent_phone: ["parent phone", "parent phone number", "ota ona telefoni", "ota ona telefon", "телефон родителя", "номер родителя"],
  parent_relationship: ["relationship", "relation", "kim boladi", "qarindoshlik", "кем приходится", "родство"],
  group: ["group", "group name", "guruh", "guruh nomi", "группа", "название группы"],
  monthly_fee: ["monthly fee", "fee", "price", "tolov", "oylik tolov", "narx", "summa", "оплата", "стоимость", "сумма", "цена", "ежемесячная оплата"],
  discount_percent: ["discount", "discount %", "discount percent", "chegirma", "chegirma %", "скидка", "скидка %"],
  due_day: ["due day", "payment day", "tolov kuni", "день оплаты", "срок оплаты"],
  branch: ["branch", "filial", "филиал"],
};

export function normalise(s: string): string {
  return s.toLowerCase().replace(/[ʻʼ'`’‘"]/g, "").replace(/\./g, "").replace(/[_\-:()]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Each field to the first column whose header matches it; unmatched fields stay unset. */
export function guessMapping(header: string[]): Mapping {
  const map: Mapping = {};
  const used = new Set<number>();
  for (const f of FIELDS) {
    const syn = SYNONYMS[f].map(normalise);
    const i = header.findIndex((h, idx) => !used.has(idx) && syn.includes(normalise(h)));
    if (i >= 0) { map[f] = i; used.add(i); }
  }
  return map;
}

export type Named = { id: string; name: string; branch_id?: string | null };

/**
 * The header is the first of the top ten rows that names at least two
 * columns, so a title row above it ("O'quvchilar ro'yxati") is skipped.
 * Returns its index in the sheet, or -1.
 */
export function findHeader(sheet: string[][]): number {
  for (let i = 0; i < Math.min(sheet.length, 10); i++) {
    if (Object.keys(guessMapping(sheet[i])).length >= 2) return i;
  }
  return sheet.findIndex((r) => r.length > 0);
}

/** Rows under the header with their row number as Excel shows it; empty rows left out. */
export function dataRows(sheet: string[][], header: number): { n: number; cells: string[] }[] {
  return sheet.slice(header + 1).map((cells, i) => ({ n: header + 2 + i, cells })).filter((r) => r.cells.length > 0);
}
export type Parsers = {
  parseFee: (s: string) => number | null | "invalid";
  parseDiscount: (s: string) => number | "invalid";
  parseDueDay: (s: string) => number | "invalid";
};
export type ImportRow = {
  row: number; // spreadsheet row number, as Excel shows it
  full_name: string;
  phone: string | null;
  date_of_birth: string | null;
  parent_name: string | null;
  parent_phone: string | null;
  parent_relationship: string | null;
  group_id: string | null;
  branch_id: string | null;
  monthly_fee: number | null;
  discount_percent: number;
  due_day: number;
};
export type Problem = { text: string; vars?: Record<string, string | number> };
/** notes: worth a look, but the row is imported. */
export type Checked = { data: ImportRow; group: string | null; problems: Problem[]; notes: Problem[] };

const digits = (s: string) => s.replace(/\D/g, "");
export const phoneKey = (s: string | null | undefined) => (s ? digits(s).slice(-9) || null : null);

/** "901234567", "998901234567", "+998 90 123-45-67" → "+998 90 123 45 67". Anything else is kept as typed. */
export function tidyPhone(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  let d = digits(t);
  if (/e\+/i.test(t)) return t; // a number Excel shortened to 9.98901E+11 cannot be recovered
  if (d.length === 9) d = `998${d}`;
  if (d.length === 12 && d.startsWith("998")) return `+998 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}`;
  return t;
}

/** 9 digits, 998 and 9 digits, or a foreign number written with +. */
export function phoneLooksRight(raw: string): boolean {
  const d = digits(raw);
  return d.length === 9 || (d.length === 12 && d.startsWith("998")) || (raw.trim().startsWith("+") && d.length >= 10 && d.length <= 15);
}

/** What tells students apart: `name` normalised, `phone` its last nine digits, `dob` as 2012-05-31. */
export type Known = { name: string; phone: string | null; dob: string | null };
/**
 * The same student, as import_students (0113) sees it: one name and one phone
 * number, or one name when the row has no number. Two dates of birth that
 * differ make two people: a family can have both on one number.
 */
const samePerson = (there: Known, row: Known) =>
  there.name === row.name && (row.phone === null || there.phone === row.phone) && !(there.dob && row.dob && there.dob !== row.dob);

/** ISO date from "2012-05-31", "31.05.2012", "31/05/2012" or an Excel day number. */
export function parseDate(raw: string): string | null | "invalid" {
  const t = raw.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  let mt: RegExpMatchArray | null;
  if ((mt = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  else if ((mt = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/))) [d, m, y] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  else if (/^\d{5}(\.\d+)?$/.test(t)) { // an Excel day number (10000 is 1927)
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 864e5);
    return date.toISOString().slice(0, 10);
  } else return "invalid";
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return "invalid";
  return date.toISOString().slice(0, 10);
}

const RELATIONSHIP: Record<string, string> = {
  mother: "mother", mom: "mother", ona: "mother", onasi: "mother", мать: "mother", мама: "mother",
  father: "father", dad: "father", ota: "father", otasi: "father", отец: "father", папа: "father",
  guardian: "guardian", vasiy: "guardian", опекун: "guardian",
};

export function checkRows(
  rows: { n: number; cells: string[] }[], mapping: Mapping,
  ctx: { groups: Named[]; branches: Named[]; existing: Known[]; today?: string },
  p: Parsers,
): Checked[] {
  const byName = (list: Named[]) => {
    const m = new Map<string, Named[]>();
    for (const x of list) m.set(normalise(x.name), [...(m.get(normalise(x.name)) ?? []), x]);
    return m;
  };
  const groups = byName(ctx.groups);
  const branches = byName(ctx.branches);
  const today = ctx.today ?? todayISO();
  const seen: (Known & { row: number })[] = [];
  const cell = (r: string[], f: Field) => (mapping[f] == null ? "" : (r[mapping[f]!] ?? "").trim());

  return rows.map(({ n: rowNo, cells: r }) => {
    const problems: Problem[] = [], notes: Problem[] = [];
    const add = (text: string, vars?: Problem["vars"]) => problems.push({ text, vars });
    const name = cell(r, "full_name").replace(/\s+/g, " ");
    if (name.length < 2) add("Name is missing.");

    const phone = tidyPhone(cell(r, "phone"));
    const key = phoneKey(phone);
    if (phone && /e\+/i.test(phone)) add("Excel shortened this phone number. Format the column as text and save again.");
    else if (phone && !phoneLooksRight(phone)) add("Phone number doesn't look right. Use 9 digits, or +998 and 9 digits.");
    const dob = parseDate(cell(r, "date_of_birth"));
    if (dob === "invalid" || (dob && (dob > today || dob < "1930-01-01"))) add("Date of birth is not a date.");

    if (name.length >= 2) {
      const me: Known = { name: normalise(name), phone: key && key.length === 9 ? key : null, dob: dob === "invalid" ? null : dob };
      const there = ctx.existing.find((s) => samePerson(s, me)), before = seen.find((s) => samePerson(s, me));
      if (there) add(me.phone ? "Already a student with this name and phone number. Somebody else? Give both a date of birth." : "Already a student with this name. Somebody else? Add a phone number, or give both a date of birth.");
      else if (before) add(me.phone ? "Same name and phone number as row {row}. Two people? Give both a date of birth." : "Same name as row {row}. Two people? Add a phone number, or give both a date of birth.", { row: before.row });
      else {
        const named = ctx.existing.some((s) => s.name === me.name), namedRow = seen.find((s) => s.name === me.name);
        const family = me.phone && ctx.existing.some((s) => s.phone === me.phone), familyRow = me.phone ? seen.find((s) => s.phone === me.phone) : undefined;
        if (named) notes.push({ text: "Another student has this name. Make sure it isn't the same person." });
        else if (namedRow) notes.push({ text: "Same name as row {row}. Make sure it isn't the same person.", vars: { row: namedRow.row } });
        else if (family) notes.push({ text: "Another student has this phone number. Brother or sister?" });
        else if (familyRow) notes.push({ text: "Same phone number as row {row}. Brother or sister?", vars: { row: familyRow.row } });
        seen.push({ ...me, row: rowNo });
      }
    }

    const branchText = cell(r, "branch");
    const branchMatches = branchText ? branches.get(normalise(branchText)) ?? [] : [];
    const branch = branchMatches.length === 1 ? branchMatches[0] : undefined;
    if (branchText && !branch) add("No branch called \"{name}\".", { name: branchText });
    const groupText = cell(r, "group");
    let groupMatches = groupText ? groups.get(normalise(groupText)) ?? [] : [];
    // Two groups with one name (in different branches): the branch column decides.
    if (groupMatches.length > 1 && branch) groupMatches = groupMatches.filter((g) => g.branch_id === branch.id);
    const group = groupMatches.length === 1 ? groupMatches[0] : undefined;
    if (groupText && groupMatches.length === 0) add("No group called \"{name}\".", { name: groupText });
    if (groupMatches.length > 1) add("More than one group is called \"{name}\". Add a Branch column or rename one.", { name: groupText });

    const fee = p.parseFee(cell(r, "monthly_fee").replace(/\s*(uzs|so'?m|сум)\s*$/i, ""));
    if (fee === "invalid") add("Monthly fee is not a whole number.");
    const discountText = cell(r, "discount_percent");
    let discount = p.parseDiscount(discountText.replace(/\s*%$/, ""));
    // A cell formatted as a percentage holds 10% as 0.1.
    if (!discountText.endsWith("%") && /^0?\.\d+$/.test(discountText)) discount = Math.round(Number(discountText) * 10000) / 100;
    if (discount === "invalid") add("Discount must be between 0 and 100.");
    const dueRaw = cell(r, "due_day");
    const due = dueRaw ? p.parseDueDay(dueRaw) : 5;
    if (due === "invalid") add("Due day must be between 1 and 28.");

    const relRaw = normalise(cell(r, "parent_relationship"));
    const parentName = cell(r, "parent_name") || null;
    return {
      group: group?.name ?? null,
      problems,
      notes,
      data: {
        row: rowNo,
        full_name: name,
        phone,
        date_of_birth: dob === "invalid" ? null : dob,
        parent_name: parentName,
        parent_phone: tidyPhone(cell(r, "parent_phone")),
        parent_relationship: parentName ? (RELATIONSHIP[relRaw] ?? (relRaw ? "other" : null)) : null,
        group_id: group?.id ?? null,
        branch_id: branch?.id ?? null,
        monthly_fee: fee === "invalid" ? null : fee,
        discount_percent: discount === "invalid" ? 0 : discount,
        due_day: due === "invalid" ? 5 : due,
      },
    };
  });
}
