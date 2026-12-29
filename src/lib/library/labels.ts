export const MATERIAL_LABEL: Record<string, string> = { article: "Article", podcast: "Podcast", reading_test: "Reading test", listening_test: "Listening test",
  grammar_set: "Grammar", vocabulary_set: "Vocabulary", mixed_set: "Mixed skills", reading_passage: "Reading", listening_section: "Listening", writing_task: "Writing", speaking_task: "Speaking" };
/** The kinds of sets (0109), in the order of the filters. */
export const SET_KINDS = ["grammar_set", "vocabulary_set", "mixed_set", "reading_passage", "listening_section", "writing_task", "speaking_task"];
export const COURSES = ["general", "ielts_academic", "ielts_general"];
const COURSE: Record<string, string> = { general: "General English", ielts_academic: "IELTS Academic", ielts_general: "IELTS General Training" };
export const STATUS_LABEL: Record<string, string> = { draft: "Draft", published: "Published", hidden: "Hidden" };
export const EVENT_LABEL: Record<string, string> = {
  imported: "Imported", updated: "Updated by an import", reviewed: "Reviewed", published: "Published", hidden: "Hidden", draft: "Back to draft", deleted: "Deleted",
};
/** What an item is; a Reading test with which IELTS, because its band depends on it, and a set with its course. */
export const materialLabels = (material: string, course?: string | null) =>
  [MATERIAL_LABEL[material], ...((material === "reading_test" || SET_KINDS.includes(material)) && course ? [COURSE[course]] : [])].filter(Boolean);
