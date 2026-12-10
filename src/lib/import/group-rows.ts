/**
 * Turns spreadsheet rows into groups to import (migration 0054): guesses
 * the columns from English, Uzbek or Russian headers and reads lesson days
 * and times the way centres write them ("Du/Chor/Ju", "Пн-Ср-Пт",
 * "toq kunlar", "18:00-19:30"). The database checks everything again.
 *
 * No imports, so it runs under node --test as it is.
 */

export const GROUP_FIELDS = ["name", "course", "branch", "mentor", "room", "capacity", "start_date", "days", "time"] as const;
export type GroupField = (typeof GROUP_FIELDS)[number];
export type GroupMapping = Partial<Record<GroupField, number>>;

export const GROUP_FIELD_LABEL: Record<GroupField, string> = {
  name: "Group name", course: "Course", branch: "Branch", mentor: "Teacher", room: "Room",
  capacity: "Capacity", start_date: "Start date", days: "Lesson days", time: "Lesson time",
};

const SYNONYMS: Record<GroupField, string[]> = {
  name: ["group", "group name", "name", "guruh", "guruh nomi", "nomi", "группа", "название группы", "название"],
  course: ["course", "level", "kurs", "daraja", "курс", "уровень", "программа"],
  branch: ["branch", "filial", "филиал"],
  mentor: ["teacher", "mentor", "ustoz", "oqituvchi", "mentor ismi", "преподаватель", "учитель", "ментор"],
  room: ["room", "xona", "auditoriya", "кабинет", "аудитория", "комната"],
  capacity: ["capacity", "seats", "size", "sigim", "orinlar", "joylar", "вместимость", "мест", "количество мест"],
  start_date: ["start", "start date", "starts", "boshlanish", "boshlanish sanasi", "boshlanadi", "начало", "дата начала", "старт"],
  days: ["days", "lesson days", "schedule", "kunlar", "dars kunlari", "jadval", "дни", "дни занятий", "расписание"],
  time: ["time", "lesson time", "hours", "vaqt", "dars vaqti", "soat", "время", "время занятий"],
};

export function normaliseHeader(s: string): string {
  return s.toLowerCase().replace(/[ʻʼ'`’‘"]/g, "").replace(/\./g, "").replace(/[_\-:()]+/g, " ").replace(/\s+/g, " ").trim();
}

export function guessGroupMapping(header: string[]): GroupMapping {
  const map: GroupMapping = {};
  const used = new Set<number>();
  for (const f of GROUP_FIELDS) {
    const syn = SYNONYMS[f].map(normaliseHeader);
    const i = header.findIndex((h, idx) => !used.has(idx) && syn.includes(normaliseHeader(h)));
    if (i >= 0) { map[f] = i; used.add(i); }
  }
  return map;
}

/** The first of the top ten rows that names at least two group columns. */
export function findGroupHeader(sheet: string[][]): number {
  for (let i = 0; i < Math.min(sheet.length, 10); i++) {
    if (Object.keys(guessGroupMapping(sheet[i])).length >= 2) return i;
  }
  return -1;
}

// ISO weekday: 1 = Monday … 7 = Sunday. Longer names first so "chor" wins over "cho".
const DAY_WORDS: [string, number][] = [
  ["monday", 1], ["tuesday", 2], ["wednesday", 3], ["thursday", 4], ["friday", 5], ["saturday", 6], ["sunday", 7],
  ["dushanba", 1], ["seshanba", 2], ["chorshanba", 3], ["payshanba", 4], ["juma", 5], ["shanba", 6], ["yakshanba", 7],
  ["понедельник", 1], ["вторник", 2], ["среда", 3], ["четверг", 4], ["пятница", 5], ["суббота", 6], ["воскресенье", 7],
  ["mon", 1], ["tue", 2], ["wed", 3], ["thu", 4], ["fri", 5], ["sat", 6], ["sun", 7],
  ["dush", 1], ["sesh", 2], ["chor", 3], ["pay", 4], ["jum", 5], ["shan", 6], ["yak", 7],
  ["du", 1], ["se", 2], ["cho", 3], ["pa", 4], ["ju", 5], ["sha", 6], ["ya", 7],
  ["пн", 1], ["вт", 2], ["ср", 3], ["чт", 4], ["пт", 5], ["сб", 6], ["вс", 7],
];

/**
 * "Du/Chor/Ju", "Пн-Ср-Пт", "Mon, Wed, Fri", "1,3,5", "toq kunlar" (odd:
 * Mon/Wed/Fri), "juft kunlar" (even: Tue/Thu/Sat), "har kuni" (Mon–Sat).
 * Returns sorted ISO weekdays, [] for an empty cell, or "invalid".
 */
export function parseDays(raw: string): number[] | "invalid" {
  const t = raw.toLowerCase().replace(/[ʻʼ'`’‘]/g, "").trim();
  if (!t) return [];
  if (/^(toq|нечетн|нечётн|odd\b)/.test(t)) return [1, 3, 5];
  if (/^(juft|четн|чётн|even\b)/.test(t)) return [2, 4, 6];
  if (/^(har kuni|every day|daily|ежедневно|каждый день)/.test(t)) return [1, 2, 3, 4, 5, 6];
  const parts = t.split(/[\s,;/\\|\-–—+]+|\bva\b|(?<=\s)и(?=\s)|\band\b/).map((p) => p.replace(/\./g, "").trim()).filter(Boolean);
  if (parts.length === 0) return "invalid";
  const out = new Set<number>();
  for (const p of parts) {
    if (/^[1-7]$/.test(p)) { out.add(Number(p)); continue; }
    const hit = DAY_WORDS.find(([w]) => p === w || (w.length >= 3 && p.startsWith(w)));
    if (!hit) return "invalid";
    out.add(hit[1]);
  }
  return [...out].sort((a, b) => a - b);
}

/** "18:00-19:30", "18.00 – 19.30", "9:00-10:30". Returns [start, end] as HH:MM, null for empty, or "invalid". */
export function parseTimeRange(raw: string): [string, string] | null | "invalid" {
  const t = raw.trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})$/);
  if (!m) return "invalid";
  const [h1, m1, h2, m2] = m.slice(1).map(Number);
  if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59 || h2 * 60 + m2 <= h1 * 60 + m1) return "invalid";
  const hm = (h: number, mm: number) => `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  return [hm(h1, m1), hm(h2, m2)];
}

export type GroupRow = {
  row: number; name: string; course: string; branch: string; mentor: string; room: string;
  capacity: number | null; start_date: string | null; weekdays: number[]; start_time: string | null; end_time: string | null;
};
export type GroupChecked = { n: number; data: GroupRow; problems: string[] };

type Ctx = {
  existingNames: Set<string>;  // normalised names of groups already in the centre
  branches: string[];          // normalised branch names
  mentors: string[];           // normalised mentor names and emails
  parseDate: (raw: string) => string | null | "invalid";
};

/** Checks each row the way import_groups will; problems are English keys the page translates. */
export function checkGroupRows(rows: { n: number; cells: string[] }[], map: GroupMapping, ctx: Ctx): GroupChecked[] {
  const seen = new Set<string>();
  return rows.map(({ n, cells }) => {
    const cell = (f: GroupField) => (map[f] == null ? "" : (cells[map[f]!] ?? "").trim());
    const problems: string[] = [];
    const name = cell("name");
    if (name.length < 2) problems.push("Group name is missing.");
    else if (ctx.existingNames.has(normaliseHeader(name))) problems.push("Already a group with this name.");
    else if (seen.has(normaliseHeader(name))) problems.push("This name is twice in the file.");
    seen.add(normaliseHeader(name));
    const course = cell("course");
    if (!course) problems.push("Course is missing.");
    const branch = cell("branch");
    if (branch && !ctx.branches.includes(normaliseHeader(branch))) problems.push("Branch not found.");
    if (!branch && ctx.branches.length > 1) problems.push("Choose the branch: the centre has more than one.");
    const mentor = cell("mentor");
    if (mentor && !ctx.mentors.includes(normaliseHeader(mentor))) problems.push("Teacher not found. Invite them in Staff first, or leave the cell empty.");
    const capRaw = cell("capacity");
    const capacity = capRaw ? Number(capRaw) : null;
    if (capRaw && !(Number.isInteger(capacity) && capacity! > 0 && capacity! <= 500)) problems.push("Capacity is not a whole number.");
    const start = ctx.parseDate(cell("start_date"));
    if (start === "invalid") problems.push("Start date is not a date.");
    const days = parseDays(cell("days"));
    if (days === "invalid") problems.push("Lesson days are not clear. Write them like Du/Chor/Ju or Mon, Wed, Fri.");
    const time = parseTimeRange(cell("time"));
    if (time === "invalid") problems.push("Lesson time is not clear. Write it like 18:00-19:30.");
    if (Array.isArray(days) && days.length > 0 && time === null) problems.push("Add the lesson time for these days.");
    if (time && time !== "invalid" && Array.isArray(days) && days.length === 0) problems.push("Add the lesson days for this time.");
    return {
      n,
      data: {
        row: n, name, course, branch, mentor, room: cell("room"),
        capacity: problems.length ? null : capacity, start_date: start === "invalid" ? null : start,
        weekdays: Array.isArray(days) ? days : [], start_time: time && time !== "invalid" ? time[0] : null,
        end_time: time && time !== "invalid" ? time[1] : null,
      },
      problems,
    };
  });
}
