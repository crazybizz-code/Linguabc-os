/**
 * Removes uploads nobody uses any more (0105). The database decides: it finds
 * them, waits, looks again and hands out only what may go, and nothing at all
 * while deleting is off. This only calls the Storage API and reports back.
 */
export type CleanupDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
  remove: (bucket: string, names: string[]) => Promise<boolean>;
};
export const CLEANUP_BUCKETS = ["homework-files", "listening-audio", "speaking-answers", "learning-materials"];

export async function cleanStorage(deps: CleanupDeps, limit = 100): Promise<{ found: number; removed: number; reason?: string }> {
  const found = await deps.rpc("storage_cleanup_find", { p_limit: limit * 2 });
  if (found.error) return { found: 0, removed: 0, reason: "find_error" };
  const due = await deps.rpc("storage_cleanup_due", { p_limit: limit });
  if (due.error) return { found: Number(found.data ?? 0), removed: 0, reason: "due_error" };
  const rows = ((due.data ?? []) as { id: string; bucket: string; name: string }[]).filter((r) => CLEANUP_BUCKETS.includes(r.bucket) && r.name);
  let removed = 0;
  for (const bucket of CLEANUP_BUCKETS) {
    const own = rows.filter((r) => r.bucket === bucket); if (!own.length) continue;
    if (!(await deps.remove(bucket, own.map((r) => r.name)).catch(() => false))) continue;   // handed out again in an hour
    const { data } = await deps.rpc("storage_cleanup_done", { p_ids: own.map((r) => r.id) });
    removed += Number(data ?? 0);
  }
  return { found: Number(found.data ?? 0), removed };
}
