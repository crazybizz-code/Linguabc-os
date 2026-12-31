/**
 * Dates for the browser suites, always the centre's (Asia/Tashkent), whatever
 * the clock of this machine or the database (UTC) says. A suite must give the
 * same result at 01:00 and at 13:00, on the 1st and on the 20th: use these,
 * never toISOString().slice(0, 10) of "now". `now` can be set (tests/ts/e2e-dates.test.mjs).
 */
const DAY = 864e5, OFFSET = "+05:00", TZ = "Asia/Tashkent";
export const add = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** "YYYY-MM-DD" in the centre, `n` days from today. */
export const centreDay = (n = 0, now = Date.now()) => add(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now), n);
/** "HH:MM" in the centre. */
export const centreTime = (now = Date.now()) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
/** The moment of a centre day and time, for the API and the database. */
export const at = (day, time) => `${day}T${time}:00${OFFSET}`;
/** The first of the month of a day, `n` months back. */
export const monthOf = (day, n = 0) => { const [y, m] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 10); };
/** A new group gets 84 days of lessons at once. The rest up to `until`, or null when they already reach it. */
export const moreLessons = (start, until) => (add(start, 84) <= until ? { p_from: add(start, 84), p_to: until } : null);
