// Excel export: the workbook writer, read back with the import reader.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { writeXlsx, colName, sheetNames } from "../../src/lib/export/xlsx.ts";
import { readSpreadsheet } from "../../src/lib/import/spreadsheet.ts";

/** Pulls one file out of the zip, to look at a sheet the reader does not read (it reads the first only). */
function unzipFile(buf, want) {
  for (let i = 0; i < buf.length - 4; ) {
    if (buf.readUInt32LE(i) !== 0x04034b50) break;
    const size = buf.readUInt32LE(i + 18), nameLen = buf.readUInt16LE(i + 26), extra = buf.readUInt16LE(i + 28);
    const name = buf.subarray(i + 30, i + 30 + nameLen).toString();
    const start = i + 30 + nameLen + extra;
    if (name === want) return inflateRawSync(buf.subarray(start, start + size)).toString();
    i = start + size;
  }
  return null;
}

test("column letters", () => {
  assert.equal(colName(0), "A");
  assert.equal(colName(25), "Z");
  assert.equal(colName(26), "AA");
  assert.equal(colName(701), "ZZ");
  assert.equal(colName(702), "AAA");
});

test("sheet names are cleaned, cut to 31 characters and made unique", () => {
  assert.deepEqual(sheetNames(["Students / parents", "A".repeat(40), "A".repeat(40), ""]),
    ["Students   parents", "A".repeat(31), "A".repeat(29) + " 2", "Sheet"]);
});

test("a workbook reads back cell for cell", () => {
  const file = writeXlsx([{
    name: "O'quvchilar",
    header: ["Ism", "Telefon", "Summa (so'm)", "Izoh"],
    rows: [
      ["Aziz Karimov", "+998901112233", 600000, "=SUM(A1) stays text"],
      ["Дилноза Рахимова", "", -150000, 'quotes " & <tags>'],
      ["O‘g‘iloy", null, 0, undefined],
    ],
  }, { name: "Second", header: ["X"], rows: [[1]] }]);
  assert.equal(file.subarray(0, 2).toString(), "PK");
  const sheet = readSpreadsheet("export.xlsx", new Uint8Array(file));
  assert.deepEqual(sheet, [
    ["Ism", "Telefon", "Summa (so'm)", "Izoh"],
    ["Aziz Karimov", "+998901112233", "600000", "=SUM(A1) stays text"],
    ["Дилноза Рахимова", "", "-150000", 'quotes " & <tags>'],
    ["O‘g‘iloy", "", "0"],
  ]);
  const xml = unzipFile(file, "xl/worksheets/sheet1.xml");
  assert.match(xml, /<c r="C2"><v>600000<\/v><\/c>/, "numbers stay numbers");
  assert.doesNotMatch(xml, /<f>/, "no formulas are written");
  assert.match(xml, /state="frozen"/, "header row is frozen");
  assert.match(unzipFile(file, "xl/workbook.xml"), /name="Second"/);
});

test("an empty workbook is refused, an empty sheet is fine", () => {
  assert.throws(() => writeXlsx([]));
  const sheet = readSpreadsheet("e.xlsx", new Uint8Array(writeXlsx([{ name: "Empty", header: ["A", "B"], rows: [] }])));
  assert.deepEqual(sheet, [["A", "B"]]);
});
