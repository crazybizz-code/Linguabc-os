/**
 * The assessment worker's logic, with the database, Storage and the AI
 * passed in, so it can run against the real SQL in tests with a fake AI.
 * Pure: no server imports. src/lib/assessment/worker.ts wires it to the
 * service-role client and the configured model.
 *
 * It touches the database only through functions granted to the service
 * role alone (migration 0078):
 *
 *   assessment_claim     take a due job and how many questions it may mark now
 *                        (limits, budget reservation and retries are decided in SQL)
 *   assessment_renew     keep the lease while working
 *   assessment_input     the open answers and recording paths of a leased job (never
 *                        answer keys), and the questions already marked
 *   assessment_call_start register a question's AI call right before it is sent (0082)
 *   assessment_item_save save one question's result the moment the AI returns it
 *   assessment_yield     stop after a batch; the job goes back to the queue
 *   assessment_complete  hand in once every question is saved (SQL scores it)
 *   assessment_fail      report a failure (retry, hold or give up, decided in SQL)
 *   speaking_audio_due / speaking_audio_purged   recording retention
 *
 * Besides that it reads only the recordings, at paths the database has
 * checked belong to the student and the homework.
 */
import { ENGINES, type Engine } from "./engines.ts";
import { unmarked, type Caller, type Marked, type Services, type Usage } from "./providers.ts";
import type { ResolvedTask } from "./tasks.ts";
import type { MarkingFeature } from "../ai/features.ts";
import { readPicture, visualPlan, type PictureFile, type VisualSource } from "./visual.ts";

export { GRACE_SECONDS, MAX_AUDIO_SECONDS, TOKENS_PER_SECOND, type Usage } from "./providers.ts";
type RpcResult = { data: unknown; error: { message: string } | null };
export type EngineDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
  download: (path: string) => Promise<Uint8Array | null>;
  /** A picture of the homework, at a path the database gave (homework-files). */
  picture?: (path: string) => Promise<Uint8Array | null>;
  remove: (paths: string[]) => Promise<boolean>;
  /** The releases this worker can run; every one the app has (engines.ts), except in tests. */
  engines?: readonly Engine[];
  ai: Pick<Services, "generateJson" | "speech" | "toWav"> & {
    configured: (feature: MarkingFeature) => boolean;
    /** Whether every one of these models has a host that may see students' work right now. Asked before a call is registered. */
    ready?: (feature: MarkingFeature, models: readonly string[]) => Promise<boolean>;
  };
  log?: (message: string) => void;
};

const LEASE_SECONDS = 240;
const RENEW_EVERY_MS = 60_000;
/** A job stops starting new questions after this long and yields, so one run stays inside the route's time limit. */
const JOB_BUDGET_MS = 150_000;

/** Errors worth another attempt; the rest fail the job (or, for credits and a missing key, hold it in SQL). */
const RETRYABLE = new Set<string>(["ai_busy", "ai_timeout", "ai_unreadable", "ai_error", "invalid_output", "worker_timeout", "storage_error", "engine_missing"]);

type InputItem = { id: string; type: "open" | "speak"; task?: string | null; prompt: string; answer?: string; audio_path?: string; material?: string | null; /** What the question shows (0103). */ visual?: VisualSource | null };
type Input = { center_id: string; submission_id: string; level: string | null; skill: string | null; passage: string | null; answers_hash: string; engine_version?: string | null; exam?: string | null; items: InputItem[]; done?: string[] };
type UsageRow = { model: string; prompt: number; completion: number; reasoning: number; audio: number; cost: number | null; ok: boolean; unknown?: boolean; call: number };

export type RunSummary = { claimed: number; completed: number; released: number; retried: number; yielded: number; failed: number; stale: number; reason?: string };
type RunOpts = { budgetMs: number; maxJobs?: number; renewEveryMs?: number; jobBudgetMs?: number };

class JobError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

const usageRow = (u: Usage, ok: boolean, call: number): UsageRow => ({ ...u, ok, call });
const NOTHING = { prompt: 0, completion: 0, reasoning: 0, audio: 0, cost: null };

/** The database refused to let a call be sent (assessment_call_start). */
class NotSent extends Error {
  reason: string;
  constructor(reason: string) { super(reason); this.reason = reason; }
}

/**
 * Processes due jobs until `budgetMs` has passed (no new job starts after
 * that; a job in progress keeps its lease and finishes). Safe to run many
 * times at once: claims skip locked rows and every write is fenced.
 */
export async function runAssessments(deps: EngineDeps, opts: RunOpts): Promise<RunSummary> {
  const sum: RunSummary = { claimed: 0, completed: 0, released: 0, retried: 0, yielded: 0, failed: 0, stale: 0 };
  const started = Date.now();
  const maxJobs = opts.maxJobs ?? 20;
  // a claim reserves for one model, so releases are asked for by the model they mark with
  const versions = new Map<string, string[]>();
  for (const e of deps.engines ?? ENGINES) versions.set(e.model, [...(versions.get(e.model) ?? []), e.version]);
  const models = [...versions.keys()];

  while (models.length && Date.now() - started < opts.budgetMs && sum.claimed < maxJobs) {
    const { data, error } = await deps.rpc("assessment_claim", { p_model: models[0], p_cost_reported: true, p_limit: 1, p_lease_seconds: LEASE_SECONDS, p_versions: versions.get(models[0]) });
    if (error) { deps.log?.("assessment claim failed"); return { ...sum, reason: "claim_error" }; }
    const job = (data as { job: string; token: string; items: number }[] | null)?.[0];
    if (!job) { models.shift(); continue; }
    sum.claimed++;
    const r = await runJob(deps, job.job, job.token, job.items ?? 0, opts.renewEveryMs ?? RENEW_EVERY_MS, opts.jobBudgetMs ?? JOB_BUDGET_MS);
    if (r === "completed") sum.completed++;
    else if (r === "released") { sum.completed++; sum.released++; }
    else if (r === "yielded") sum.yielded++;
    else if (r === "retry" || r === "held") sum.retried++;
    else if (r === "failed") sum.failed++;
    else sum.stale++;
  }
  return sum;
}

async function runJob(deps: EngineDeps, job: string, token: string, allowed: number, renewEveryMs: number, jobBudgetMs: number): Promise<string> {
  const usage: UsageRow[] = [];   // AI calls not yet recorded with a save
  const started = Date.now();
  let lost = false;
  let model = "";                   // of the call being made
  let open: number | null = null;   // the registered AI call whose outcome is not known yet
  const renew = setInterval(async () => {
    const { data } = await deps.rpc("assessment_renew", { p_job: job, p_token: token, p_lease_seconds: LEASE_SECONDS });
    if (data !== true) lost = true;
  }, renewEveryMs);
  try {
    const { data: input, error } = await deps.rpc("assessment_input", { p_job: job, p_token: token });
    if (error || !input) return "stale";
    const inp = input as Input;
    const done = new Set(inp.done ?? []);
    const todo = inp.items.filter((it) => !done.has(it.id));
    // the release the job was created with, for every batch and retry of it
    const engine = (deps.engines ?? ENGINES).find((e) => e.version === inp.engine_version);
    if (!engine) throw new JobError("engine_missing");
    const feature = featureOf(inp);
    if (!deps.ai.configured(feature)) throw new JobError("ai_unconfigured");
    const tasks = new Map(inp.items.map((it) => [it.id, engine.resolveTask(it.type, it.prompt, it.task)]));
    let marked = 0;
    for (const it of todo) {
      if (lost || marked >= allowed || Date.now() - started >= jobBudgetMs) break;
      const r = await markItem(deps, engine, feature, inp, it, tasks.get(it.id)!, async (c) => {
        model = c.model;
        const { data: s, error: cErr } = await deps.rpc("assessment_call_start", {
          p_job: job, p_token: token, p_question: it.id, p_model: c.model, p_max_input: c.input, p_max_output: c.output, p_cost_reported: c.costReported ?? true,
          ...(c.audio ? { p_max_audio: c.audio } : {}),
        });
        const start = (s ?? {}) as { ok?: boolean; reason?: string; call?: number };
        if (cErr || !start.ok || start.call == null) throw new NotSent(cErr ? "error" : start.reason ?? "error");
        open = start.call;
        const r = await c.send();
        usage.push(usageRow(r.usage, true, open));
        open = null;
        return r.data;
      });
      const { data: saved, error: sErr } = await deps.rpc("assessment_item_save", {
        p_job: job, p_token: token, p_question: it.id, p_item: r.item, p_flags: r.flags, p_usage: usage,
      });
      if (sErr) { deps.log?.("assessment save failed"); return "error"; }
      usage.length = 0;   // recorded with the save, whatever its outcome
      const d = saved as { ok?: boolean; reason?: string };
      if (!d.ok && d.reason === "invalid_output") throw new JobError("invalid_output");
      if (!d.ok) return d.reason ?? "stale";
      marked++;
    }
    if (lost) return report(deps, job, token, "stale_lease", usage);
    if (marked < todo.length) {
      const { data: y } = await deps.rpc("assessment_yield", { p_job: job, p_token: token, p_usage: usage });
      const d = (y ?? {}) as { ok?: boolean; state?: string; reason?: string };
      return d.ok ? (d.state ?? "yielded") : (d.reason ?? "stale");
    }
    const { data: fin, error: cErr } = await deps.rpc("assessment_complete", {
      p_job: job, p_token: token, p_result: { model: engine.model, prompt_version: engine.stamp([...tasks.values()]) }, p_usage: usage,
    });
    if (cErr) { deps.log?.("assessment complete failed"); return "error"; }
    const d = fin as { ok?: boolean; reason?: string; state?: string; released?: boolean };
    if (d.ok && d.state) return d.state;               // handed to assessment_fail (incomplete)
    if (!d.ok) return d.reason ?? "stale";
    return d.released ? "released" : "completed";
  } catch (e) {
    if (e instanceof NotSent) {
      if (e.reason === "error") deps.log?.("assessment call not registered");
      if (e.reason !== "calls_lost") return e.reason;   // stale, or held: the database already put the job back
      return report(deps, job, token, "calls_lost", usage);
    }
    const err = e as { code?: unknown; usage?: Usage; chargeUnknown?: unknown; ref?: string };
    const code = typeof err?.code === "string" && /^[a-z_]{1,40}$/.test(err.code) ? err.code : "ai_error";
    // the call that failed: billed; or, after a timeout or lost connection, perhaps billed (unknown, never free); or refused (free)
    if (open != null) {
      const u = err?.usage && typeof err.usage === "object" ? err.usage
        : { model, ...NOTHING, unknown: err?.chargeUnknown === true || typeof err?.code !== "string", ref: err?.ref };
      if (u.unknown && u.ref) await deps.rpc("note_ai_ref", { p_id: open, p_ref: u.ref });   // its real cost can be read later (bill.ts)
      usage.push(usageRow(u, false, open));
    }
    if (code === "ai_error") deps.log?.("assessment job error");   // fixed text: no student data in logs
    return report(deps, job, token, code, usage);
  } finally {
    clearInterval(renew);
  }
}

/** Whose key pays: a speaking or writing test, or ordinary homework (also when the database does not say yet: 0090). */
const featureOf = (input: Input): MarkingFeature => (input.exam === "speaking" ? "speaking_exam" : input.exam === "writing" ? "writing_exam" : "homework_marking");

async function report(deps: EngineDeps, job: string, token: string, code: string, usage: UsageRow[]): Promise<string> {
  const { data } = await deps.rpc("assessment_fail", { p_job: job, p_token: token, p_code: code, p_retryable: RETRYABLE.has(code), p_usage: usage });
  const d = (data ?? {}) as { ok?: boolean; state?: string };
  return d.ok ? (d.state ?? "failed") : "stale";
}

/**
 * Marks one answer with the part of the release that is for it. `call`
 * registers each paid call with its largest size, sends it and records it;
 * an output that breaks the rules throws invalid_output (retried by SQL).
 * Work the release has no part for costs nothing and goes to the mentor.
 */
async function markItem(deps: EngineDeps, engine: Engine, feature: MarkingFeature, input: Input, it: InputItem, { task }: ResolvedTask, call: Caller): Promise<Marked> {
  const about = { feature, task, prompt: it.prompt, level: input.level };
  const part = it.type === "speak" ? engine.speaking : input.exam === "writing" ? engine.writing : engine.homework;
  if (!part) return unmarked("unassessable");
  let pictures: PictureFile[] | undefined;
  if (it.type === "open") {
    // a chart nobody can show the model is never judged from the text around it
    const plan = visualPlan(task, it.visual);
    if (plan.needed) {
      if ("why" in plan) return unmarked(plan.why);
      if (!(part as { sees?: boolean }).sees || !deps.picture) return unmarked("visual_missing");
      const got = await Promise.all(plan.paths.map(async (p) => readPicture(await deps.picture!(p))));
      if (got.some((p) => !p)) return unmarked("visual_unreadable");
      pictures = got as PictureFile[];
    }
  }
  // no host may see it now: the job waits, unspent. Never another model.
  if (deps.ai.ready && !(await deps.ai.ready(feature, part.models))) throw new JobError("ai_unconfigured");
  if (part.kind === "speaking") return part.mark({ ...about, file: it.audio_path ? await deps.download(it.audio_path) : null }, deps.ai, call);
  return part.mark({ ...about, answer: it.answer ?? "", passage: it.material ?? input.passage, pictures }, deps.ai, call);   // a question's own figures, or the assignment's passage
}

/**
 * Deletes speaking recordings past the retention period (Storage API; SQL
 * cannot remove files), then records them as purged. Bounded per call.
 */
export async function purgeSpeakingAudio(deps: EngineDeps, limit = 50): Promise<{ submissions: number; files: number; reason?: string }> {
  const { data, error } = await deps.rpc("speaking_audio_due", { p_limit: limit });
  if (error) return { submissions: 0, files: 0, reason: "due_error" };
  let files = 0, subs = 0;
  for (const row of (data as { submission_id: string; paths: (string | null)[] | null }[] | null) ?? []) {
    const paths = (row.paths ?? []).filter((p): p is string => typeof p === "string" && p.length > 0);
    if (paths.length && !(await deps.remove(paths))) continue;   // tried again next run
    await deps.rpc("speaking_audio_purged", { p_submission: row.submission_id, p_paths: paths });
    files += paths.length;
    subs++;
  }
  return { submissions: subs, files };
}

