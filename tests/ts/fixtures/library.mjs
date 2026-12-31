// Made-up files in the Jamy Library format for the importer's tests. Every
// text is generated nonsense: the repository is public, so no real library
// content or key belongs here.
let salt = 0;
/** `n` words that no other text here repeats. */
export function prose(n, name = `t${++salt}`) {
  const base = ["river", "market", "lesson", "window", "garden", "train", "music", "bridge", "paper", "winter"], out = [];
  for (let i = 0; out.length < n; i++) out.push(`${base[(i * 7 + name.length) % 10]}${name}x${i}`);
  return out.join(" ").replace(/((?:\S+ ){11}\S+) /g, "$1. ");
}
const vocabulary = (w) => w.slice(0, 5).map((word) => ({ word, pos: "noun", definition: `QA definition of ${word}`, example: `QA example with ${word}.`, phonetic: "/kju/", translation: "QA tarjima" }));
const words = (s) => s.replace(/[.]/g, "").split(/\s+/);
const mc = (id, i) => [{ id, type: "mc", prompt: `QA choice ${id}?`, options: ["15 minutes", "A new library", "I agree", "5 km"] }, { answer: i % 4, explanation: `QA because ${id}` }];
const tf = (id, i, type = "tfng") => [{ id, type, prompt: `QA statement ${id}.` }, { answer: (type === "tfng" ? ["true", "false", "not_given"] : ["yes", "no", "not_given"])[i % 3], explanation: null }];
const gap = (id, word) => [{ id, type: "gap", prompt: `QA note ${id}: ___ here`, max_words: 2 }, { accepted: [word, `the ${word}`], explanation: null }];
const multi = (id) => [{ id, type: "multi", prompt: `QA choose two ${id}`, options: ["One thing", "Two things", "Three things", "Four things", "Five things"] }, { answer: [1, 3], explanation: null }];
const collect = (pairs) => ({ questions: pairs.map((p) => p[0]), answers: Object.fromEntries(pairs.map((p) => [p[0].id, p[1]])) });

export function article(n = "01", cefr = "B1", name) {
  const text = prose(340, name), w = words(text);
  return { format: "jamy-library/1", material: "article", external_id: `article-${cefr.toLowerCase()}-${n}`, revision: 1, title: `QA article ${name ?? n} ${cefr}`, cefr,
    description: "A made-up article for tests.", topics: ["testing"], body_format: "html", body: `<h2>QA</h2><p>${text}</p>`,
    vocabulary: vocabulary(w), discussion: ["What do you think of tests?", "Would you test this too?"],
    ...collect([mc("q1", 0), tf("q2", 1), gap("q3", w[20]), multi("q4"), tf("q5", 2, "ynng"), gap("q6", w[40]), mc("q7", 3)]) };
}
export function podcast(n = "01", cefr = "A2", name) {
  const a = prose(170, name && `${name}a`), b = prose(170, name && `${name}b`), w = words(a);
  return { format: "jamy-library/1", material: "podcast", external_id: `podcast-${cefr.toLowerCase()}-${n}`, revision: 1, title: `QA podcast ${name ?? n} ${cefr}`, cefr,
    description: "A made-up podcast for tests.", topics: ["testing"], speakers: ["Anna", "Ben"], script: `Anna: [excited] ${a}\nBen: ${b}\nAnna: QA goodbye.`,
    vocabulary: vocabulary(w), discussion: ["What do you think of tests?", "Would you test this too?"],
    ...collect([mc("q1", 1), tf("q2", 0), gap("q3", w[10]), multi("q4"), mc("q5", 2), tf("q6", 2)]) };
}
const LETTERS = ["Paragraph on trains", "Paragraph on rivers", "Paragraph on bridges", "Paragraph on music", "Paragraph on winters", "Paragraph on paper", "Paragraph on gardens"];
export function reading(n = "01", name) {
  let id = 0; const answers = {}, sections = [13, 13, 14].map((count, s) => {
    const text = prose(800 + s * 80, name && `${name}r${s}`), w = words(text), g = `s${s + 1}-g1`, pairs = [];
    for (let i = 0; i < count; i++) {
      const q = `q${++id}`;
      pairs.push(i < 5 ? [{ id: q, type: s === 1 ? "headings" : "matching", prompt: `QA match ${q}`, group: g }, { answer: i, explanation: null }]
        : i < 8 ? tf(q, i, s === 2 ? "ynng" : "tfng") : i < 11 ? gap(q, w[i * 9]) : mc(q, i));
    }
    const c = collect(pairs); Object.assign(answers, c.answers);
    return { id: `s${s + 1}`, title: `QA passage ${s + 1}`, passage: text, groups: [{ id: g, instructions: "QA match each one.", options: LETTERS }], questions: c.questions };
  });
  return { format: "jamy-library/1", material: "reading_test", external_id: `reading-mock-${n}`, revision: 1, title: `QA reading ${name ?? n}`, course: "ielts_academic", level: "B2", sections, answers };
}
/** The same questions on General Training's texts: three short ones, two, one long. */
export function general(n = "02", name = "gene") {
  const f = reading(n, name); f.course = "ielts_general"; f.title = `QA general ${name ?? n}`;
  f.sections = f.sections.map(({ passage, ...s }, i) => {
    const w = passage.split(" ").slice(0, 750), k = [3, 2, 1][i], size = Math.ceil(w.length / k);
    return { ...s, texts: Array.from({ length: k }, (_, j) => ({ title: `QA text ${j + 1}`, text: w.slice(j * size, (j + 1) * size).join(" ") })) };
  });
  return f;
}
export function listening(n = "01", name) {
  let id = 0; const answers = {}, sections = [0, 1, 2, 3].map((s) => {
    const a = prose(270, name && `${name}la${s}`), b = prose(270, name && `${name}lb${s}`), w = words(a), g = `s${s + 1}-g1`, pairs = [];
    for (let i = 0; i < 10; i++) { const q = `q${++id}`; pairs.push(i < 4 ? gap(q, w[i * 9 + 1]) : i < 7 ? mc(q, i) : [{ id: q, type: "matching", prompt: `QA match ${q}`, group: g }, { answer: i - 7, explanation: null }]); }
    const c = collect(pairs); Object.assign(answers, c.answers);
    return { id: `s${s + 1}`, title: `QA part ${s + 1}`, speakers: ["Narrator", "Anna", "Ben"], script: `Narrator: You will hear a made-up recording.\nAnna: ${a}\n${s < 3 ? "[break]\n" : ""}Ben: ${b}`,
      groups: [{ id: g, instructions: "QA match each one.", options: LETTERS }], questions: c.questions };
  });
  return { format: "jamy-library/1", material: "listening_test", external_id: `listening-mock-${n}`, revision: 1, title: `QA listening ${name ?? n}`, level: "B2", sections, answers };
}

// ---------------------------------------------------------------- sets (0109): every material at every level, made up
const PREFIX = { grammar_set: "grammar", vocabulary_set: "vocabulary", mixed_set: "mixed", reading_passage: "passage", listening_section: "section", writing_task: "writing", speaking_task: "speaking" };
export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"], SET_KINDS = Object.keys(PREFIX);
const sentence = (id, w) => [{ id, type: "sentence", prompt: `QA put right ${id} ${w}.` }, { accepted: [`He didn't see the ${w}.`, `The ${w} was not seen.`], explanation: null }];
const chart = { chart: "bar", title: "QA figures", unit: "%", columns: ["QA town", "2005", "2025"], rows: [["North", "40", "55"], ["South", "21.5", "18"]] };
/** `n` two digits; `task` for writing and speaking: another one than the level's usual. */
export function setFile(material, level = "B1", n = "01", task) {
  const name = `${PREFIX[material].slice(0, 2)}${level.toLowerCase()}n${n}`, exam = ["B1", "B2", "C1"].includes(level), at = LEVELS.indexOf(level);
  const head = { format: "jamy-library/1", material, external_id: `${PREFIX[material]}-${level.toLowerCase()}-0${n}`, revision: 1, title: `QA ${PREFIX[material]} ${name}`, level, course: "general", description: "A made-up set for tests.", topics: ["testing", "made up"], teacher_notes: `QA teacher note ${name}` };
  const text = prose(120 + at * 20, name), w = words(text), G = [{ id: "g1", instructions: "QA match each one.", options: ["a red door", "a blue door", "a green door", "a white door"] }], M = (id, i) => [{ id, type: "matching", prompt: `QA find ${w[i * 3]}`, group: "g1" }, { answer: i, explanation: null }];
  const own = (pair, x) => { pair[0].prompt += ` ${x}`; return pair; }, script = `Anna: [excited] ${text}\nBen: QA yes.`;
  if (material === "grammar_set" || material === "vocabulary_set") return { ...head, groups: G, ...collect([own(mc("q1", at), w[1]), own(gap("q2", w[20]), w[2]), sentence("q3", w[3]), own(multi("q4"), w[4]), M("q5", 0), M("q6", 2)]) };
  if (material === "reading_passage") return { ...head, course: ["general", "ielts_academic", "ielts_general"][at % 3], passage: text, groups: [{ ...G[0], instructions: "QA choose a heading." }], ...collect([[{ id: "q1", type: "headings", prompt: `QA paragraph ${w[0]}`, group: "g1" }, { answer: 1, explanation: null }], own(tf("q2", at), w[1]), own(gap("q3", w[30]), w[2]), own(tf("q4", 1, "ynng"), w[4])]) };
  if (material === "listening_section") return { ...head, course: exam ? "ielts_general" : "general", speakers: ["Anna", "Ben"], script, groups: G, ...collect([own(gap("q1", w[10]), w[2]), own(mc("q2", 2), w[3]), M("q3", 1)]) };
  if (material === "mixed_set") {
    const c = collect([own(tf("q1", 0), w[1]), own(gap("q2", w[12]), w[2]), sentence("q3", w[3]), M("q4", 3), own(mc("q5", 1), w[5]), own(multi("q6"), w[6])]);
    c.questions.push({ id: "q7", type: "open", prompt: `QA write about ${w[7]}.`, marks: 10 }, { id: "q8", type: "speak", prompt: `QA talk about ${w[8]}.`, marks: 10, max_seconds: 60 });
    return { ...head, passage: text, groups: G, ...c, model_answers: { q7: `QA-MODEL ${name}` } };
  }
  const say = (x) => `QA say something about ${x}?`, model_answer = `QA-MODEL ${name}`;
  const kind = task ?? (exam ? (material === "writing_task" ? ["academic_1", "general_1", "task_2"] : ["part_1", "part_2", "part_3"])[at - 2] : "level"), course = kind === "level" ? "general" : kind === "general_1" ? "ielts_general" : "ielts_academic";
  const t1 = `QA task on ${w[1]} ${w[2]} ${w[3]}. Write at least 150 words.`, t2 = `QA essay on ${w[4]} ${w[5]} ${w[6]}. Write at least 250 words.`;
  if (material === "writing_task") return { ...head, task: kind, course, ...(kind === "level" ? { prompt: `QA email about ${w[1]} ${w[2]}. Write 40 to 60 words.`, model_answer } : { timed: true, ...(kind === "full" ? { task_1: { prompt: t1, data: chart, model_answer }, task_2: { prompt: t2 } } : { prompt: kind === "task_2" ? t2 : t1, model_answer, ...(kind === "academic_1" && { data: chart }) }) }) };
  const p1 = { questions: [say(w[1]), say(w[2]), say(w[3])], seconds: 30 }, p2 = { card: { topic: `Describe a QA thing about ${w[4]}.`, points: [`what ${w[10]} is`, `where ${w[11]} is`, `who made ${w[12]}`], ending: `and say why you like ${w[13]}.` }, followup: say(w[5]) }, p3 = { questions: [{ prompt: say(w[6]), followup: say(w[7]) }, { prompt: say(w[8]) }], seconds: 60 };
  return { ...head, task: kind, course, ...(kind === "level" ? { questions: [{ prompt: say(w[1]), seconds: 30, model_answer }, { prompt: say(w[2]), seconds: 45, marks: 5 }] } : { timed: true, ...(kind === "full" ? { part_1: p1, part_2: p2, part_3: p3 } : kind === "part_1" ? p1 : kind === "part_2" ? { ...p2, model_answer } : p3) }) };
}
