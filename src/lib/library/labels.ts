export const MATERIAL_LABEL: Record<string, string> = { article: "Article", podcast: "Podcast", reading_test: "Reading test", listening_test: "Listening test" };
export const STATUS_LABEL: Record<string, string> = { draft: "Draft", published: "Published", hidden: "Hidden" };
export const EVENT_LABEL: Record<string, string> = {
  imported: "Imported", updated: "Updated by an import", reviewed: "Reviewed", published: "Published", hidden: "Hidden", draft: "Back to draft", deleted: "Deleted",
};
/** What an item is; a Reading test with which IELTS, because its band depends on it. */
export const materialLabels = (material: string, course?: string | null) =>
  [MATERIAL_LABEL[material], ...(material === "reading_test" && course ? [course === "ielts_general" ? "IELTS General Training" : "IELTS Academic"] : [])].filter(Boolean);
