// Made-up Library sets as import_library_batch entries, for 49r_library_sets.sh.
//   node library_set_entries.mjs <folder>     writes one JSON file per case
import { writeFileSync } from "node:fs";
import { readLibraryFile } from "../../src/lib/library/import.ts";
import { LEVELS, SET_KINDS, setFile } from "../../tests/ts/fixtures/library.mjs";
import { EXAMPLES } from "../../tests/ts/fixtures/library-examples.mjs";
const out = process.argv[2];
const entry = (f) => { const r = readLibraryFile("qa", JSON.stringify(f))[0]; if (!r.entry) throw new Error(`${f.external_id}: ${r.errors.join("; ")}`); return r.entry; };
const save = (name, v) => writeFileSync(`${out}/${name}.json`, JSON.stringify(v)), change = (f, go) => { const c = structuredClone(f); go(c); return c; };
// every material at every level, and the kinds of IELTS writing and speaking the levels do not have by themselves
const all = [...SET_KINDS.flatMap((k) => LEVELS.map((l) => setFile(k, l))), setFile("writing_task", "B2", "02", "full"), setFile("speaking_task", "B2", "02", "full"), setFile("writing_task", "C1", "03", "academic_1"), setFile("speaking_task", "C1", "03", "part_1")].map(entry);
save("one", all.slice(0, 25)); save("two", all.slice(25)); save("keys", Object.fromEntries(all.map((e) => [e.external_id, e.answers])));
// the authors' examples that need no file
save("examples", Object.values(EXAMPLES).filter((f) => { const [r] = readLibraryFile("x", JSON.stringify(f)); return !r.files.length; }).map((f) => entry({ ...f, external_id: f.external_id.replace(/-0/, "-9") })));
const g = setFile("grammar_set", "B1"), x = setFile("mixed_set", "B1"), l = setFile("listening_section", "A1"), wr = setFile("writing_task", "B1"), sp = setFile("speaking_task", "B2");
save("same_content", [entry({ ...g, external_id: "grammar-b1-050" })]);
save("same_title", [entry({ ...setFile("grammar_set", "B1", "51"), title: `  ${g.title.toUpperCase()}! ` })]);
save("same_title_other_level", [entry({ ...setFile("grammar_set", "B2", "52"), title: g.title })]);
save("similar_text", [entry(change(setFile("reading_passage", "B1", "53"), (f) => { f.passage += ` ${setFile("reading_passage", "B1").passage.split(" ").slice(0, 80).join(" ")}`; }))]);
save("same_questions", [entry(change(setFile("grammar_set", "B1", "54"), (f) => { for (const i of [0, 1, 2]) { f.questions[i] = g.questions[i]; f.answers[`q${i + 1}`] = g.answers[`q${i + 1}`]; } }))]);
save("rubric", ["55", "56"].map((n) => entry(change(setFile("writing_task", "C1", n, "academic_1"), (f) => { f.prompt = `The chart below shows QA ${n} numbers. Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.`; }))));
save("g2", [entry(change(g, (f) => { f.revision = 2; f.answers.q1.answer = 0; f.answers.q1.explanation = "QA corrected"; }))]);
save("draft2", [entry(change(setFile("vocabulary_set", "A1"), (f) => { f.revision = 2; f.title += " corrected"; }))]);
// the database refuses these by itself, whatever the app did
const B = (from, go) => change(entry(from), go), one = (f) => (go) => B(f, go), Gr = one(g), Mx = one(x), Li = one(l), Wr = one(wr), Sp = one(sp);
save("bad", [
  ["unknown field", Gr((e) => { e.status = "published"; }), "do not belong here"],
  ["the answer in a question", Gr((e) => { e.questions[0].answer = 0; }), "carries its answer"],
  ["a model answer in a question", Mx((e) => { e.questions[6].model_answer = "x"; }), "carries its answer"],
  ["another field in a question", Gr((e) => { e.questions[0].hint = "x"; }), "do not belong there"],
  ["the answer in a group", Gr((e) => { e.groups[0].answers = [0]; }), "carries answers"],
  ["a picture before 0110 or without its file", Gr((e) => { e.questions[0].image = { path: "x.png", alt: "x" }; }), "."],
  ["an essay in a grammar set", Gr((e) => { e.questions[0] = { id: "q1", type: "open", prompt: "x" }; delete e.answers.q1; }), "type that is not used"],
  ["IELTS grammar", Gr((e) => { e.course = "ielts_academic"; }), "General English"],
  ["four questions", Gr((e) => { e.questions.length = 4; delete e.answers.q5; delete e.answers.q6; }), "5 to 40 questions"],
  ["no answer", Gr((e) => { delete e.answers.q2; }), "malformed"],
  ["an answer without a question", Gr((e) => { e.answers.q9 = e.answers.q2; }), "without a question"],
  ["an accepted answer nobody can write", Gr((e) => { e.answers.q2.accepted.push("?!"); }), "."],
  ["an empty sentence", Gr((e) => { e.answers.q3.accepted.push("?!"); }), "."],
  ["one answer of two", Gr((e) => { e.answers.q4.answer = [1]; }), "."],
  ["three answers", Gr((e) => { e.answers.q4.answer = [0, 1, 2]; }), "exactly two"],
  ["option out of range", Gr((e) => { e.answers.q1.answer = 7; }), "."],
  ["a group that is not there", Gr((e) => { e.questions[4].group = "g2"; }), "."],
  ["numbering", Gr((e) => { e.questions[0].id = "q7"; e.answers.q7 = e.answers.q1; delete e.answers.q1; }), "Number the questions"],
  ["a key for an essay", Mx((e) => { e.answers.q7 = { explanation: null }; }), "marked by a person"],
  ["a model answer for a gap", Mx((e) => { e.staff_notes.models = { q2: "x" }; }), "written or spoken"],
  ["other notes", Mx((e) => { e.staff_notes.students = "x"; }), "malformed"],
  ["mixed work about nothing", Mx((e) => { delete e.passage; }), "needs a text or a recording"],
  ["a text in a grammar set", Gr((e) => { e.passage = "x ".repeat(100); }), "no text of its own"],
  ["no script", Li((e) => { delete e.script; }), "script is missing"],
  ["a text in a listening", Li((e) => { e.passage = "x ".repeat(100); }), "no text of its own"],
  ["a timed listening", Li((e) => { e.exam = "listening"; }), "Only writing and speaking"],
  ["another level", Gr((e) => { e.level = "C1"; }), "another level"],
  ["no level", Gr((e) => { delete e.level; }), "level is missing"],
  ["no course", Gr((e) => { delete e.course; }), "Say which course"],
  ["id of another kind", Gr((e) => { e.external_id = "mixed-b1-001"; }), "does not fit"],
  ["no notes", Gr((e) => { delete e.staff_notes; }), "malformed"],
  ["a letter in Academic", Wr((e) => { e.questions[0].task = "writing_general_t1"; }), "Task 1 is a letter"],
  ["an IELTS task in General English", Wr((e) => { e.course = "general"; }), "."],
  ["a test out of order", Sp((e) => { e.questions.reverse(); e.questions.forEach((q, i) => { q.id = `q${i + 1}`; }); }), "."],
  ["an unknown figure", Wr((e) => { e.questions[0].data.chart = "radar"; }), "not valid"],
]);

// ---- 0110: sets with files. Places as the importer makes them; the files themselves are made up in the test
{
const at = (dir, n, ext) => `${dir}/00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}.${ext}`, ALT = "A made-up picture with three doors.";
const places = { "plan.png": { path: at("library", 1, "png"), w: 640, h: 480 }, "map.jpg": { path: at("library", 2, "jpg"), w: 800, h: 600 }, "form.pdf": { path: at("library", 3, "pdf") }, "notes.docx": { path: at("library", 4, "docx") },
  "talk.m4a": { path: at("sets", 5, "m4a") }, "talk-two.mp3": { path: at("sets", 6, "mp3") }, "chart.webp": { path: at("library", 7, "webp"), w: 900, h: 700 } };
const withFiles = (f) => { const [r] = readLibraryFile("x", JSON.stringify(f), places); if (r.errors.length) throw new Error(`${f.external_id}: ${r.errors.join("; ")}`); return r.entry; };
const pic = (file) => ({ file, alt: ALT }), heard = setFile("listening_section", "B1", "61"), look = setFile("writing_task", "C1", "62", "academic_1"), all = setFile("mixed_set", "A2", "63"), say = setFile("speaking_task", "A1", "64");
heard.recording = "talk.m4a"; heard.groups[0].image = pic("plan.png"); delete look.data; look.image = pic("chart.webp"); say.questions[0].image = pic("plan.png");
all.questions[0].image = pic("map.jpg"); all.files = [{ file: "form.pdf", name: "QA form.pdf" }, { file: "notes.docx", name: "QA notes.docx" }, { file: "plan.png", name: "QA plan.png", alt: ALT }];
save("with_files", [heard, look, all, say].map(withFiles)); save("paths", Object.values(places).map((x) => x.path));
save("files2", [withFiles({ ...structuredClone(heard), revision: 2, recording: "talk-two.mp3" })]);
const h = withFiles(heard), m = withFiles(all), w1 = withFiles(look), edit = (x, fn) => { const y = structuredClone(x); fn(y); return y; }, own = at("00000000-0000-4000-8000-000000000001", 1, "png");
save("bad_files", [
  ["a centre's file", edit(h, (x) => { x.groups[0].image.path = own; }), "files are not valid|not valid"], ["a link", edit(h, (x) => { x.groups[0].image.path = "https://x.uz/a.png"; }), "not valid"],
  ["another folder", edit(h, (x) => { x.groups[0].image.path = at("sets", 1, "png"); }), "not valid"], ["a document as a picture", edit(h, (x) => { x.groups[0].image.path = places["form.pdf"].path; }), "not valid"],
  ["no words for a picture", edit(h, (x) => { delete x.groups[0].image.alt; }), "Say in words"], ["a picture on a question without words", edit(m, (x) => { x.questions[0].image.alt = "map"; }), "Say in words"],
  ["a recording that is a test's", edit(h, (x) => { x.recording = "tests/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002.mp3"; }), "not valid"], ["a picture as a recording", edit(h, (x) => { x.recording = places["plan.png"].path; }), "not valid"],
  ["a recording without its script", edit(m, (x) => { x.recording = places["talk.m4a"].path; }), "needs its script"], ["eleven files", edit(m, (x) => { x.files = Array(11).fill(x.files[0]); }), "10 files at most"], ["an unknown field", edit(m, (x) => { x.files[0].url = "x"; }), "not valid"],
  ["Task 1 without anything to describe", edit(w1, (x) => { delete x.questions[0].image; }), "needs a picture or figures"],
]);
}
