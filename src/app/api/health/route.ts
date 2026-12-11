import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Uptime check, called every 5 minutes by pg_cron (migration 0074). Says
 * only whether the app and the database answer; no data.
 */
export async function GET() {
  const admin = createAdminClient();
  if (!admin) return Response.json({ ok: false }, { status: 503 });
  const { error } = await admin.from("centers").select("id", { head: true, count: "exact" }).limit(1);
  return Response.json({ ok: !error }, { status: error ? 503 : 200, headers: { "cache-control": "no-store" } });
}
