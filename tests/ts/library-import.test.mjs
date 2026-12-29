// The library importer's checks (docs/LIBRARY-IMPORT.md) and the options' markers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { readLibraryFile, checkFile, libraryFile, norm, toEntry } from "../../src/lib/library/import.ts";
import { answerText, choicesFor, correctText, optionTexts } from "../../src/lib/questions.ts";
import { library } from "../../src/i18n/parts/library.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { article, general, listening, podcast, reading } from "./fixtures/library.mjs";

const read = (f) => readLibraryFile("qa.json", JSON.stringify(f))[0];
const KINDS = { article, podcast, reading, general, listening };

test("options lose a marker only when the whole list counts up", () => {
  for (const same of [["15 minutes", "20 minutes", "25 minutes"], ["A new library", "A park", "A school"], ["I agree", "You agree", "We agree"], ["5 km", "x rays", "10 km"],
    ["1 hour", "2 hours", "3 hours"], ["A library", "B vitamins", "The sea"], ["a library", "b flat"], ["A. Einstein", "M. Curie", "I. Newton"], ["A new library"], ["I", "V", "X"], ["1.5 km", "2.5 km"], []])
    assert.deepEqual(optionTexts(same), same);
  // what the old rule was for goes on working
  assert.deepEqual(optionTexts(["A. The park", "B. The bank", "C. The sea"]), ["The park", "The bank", "The sea"]);
  assert.deepEqual(optionTexts(["A The park", "B The bank"]), ["The park", "The bank"]);
  assert.deepEqual(optionTexts(["a) one", "b) two"]), ["one", "two"]);
  assert.deepEqual(optionTexts(["i  A walk", "ii  A run", "iii  A swim", "iv  A nap"]), ["A walk", "A run", "A swim", "A nap"]);
  assert.deepEqual(optionTexts(["I. Rain", "II. Snow"]), ["Rain", "Snow"]);
  assert.deepEqual(optionTexts(["1. one", "2. two"]), ["one", "two"]);
  assert.deepEqual(optionTexts(["1) 15 minutes", "2) 20 minutes"]), ["15 minutes", "20 minutes"]);
});

test("options look the same in the question, the key and the student's answer", () => {
  const q = { id: "q1", type: "mc", prompt: "?", options: ["15 minutes", "A new library", "I agree"] };
  assert.deepEqual(choicesFor(q), q.options);
  assert.equal(correctText(q, { answer: 0 }), "A. 15 minutes");
  assert.equal(answerText(q, 1), "B. A new library");
  assert.equal(correctText({ ...q, type: "multi" }, { answer: [0, 2] }), "A. 15 minutes · C. I agree");
  const g = [{ id: "g1", options: ["i. A walk", "ii. A run"] }];
  assert.equal(correctText({ id: "q2", type: "headings", prompt: "", group: "g1" }, { answer: 1 }, g), "ii. A run");
});

test("a good file of every kind becomes an entry, answers and scripts apart", () => {
  for (const [name, make] of Object.entries(KINDS)) {
    const f = make(), r = read(f);
    assert.deepEqual(r.errors, [], name); assert.ok(r.entry, name);
    const shown = JSON.stringify(r.entry.questions ?? r.entry.sections);
    for (const secret of ['"answer"', '"accepted"', "explanation", "QA because", "You will hear"]) assert.ok(!shown.includes(secret), `${name}: ${secret}`);
    assert.deepEqual(r.entry.answers, f.answers);
  }
  const l = read(listening()).entry;
  assert.deepEqual(Object.keys(l.transcripts), ["s1", "s2", "s3", "s4"]);
  assert.match(l.transcripts.s1, /This is an IELTS Listening test/); assert.match(l.transcripts.s4, /look at questions 31 to 40/);
  assert.ok(read(podcast()).entry.transcript.every((x) => x.speaker && x.text));
  assert.equal(read(article()).entry.minutes, 3);
});

const BROKEN = [
  ["article", "an answer inside a question", (f) => { f.questions[0].answer = 0; }, /unknown field answer/],
  ["article", "an option that is not there", (f) => { f.answers.q1.answer = 4; }, /^q1: the answer must be the position/],
  ["article", "the same option twice in the key", (f) => { f.answers.q4.answer = [1, 1]; }, /^q4: .*two different/],
  ["podcast", "no answer", (f) => { delete f.answers.q3; }, /^q3: no answer/],
  ["podcast", "an answer without a question", (f) => { f.answers.q9 = f.answers.q2; }, /^q9: an answer without/],
  ["podcast", "a type podcasts don't have", (f) => { f.questions[1].type = "ynng"; }, /^questions\.1/],
  ["article", "a yes/no key on true/false", (f) => { f.answers.q2.answer = "yes"; }, /^q2: the answer is true/],
  ["article", "an accepted answer over the limit", (f) => { f.answers.q3.accepted.push("one two three"); }, /^q3, accepted answer 3: counts as 3 words/],
  ["article", "an accepted answer marking can't read", (f) => { f.answers.q3.accepted = ["???"]; }, /nothing is left/],
  ["article", "a letter marking removes", (f) => { f.answers.q3.accepted.push("café"); }, /marking removes/],
  ["article", "an accepted answer that is not in the text", (f) => { f.answers.q3.accepted = ["nowhere"]; }, /^q3: no accepted answer is in the text/],
  ["article", "two blanks", (f) => { f.questions[2].prompt += " ___"; }, /^q3: one line with exactly one/],
  ["article", "wrong numbering", (f) => { f.questions[0].id = "q2"; f.questions[1].id = "q1"; }, /should be q1/],
  ["article", "lettered options", (f) => { f.questions[0].options = ["A. one", "B. two", "C. three"]; f.answers.q1.answer = 0; }, /leave out the A, B, C/],
  ["article", "two equal options", (f) => { f.questions[0].options[1] = "15 Minutes "; }, /same/],
  ["article", "a script in the text", (f) => { f.body += "<script>x</script>"; }, /^body: only/],
  ["article", "an event handler", (f) => { f.body += '<p onclick="x">a</p>'; }, /^body: only/],
  ["article", "an unfinished tag", (f) => { f.body += "<img src=x onerror=y "; }, /^body: only/],
  ["article", "another level in the id", (f) => { f.cefr = "C1"; }, /another level/],
  ["article", "an unknown field", (f) => { f.source_url = "x"; }, /unknown field source_url/],
  ["article", "another version of the format", (f) => { f.format = "jamy-library/2"; }, /^format/],
  ["article", "revision 0", (f) => { f.revision = 0; }, /^revision/],
  ["podcast", "an unknown note", (f) => { f.script = f.script.replace("[excited]", "[door opens]"); }, /brackets/],
  ["podcast", "a speaker who is not listed", (f) => { f.script += "\nZoe: Hello."; }, /not the listed speakers/],
  ["reading", "no word about which IELTS", (f) => { delete f.course; }, /^course: say ielts_academic or ielts_general$/],
  ["reading", "another course", (f) => { f.course = "general"; }, /^course: say/],
  ["reading", "General Training with one text in every section", (f) => { f.course = "ielts_general"; }, /texts/],
  ["general", "a General Training test that says Academic", (f) => { f.course = "ielts_academic"; }, /passage/],
  ["general", "one text in Section 1", (f) => { f.sections[0].texts = f.sections[0].texts.slice(0, 1); }, /^sections\.0\.texts/],
  ["general", "three texts in Section 2", (f) => { f.sections[1].texts.push(f.sections[0].texts[0]); }, /^sections\.1\.texts/],
  ["general", "two texts in Section 3", (f) => { f.sections[2].texts.push(f.sections[0].texts[0]); }, /^sections\.2\.texts/],
  ["general", "four sections", (f) => { f.sections.push(f.sections[0]); }, /^sections/],
  ["general", "Markdown in a text", (f) => { f.sections[0].texts[0].text += " **x**"; }, /plain text only/],
  ["listening", "a course", (f) => { f.course = "ielts_general"; }, /unknown field course/],
  ["reading", "39 questions", (f) => { f.sections[2].questions.pop(); delete f.answers.q40; }, /^s3: 13 questions, needs 14/],
  ["reading", "a group of another section", (f) => { f.sections[1].questions[0].group = "s1-g1"; }, /its group is not in s2/],
  ["reading", "too few headings", (f) => { f.sections[1].groups[0].options = f.sections[1].groups[0].options.slice(0, 5); }, /2 headings too many/],
  ["reading", "HTML in a passage", (f) => { f.sections[0].passage += " <b>x</b>"; }, /plain text only/],
  ["reading", "a question with several answers", (f) => { f.sections[0].questions[12] = { id: "q13", type: "multi", prompt: "x", options: ["a b", "c d", "e f", "g h", "i j"] }; }, /^sections\.0/],
  ["listening", "no announcement", (f) => { f.sections[0].script = f.sections[0].script.replace("Narrator: You", "Anna: You"); }, /You will hear/],
  ["listening", "a break in part 4", (f) => { f.sections[3].script += "\n[break]"; }, /one \[break\]/],
];
for (const [kind, what, spoil, why] of BROKEN) test(`refused: ${what} (${kind})`, () => {
  const f = KINDS[kind](); spoil(f); const r = read(f);
  assert.ok(!r.entry); assert.ok(r.errors.some((e) => why.test(e)), JSON.stringify(r.errors));
});

test("messages never repeat questions, options, answers or texts", () => {
  for (const [kind, , spoil] of BROKEN) {
    const f = KINDS[kind](); spoil(f); const said = read(f).errors.join("\n");
    for (const secret of ["QA ", "15 minutes", "nowhere", "café", "Zoe", "door", ...Object.values(f.answers).flatMap((a) => a.accepted ?? [])]) assert.ok(!said.includes(secret), `${secret} in ${said}`);
  }
});

test("files that are not one item", () => {
  assert.match(readLibraryFile("x.json", "{").at(0).errors[0], /not a JSON/);
  for (const x of ["null", "3", '"a"', "{}", '{"material":"essay"}', '{"__proto__":{"material":"article"}}']) assert.ok(readLibraryFile("x.json", x)[0].errors.length, x);
  assert.match(readLibraryFile("x.json", "[]")[0].errors[0], /empty/);
  const two = readLibraryFile("x.json", "\uFEFF" + JSON.stringify([article("01"), podcast()]));
  assert.deepEqual(two.map((r) => [r.file, !!r.entry]), [["x.json #1", true], ["x.json #2", true]]);
});

test("launch lengths are pointed out, not refused", () => {
  const f = article("01", "C2"), r = read(f);
  assert.ok(r.entry); assert.ok(r.warnings.some((w) => /words, ordered 850 to 1100/.test(w)) && r.warnings.some((w) => /7 questions, ordered 8/.test(w)));
  assert.deepEqual(checkFile(libraryFile.parse(article())).warnings, []);
});

test("the same content gives the same entry whatever the order of its fields", () => {
  const f = article("05", "B1", "stable"), turned = Object.fromEntries(Object.entries(f).reverse());
  assert.deepEqual(toEntry(libraryFile.parse(turned)), toEntry(libraryFile.parse(f)));
  assert.equal(norm(" The 1,500 m. (A.M.) "), "the 1500 m a m");
});

test("every new text has Uzbek and Russian with the same placeholders", () => {
  const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [k, v] of Object.entries(library)) for (const l of ["uz", "ru"]) assert.ok(v[l]?.trim() && vars(v[l]) === vars(k), `${l}: ${k}`);
  const D = "src/app/(platform)/platform/library/", keys = new Set(["No longer in the library. Homework that was set with it keeps this copy.", ...Object.keys(library)]);
  for (const f of [`${D}page.tsx`, `${D}import-form.tsx`, `${D}report.tsx`, `${D}actions.ts`, `${D}[id]/page.tsx`, `${D}[id]/controls.tsx`, "src/app/(platform)/platform-nav.tsx", "src/lib/library/labels.ts"]) {
    const s = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
    for (const m of s.matchAll(/\bt\((?:[^"()]*\?\s*)?("(?:[^"\\]|\\.)+")(?:\s*:\s*("(?:[^"\\]|\\.)+"))?/g)) for (const k of m.slice(1)) if (k) keys.add(JSON.parse(k));
    for (const m of s.matchAll(/error: "([^"]+)"/g)) keys.add(m[1]);
    // labels in tables and longer choices between texts
    for (const m of s.matchAll(/(?:[:?]|\w",) "([A-Z][a-z][^"/]*)"/g)) keys.add(m[1]);
  }
  const sql = readFileSync(new URL("../../supabase/migrations/0094_library_import.sql", import.meta.url), "utf8"), review = sql.slice(sql.indexOf("-- ================================================== 4."));
  for (const m of review.matchAll(/raise exception '((?:[^'%]|'')+)'/g)) if (!m[1].startsWith("0094")) keys.add(m[1].replaceAll("''", "'"));
  assert.deepEqual([...keys].filter((k) => !uz[k] || !ru[k]), []);
});

test("no library content in the repository", () => {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "*.json", "*.jsonl"], { cwd: new URL("../..", import.meta.url), encoding: "utf8" }).split("\n").filter(Boolean);
  for (const f of files) { let s = ""; try { s = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"); } catch { continue; } assert.ok(!/"format"\s*:\s*"jamy-library\//.test(s), `${f} is a library file: the repository is public`); }
});

test("a Reading test keeps which IELTS it is, and its texts become one passage in order", () => {
  assert.equal(read(reading()).entry.course, "ielts_academic");
  const f = general(), { entry, warnings } = read(f);
  assert.equal(entry.course, "ielts_general");
  assert.ok(!("texts" in entry.sections[0]));
  const p = entry.sections[0].passage;
  assert.ok(p.startsWith(`QA text 1\n\n${f.sections[0].texts[0].text}`) && p.indexOf("QA text 2") < p.indexOf("QA text 3"));
  assert.deepEqual(warnings, [], "2,250 words are the right length, and no Academic lengths are asked");
  f.sections[2].texts[0].text = f.sections[2].texts[0].text.split(" ").slice(0, 500).join(" ");
  assert.match(read(f).warnings.join() + read(f).errors.join(), /2150 to 2375|in the text/);
});
