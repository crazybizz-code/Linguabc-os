/**
 * Jamy assessment rubrics: versioned, written by Jamy in its own words for
 * IELTS-style practice. They are NOT the official IELTS band descriptors and
 * must never quote them. Criterion names (Task Achievement, Coherence and
 * Cohesion, ...) are the public names of what is assessed; everything else
 * here is Jamy's wording.
 *
 * Status: every rubric is "uncalibrated" until Sprint A1's calibration study
 * (teacher double-marking against a Jamy-written script set) is done and its
 * results are recorded. Nothing in the product may call these scores official
 * or claim agreement figures that have not been measured.
 *
 * To change a rubric, add a new version; never edit a published one. Stored
 * assessments keep the rubric id and version they were made with.
 * Pure module: used by the engine, prompts and tests/ts/assessment.test.mjs.
 */

export type WritingTask = "writing_academic_t1" | "writing_general_t1" | "writing_t2";
export type SpeakingPart = "speaking_p1" | "speaking_p2" | "speaking_p3";
export type TaskKind = WritingTask | SpeakingPart;
export type CriterionKey = "ta" | "tr" | "cc" | "lr" | "gra" | "fc" | "pr";
export type Calibration = "uncalibrated" | "pilot" | "calibrated";

export type Criterion = {
  key: CriterionKey;
  name: string;
  /** What Jamy's markers look for, in Jamy's words. */
  lookFor: string[];
  /** Short Jamy-written anchors for a few band levels, to keep marks consistent. */
  anchors: Partial<Record<3 | 4 | 5 | 6 | 7 | 8 | 9, string>>;
  /** Pronunciation needs the recording; it is never judged from a transcript. */
  needsAudio?: boolean;
};

export type Rubric = {
  id: string;
  version: string;
  skill: "writing" | "speaking";
  /** The tasks this rubric marks. A speaking rubric covers the whole interview (parts 1–3). */
  tasks: TaskKind[];
  title: string;
  criteria: Criterion[];
  /** Minimum words the task asks for (writing). Under it is flagged, not auto-penalised. */
  minWords?: number;
  /** Task-specific instructions for the marker, in Jamy's words. */
  taskNotes: string[];
  calibration: Calibration;
  provenance: "Jamy-authored";
};

// ------------------------------------------------------------ shared criteria
const CC: Criterion = {
  key: "cc", name: "Coherence and Cohesion",
  lookFor: [
    "A reader can follow the answer from start to end without re-reading.",
    "Paragraphs each do one job; the order of ideas makes sense.",
    "Linking words and reference (this, these, which, such) are accurate and not mechanical.",
  ],
  anchors: {
    4: "A reader has to piece the answer together: points sit side by side with few working connections; paragraphs absent or arbitrary.",
    5: "There is a plan, but the reader loses the thread in places; the same few connectors appear again and again, some wrongly.",
    6: "The reader can follow it; connectors mostly right but sometimes forced; paragraphs exist though some carry too much or too little.",
    7: "Each paragraph moves the answer forward; connectors and references vary and are nearly always right.",
    8: "Reads smoothly at first pass; connections are made without drawing attention to themselves; paragraph breaks fall where a reader expects.",
  },
};
const LR: Criterion = {
  key: "lr", name: "Lexical Resource",
  lookFor: [
    "Range: enough words to be precise rather than general.",
    "Accuracy of word choice, collocation and word form.",
    "Spelling (writing) and whether errors get in the way of meaning.",
  ],
  anchors: {
    4: "The same everyday words carry the whole answer; word errors often leave the reader guessing.",
    5: "Just enough words to get the message across; word-choice and spelling slips are easy to spot and sometimes blur the point.",
    6: "Gets beyond everyday words in places; slips are present but the meaning survives them.",
    7: "Chooses words for precision, including some topic-specific ones and natural word partners; slips are few.",
    8: "Word choice sounds like a confident user's: varied, exact and natural; slips are isolated.",
  },
};
const GRA: Criterion = {
  key: "gra", name: "Grammatical Range and Accuracy",
  lookFor: [
    "Mix of simple and complex sentences actually used, not just attempted.",
    "How many sentences are free of errors.",
    "Punctuation (writing) and whether errors affect meaning.",
  ],
  anchors: {
    4: "Short simple sentences dominate; grammar slips in most sentences and some change the meaning.",
    5: "Longer sentences are tried but usually go wrong; slips in many sentences.",
    6: "Both short and longer sentences; the longer ones contain slips that seldom hide the meaning.",
    7: "Longer sentence types used with control; a good share of sentences have no slip at all.",
    8: "Sentence types chosen to suit the point; slip-free sentences are the clear norm.",
  },
};

// ------------------------------------------------------------ writing rubrics
const W_TA_ACADEMIC: Criterion = {
  key: "ta", name: "Task Achievement",
  lookFor: [
    "A clear overview of the main trends, differences or stages in the visual.",
    "Key features picked out and supported with accurate figures or details from the visual.",
    "Meaningful comparisons rather than a list of every number.",
    "Reporting only: no opinions, causes or information that is not in the visual.",
  ],
  anchors: {
    4: "Large parts of the visual are missed or misread; no summary statement; figures wrong or beside the point.",
    5: "Goes through the figures one by one with no summary statement a reader could rely on; some figures wrong.",
    6: "Does what the task asks; a summary statement is there but may be weak; important features shown, a few missing or loosely reported.",
    7: "A reader gets the big picture from the summary statement; important features are well chosen and backed with figures.",
    8: "Summary statement and selected features would satisfy someone who has never seen the visual; figures accurate; nothing irrelevant.",
  },
};
const W_TA_GENERAL: Criterion = {
  key: "ta", name: "Task Achievement",
  lookFor: [
    "All three bullet points in the task are covered and developed.",
    "The purpose of the letter is clear from the start.",
    "Tone and register suit the reader (formal, semi-formal or informal) and stay consistent.",
    "Letter conventions: suitable opening and closing for the relationship.",
  ],
  anchors: {
    4: "Most bullets missed or misunderstood; the reader would not know why they received the letter; tone often wrong for them.",
    5: "Bullets touched on but at least one missing or a single line; reason for writing comes and goes; tone shifts.",
    6: "Every bullet appears, some only briefly; the reader knows why they are being written to; tone fits most of the time.",
    7: "Every bullet appears with some detail; the reader knows at once why the letter was sent; tone fits the reader throughout.",
    8: "Every bullet is developed as a real writer would; purpose and tone feel effortless for this reader.",
  },
};
const W_TR: Criterion = {
  key: "tr", name: "Task Response",
  lookFor: [
    "Every part of the question is answered (both views, advantages and disadvantages, causes and solutions, as asked).",
    "A clear position that is kept throughout.",
    "Main ideas are explained, extended and supported with relevant examples.",
    "The answer stays on the question, not a memorised essay on the topic.",
  ],
  anchors: {
    4: "Writes about the topic rather than this question, or answers one part; the writer's view is hard to find; points are thin or repeated.",
    5: "Only some of the question is answered; the writer's view appears and disappears; points are stated but not explained.",
    6: "Each part of the question gets an answer, some much shorter than others; a view is stated; some points need more explanation.",
    7: "Each part is answered; the reader always knows the writer's view; each main point is explained and given support.",
    8: "Each part is answered in depth; the view is argued, not just stated; points are explained, supported and stay on the question.",
  },
};

const ACADEMIC_T1: Rubric = {
  id: "jamy.writing.academic-t1", version: "1.0.0", skill: "writing", tasks: ["writing_academic_t1"],
  title: "Writing Task 1 (Academic): reporting on a chart, table, map, process or diagram",
  criteria: [W_TA_ACADEMIC, CC, LR, GRA], minWords: 150,
  taskNotes: [
    "Judge accuracy against the visual given in <task_visual>. If no visual is provided, say so and do not invent figures; mark data accuracy as not checkable.",
    "A process or map needs stages or changes described in order, not trends.",
    "Memorised openings copied from the question do not count towards length or range.",
  ],
  calibration: "uncalibrated", provenance: "Jamy-authored",
};
const GENERAL_T1: Rubric = {
  id: "jamy.writing.general-t1", version: "1.0.0", skill: "writing", tasks: ["writing_general_t1"],
  title: "Writing Task 1 (General Training): a letter",
  criteria: [W_TA_GENERAL, CC, LR, GRA], minWords: 150,
  taskNotes: [
    "Identify the reader and the expected register from the task before marking tone.",
    "Each bullet point counts: a missing bullet limits Task Achievement however good the language is.",
  ],
  calibration: "uncalibrated", provenance: "Jamy-authored",
};
const WRITING_T2: Rubric = {
  id: "jamy.writing.t2", version: "1.0.0", skill: "writing", tasks: ["writing_t2"],
  title: "Writing Task 2: essay (Academic and General Training)",
  criteria: [W_TR, CC, LR, GRA], minWords: 250,
  taskNotes: [
    "Work out the question type first (opinion, discussion, problem-solution, two-part) and check each part is answered.",
    "Do not reward length, rare words used wrongly or memorised phrases.",
  ],
  calibration: "uncalibrated", provenance: "Jamy-authored",
};

// ------------------------------------------------------------ speaking rubric
const FC: Criterion = {
  key: "fc", name: "Fluency and Coherence",
  lookFor: [
    "Speaks at length when the part asks for it, without long searches for language.",
    "Hesitation is about ideas, not about finding words or grammar.",
    "Answers hang together: reasons, examples and links between ideas.",
  ],
  anchors: {
    4: "Long pauses break most answers; speech is slow; only 'and', 'but', 'because' join ideas.",
    5: "Answers continue, but only with restarts, repeated words or slow delivery; the same connectors keep coming back.",
    6: "Gives longer answers readily; the thread slips at times through restarts or pauses; uses various connectors, some oddly.",
    7: "Long answers come without strain; pauses are sometimes for words, not ideas; connectors vary and fit.",
    8: "Pauses are rare and mostly for thinking about content; topics are developed in a clear order.",
  },
};
const LR_S: Criterion = { ...LR, lookFor: [
  "Range of vocabulary for familiar and less familiar topics.",
  "Paraphrase when a word is missing.",
  "Accuracy of word choice and collocation.",
] };
const GRA_S: Criterion = { ...GRA, lookFor: [
  "Mix of simple and complex sentences in natural speech.",
  "How often utterances are error-free.",
  "Whether errors make the speaker hard to follow.",
] };
const PR: Criterion = {
  key: "pr", name: "Pronunciation", needsAudio: true,
  lookFor: [
    "How easy the speaker is to understand throughout, judged from the recording.",
    "Word stress, sentence stress and intonation that support meaning.",
    "Individual sounds and chunking; an Uzbek, Russian or any other accent is not an error in itself.",
  ],
  anchors: {
    4: "A listener misses many words; mispronounced sounds or stress make listening tiring.",
    5: "A listener follows with effort; stress and intonation are flat or misplaced much of the time.",
    6: "A listener follows most of it; stress and intonation help in places; some words need a second listen.",
    7: "A listener rarely has to work; stress and intonation usually carry the meaning; a few words are unclear.",
    8: "A listener never has to work; stress, rhythm and intonation support meaning; the accent does not get in the way.",
  },
};
const SPEAKING: Rubric = {
  id: "jamy.speaking", version: "1.0.0", skill: "speaking", tasks: ["speaking_p1", "speaking_p2", "speaking_p3"],
  title: "Speaking Parts 1–3",
  criteria: [FC, LR_S, GRA_S, PR],
  taskNotes: [
    "Part 1: short answers on familiar topics; extended answers are a plus, one-word answers are not enough.",
    "Part 2: a long turn of up to two minutes on the cue card; check the speaker covers the card and keeps going.",
    "Part 3: abstract discussion; look for opinions justified, compared and speculated about.",
    "Judge the whole performance across the parts given; one part alone gives a less reliable estimate.",
    "Pronunciation is judged only from the audio. Never infer it from a transcript.",
  ],
  calibration: "uncalibrated", provenance: "Jamy-authored",
};

/** Every published rubric version. Add new versions here; keep old ones so stored results stay explainable. */
export const RUBRICS: Rubric[] = [ACADEMIC_T1, GENERAL_T1, WRITING_T2, SPEAKING];

/** The current rubric for a task. */
export function rubricFor(task: TaskKind): Rubric {
  const r = [...RUBRICS].reverse().find((x) => x.tasks.includes(task));
  if (!r) throw new Error(`No rubric for ${task}`);
  return r;
}

export const rubricRef = (r: Rubric) => `${r.id}@${r.version}`;

export const TASK_LABEL: Record<TaskKind, string> = {
  writing_academic_t1: "Writing Task 1 (Academic)",
  writing_general_t1: "Writing Task 1 (General Training)",
  writing_t2: "Writing Task 2",
  speaking_p1: "Speaking Part 1",
  speaking_p2: "Speaking Part 2",
  speaking_p3: "Speaking Part 3",
};

export const isWritingTask = (t: string): t is WritingTask => t === "writing_academic_t1" || t === "writing_general_t1" || t === "writing_t2";
export const isSpeakingPart = (t: string): t is SpeakingPart => t === "speaking_p1" || t === "speaking_p2" || t === "speaking_p3";

/**
 * The task a question is, when its author did not say (questions may carry
 * `task`). A guess from the prompt wording; the result says it was guessed so
 * the teacher can see it.
 */
export function inferTask(prompt: string, type: "open" | "speak"): { task: TaskKind; guessed: true } {
  const p = prompt.toLowerCase();
  if (type === "speak") {
    if (/you should say|cue card|talk about .* for (one|1) to (two|2) minutes|describe (a|an|the) /.test(p)) return { task: "speaking_p2", guessed: true };
    if (/why do you think|in your opinion|do you agree|how (has|have|might|will)|compare|society|in the future/.test(p)) return { task: "speaking_p3", guessed: true };
    return { task: "speaking_p1", guessed: true };
  }
  if (/\b(dear|write a letter|letter to)\b/.test(p)) return { task: "writing_general_t1", guessed: true };
  if (/\b(chart|graph|table|diagram|map|process|pie|bar|line graph)\b/.test(p) && /\b(summari[sz]e|report|describe|main features)\b/.test(p)) {
    return { task: "writing_academic_t1", guessed: true };
  }
  return { task: "writing_t2", guessed: true };
}
