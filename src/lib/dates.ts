/** Centre-local dates. Centres run on Tashkent time regardless of server location. */
export const CENTER_TZ = "Asia/Tashkent";

/** "YYYY-MM-DD" for today in the centre's timezone. */
export function todayISO(tz = CENTER_TZ): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** "YYYY-MM-DD" of a stored timestamp, in the centre's timezone (not UTC). */
export function localDateISO(iso: string, tz = CENTER_TZ): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** "YYYY-MM-01" for the current month in the centre's timezone. */
export function monthStartISO(tz = CENTER_TZ): string {
  return `${todayISO(tz).slice(0, 7)}-01`;
}

/** Whether an enrolment covers a day; first and last day included. The same rule as app.in_group_on (0095). */
export function inGroupOn(e: { start_date: string; end_date: string | null; status: string }, day: string): boolean {
  return e.start_date <= day && (e.end_date ? e.end_date >= day : e.status === "active");
}

/**
 * Whether homework was set while a student was in its group; first and last day included.
 * The day is the centre's: homework set at 02:00 in Tashkent is still "yesterday" in the UTC timestamp.
 */
export function setWhileInGroup(enrollments: { group_id: string; start_date: string; end_date: string | null }[], h: { group_id: string; assigned_at: string }): boolean {
  const day = localDateISO(h.assigned_at);
  return enrollments.some((e) => e.group_id === h.group_id && day >= e.start_date && (!e.end_date || day <= e.end_date));
}

/** Request-time window for the attendance list: last 7 days up to tomorrow. */
export function attendanceWindow() {
  const now = Date.now();
  return {
    now,
    from: new Date(now - 7 * 86400000).toISOString(),
    to: new Date(now + 36 * 3600000).toISOString(),
  };
}

/** ISO timestamp `days` days before now (negative: after). Request-time, like attendanceWindow. */
export function daysAgoISO(days: number): string {
  return new Date(Date.now() - days * 86400000).toISOString();
}

/** The current time in ms (a function, so server components stay pure for the React compiler lint). */
export const nowMs = () => Date.now();
