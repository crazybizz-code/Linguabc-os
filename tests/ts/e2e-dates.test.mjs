// The browser suites' own calendar (tests/e2e/dates.mjs) at the moments that broke them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { add, at, centreDay, centreTime, monthOf, moreLessons } from "../e2e/dates.mjs";

test("the centre's day, while UTC is still on the day (and year) before", () => {
  for (const [utc, day, time] of [["2026-12-31T18:59:59Z", "2026-12-31", "23:59"], ["2026-12-31T19:00:00Z", "2027-01-01", "00:00"], ["2026-12-31T23:59:59Z", "2027-01-01", "04:59"], ["2027-01-01T00:00:00Z", "2027-01-01", "05:00"], ["2028-02-28T20:00:00Z", "2028-02-29", "01:00"]]) {
    assert.equal(centreDay(0, Date.parse(utc)), day, utc); assert.equal(centreTime(Date.parse(utc)), time, utc);
    assert.equal(centreDay(0, Date.parse(at(day, time))), day);
  }
  assert.equal(centreDay(-21, Date.parse("2026-12-31T20:00:00Z")), "2026-12-11");
});
test("months go back over the new year", () => {
  assert.deepEqual([0, 1, 2].map((n) => monthOf("2027-01-01", n)), ["2027-01-01", "2026-12-01", "2026-11-01"]);
});
test("lessons to add by hand: never a range that runs backwards, on any day of three years", () => {
  assert.equal(moreLessons("2026-11-01", "2027-01-15"), null);
  let none = 0, some = 0;
  for (let d = "2026-01-01"; d < "2029-01-01"; d = add(d, 1)) { const r = moreLessons(monthOf(d, 2), add(d, 14)); if (r) { some++; assert.ok(r.p_from <= r.p_to, d); } else none++; }
  assert.ok(none > 100 && some > 100);
});
