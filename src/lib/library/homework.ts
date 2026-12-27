import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

const FIELDS = "kind, title, body_html, body_format, audio_url, transcript, author, source_name, licence, source_url, vocabulary";

/**
 * The text or recording homework was set with: the homework's own copy (0094),
 * so hiding or correcting the library item changes nothing for students who
 * already have it. From the library where there is no copy (before 0094).
 */
export async function homeworkMaterial(supabase: SupabaseClient<Database>, assignmentId: string, itemId: string) {
  const { data } = await supabase.from("assignment_materials").select(FIELDS).eq("assignment_id", assignmentId).maybeSingle();
  if (data) return data;
  return (await supabase.from("library_items").select(FIELDS).eq("id", itemId).maybeSingle()).data;
}
