// Library sets (0109): the format of docs/LIBRARY-AUTHORS.md, what is refused, what is only pointed at, and what becomes homework.
import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { readLibraryFile } from "../../src/lib/library/import.ts";
import { filesOf, SET_MATERIALS, SETS } from "../../src/lib/library/sets.ts";
import { COURSES, MATERIAL_LABEL, materialLabels, SET_KINDS as KINDS } from "../../src/lib/library/labels.ts";
import { uz } from "../../src/i18n/uz.ts";
import { ru } from "../../src/i18n/ru.ts";
import { EXAMPLES } from "./fixtures/library-examples.mjs";
import { LEVELS, SET_KINDS, setFile } from "./fixtures/library.mjs";

const read = (f, files = null) => readLibraryFile("qa.json", JSON.stringify(f), files)[0];
const change = (f, fn) => { const x = structuredClone(f); fn(x); return x; };
const says = (f, re) => { const r = read(f); assert.ok(r.errors.some((e) => re.test(e)), `${re}: ${r.errors.join(" | ")}`); assert.equal(r.entry, undefined); };
const looks = (f, re) => { const r = read(f); assert.deepEqual(r.errors, []); assert.ok(r.warnings.some((e) => re.test(e)), `${re}: ${r.warnings.join(" | ")}`); };

test("every kind at every level, and every example for the authors", () => {
  assert.deepEqual([...SET_MATERIALS].sort(), [...SET_KINDS].sort()); assert.deepEqual([...KINDS].sort(), [...SET_KINDS].sort());
  for (const k of SET_KINDS) for (const l of LEVELS) { const r = read(setFile(k, l)); assert.deepEqual(r.errors, [], `${k} ${l}`); assert.equal(r.entry.level, l); assert.equal(r.entry.material, k); }
  for (const [name, f] of Object.entries(EXAMPLES)) { const r = read(f); assert.deepEqual(r.errors, [], name); assert.equal(r.entry.external_id, f.external_id); }
  const has = (re) => Object.keys(EXAMPLES).some((n) => re.test(n));
  for (const re of [/grammar/, /vocabulary/, /mixed/, /passage/, /listening/, /academic_1/, /general_1/, /task_2/, /writing_full/, /writing_level/, /part_1/, /part_2/, /part_3/, /speaking_full/, /speaking_level/]) assert.ok(has(re), String(re));
});

test("answers, model answers and notes never stand among the questions", () => {
  for (const f of [...Object.values(EXAMPLES), ...SET_KINDS.map((k) => setFile(k, "B1"))]) {
    const { answers, staff_notes, script, ...rest } = read(f).entry;
    assert.ok(!/"answer"|"accepted"|"explanation"|model_answer|"teacher"|"models"/.test(JSON.stringify(rest)), f.external_id);
    for (const m of Object.values(staff_notes.models ?? {})) assert.ok(!JSON.stringify(rest).includes(m.slice(0, 40)));
    void answers; void script;
  }
});

test("refused: names, numbers, fields and levels", () => {
  const g = setFile("grammar_set", "B1");
  says(change(g, (x) => { x.level = "B2"; }), /external_id: names another level/);
  says(change(g, (x) => { x.external_id = "grammar-b1-1"; }), /external_id/);
  says(change(g, (x) => { x.hint = "x"; }), /unknown field hint/);
  says(change(g, (x) => { x.questions[1].id = "q9"; }), /q9: should be q2/);
  says(change(g, (x) => { delete x.answers.q3; }), /q3: no answer/);
  says(change(g, (x) => { x.answers.q40 = { answer: 1, explanation: null }; }), /q40: an answer without a question/);
  says(change(g, (x) => { x.course = "ielts_academic"; }), /course/);
  says(change(g, (x) => { x.questions = x.questions.slice(0, 3); }), /questions/);
  says(change(g, (x) => { x.topics = []; }), /topics/);
  says(change(g, (x) => { x.questions.push({ ...x.questions[0], id: `q${x.questions.length + 1}` }); x.answers[`q${x.questions.length}`] = x.answers.q1; }), /the same question as q1/);
  const mc = g.questions.find((q) => q.type === "mc");
  says(change(g, (x) => { x.answers[mc.id].answer = 7; }), new RegExp(`${mc.id}: the answer must be the position`));
  says(change(g, (x) => { const q = x.questions.find((y) => y.id === mc.id); q.options = q.options.map((o, i) => `${"ABCDEFGH"[i]}. ${o}`); }), /leave out the A, B, C/);
});

test("refused: groups, headings, figures", () => {
  const v = EXAMPLES.vocabulary_set, p = EXAMPLES.reading_passage;
  says(change(v, (x) => { delete x.groups[0].options; }), /g1: its questions need options/);
  says(change(v, (x) => { x.groups.push({ id: "g2", instructions: "Nobody uses this group." }); }), /g2: no question uses it/);
  says(change(v, (x) => { x.questions[0].group = "g5"; }), /no group g5/);
  says(change(p, (x) => { x.groups[0].options.length = 2; }), /more headings than paragraphs|position/);
  says(change(p, (x) => { x.passage += "\n<b>bold</b>"; }), /plain text only/);
  const c = EXAMPLES.writing_academic_1_chart;
  says(change(c, (x) => { x.data.rows[0].pop(); }), /every row needs/);
  says(change(c, (x) => { delete x.data; }), /Task 1 needs a picture/);
  says(change(EXAMPLES.writing_general_1_letter, (x) => { x.data = c.data; }), /unknown field data/);
});

test("refused: the wrong exam form", () => {
  says(change(EXAMPLES.writing_task_2, (x) => { x.level = "A2"; x.external_id = "writing-a2-009"; }), /level/);
  says(change(EXAMPLES.writing_full, (x) => { x.timed = false; }), /timed/);
  says(change(EXAMPLES.speaking_part_3, (x) => { x.timed = false; }), /follow-up questions need timed/);
  says(change(EXAMPLES.speaking_part_2_card, (x) => { x.card.points.length = 2; }), /card\.points/);
  says(change(EXAMPLES.mixed_set, (x) => { delete x.passage; delete x.listening; }), /needs a passage or a listening part/);
  says(change(EXAMPLES.mixed_set, (x) => { const o = x.questions.find((q) => q.type === "open"); x.answers[o.id] = { accepted: ["anything"], explanation: null }; }), /marked by a person/);
  says(change(EXAMPLES.mixed_set, (x) => { x.model_answers = { q1: "Not for this one." }; }), /model_answers\.q1/);
});

test("only pointed at: length, letters, the number of words", () => {
  looks(change(EXAMPLES.writing_task_2, (x) => { x.prompt = x.prompt.replace(/ Write at least.*/, ""); }), /at least 250 words/);
  looks(change(EXAMPLES.listening_section, (x) => { delete x.recording; }), /no recording/);
  looks(change(EXAMPLES.reading_passage, (x) => { x.level = "C2"; x.external_id = "passage-c2-001"; }), /for C2 we expect/);
});

test("IELTS work becomes the tasks the test screen and the markers know", () => {
  const w = read(EXAMPLES.writing_full).entry, s = read(EXAMPLES.speaking_full).entry, l = read(EXAMPLES.writing_general_1_letter).entry;
  assert.deepEqual(w.questions.map((q) => q.task), ["writing_academic_t1", "writing_t2"]); assert.equal(w.exam, "writing"); assert.equal(l.questions[0].task, "writing_general_t1"); assert.equal(l.course, "ielts_general");
  assert.equal(s.exam, "speaking"); assert.deepEqual([...new Set(s.questions.map((q) => q.task))], ["speaking_p1", "speaking_p2", "speaking_p3"]); assert.match(s.questions.find((q) => q.task === "speaking_p2").prompt, /You should say:\n- /);
  for (const k of ["writing_level", "speaking_level", "writing_level_c1"]) { const e = read(EXAMPLES[k]).entry; assert.equal(e.exam, undefined); assert.ok(e.questions.every((q) => !q.task)); }
});

test("files that belong to a set: named in it, chosen with it, and only their place is stored", () => {
  const f = EXAMPLES.listening_section, names = filesOf(f); assert.ok(names.length >= 2 && names.includes("sports-centre-plan.png"));
  const none = read(f, {}); for (const x of names) assert.ok(none.errors.includes(`${x}: choose this file together with the .json`), x);
  const all = read(f, Object.fromEntries(names.map((x, i) => [x, { path: `library/00000000-0000-4000-8000-00000000000${i}.png`, w: 640, h: 480 }])));
  assert.deepEqual(all.errors, []); assert.match(all.entry.groups[0].image.path, /^library\//); assert.ok(all.entry.groups[0].image.alt.length > 20); assert.ok(!JSON.stringify(all.entry).includes("sports-centre-plan"));
  for (const bad of ["../x.png", "Plan.png", "a b.png", "plan.svg", "https://x.uz/a.png", "plan.png.exe"]) says(change(f, (x) => { x.groups[0].image.file = bad; }), /image/);
  says(change(f, (x) => { x.groups[0].image.alt = "plan"; }), /alt/);
});

test("the schemas can be written out for the authors' tools", () => {
  for (const [k, s] of Object.entries(SETS)) { const j = z.toJSONSchema(s, { io: "input", unrepresentable: "any" }); assert.ok(JSON.stringify(j).includes(k)); assert.ok(j.properties || j.oneOf || j.anyOf, k); }
});

test("labels in both languages", () => {
  for (const k of SET_KINDS) for (const l of [...materialLabels(k, "general"), ...materialLabels(k, "ielts_general"), MATERIAL_LABEL[k]]) assert.ok((uz[l] && ru[l]) || /^IELTS |^(Reading|Listening|Writing|Speaking)$/.test(l), l);
  assert.deepEqual(COURSES.map((c) => materialLabels("writing_task", c)[1]), ["General English", "IELTS Academic", "IELTS General Training"]);
});
