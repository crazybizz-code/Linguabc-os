// Group import: lesson days and times as centres write them, and row checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkGroupRows, findGroupHeader, guessGroupMapping, parseDays, parseTimeRange } from "../../src/lib/import/group-rows.ts";
import { parseDate } from "../../src/lib/import/student-rows.ts";
import { readCsv } from "../../src/lib/import/spreadsheet.ts";

test("lesson days in Uzbek, Russian, English and numbers", () => {
  assert.deepEqual(parseDays("Du/Chor/Ju"), [1, 3, 5]);
  assert.deepEqual(parseDays("Se, Pay, Shan"), [2, 4, 6]);
  assert.deepEqual(parseDays("Dushanba-Chorshanba-Juma"), [1, 3, 5]);
  assert.deepEqual(parseDays("Пн и Ср"), [1, 3]);
  assert.deepEqual(parseDays("Пн-Ср-Пт"), [1, 3, 5]);
  assert.deepEqual(parseDays("вторник, четверг"), [2, 4]);
  assert.deepEqual(parseDays("Mon, Wed, Fri"), [1, 3, 5]);
  assert.deepEqual(parseDays("1,3,5"), [1, 3, 5]);
  assert.deepEqual(parseDays("toq kunlar"), [1, 3, 5]);
  assert.deepEqual(parseDays("Juft kunlar"), [2, 4, 6]);
  assert.deepEqual(parseDays("чётные дни"), [2, 4, 6]);
  assert.deepEqual(parseDays("har kuni"), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(parseDays(""), []);
  assert.equal(parseDays("sometimes"), "invalid");
});

test("lesson time", () => {
  assert.deepEqual(parseTimeRange("18:00-19:30"), ["18:00", "19:30"]);
  assert.deepEqual(parseTimeRange("9.00 – 10.30"), ["09:00", "10:30"]);
  assert.equal(parseTimeRange(""), null);
  assert.equal(parseTimeRange("19:30-18:00"), "invalid");
  assert.equal(parseTimeRange("evening"), "invalid");
});

test("header in Uzbek under a title row, and row checks", () => {
  const sheet = [["Guruhlar ro'yxati"], ["Guruh nomi", "Kurs", "Ustoz", "Dars kunlari", "Dars vaqti", "Boshlanish sanasi"],
    ["IELTS 6.5 Evening", "IELTS", "Aziz Karimov", "Du/Chor/Ju", "18:00-19:30", "01.12.2026"],
    ["IELTS 6.5 Evening", "IELTS", "", "", "", ""],
    ["Kids A1", "", "Nobody", "Se/Pay", "", ""]];
  const h = findGroupHeader(sheet);
  assert.equal(h, 1);
  const map = guessGroupMapping(sheet[h]);
  assert.deepEqual(Object.keys(map).sort(), ["course", "days", "mentor", "name", "start_date", "time"].sort());
  const rows = sheet.slice(h + 1).map((cells, i) => ({ n: h + 2 + i, cells }));
  const out = checkGroupRows(rows, map, { existingNames: new Set(), branches: ["main"], mentors: ["aziz karimov"], parseDate });
  assert.deepEqual(out[0].problems, []);
  assert.deepEqual(out[0].data.weekdays, [1, 3, 5]);
  assert.equal(out[0].data.start_time, "18:00");
  assert.equal(out[0].data.start_date, "2026-12-01");
  assert.ok(out[1].problems.includes("This name is twice in the file."));
  assert.ok(out[2].problems.includes("Course is missing."));
  assert.ok(out[2].problems.some((p) => p.startsWith("Teacher not found")));
  assert.ok(out[2].problems.includes("Add the lesson time for these days."));
});

test("a CSV with a title line above the header still splits on commas", () => {
  const sheet = readCsv("Guruhlar ro'yxati\nGuruh nomi,Kurs,Dars kunlari\nA,B,Du/Chor\n");
  assert.deepEqual(sheet[1], ["Guruh nomi", "Kurs", "Dars kunlari"]);
  assert.equal(findGroupHeader(sheet), 1);
});
