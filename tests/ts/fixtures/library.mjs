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
