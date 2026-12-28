import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { aiConfigured } from "@/lib/ai/features";
import { aiReady, generateJson } from "@/lib/ai/gemini";
import { SPEAKING_BUCKET } from "@/lib/speaking";
import { FILES_BUCKET } from "@/lib/homework/files";
import { toWav } from "./speech/convert";
import { cleanStorage } from "@/lib/storage-cleanup";
import { purgeSpeakingAudio as purge, runAssessments as run, type EngineDeps, type RunSummary } from "./engine";

/**
 * The assessment worker, wired to the service-role client and the
 * configured AI (logic: ./engine.ts). Service-role use is limited to the
 * worker functions listed there and the speaking-answers bucket. The key
 * stays in the server environment; browsers reach this only through
 * /api/assessments/dispatch (shared secret) or a student's own submit.
 */
function deps(): EngineDeps | null {
  const admin = createAdminClient();
  if (!admin) return null;
  const bucket = () => admin.storage.from(SPEAKING_BUCKET);
  return {
    // the database types do not narrow a dynamic name; the engine calls only the worker functions
    rpc: async (fn, args) => {
      const { data, error } = await (admin.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(fn, args);
      return { data, error };
    },
    download: async (path) => {
      const { data, error } = await bucket().download(path);
      return error || !data ? null : new Uint8Array(await data.arrayBuffer());
    },
    picture: async (path) => {
      const { data, error } = await admin.storage.from(FILES_BUCKET).download(path);
      return error || !data ? null : new Uint8Array(await data.arrayBuffer());
    },
    remove: async (paths) => !(await bucket().remove(paths)).error,
    ai: {
      configured: aiConfigured, generateJson: (p, s, o) => generateJson<unknown>(p, s, o), toWav,
      ready: async (feature, models) => (await Promise.all(models.map((m) => aiReady(feature, m)))).every(Boolean),
    },
    log: (m) => console.error(m),
  };
}

export async function runAssessments(opts: { budgetMs: number; maxJobs?: number; jobBudgetMs?: number }): Promise<RunSummary> {
  const d = deps();
  return d ? run(d, opts) : { claimed: 0, completed: 0, released: 0, retried: 0, yielded: 0, failed: 0, stale: 0, reason: "no_service_key" };
}

// A short run right after a hand-in or a mentor's "ask again", so a result
// usually arrives within seconds; pg_cron's dispatch is the guarantee.
// ASSESSMENT_HEAD_START=off leaves every job to the dispatch route, which is
// how staging proves pg_cron + pg_net work on their own.
export function headStart(opts: { jobBudgetMs?: number } = {}): Promise<unknown> {
  if (process.env.ASSESSMENT_HEAD_START === "off") return Promise.resolve();
  return runAssessments({ budgetMs: 1, maxJobs: 1, ...opts }).catch(() => undefined);
}

/** Uploads nobody uses any more (src/lib/storage-cleanup.ts). */
export async function cleanUploads(limit = 100) {
  const admin = createAdminClient(), d = deps();
  return admin && d ? cleanStorage({ rpc: d.rpc, remove: async (bucket, names) => !(await admin.storage.from(bucket).remove(names)).error }, limit) : { found: 0, removed: 0, reason: "no_service_key" };
}

export async function purgeSpeakingAudio(limit = 50) {
  const d = deps();
  return d ? purge(d, limit) : { submissions: 0, files: 0, reason: "no_service_key" };
}
