import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { allRows } from "@/lib/supabase/paging";

/**
 * Open invitation codes by membership id. The database returns only those the
 * caller may issue (invite_codes, 0088): the column itself cannot be read.
 * A failure hides the links instead of breaking the page.
 */
export async function inviteCodes(supabase: SupabaseClient<Database>, center: string): Promise<Map<string, string>> {
  try {
    const { data } = await allRows((from, to) => supabase.rpc("invite_codes", { p_center: center }).order("membership_id").range(from, to));
    return new Map(data.map((r) => [r.membership_id, r.invite_code]));
  } catch (e) {
    console.error("invite codes", e instanceof Error ? e.message : e);
    return new Map();
  }
}
