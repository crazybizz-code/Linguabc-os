/**
 * Ready-made General English exercises for the editor: a question type with
 * its instruction, and for writing and speaking the length the level asks
 * for. They work without the AI; the teacher adds the sentence or the topic.
 * The instructions are for the student, so they are English and simple. Pure.
 */
import { SPEAK_SECONDS, WRITE_WORDS } from "../assessment/levels.ts";
import { emptyQuestion, LEVELS, type DraftQuestion, type Level } from "./draft.ts";

type Starter = { label: string; make: (level: Level) => Partial<DraftQuestion> & Pick<DraftQuestion, "type" | "prompt"> };
const length = (level: Level) => `Write ${WRITE_WORDS[level][0]} to ${WRITE_WORDS[level][1]} words.`;
const RECORDER = [30, 60, 120, 180, 240, 300];

export const STARTERS: readonly Starter[] = [
  { label: "Grammar gap", make: () => ({ type: "gap", prompt: "Put the verb in brackets into the right form.\n", max_words: 3 }) },
  { label: "Word formation", make: () => ({ type: "gap", prompt: "Change the word in capitals so that it fits.\n", max_words: 1 }) },
  { label: "Sentence correction", make: () => ({ type: "sentence", prompt: "Correct the mistake. Write the whole sentence.\n" }) },
  { label: "Sentence transformation", make: () => ({ type: "sentence", prompt: "Say the same in another way. Use the word given.\n" }) },
  { label: "Translation into English", make: () => ({ type: "sentence", prompt: "Translate into English.\n" }) },
  { label: "Paragraph", make: (l) => ({ type: "open", prompt: `Write a paragraph. ${length(l)}\nTopic: ` }) },
  { label: "Email", make: (l) => ({ type: "open", prompt: `Write an email. ${length(l)}\nTo and about: ` }) },
  { label: "Free writing", make: (l) => ({ type: "open", prompt: `${l < "B2" ? "Write a text." : "Write an article, a review or an essay."} ${length(l)}\nTopic: ` }) },
  { label: "Talk about a topic", make: (l) => ({ type: "speak", prompt: "Talk about this topic. Give reasons and examples.\nTopic: ", max_seconds: RECORDER.find((s) => s >= SPEAK_SECONDS[l])! }) },
];
export const fromStarter = (s: Starter, id: string, level: Level): DraftQuestion => { const q = s.make(level); return { ...emptyQuestion(id, q.type), ...q }; };

const UNTOUCHED = new Set(STARTERS.flatMap((s) => LEVELS.map((l) => s.make(l).prompt.trim())));
/** Only the ready-made instruction, without the teacher's own sentence or topic. */
export const onlyStarter = (prompt: string) => UNTOUCHED.has(prompt.trim());
