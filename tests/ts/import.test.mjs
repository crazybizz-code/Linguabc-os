// Student import: reading .xlsx and .csv files, guessing columns, checking rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, deflateRawSync } from "node:zlib";
import { readCsv, readSpreadsheet } from "../../src/lib/import/spreadsheet.ts";
import { checkRows, dataRows, findHeader, guessMapping, parseDate, phoneLooksRight, tidyPhone } from "../../src/lib/import/student-rows.ts";
import { parseDiscount, parseDueDay, parseFee } from "../../src/lib/fees.ts";

/** A minimal zip writer, enough to build an .xlsx the way Excel stores it. */
function zip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, "utf8"), data = deflateRawSync(raw), nameBuf = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(crc32(raw), 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    locals.push(head, nameBuf, data); centrals.push(cen, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const xlsx = zip({
  "[Content_Types].xml": "<Types/>",
  "xl/workbook.xml": '<workbook xmlns:r="r"><sheets><sheet name="O\'quvchilar" sheetId="1" r:id="rId3"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="styles.xml"/><Relationship Id="rId3" Target="worksheets/sheet7.xml"/></Relationships>',
  "xl/sharedStrings.xml": '<sst><si><t>F.I.O</t></si><si><t>Telefon</t></si><si><t>Guruh</t></si><si><r><t>Aziza </t></r><r><rPr><b/></rPr><t xml:space="preserve">Karimova</t></r></si><si><t>IELTS &amp; B2</t></si><si><t>Tug\'ilgan sana</t></si><si><t>Oylik to\'lov</t></si></sst>',
  "xl/worksheets/sheet7.xml": `<worksheet><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>5</v></c><c r="E1" t="s"><v>6</v></c></row>
    <row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>998901234567</v></c><c r="C2" t="s"><v>4</v></c><c r="D2" s="3"><v>41061</v></c><c r="E2"><v>450000</v></c></row>
    <row r="4"><c r="A4" t="inlineStr"><is><t>Bobur</t></is></c><c r="C4" t="s"><v>4</v></c><c r="E4" t="str"><f>A1</f><v>500 000</v></c></row>
  </sheetData></worksheet>`,
});

test("xlsx: first sheet through the rels, shared and rich strings, gaps and blank rows", () => {
  const rows = readSpreadsheet("students.xlsx", xlsx);
  assert.deepEqual(rows[0], ["F.I.O", "Telefon", "Guruh", "Tug'ilgan sana", "Oylik to'lov"]);
  assert.deepEqual(rows[1], ["Aziza Karimova", "998901234567", "IELTS & B2", "41061", "450000"]);
  assert.deepEqual(rows[2], []); // row 3 is empty but keeps its place
  assert.deepEqual(rows[3], ["Bobur", "", "IELTS & B2", "", "500 000"]);
  assert.deepEqual(dataRows(rows, 0).map((r) => r.n), [2, 4]); // row numbers as Excel shows them
});

test("old .xls is refused with a way out", () => {
  assert.throws(() => readSpreadsheet("a.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /save it as \.xlsx/);
});

test("csv: semicolons, quotes, Windows-1251", () => {
  assert.deepEqual(readCsv('Name;Phone\n"Karimov; Aziz";"+998 90 ""1"""\r\nBek;\n'), [["Name", "Phone"], ["Karimov; Aziz", '+998 90 "1"'], ["Bek", ""]]);
  const cp1251 = Buffer.from([0xc8, 0xec, 0xff, 0x2c, 0xd2, 0xe5, 0xeb, 0x0a, 0xc0, 0xe7, 0xe8, 0xe7, 0x2c, 0x31]); // Имя,Тел / Азиз,1
  assert.deepEqual(readSpreadsheet("a.csv", cp1251), [["Имя", "Тел"], ["Азиз", "1"]]);
});

test("columns are guessed from Uzbek, Russian and English headers", () => {
  assert.deepEqual(guessMapping(["F.I.O", "Telefon", "Guruh", "Tug'ilgan sana", "Oylik to'lov"]),
    { full_name: 0, phone: 1, group: 2, date_of_birth: 3, monthly_fee: 4 });
  assert.deepEqual(guessMapping(["ФИО", "Телефон родителя", "Телефон", "Скидка %"]), { full_name: 0, parent_phone: 1, phone: 2, discount_percent: 3 });
  assert.deepEqual(guessMapping(["Name", "Parent", "Parent phone", "Group", "Fee"]), { full_name: 0, parent_name: 1, parent_phone: 2, group: 3, monthly_fee: 4 });
});

test("phones and dates", () => {
  assert.equal(tidyPhone("901234567"), "+998 90 123 45 67");
  assert.equal(tidyPhone("998901234567"), "+998 90 123 45 67");
  assert.equal(tidyPhone("+998 (90) 123-45-67"), "+998 90 123 45 67");
  assert.equal(tidyPhone(""), null);
  assert.equal(phoneLooksRight("90 8100 00 10"), false);
  assert.equal(phoneLooksRight("+998 90 123 45 67"), true);
  assert.equal(phoneLooksRight("+7 916 123 45 67"), true);
  assert.equal(parseDate("41061"), "2012-06-01");
  assert.equal(parseDate("2012"), "invalid"); // a bare year is not an Excel day number
  assert.equal(parseDate("31.05.2012"), "2012-05-31");
  assert.equal(parseDate("2012-05-31"), "2012-05-31");
  assert.equal(parseDate("31.02.2012"), "invalid");
  assert.equal(parseDate(""), null);
});

test("rows are checked before anything is saved", () => {
  const parsers = { parseFee, parseDiscount, parseDueDay };
  const header = ["Name", "Phone", "Group", "Fee", "Discount", "Parent", "Relationship"];
  const rows = [
    ["Aziza Karimova", "90 123 45 67", "ielts  b2", "450 000", "10", "Malika", "Onasi"],
    ["Bobur", "998901234567", "", "", "", "", ""],
    ["X", "", "Nope", "4.5k", "120", "", ""],
    ["Old Student", "+998 93 000 00 01", "", "", "", "", ""],
    ["Same Name", "", "", "", "", "", ""],
    ["same  name", "", "", "", "", "", ""],
    ["Big Phone", "9.98901E+11", "", "", "", "", ""],
    ["aziza  karimova", "+998 90 123-45-67", "", "", "", "", ""],
    ["Little Brother", "93 000 00 01", "", "", "", "", ""],
  ];
  const out = checkRows(rows.map((cells, i) => ({ n: i + 2, cells })), guessMapping(header), {
    groups: [{ id: "g1", name: "IELTS B2" }], branches: [],
    existing: [{ name: "old student", phone: "930000001", dob: null }],
  }, parsers);
  const texts = (i) => out[i].problems.map((p) => p.text);
  assert.deepEqual(texts(0), []);
  assert.equal(out[0].data.group_id, "g1");
  assert.equal(out[0].data.monthly_fee, 450000);
  assert.equal(out[0].data.parent_relationship, "mother");
  assert.equal(out[0].data.row, 2);
  // brothers and sisters share a number (0113): a note, no problem; the same name and number is the same student
  assert.deepEqual(texts(1), []); assert.deepEqual(out[1].notes, [{ text: "Same phone number as row {row}. Brother or sister?", vars: { row: 2 } }]);
  assert.deepEqual(out[7].problems, [{ text: "Same name and phone number as row {row}. Two people? Give both a date of birth.", vars: { row: 2 } }]);
  assert.deepEqual(texts(8), []); assert.deepEqual(out[8].notes, [{ text: "Another student has this phone number. Brother or sister?", vars: undefined }].map(({ text }) => ({ text })));
  assert.deepEqual(texts(2), ["Name is missing.", 'No group called "{name}".', "Monthly fee is not a whole number.", "Discount must be between 0 and 100."]);
  assert.deepEqual(texts(3), ["Already a student with this name and phone number. Somebody else? Give both a date of birth."]);
  assert.deepEqual(texts(4), []);
  assert.deepEqual(texts(5), ["Same name as row {row}. Two people? Add a phone number, or give both a date of birth."]);
  assert.deepEqual(texts(6), ["Excel shortened this phone number. Format the column as text and save again."]);
});

test("two people with one name: told apart by number or dates of birth, and never added twice by accident (0113)", () => {
  const existing = [{ name: "ali valiyev", phone: "901111111", dob: "2010-05-01" }, { name: "no date", phone: null, dob: null }];
  const sheet = [["Ali Valiyev", "901111111", "2014-06-02"], ["Ali  VALIYEV", "901111111", "2010-05-01"], ["Ali Valiyev", "901111111", ""], ["Ali Valiyev", "902222222", ""], ["Ali Valiyev", "", ""],
    ["Ali Valiyev", "", "2016-07-03"], ["Ali Valiyev", "901111111", "2014-06-02"], ["No Date", "", "2012-01-01"], ["No Date", "903333333", ""], ["New One", "", "2011-01-01"], ["New One", "", "2012-01-01"]];
  const out = checkRows(sheet.map((cells, i) => ({ n: i + 2, cells })), guessMapping(["Name", "Phone", "Date of birth"]), { groups: [], branches: [], existing }, { parseFee, parseDiscount, parseDueDay });
  assert.deepEqual(out.map((r) => r.problems.length === 0), [true, false, false, true, false, false, false, false, true, true, true]);
  assert.match(out[2].problems[0].text, /^Already a student .* date of birth\.$/); assert.match(out[6].problems[0].text, /^Same name and phone number as row/);
  for (const i of [0, 3, 8, 10]) assert.match(out[i].notes[0].text, /Make sure it isn't the same person/, String(i));
});

test("a title row above the header is skipped", () => {
  const sheet = [["O'quvchilar ro'yxati, 2026"], [], ["№", "F.I.O", "Telefon"], ["1", "Aziza", "901234567"]];
  assert.equal(findHeader(sheet), 2);
  assert.deepEqual(dataRows(sheet, 2), [{ n: 4, cells: ["1", "Aziza", "901234567"] }]);
});

test("discounts formatted as a percentage, and groups sharing a name", () => {
  const parsers = { parseFee, parseDiscount, parseDueDay };
  const header = ["Name", "Group", "Branch", "Discount"];
  const groups = [{ id: "g1", name: "IELTS", branch_id: "b1" }, { id: "g2", name: "IELTS", branch_id: "b2" }];
  const branches = [{ id: "b1", name: "Chilonzor" }, { id: "b2", name: "Yunusobod" }];
  const out = checkRows([
    { n: 2, cells: ["Ali Valiyev", "IELTS", "Yunusobod", "0.1"] },
    { n: 3, cells: ["Vali Aliyev", "IELTS", "", "15%"] },
  ], guessMapping(header), { groups, branches, existing: [] }, parsers);
  assert.equal(out[0].data.discount_percent, 10);
  assert.equal(out[0].data.group_id, "g2");
  assert.deepEqual(out[0].problems, []);
  assert.equal(out[1].data.discount_percent, 15);
  assert.match(out[1].problems[0].text, /More than one group/);
});

test("a file that inflates past the limit is refused", () => {
  const big = "<worksheet><sheetData>" + "<row/>".repeat(6_000_000) + "</sheetData></worksheet>"; // 36 MB of XML
  const bomb = zip({
    "xl/workbook.xml": '<workbook><sheets><sheet r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": big,
  });
  assert.ok(bomb.length < 4 * 1024 * 1024);
  assert.throws(() => readSpreadsheet("bomb.xlsx", bomb), /could not be read/);
});

test("prefixed tags (<x:row>) are read", () => {
  const file = zip({
    "xl/workbook.xml": '<x:workbook xmlns:x="x" xmlns:r="r"><x:sheets><x:sheet name="S" r:id="rId1"/></x:sheets></x:workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": '<x:worksheet><x:sheetData><x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Name</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>',
  });
  assert.deepEqual(readSpreadsheet("p.xlsx", file), [["Name"]]);
});
