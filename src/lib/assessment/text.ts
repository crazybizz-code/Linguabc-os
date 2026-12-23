/** Small text helpers shared by the task guess and the checks. Pure. */

export const wordCount = (text: string) => (text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** Invisible characters (zero-width, joiners, direction marks) that can hide or split a word. */
export const stripInvisible = (s: string) => s.replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, "");

/**
 * The minimum the question asks for: "at least 250 words", or the lower end
 * of a range ("40-60 words", "40–60 words", "40 to 60 words"). Null when none
 * is stated, or when the range is reversed ("60-40 words").
 */
export function minimumWords(prompt: string): number | null {
  const m = prompt.match(/\b(?:at\s+least|minimum(?:\s+of)?|no\s+(?:fewer|less)\s+than)\s+(\d{2,4})\s+words\b/i);
  if (m) return Number(m[1]);
  const range = prompt.match(/\b(\d{2,4})(?:\s*[-‐‑–—]\s*|\s+to\s+)(\d{2,4})\s+words\b/i);
  if (!range) return null;
  const [low, high] = [Number(range[1]), Number(range[2])];
  return low <= high ? low : null;
}
