// The centre's day (Asia/Tashkent) on the app's side, around midnight, month end and year end. Migration 0112 is the database's side.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { localDateISO, monthStartISO, setWhileInGroup, todayISO } from "../../src/lib/dates.ts";
import { checkRows, guessMapping } from "../../src/lib/import/student-rows.ts";

const at = (day, time) => new Date(`${day}T${time}+05:00`).toISOString().replace("Z", "+00:00"); // as the database sends it: UTC
const enr = (start_date, end_date = null, group_id = "g") => ({ group_id, start_date, end_date });
const counted = (e, day, time, group_id = "g") => setWhileInGroup([].concat(e), { group_id, assigned_at: at(day, time) });

test("homework set on the day the student joined counts at any hour", () => {
  for (const time of ["00:00:00", "00:00:01", "02:30:00", "04:59:59", "05:00:00", "12:00:00", "23:59:59"]) assert.equal(counted(enr("2027-01-15"), "2027-01-15", time), true, time);
});
test("homework set the evening before the student joined doesn't count", () => {
  for (const time of ["00:00:00", "05:00:00", "23:59:59"]) assert.equal(counted(enr("2027-01-15"), "2027-01-14", time), false, time);
});
test("the last day in the group counts to its midnight, and not a second longer", () => {
  assert.equal(counted(enr("2027-01-01", "2027-01-31"), "2027-01-31", "23:59:59"), true);
  // 00:00 to 05:00 of the next day is still the 31st in UTC: it used to count
  assert.equal(counted(enr("2027-01-01", "2027-01-31"), "2027-02-01", "00:00:00"), false);
  assert.equal(counted(enr("2027-01-01", "2027-01-31"), "2027-02-01", "04:59:59"), false);
});
test("month end, year end and a leap day", () => {
  for (const [day, before] of [["2027-01-01", "2026-12-31"], ["2027-03-01", "2027-02-28"], ["2028-02-29", "2028-02-28"], ["2028-03-01", "2028-02-29"], ["2027-05-01", "2027-04-30"]]) {
    assert.equal(localDateISO(at(day, "00:00:00")), day); assert.equal(localDateISO(at(before, "23:59:59")), before);
    assert.equal(counted(enr(day), day, "00:00:00"), true, day); assert.equal(counted(enr(day), before, "23:59:59"), false, before);
  }
});
test("a move on one day: the old group to that day, the new one from it; another group's homework never", () => {
  const moved = [enr("2027-01-01", "2027-01-15", "old"), enr("2027-01-15", null, "new")];
  assert.equal(counted(moved, "2027-01-15", "01:00:00", "old"), true); assert.equal(counted(moved, "2027-01-15", "01:00:00", "new"), true);
  assert.equal(counted(moved, "2027-01-16", "01:00:00", "old"), false); assert.equal(counted(moved, "2027-01-14", "23:00:00", "new"), false);
  assert.equal(counted(moved, "2027-01-15", "12:00:00", "third"), false);
});
test("today and this month are the centre's at 00:00 on the 1st, also in a spreadsheet's birthdays", () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T00:00:00+05:00") });
  try {
    assert.equal(todayISO(), "2027-01-01"); assert.equal(monthStartISO(), "2027-01-01");
    const head = ["Name", "Date of birth"], ctx = { groups: [], branches: [], existingPhones: new Set(), existingNames: new Set() };
    const parsers = { fee: () => null, discount: () => 0, due: () => 5, parseFee: () => null, parseDiscount: () => 0, parseDueDay: () => 5 };
    const [today, tomorrow] = checkRows([["Ali Valiyev", "2027-01-01"], ["Vali Aliyev", "2027-01-02"]].map((cells, i) => ({ n: i + 2, cells })), guessMapping(head), ctx, parsers);
    const wrong = (r) => JSON.stringify(r).includes("Date of birth is not a date");
    assert.equal(wrong(today), false); assert.equal(wrong(tomorrow), true);
    mock.timers.setTime(Date.parse("2026-12-31T23:59:59+05:00")); assert.equal(todayISO(), "2026-12-31"); assert.equal(monthStartISO(), "2026-12-01");
  } finally { mock.timers.reset(); }
});
