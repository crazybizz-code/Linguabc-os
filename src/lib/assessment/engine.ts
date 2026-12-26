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
import type { CleanItem, Flag } from "./validate.ts";
import { ENGINES, type Engine } from "./engines.ts";
import { injectionSuspected, newNonce } from "./prompt.ts";
import { measureRecording } from "./duration.ts";
import type { TaskKind } from "./rubrics.ts";
import type { MarkingFeature } from "../ai/features.ts";

export type Usage = { model: string; prompt: number; completion: number; reasoning: number; audio: number; cost: number | null; unknown?: boolean; ref?: string };
type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
type RpcResult = { data: unknown; error: { message: string } | null };
export type EngineDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
  download: (path: string) => Promise<Uint8Array | null>;
  remove: (paths: string[]) => Promise<boolean>;
  /** The releases this worker can run; every one the app has (engines.ts), except in tests. */
  engines?: readonly Engine[];
  ai: {
    configured: (feature: MarkingFeature) => boolean;
    /** Throws errors with a `code` (AiErrorCode) and, when the provider billed the call, a `usage`. */
    generateJson: (parts: Part[], schema: Record<string, unknown>, opts: { feature: MarkingFeature; model: string; system?: string; temperature?: number; maxOutput: number; reasoningBudget?: number }) => Promise<{ data: unknown; usage: Usage }>;
  };
  log?: (message: string) => void;
};

const LEASE_SECONDS = 240;
const RENEW_EVERY_MS = 60_000;
/** A job stops starting new questions after this long and yields, so one run stays inside the route's time limit. */
const JOB_BUDGET_MS = 150_000;
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;    // per recording: five minutes at 128 kbit/s (the recorder asks for 48); not a measure of its length
const MIN_AUDIO_BYTES = 1000;               // less is an empty container, not a recording (the recorder refuses under 2000)

/** Errors worth another attempt; the rest fail the job (or, for credits and a missing key, hold it in SQL). */
const RETRYABLE = new Set<string>(["ai_busy", "ai_timeout", "ai_unreadable", "ai_error", "invalid_output", "worker_timeout", "storage_error", "engine_missing"]);

type InputItem = { id: string; type: "open" | "speak"; task?: string | null; prompt: string; answer?: string; audio_path?: string; material?: string | null };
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
  let model = "";                   // the job's release's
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
    model = engine.model;
    const feature = featureOf(inp);
    if (!deps.ai.configured(feature)) throw new JobError("ai_unconfigured");
    const tasks = new Map(inp.items.map((it) => [it.id, engine.resolveTask(it.type, it.prompt, it.task)]));
    let marked = 0;
    for (const it of todo) {
      if (lost || marked >= allowed || Date.now() - started >= jobBudgetMs) break;
      const r = await assessItem(deps, engine, feature, inp, it, tasks.get(it.id)!.task, async (maxInput, maxAudio, maxOutput, send) => {
        const { data: s, error: cErr } = await deps.rpc("assessment_call_start", {
          p_job: job, p_token: token, p_question: it.id, p_model: engine.model, p_max_input: maxInput, p_max_output: maxOutput, p_cost_reported: true,
          ...(maxAudio ? { p_max_audio: maxAudio } : {}),
        });
        const start = (s ?? {}) as { ok?: boolean; reason?: string; call?: number };
        if (cErr || !start.ok || start.call == null) throw new NotSent(cErr ? "error" : start.reason ?? "error");
        open = start.call;
        const r = await send();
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

/** maxAudio is the part of maxInput that is audio (it has its own price). */
type Ask = (maxInput: number, maxAudio: number, maxOutput: number, send: () => Promise<{ data: unknown; usage: Usage }>) => Promise<unknown>;
/** Rounded up: English is about four letters a token, Uzbek and Russian about two and a half. */
const textTokens = (system: string, part: Part, schema: unknown) =>
  Math.ceil((system.length + ("text" in part ? part.text.length : 0) + JSON.stringify(schema).length) / 2.5);
/**
 * The longest answer a question allows is 300 seconds (app.check_questions);
 * the recorder may overrun by a moment. A file that measures longer is not
 * from the recorder and is never sent. Audio is 32 tokens a second.
 */
export const MAX_AUDIO_SECONDS = 300, GRACE_SECONDS = 5, TOKENS_PER_SECOND = 32;

/**
 * Asks the AI about one question. Returns the checked item and its flags,
 * or a null item with the reason when the question cannot be assessed (no
 * recording, or a criterion the AI could not judge). `ask` registers the call with its largest size, sends it
 * and records it; an output that breaks the rules throws invalid_output (retried by SQL).
 */
async function assessItem(deps: EngineDeps, engine: Engine, feature: MarkingFeature, input: Input, it: InputItem, task: TaskKind, ask: Ask): Promise<{ item: CleanItem | null; flags: Flag[] }> {
  const flags = new Set<Flag>();
  const nonce = newNonce();
  let parts: Part[];
  let system: string;
  let audio = 0;   // tokens
  const passage = it.material ?? input.passage;   // a question's own figures, or the assignment's passage
  if (it.type === "open") {
    const answer = it.answer ?? "";
    if (injectionSuspected(answer)) flags.add("suspected_injection");
    const p = engine.writingPrompt({ task, prompt: it.prompt, answer, level: input.level, passage }, nonce);
    system = p.system;
    parts = [{ text: p.user }];
  } else {
    const file = it.audio_path ? await deps.download(it.audio_path) : null;
    if (!file || file.byteLength < MIN_AUDIO_BYTES) return { item: null, flags: ["no_audio"] };
    if (file.byteLength > MAX_AUDIO_BYTES) return { item: null, flags: ["audio_too_long"] };
    // its length and format come from the file itself, never from its name or size
    const rec = measureRecording(file);
    if (!rec) return { item: null, flags: ["unassessable"] };
    if (rec.seconds > MAX_AUDIO_SECONDS + GRACE_SECONDS) return { item: null, flags: ["audio_too_long"] };
    audio = Math.ceil(rec.seconds * TOKENS_PER_SECOND);
    const p = engine.speakingPrompt({ task, prompt: it.prompt, level: input.level }, nonce);
    system = p.system;
    parts = [{ text: p.user }, { inlineData: { mimeType: rec.mime, data: Buffer.from(file).toString("base64") } }];
  }
  const maxOutput = it.type === "open" ? 2000 : 3500, reasoningBudget = 1024;
  const schema = engine.outputSchema(task);
  const data = await ask(textTokens(system, parts[0], schema) + audio, audio, maxOutput + reasoningBudget,
    () => deps.ai.generateJson(parts, schema, { feature, model: engine.model, system, temperature: 0.1, maxOutput, reasoningBudget }));
  const checked = engine.checkItem(it.type, data, { prompt: it.prompt, answer: it.type === "open" ? (it.answer ?? "") : null, task, audio: it.type === "speak", material: !!passage?.trim() });
  if ("error" in checked) throw new JobError("invalid_output");
  if (it.type === "speak" && injectionSuspected(checked.item?.transcript ?? "")) flags.add("suspected_injection");
  checked.flags.forEach((f) => flags.add(f));
  return { item: checked.item, flags: [...flags] };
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

