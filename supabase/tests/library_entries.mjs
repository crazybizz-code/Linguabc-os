// Made-up library files as import_library_batch entries, for 49c_library_import.sh.
//   node library_entries.mjs <folder>     writes one JSON file per case
import { writeFileSync } from "node:fs";
import { norm, readLibraryFile } from "../../src/lib/library/import.ts";
import { article, general, listening, podcast, reading } from "../../tests/ts/fixtures/library.mjs";
const out = process.argv[2];
const entry = (f) => { const r = readLibraryFile("qa", JSON.stringify(f))[0]; if (!r.entry) throw new Error(r.errors.join("; ")); return r.entry; };
const save = (name, v) => writeFileSync(`${out}/${name}.json`, JSON.stringify(v));
const change = (f, go) => { const c = structuredClone(f); go(c); return c; };
const a = article("01", "B1", "alfa"), p = podcast("01", "A2", "papa"), r = reading("01", "romeo"), l = listening("01", "lima");
save("four", [a, p, r, l].map(entry));
save("turned", [Object.fromEntries(Object.entries(entry(a)).reverse())]);
save("a2", [entry(change(a, (f) => { f.revision = 2; f.title = "QA article corrected"; f.answers.q1.answer = 1; }))]);
save("a_same_revision", [entry(change(a, (f) => { f.title = "QA article corrected"; }))]);
save("a_other_id", [entry({ ...a, external_id: "article-b1-02" })]);
save("same_title", [entry({ ...article("03", "B1", "other"), title: `  ${a.title.toUpperCase()}!` })]);
save("similar", [entry(change(article("04", "B1", "fresh"), (f) => { f.body = f.body.replace("</p>", ` ${a.body.replace(/<[^>]+>/g, " ").split(" ").slice(0, 200).join(" ")}</p>`); }))]);
save("fresh", [entry(article("05", "B1", "five"))]);
save("p2", [entry(change(p, (f) => { f.revision = 2; f.script += "\nBen: QA one more line."; }))]);
save("l2", [entry(change(l, (f) => { f.revision = 2; f.sections[1].script += "\nAnna: QA one more line."; }))]);
const g = general("02", "gene");
save("general", [entry(g)]);
save("general_as_academic", [change(entry({ ...g, external_id: "reading-mock-03", title: "QA general twin" }), (e) => { e.course = "ielts_academic"; e.title = entry(g).title; })]);
save("r2", [entry(change(r, (f) => { f.revision = 2; f.sections[0].title = "QA corrected"; }))]);
save("academic", [entry(r)]);
// the database refuses these by itself, whatever the app did
const bad = (from, go) => change(entry(from), go), A = (go) => bad(a, go), P = (go) => bad(p, go), R = (go) => bad(r, go), L = (go) => bad(l, go);
save("bad", [
  ["answer in a question", A((e) => { e.questions[0].correct = 0; }), "carries its answer"],
  ["unknown field in a question", A((e) => { e.questions[0].hint = "x"; }), "do not belong there"],
  ["option out of range", A((e) => { e.answers.q1.answer = 9; }), "."],
  ["no answer", A((e) => { delete e.answers.q2; }), "."],
  ["answer without a question", A((e) => { e.answers.q20 = e.answers.q2; }), "without a question"],
  ["one answer of two", A((e) => { e.answers.q4.answer = [1]; }), "."],
  ["three answers", A((e) => { e.answers.q4.answer = [0, 1, 2]; }), "exactly two"],
  ["accepted answer over the limit", A((e) => { e.answers.q3.accepted = ["one two three four five six"]; }), "."],
  ["accepted answer unreadable", A((e) => { e.answers.q3.accepted.push("?!"); }), "."],
  ["written question", A((e) => { e.questions[0] = { id: "q1", type: "open", prompt: "x" }; }), "type that is not used"],
  ["yes/no in a podcast", P((e) => { e.questions[1].type = "ynng"; }), "type that is not used"],
  ["numbering", A((e) => { e.questions[0].id = "q9"; e.answers.q9 = e.answers.q1; delete e.answers.q1; }), "Number the questions"],
  ["status", A((e) => { e.status = "published"; }), "do not belong here"],
  ["recording link", P((e) => { e.audio_url = "https://evil"; }), "do not belong here"],
  ["script in a section", L((e) => { e.sections[0].script = "x"; }), "do not belong there"],
  ["no script", L((e) => { delete e.transcripts.s2; }), "script of part 2"],
  ["passage in listening", L((e) => { e.sections[0].passage = "x"; }), "do not belong there"],
  ["39 questions", R((e) => { e.sections[2].questions.pop(); delete e.answers.q40; }), "wrong number"],
  ["group elsewhere", R((e) => { e.sections[1].questions[0].group = "s1-g1"; }), "another section"],
  ["several answers in a test", R((e) => { e.sections[0].questions[12] = { id: "q13", type: "multi", prompt: "x", options: ["a b", "c d", "e f"] }; e.answers.q13 = { answer: [0, 1], explanation: null }; }), "no questions with several"],
  ["no kind of Reading", R((e) => { delete e.course; }), "Say which IELTS"],
  ["an unknown kind of Reading", R((e) => { e.course = "general"; }), "Say which IELTS"],
  ["a kind of Listening", L((e) => { e.course = "ielts_general"; }), "do not belong here"],
  ["another level", A((e) => { e.level = "C1"; }), "another level"],
  ["no level", A((e) => { delete e.level; }), "level is missing"],
  ["unknown level", A((e) => { e.level = "Z9"; }), "malformed"],
  ["id of another kind", A((e) => { e.external_id = "podcast-b1-01"; }), "does not fit"],
  ["not an object", 3, "."], ["a list", [], "."], ["null", null, "."],
]);
save("norm", ["10:30", "10.30", "£50", "50,000", "1,500,000", "twenty-one", "e.g.", "3.5 km", "children's", "20%", "Smith & Co", "a.m.", "  Two   words ", "it’s", "1.", ".5"].map((x) => [x, norm(x)]));
