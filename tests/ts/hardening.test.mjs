// Crafted import files, formulas in exports, database errors and ?notice=.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { readSpreadsheet } from "../../src/lib/import/spreadsheet.ts";
import { csvCell } from "../../src/lib/csv.ts";
import { isInternalDbError, publicDbError } from "../../src/lib/db-error.ts";
import { knownNotice, NOTICES } from "../../src/lib/auth/notices.ts";

/** An .xlsx with one sheet; the reader does not check crc32. */
function xlsx(rows) {
  const name = Buffer.from("xl/worksheets/sheet1.xml"), data = deflateRawSync(Buffer.from(`<worksheet><sheetData>${rows}</sheetData></worksheet>`));
  const head = Buffer.alloc(30), cen = Buffer.alloc(46), end = Buffer.alloc(22);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(name.length, 26);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(data.length, 20); cen.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([head, name, data, cen, name, end]);
}
const cell = (ref, text) => `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;

test("a made-up column or row number does not reserve memory", () => {
  const before = process.memoryUsage().rss;
  const rows = readSpreadsheet("a.xlsx", xlsx(`<row r="1">${cell("A1", "Name")}${cell("ZZZZZZ1", "x")}</row>`));
  assert.deepEqual(rows, [["Name"]]);
  assert.throws(() => readSpreadsheet("a.xlsx", xlsx(`<row r="4000000000">${cell("A1", "Name")}</row>`)), /could not be read/);
  assert.throws(() => readSpreadsheet("a.xlsx", xlsx(`<row r="0">${cell("A1", "Name")}</row>`)), /could not be read/);
  assert.ok(process.memoryUsage().rss - before < 200 * 1024 * 1024);
});

test("too many rows stops while reading, an impossible character is dropped", () => {
  assert.throws(() => readSpreadsheet("a.xlsx", xlsx(Array.from({ length: 2100 }, () => `<row>${cell("A1", "x")}</row>`).join(""))), /more than 2,000 rows/);
  assert.deepEqual(readSpreadsheet("a.xlsx", xlsx(`<row r="1">${cell("A1", "a&#99999999;b&#65;")}</row>`)), [["abA"]]);
});

test("CSV cells never start a formula or a new row", () => {
  for (const bad of ["=1+1", "+998901234567", "-2", "@SUM(A1)", " =1+1", "\r=1+1", "\n=1", "\t=1"]) {
    const out = csvCell(bad);
    assert.match(out, /^"\t/, JSON.stringify(bad));
    assert.ok(!/\r/.test(out));
  }
  assert.equal(csvCell("Ali\r=HYPERLINK(1)"), '"Ali\n=HYPERLINK(1)"');
  assert.equal(csvCell('a"b;c'), '"a""b;c"');
  assert.equal(csvCell(-5), "-5");
  assert.equal(csvCell(null), "");
});

test("database wording stays in the log; our own sentences pass", (t) => {
  t.mock.method(console, "error", () => {});
  for (const internal of [
    'insert or update on table "groups" violates foreign key constraint "groups_branch_id_center_id_fkey"',
    'null value in column "name" of relation "groups" violates not-null constraint',
    'duplicate key value violates unique constraint "x"', 'invalid input syntax for type uuid: "x"', 'invalid input value for enum skill: "x"',
    'relation "public.foo" does not exist', "numeric field overflow", "Could not find the function public.x(p_a) in the schema cache",
    "JWT expired", "canceling statement due to statement timeout", 'value too long for type character varying(10)', "TypeError: fetch failed",
  ]) {
    assert.ok(isInternalDbError(internal), internal);
    assert.equal(publicDbError(internal), "Something went wrong. Try again.");
  }
  for (const ours of [
    "Choose a mentor from this centre.", "Question 3 refers to a group that does not exist.", "Answers are malformed.", "The podcast is malformed.",
    "Question 2 has a correct option that does not exist.", "amount 5 exceeds the remaining balance 3", "This group is full (3 / 2)", "Enter a session name.",
  ]) assert.equal(publicDbError(ours), ours);
});

test("only our own notices are shown after sign-in", () => {
  for (const n of Object.values(NOTICES)) assert.equal(knownNotice(n), n);
  assert.equal(knownNotice("Your account is blocked, write to t.me/evil"), null);
  assert.equal(knownNotice([NOTICES.noCentre]), null);
  assert.equal(knownNotice(undefined), null);
});
