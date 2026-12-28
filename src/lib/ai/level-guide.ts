/**
 * What homework is like at each level: given to the AI when it writes a
 * draft, so that the words, the grammar, the instructions, the difficulty
 * and the length of the answers fit the level and not only its label. Pure.
 */
import type { Course, Level } from "./draft.ts";
import { SPEAK_SECONDS, WRITE_WORDS } from "../assessment/levels.ts";

type Guide = { vocabulary: string; grammar: string; instructions: string; questions: string; passage: readonly [number, number]; gap: number };
export const LEVEL_GUIDE: Readonly<Record<Level, Guide>> = {
  A1: {
    vocabulary: "only the few hundred most common everyday words: family, food, home, numbers, time, school",
    grammar: "be, have got, can, there is/are, present simple and continuous, plurals, possessives; sentences of 5 to 8 words, no subordinate clauses",
    instructions: "one imperative sentence of at most 8 words",
    questions: "ask for one fact stated in the same words in the text", passage: [60, 100], gap: 1,
  },
  A2: {
    vocabulary: "common everyday words about routines, travel, shopping, work and the past",
    grammar: "past simple, going to, comparatives, some/any, should, simple because/when clauses; sentences of 6 to 12 words",
    instructions: "one or two short plain sentences",
    questions: "ask for facts stated in the text, with simple rewording", passage: [120, 180], gap: 2,
  },
  B1: {
    vocabulary: "everyday and some less common words, common phrasal verbs; explain a rare word in the text",
    grammar: "present perfect, past continuous, first and second conditional, relative clauses, passive in common uses",
    instructions: "clear sentences without grammar terms the level does not know",
    questions: "facts, main ideas and simple inference, reworded from the text", passage: [200, 280], gap: 3,
  },
  B2: {
    vocabulary: "a wide range, with collocations, word families and some idioms",
    grammar: "all tenses, all conditionals, reported speech, modals of deduction, passive, linking of contrast and result",
    instructions: "normal exam-style instructions",
    questions: "detail, opinion, purpose and inference, with plausible wrong options", passage: [300, 400], gap: 3,
  },
  C1: {
    vocabulary: "precise and less common words, collocation, register and connotation",
    grammar: "inversion, cleft sentences, participle clauses, mixed conditionals, ellipsis, hedging",
    instructions: "concise instructions as in an advanced exam",
    questions: "implied meaning, attitude, tone and how the argument is built; wrong options are nearly right", passage: [400, 550], gap: 4,
  },
  C2: {
    vocabulary: "rare, idiomatic and exact words, wordplay and shades of meaning",
    grammar: "the full range, used for style and emphasis",
    instructions: "concise instructions as in a proficiency exam",
    questions: "subtle distinctions, irony, assumptions and the writer's stance; several readings must be weighed", passage: [500, 650], gap: 5,
  },
};

/** The part of a drafting request about the level. */
export function levelBrief(level: Level): string {
  const g = LEVEL_GUIDE[level], [low, high] = WRITE_WORDS[level];
  return `CEFR level ${level}. Everything fits this level, not a higher or lower one:
- Vocabulary: ${g.vocabulary}.
- Grammar: ${g.grammar}.
- Instructions in prompts: ${g.instructions}.
- Questions: ${g.questions}.
- Answers: gaps of at most ${g.gap} word${g.gap > 1 ? "s" : ""}; a written task says "Write ${low} to ${high} words."; a spoken answer takes about ${SPEAK_SECONDS[level]} seconds.`;
}

const COURSE_BRIEF: Readonly<Record<Course, string>> = {
  general: "Course: General English. Everyday and general topics and ordinary classroom exercises. Never mention IELTS, bands or Task 1/Task 2.",
  ielts_academic: "Course: IELTS Academic. Exercises in the style of the exam, with academic topics, kept within the level above.",
  ielts_general: "Course: IELTS General Training. Exercises in the style of the exam, with everyday, work and training topics, kept within the level above.",
};
export const courseBrief = (course: Course) => COURSE_BRIEF[course];
/** Room for the text and its questions in the model's answer, in tokens. */
export const passageTokens = (level: Level) => Math.round(LEVEL_GUIDE[level].passage[1] * 1.6) + 150;
