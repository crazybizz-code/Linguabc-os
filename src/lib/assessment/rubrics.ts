/**
 * Jamy assessment rubrics: versioned, written by Jamy in its own words for
 * IELTS-style practice. They are NOT the official IELTS band descriptors and
 * must never quote them (docs/PANEL-AND-IELTS-AUDIT.md section 3.2).
 * Criterion names (Task Achievement, Coherence and Cohesion, ...) are the
 * public names of what is assessed; everything else here is Jamy's wording.
 *
 * Every rubric is "uncalibrated" until the study in docs/CALIBRATION.md is
 * done. Nothing in the product may call these bands official or claim an
 * agreement figure that has not been measured.
 *
 * PUBLISHED RUBRICS ARE IMMUTABLE. To change one, add a new set to
 * RUBRIC_SETS and a new release to release.ts; keep the old ones so stored
 * results stay explainable. tests/ts/rubrics.test.mjs pins a fingerprint of
 * each published rubric, and the objects are frozen at run time.
 *
 * Pure module, no imports: used by the engine, the screens and the tests.
 */

export type WritingTask = "writing_academic_t1" | "writing_general_t1" | "writing_t2" | "writing_practice";
export type SpeakingPart = "speaking_p1" | "speaking_p2" | "speaking_p3";
export type TaskKind = WritingTask | SpeakingPart;
export type CriterionKey = "ta" | "tr" | "cc" | "lr" | "gra" | "fc" | "pr";
export type Calibration = "uncalibrated" | "pilot" | "calibrated";
export type Band = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type Criterion = {
  key: CriterionKey;
  /** The name stored with the result and checked by the database (0078). */
  name: string;
  /** What Jamy's markers look for. */
  lookFor: readonly string[];
  /** One anchor per whole band. Band 0 is a non-attempt, never a poor attempt. */
  anchors: Readonly<Record<Band, string>>;
  /** Judged from the recording only; never from a transcript. */
  needsAudio?: boolean;
};

export type Rubric = {
  id: string;
  version: string;
  skill: "writing" | "speaking";
  tasks: readonly TaskKind[];
  title: string;
  criteria: readonly Criterion[];
  /** Words the task asks for. Under it is flagged for the mentor; no automatic penalty. */
  minWords?: number;
  taskNotes: readonly string[];
  calibration: Calibration;
  provenance: "Jamy-authored";
};

// ------------------------------------------------------------- band 0
// A mark for "there is nothing to mark", the same for every criterion.
const NOTHING_WRITTEN = "No attempt: nothing was handed in, or none of it is in English. Never used for weak work.";
const NOTHING_SPOKEN = "No attempt: the student did not take part. Never used for weak speech, and never for a silent or broken recording.";

// ------------------------------------------------------------- writing, shared
const CC: Criterion = {
  key: "cc", name: "Coherence and Cohesion",
  lookFor: [
    "A reader can follow the answer from start to end without re-reading.",
    "Paragraphs each do one job; the order of ideas makes sense.",
    "Linking words and reference (this, these, which, such) are accurate and not mechanical.",
  ],
  anchors: {
    0: NOTHING_WRITTEN,
    1: "A few stray words; a reader cannot find any point being made.",
    2: "Phrases stand alone; a reader catches a topic at most, with no order to it.",
    3: "Separate thoughts can be picked out, but nothing shows how one leads to the next; linking words, if any, mislead.",
    4: "A reader has to piece the answer together: points sit side by side with few working connections; paragraphs absent or arbitrary.",
    5: "There is a plan, but the reader loses the thread in places; the same few connectors appear again and again, some wrongly.",
    6: "The reader can follow it; connectors mostly right but sometimes forced; paragraphs exist though some carry too much or too little.",
    7: "Each paragraph moves the answer forward; connectors and references vary and are nearly always right.",
    8: "Reads smoothly at first pass; connections are made without drawing attention to themselves; paragraph breaks fall where a reader expects.",
    9: "The structure disappears behind the content: every sentence and paragraph sits exactly where a skilled writer would put it.",
  },
};
const LR_W: Criterion = {
  key: "lr", name: "Lexical Resource",
  lookFor: [
    "Range: enough words to be precise rather than general.",
    "The right word, in the right form, with its usual partners.",
    "Spelling, and whether errors get in the way of meaning.",
    "Words copied from the question do not count as the student's own.",
  ],
  anchors: {
    0: NOTHING_WRITTEN,
    1: "Only a handful of single English words can be recognised.",
    2: "A tiny stock of words and learned-by-heart phrases; most spellings and word forms are wrong.",
    3: "Leans on words from the question or learned phrases; wrong words and spellings hide much of what is meant.",
    4: "The same everyday words carry the whole answer; word errors often leave the reader guessing.",
    5: "Just enough words to get the message across; word-choice and spelling slips are easy to spot and sometimes blur the point.",
    6: "Gets beyond everyday words in places; slips are present but the meaning survives them.",
    7: "Chooses words for precision, including some topic-specific ones and natural word partners; slips are few.",
    8: "Word choice sounds like a confident user's: varied, exact and natural; slips are isolated.",
    9: "Every word is the one a skilled writer would pick; at most a stray typing slip.",
  },
};
const GRA_W: Criterion = {
  key: "gra", name: "Grammatical Range and Accuracy",
  lookFor: [
    "Short and longer sentence types both used successfully, not just attempted.",
    "How many sentences are free of errors.",
    "Punctuation, and whether errors affect meaning.",
  ],
  anchors: {
    0: NOTHING_WRITTEN,
    1: "Words are not put together into anything that works as a phrase or sentence.",
    2: "Almost nothing works as a sentence, apart from a learned-by-heart line.",
    3: "Tries to build sentences, but nearly all break down and the reader can rescue only a few.",
    4: "Short simple sentences dominate; grammar slips in most sentences and some change the meaning.",
    5: "Longer sentences are tried but usually go wrong; slips in many sentences make the reader stop now and then.",
    6: "Both short and longer sentences; the longer ones contain slips that seldom hide the meaning.",
    7: "Longer sentence types used with control; a good share of sentences have no slip at all.",
    8: "Sentence types chosen to suit the point; slip-free sentences are the clear norm.",
    9: "Any sentence type the task calls for, handled with ease and correctly punctuated; a slip would be a surprise.",
  },
};

// ------------------------------------------------------------- writing, first criterion per task
const TA_ACADEMIC: Criterion = {
  key: "ta", name: "Task Achievement",
  lookFor: [
    "A clear overview of the main trends, differences or stages in the visual.",
    "The most important features picked out and backed with accurate figures or details from the visual.",
    "Meaningful comparisons rather than a list of every number.",
    "Reporting only: no opinions, causes or information that is not in the visual.",
  ],
  anchors: {
    0: NOTHING_WRITTEN,
    1: "Nothing written has to do with the visual, or it only copies the question.",
    2: "One or two words touch on the visual's topic; nothing is reported from it.",
    3: "The visual has been misunderstood, or only a scrap of it is mentioned, perhaps over and over.",
    4: "Much of the visual is missed or misread; no summary statement; figures wrong or beside the point.",
    5: "Goes through the figures one by one with no summary statement a reader could rely on; some figures wrong or missing.",
    6: "Does what the task asks; a summary statement is there but may be weak; important features shown, a few missing or loosely reported.",
    7: "A reader gets the big picture from the summary statement; important features are well chosen and backed with figures.",
    8: "Summary statement and selected features would satisfy someone who has never seen the visual; figures accurate; nothing beside the point.",
    9: "A complete, exact and well-judged report: someone could redraw the essentials of the visual from it.",
  },
};
const TA_GENERAL: Criterion = {
  key: "ta", name: "Task Achievement",
  lookFor: [
    "All three bullet points in the task are covered and developed.",
    "The reader knows from the opening lines why the letter was written.",
    "Tone and register suit the reader (formal, semi-formal or informal) and stay consistent.",
    "Letter conventions: suitable opening and closing for the relationship.",
  ],
  anchors: {
    0: NOTHING_WRITTEN,
    1: "Nothing written has to do with the situation in the task, or it only copies the question.",
    2: "One or two words touch on the situation; it does not work as a message to anyone.",
    3: "The situation has been misunderstood, or one bullet gets a line or two and the rest nothing.",
    4: "At least one bullet is missing or misread; the reader would not know why they received the letter; tone often wrong for them.",
    5: "Bullets are touched on but at least one gets only a bare mention; the reason for writing comes and goes; tone shifts.",
    6: "Every bullet appears, some only briefly; the reader knows why they are being written to; tone fits most of the time.",
    7: "Every bullet appears with some detail; the reader knows at once why the letter was sent; tone fits the reader throughout.",
    8: "Every bullet is developed as a real writer would; purpose and tone feel effortless for this reader.",
    9: "The letter could be sent as it is: it does everything asked, in exactly the voice this reader would expect.",
  },
};
const TR: Criterion = {
  key: "tr", name: "Task Response",
  lookFor: [
    "Every part of the question is answered (both views, advantages and disadvantages, causes and solutions, as asked).",
    "A clear position that is kept throughout.",
    "Main ideas are explained, extended and supported with relevant examples.",
    "The answer stays on the question, not a memorised essay on the topic.",
  ],
  anchors: {
    0: NOTHING_WRITTEN,
    1: "Nothing written has to do with the question, or it only copies it.",
    2: "The topic is just recognisable; no view and no idea about the question can be found.",
    3: "The question has been misunderstood, or an idea or two is named and left there; no view the reader can state back.",
    4: "Writes about the topic rather than this question, or answers one part; the writer's view is hard to find; points are thin or repeated.",
    5: "Only some of the question is answered; the writer's view appears and disappears; points are stated but not explained.",
    6: "Each part of the question gets an answer, some much shorter than others; a view is stated; some points need more explanation.",
    7: "Each part is answered; the reader always knows the writer's view; each main point is explained and given support.",
    8: "Each part is answered in depth; the view is argued, not just stated; points are explained, supported and stay on the question.",
    9: "The question is thought through completely; the argument is convincing from the first line to the last, with nothing missing or spare.",
  },
};
/** Everyday homework writing that is not an IELTS task (a paragraph, an email, a short answer). */
const TR_PRACTICE: Criterion = {
  key: "tr", name: "Task Response",
  lookFor: [
    "The answer does what this question asks, at the length it asks for.",
    "Ideas are relevant and explained as far as the length allows.",
    "Do not expect an essay when the question asks for a few sentences.",
  ],
  anchors: {
    0: NOTHING_WRITTEN,
    1: "Nothing written has to do with the question, or it only copies it.",
    2: "The topic is just recognisable; the question is not answered.",
    3: "The question has been misunderstood, or gets one bare idea.",
    4: "Answers a small part of what was asked, or drifts away from it; ideas thin or repeated.",
    5: "Answers some of what was asked; ideas are named without being explained.",
    6: "Answers what was asked; some ideas need another detail.",
    7: "Answers all of what was asked, with ideas explained and relevant.",
    8: "Answers fully and with well-chosen detail for the length.",
    9: "Could not be answered better at this length.",
  },
};

// ------------------------------------------------------------- speaking
const FC: Criterion = {
  key: "fc", name: "Fluency and Coherence",
  lookFor: [
    "Speaks at length when the part asks for it, without long searches for language.",
    "Hesitation is about ideas, not about finding words or grammar.",
    "Answers hang together: reasons, examples and links between ideas.",
  ],
  anchors: {
    0: NOTHING_SPOKEN,
    1: "A stray word or two; nothing joins up into a message.",
    2: "Silence between almost all words; a listener gets next to nothing.",
    3: "Long silences while looking for words; answers stop after a few words and rarely join two ideas.",
    4: "Long pauses break most answers; speech is slow; only 'and', 'but', 'because' join ideas.",
    5: "Answers continue, but only with restarts, repeated words or slow delivery; the same connectors keep coming back.",
    6: "Gives longer answers readily; the thread slips at times through restarts or pauses; uses various connectors, some oddly.",
    7: "Long answers come without strain; pauses are sometimes for words, not ideas; connectors vary and fit.",
    8: "Pauses are rare and mostly for thinking about content; topics are developed in a clear order.",
    9: "Talks as easily as a skilled speaker thinking aloud; every answer is well shaped and as long as it needs to be.",
  },
};
const LR_S: Criterion = {
  key: "lr", name: "Lexical Resource",
  lookFor: [
    "Range of vocabulary for familiar and less familiar topics.",
    "Finding another way to say it when a word is missing.",
    "The right word, with its natural partners.",
  ],
  anchors: {
    0: NOTHING_SPOKEN,
    1: "Only one or two single English words can be recognised.",
    2: "Single words or a learned-by-heart phrase; no way to say anything new.",
    3: "Has simple words about self, family and routine, and runs out on anything else.",
    4: "Manages everyday topics; on anything less familiar only the bare idea gets through; often the wrong word, seldom another way round.",
    5: "Can talk about most topics but with the same general words; tries to explain around a missing word and sometimes fails.",
    6: "Enough words to stay on a topic for some time; some wrong choices, but the listener still understands; usually finds another way to say it.",
    7: "Moves between topics with suitable words, some less usual or idiomatic; odd choices happen; explains around gaps smoothly.",
    8: "Exact and natural words on any topic, idiom included; an odd choice is rare.",
    9: "Always the right word, on any topic, with natural idiom throughout.",
  },
};
const GRA_S: Criterion = {
  key: "gra", name: "Grammatical Range and Accuracy",
  lookFor: [
    "Short and longer sentence types used in natural speech.",
    "How often what is said is free of errors.",
    "Whether errors make the speaker hard to follow.",
  ],
  anchors: {
    0: NOTHING_SPOKEN,
    1: "No grammar to judge beyond a learned-by-heart phrase.",
    2: "Words are said one by one, not built into sentences.",
    3: "Tries simple sentences, but most go wrong unless they were learned by heart.",
    4: "Simple sentences often work; almost no longer ones; the same patterns return, with many errors.",
    5: "Simple sentences are mostly right; longer ones are tried, usually go wrong and sometimes have to be started again.",
    6: "Short and longer sentences are mixed; longer ones often contain errors, but the listener rarely loses the meaning.",
    7: "Many kinds of sentence, often with no error; a few simple mistakes keep coming back.",
    8: "Sentence types vary freely; most of what is said has no error, and the rest are one-off slips.",
    9: "Grammar is right all the time, apart from the slips any fluent speaker makes.",
  },
};
const PR: Criterion = {
  key: "pr", name: "Pronunciation", needsAudio: true,
  lookFor: [
    "How easy the speaker is to understand throughout, judged from the recording.",
    "Word stress, sentence stress, rhythm and intonation that support meaning.",
    "Individual sounds, and grouping words into natural chunks. An Uzbek, Russian or any other accent is not an error in itself.",
  ],
  anchors: {
    0: NOTHING_SPOKEN,
    1: "A sound or word can be made out now and then, but no message.",
    2: "Most words cannot be made out; a listener catches one here and there.",
    3: "A listener catches some words and short phrases but loses most of the message.",
    4: "A listener misses many words; mispronounced sounds or stress make listening tiring.",
    5: "A listener follows with effort; stress and intonation are flat or misplaced much of the time.",
    6: "A listener follows most of it; stress and intonation help in places; some words need a second listen.",
    7: "A listener rarely has to work; stress and intonation usually carry the meaning; a few words are unclear.",
    8: "A listener never has to work; stress, rhythm and intonation support meaning; the accent does not get in the way.",
    9: "Completely easy to listen to; voice, rhythm and stress add fine shades of meaning.",
  },
};

// ------------------------------------------------------------- set 1.1.0
const V = "1.1.0";
const base = { version: V, calibration: "uncalibrated", provenance: "Jamy-authored" } as const;
const SHORT = "An answer of up to 20 words cannot show control of the language: give it band 1 on every criterion.";

const ACADEMIC_T1: Rubric = {
  ...base, id: "jamy.writing.academic-t1", skill: "writing", tasks: ["writing_academic_t1"],
  title: "Writing Task 1 (Academic): reporting on a chart, table, map, process or diagram",
  criteria: [TA_ACADEMIC, CC, LR_W, GRA_W], minWords: 150,
  taskNotes: [
    "Check the student's figures against the task material. If no task material is given, say in the Task Achievement comment that the figures could not be checked, and never invent any.",
    "A process or map needs stages or changes described in order, not trends.",
    "Openings copied from the question do not count towards length or range.",
    SHORT,
  ],
};
const GENERAL_T1: Rubric = {
  ...base, id: "jamy.writing.general-t1", skill: "writing", tasks: ["writing_general_t1"],
  title: "Writing Task 1 (General Training): a letter",
  criteria: [TA_GENERAL, CC, LR_W, GRA_W], minWords: 150,
  taskNotes: [
    "Identify the reader and the expected register from the task before marking tone.",
    "Each bullet point counts: a missing bullet limits Task Achievement however good the language is.",
    SHORT,
  ],
};
const WRITING_T2: Rubric = {
  ...base, id: "jamy.writing.t2", skill: "writing", tasks: ["writing_t2"],
  title: "Writing Task 2: essay (Academic and General Training)",
  criteria: [TR, CC, LR_W, GRA_W], minWords: 250,
  taskNotes: [
    "Work out the question type first (opinion, discussion, problem and solution, two-part) and check each part is answered.",
    "Do not reward length, rare words used wrongly or memorised phrases.",
    SHORT,
  ],
};
const WRITING_PRACTICE: Rubric = {
  ...base, id: "jamy.writing.practice", skill: "writing", tasks: ["writing_practice"],
  title: "Writing practice: a short homework answer that is not a full IELTS task",
  criteria: [TR_PRACTICE, CC, LR_W, GRA_W],
  taskNotes: ["Judge the language shown at the length the question asks for. Do not lower a band because the answer is shorter than an IELTS task."],
};
const SPEAKING: Rubric = {
  ...base, id: "jamy.speaking", skill: "speaking", tasks: ["speaking_p1", "speaking_p2", "speaking_p3"],
  title: "Speaking Parts 1 to 3",
  criteria: [FC, LR_S, GRA_S, PR],
  taskNotes: [
    "Pronunciation is judged only from the recording. Never infer it from the transcript.",
    "Judge only what is in this recording. One answer gives a less certain estimate than a whole interview.",
  ],
};

/** What to expect in the part being marked; the criteria are the same in all three. */
export const PART_NOTE: Readonly<Record<SpeakingPart, string>> = {
  speaking_p1: "This is Part 1 (interview): short answers on familiar topics. A sentence or two with a reason is a full answer; one word is not enough.",
  speaking_p2: "This is Part 2 (long turn): one to two minutes on a cue card. Check that the speaker covers the card and keeps going alone.",
  speaking_p3: "This is Part 3 (discussion): more abstract questions. Look for opinions that are explained, compared or speculated about.",
};

export type RubricSet = Readonly<Record<TaskKind, Rubric>>;

function deepFreeze<T>(x: T): T {
  if (x && typeof x === "object" && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(deepFreeze); }
  return x;
}

/** Every published set, by version. Add; never edit or remove. */
export const RUBRIC_SETS: Readonly<Record<string, RubricSet>> = deepFreeze({
  [V]: {
    writing_academic_t1: ACADEMIC_T1, writing_general_t1: GENERAL_T1, writing_t2: WRITING_T2, writing_practice: WRITING_PRACTICE,
    speaking_p1: SPEAKING, speaking_p2: SPEAKING, speaking_p3: SPEAKING,
  },
});
deepFreeze(PART_NOTE);

export const CURRENT_RUBRIC_SET = V;

/** The rubric for a task, from the current set unless a version is named. */
export function rubricFor(task: TaskKind, set: string = CURRENT_RUBRIC_SET): Rubric {
  const r = RUBRIC_SETS[set]?.[task];
  if (!r) throw new Error(`No rubric for ${task} in set ${set}`);
  return r;
}

export const rubricRef = (r: Rubric) => `${r.id}@${r.version}`;
