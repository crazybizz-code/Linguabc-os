import type { createClient } from "@/lib/supabase/server";
import type { Answers, Question } from "@/lib/questions";

export const SPEAKING_BUCKET = "speaking-answers";

/**
 * Signed links (2 hours) for the recordings in one set of answers. Storage
 * RLS (0060) decides who may read them; a refused or missing file is left out.
 */
export async function recordingLinks(
  supabase: Awaited<ReturnType<typeof createClient>>, questions: Question[], answers: Answers | null | undefined,
): Promise<Record<string, string>> {
  const items = questions.filter((q) => q.type === "speak")
    .map((q) => [q.id, answers?.[q.id]] as const)
    .filter((x): x is readonly [string, string] => typeof x[1] === "string" && x[1] !== "");
  if (items.length === 0) return {};
  const { data } = await supabase.storage.from(SPEAKING_BUCKET).createSignedUrls(items.map(([, p]) => p), 7200);
  const byPath = new Map((data ?? []).filter((d) => d.signedUrl && !d.error).map((d) => [d.path, d.signedUrl]));
  return Object.fromEntries(items.flatMap(([id, p]) => (byPath.has(p) ? [[id, byPath.get(p)!]] : [])));
}
