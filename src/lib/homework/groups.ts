import type { createClient } from "@/lib/supabase/server";
import { allRows } from "@/lib/supabase/paging";

/** The groups this person can set homework for, each with its students now (RLS: a mentor's own groups). */
export async function groupsToAssign(supabase: Awaited<ReturnType<typeof createClient>>, center: string) {
  const [{ data: groups }, { data: places }] = await Promise.all([
    supabase.from("groups").select("id, name").eq("center_id", center).eq("status", "active").order("name"),
    allRows((from, to) => supabase.from("enrollments").select("group_id, student_id, students(full_name)").eq("center_id", center).eq("status", "active").order("id").range(from, to)),
  ]);
  return (groups ?? []).map((g) => ({ ...g, students: (places ?? []).filter((e) => e.group_id === g.id)
    .map((e) => ({ id: e.student_id, name: e.students?.full_name ?? "" })).sort((a, b) => a.name.localeCompare(b.name)) }));
}
