import { dispatchAuthorized } from "@/lib/assessment/dispatch-auth";
import { readOpenRouterBill } from "@/lib/ai/bill";
import { cleanUploads, purgeSpeakingAudio, runAssessments } from "@/lib/assessment/worker";

export const maxDuration = 300;

/**
 * Runs the automatic assessment queue. Called by pg_cron through pg_net
 * (migration 0078) once a minute while jobs are due, and once a day for
 * recording retention, unused uploads (0105) and the OpenRouter bill, with `Authorization: Bearer <ASSESSMENT_DISPATCH_SECRET>`.
 * That check is always required; a Vercel protection-bypass header (protected
 * staging only) never replaces it (src/lib/assessment/dispatch-auth.ts).
 *
 * No new job starts after 50 seconds, so calls rarely overlap; a job in
 * progress keeps renewing its lease and may run to the function's limit.
 * If the function is stopped, the lease expires and the next call retries.
 */
export async function POST(request: Request) {
  if (!dispatchAuthorized(request.headers, process.env.ASSESSMENT_DISPATCH_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { task?: unknown };
  try {
    if (body.task === "retention") return Response.json({ ...(await purgeSpeakingAudio(100)), unused: await cleanUploads().catch(() => ({ found: 0, removed: 0, reason: "error" })), bill: await readOpenRouterBill() });
    return Response.json(await runAssessments({ budgetMs: 50_000 }));
  } catch {
    console.error("assessment dispatch failed");   // fixed text: errors can carry student data
    return new Response(null, { status: 500 });
  }
}
