/**
 * Draft shapes shared by the editor (browser) and the AI code (server).
 * No server-only imports here, so client components can use them.
 */
import type { QuestionType } from "@/lib/questions";
import type { FigureDraft } from "@/lib/exams";
import type { HomeworkFile, Picture } from "@/lib/homework/files";

export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const SKILLS = ["reading", "listening", "writing", "speaking", "vocabulary", "grammar"] as const;
/** What the student studies for; apart from the skill and the level. Only IELTS work can have an IELTS band (0098). */
export const COURSES = ["general", "ielts_academic", "ielts_general"] as const;
export type Course = (typeof COURSES)[number];
export const COURSE_LABEL: Record<Course, string> = { general: "General English", ielts_academic: "IELTS Academic", ielts_general: "IELTS General Training" };
export type Level = (typeof LEVELS)[number];
export type Skill = (typeof SKILLS)[number];
/** What the editor offers: a skill, or several in one homework (assignments.mixed, 0102). */
export const FOCUSES = [...SKILLS, "mixed"] as const;
export type Focus = (typeof FOCUSES)[number];

/** One question as the mentor edits it, before it is saved and the key split off. */
export type DraftQuestion = {
  id: string;
  type: QuestionType;
  prompt: string;
  /** mc and multi carry their own options; matching and headings use the group's. */
  options: string[];
  /** mc, matching, headings: index of the correct option. */
  answer: number | null;
  /** multi: indices of the correct options. */
  answers: number[];
  /** tfng, ynng: the correct choice. */
  choice: string;
  /** gap and sentence: answers a marker would accept. */
  accepted: string[];
  max_words: number;
  /** speak: recording limit in seconds. */
  max_seconds: number;
  /** open and speak: maximum marks (1 to 100); unset means the default, 10. */
  marks?: number;
  /** open and speak: the IELTS task (src/lib/assessment/tasks.ts); unset means guess from the wording. */
  task?: string;
  group?: string;
  explanation: string;
  image?: Picture;
  figure?: FigureDraft;
};

export type DraftGroup = { id: string; instructions: string; options: string[]; image?: Picture; figure?: FigureDraft };
export type Draft = {
  title: string;
  skill: Skill;
  level: Level;
  /** Missing in drafts kept from before 0098: General English. */
  course?: Course;
  passage: string;
  /** Several skills in one homework: students see the text above, and hear a recording with a script of its own. */
  mixed?: boolean;
  script?: string;
  /** Listening: the recording in storage, generated or the teacher's own. The passage is then its transcript (mixed homework: `script`). */
  audio_path?: string;
  groups: DraftGroup[];
  questions: DraftQuestion[];
  /** Pictures shown with the text, and documents to open. */
  files?: HomeworkFile[];
};

export function emptyQuestion(id: string, type: QuestionType = "mc"): DraftQuestion {
  return {
    id, type, prompt: "", options: type === "mc" || type === "multi" ? ["", "", "", ""] : [],
    answer: null, answers: [], choice: "", accepted: [""], max_words: 2, max_seconds: 120, explanation: "",
  };
}

