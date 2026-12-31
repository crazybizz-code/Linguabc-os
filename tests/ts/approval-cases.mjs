// The cases that found the five faults of the mentor's approval (0111), for approval.test.mjs and approval.db.e2e.mjs:
// every pair of Writing bands, every set of four marks out of 5, and 4,000 seeded sets of Speaking marks, always the same.
export const BANDS = Array.from({ length: 19 }, (_, i) => i / 2), MARKS = Array.from({ length: 11 }, (_, i) => i / 2);
export const WRITING = [{ id: "a", type: "open", task: "writing_general_t1", prompt: "One", marks: 10 }, { id: "b", type: "open", task: "writing_t2", prompt: "Two", marks: 10 }];
export const SPEAKING = ["speaking_p1", "speaking_p1", "speaking_p1", "speaking_p2", "speaking_p3", "speaking_p3"].map((task, i) => ({ id: `s${i}`, type: "speak", task, prompt: "Say", marks: 10 }));
export const LEVEL = [{ id: "g", type: "open", prompt: "Write", marks: 10 }];
export const SPOKEN = ["Fluency and Coherence", "Lexical Resource", "Grammatical Range and Accuracy", "Pronunciation"];
export const down = (n) => Math.floor(n * 2) / 2;
let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
/** Six answers each: {s0: {type, band, criteria}, ...}. The first draws are those of the investigation. */
export const SPEAKING_CASES = Array.from({ length: 4000 }, () => {
  const base = 4 + Math.floor(rnd() * 8) / 2;
  return Object.fromEntries(SPEAKING.map((q) => {
    const m = SPOKEN.map(() => Math.min(9, base + Math.floor(rnd() * 3) / 2));
    return [q.id, { type: "speak", band: down(m.reduce((a, b) => a + b, 0) / 4), criteria: SPOKEN.map((name, i) => ({ name, band: m[i] })) }];
  }));
});
/** Whole numbers only: n / d rounded half up to 2 places. */
export const exact = (n, d) => Number((BigInt(n) * 200n + BigInt(d)) / (2n * BigInt(d))) / 100;
