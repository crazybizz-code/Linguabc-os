/**
 * The assessment worker's logic, with the database, Storage and the AI
 * passed in, so it can run against the real SQL in tests with a fake AI.
 * Pure: no server imports. src/lib/assessment/worker.ts wires it to the
 * service-role client and the configured model.
 *
 * It touches the database only through functions granted to the service
 * role alone (migration 0078):
 *
 *   assessment_claim     take due jobs (limits, budget and retries are decided in SQL)
 *   assessment_renew     keep the lease while working
 *   assessment_input     the open answers and recording paths of a leased job (never answer keys)
 *   assessment_complete  hand in the result (fenced by the lease token; SQL validates and scores it)
 *   assessment_fail      report a failure (retry, hold or give up, decided in SQL)
 *   speaking_audio_due / speaking_audio_purged   recording retention
 *
 * Besides that it reads only the recordings, at paths the database has
 * checked belong to the student and the homework.
 */
import { checkItem, type CleanItem, type Flag } from "./validate.ts";
import { PROMPT_VERSION, SPEAKING_SCHEMA, WRITING_SCHEMA, injectionSuspected, newNonce, speakingPrompt, writingPrompt } from "./prompt.ts";

export type Usage = { model: string; prompt: number; completion: number; reasoning: number; audio: number; cost: number | null };
type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
type RpcResult = { data: unknown; error: { message: string } | null };
export type EngineDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;
  download: (path: string) => Promise<Uint8Array | null>;
  remove: (paths: string[]) => Promise<boolean>;
  ai: {
    configured: () => boolean;
    model: () => { model: string; costReported: boolean };
    /** Throws errors with a `code` (AiErrorCode) and, when the provider billed the call, a `usage`. */
    generateJson: (parts: Part[], schema: Record<string, unknown>, opts: { system?: string; temperature?: number; maxOutput: number; reasoningBudget?: number }) => Promise<{ data: unknown; usage: Usage }>;
  };
  log?: (message: string) => void;
};

const LEASE_SECONDS = 240;
const RENEW_EVERY_MS = 60_000;
const MAX_ITEMS = 6;                   // assessment_usage records at most 6 calls per attempt
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const MIME: Record<string, string> = { m4a: "audio/mp4", mp4: "audio/mp4", ogg: "audio/ogg", webm: "audio/webm", mp3: "audio/mpeg", wav: "audio/wav" };

/** Errors worth another attempt; the rest fail the job (or, for credits and a missing key, hold it in SQL). */
const RETRYABLE = new Set<string>(["ai_busy", "ai_timeout", "ai_unreadable", "ai_error", "invalid_output", "worker_timeout", "storage_error"]);

type InputItem = { id: string; type: "open" | "speak"; prompt: string; answer?: string; audio_path?: string };
type Input = { center_id: string; submission_id: string; level: string | null; skill: string | null; passage: string | null; answers_hash: string; items: InputItem[] };
type UsageRow = { model: string; prompt: number; completion: number; reasoning: number; audio: number; cost: number | null; ok: boolean };

export type RunSummary = { claimed: number; completed: number; released: number; retried: number; failed: number; stale: number; reason?: string };

class JobError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

const usageRow = (u: Usage, ok: boolean): UsageRow => ({ ...u, ok });

/**
 * Processes due jobs until `budgetMs` has passed (no new job starts after
 * that; a job in progress keeps its lease and finishes). Safe to run many
 * times at once: claims skip locked rows and every write is fenced.
 */
export async function runAssessments(deps: EngineDeps, opts: { budgetMs: number; maxJobs?: number; renewEveryMs?: number }): Promise<RunSummary> {
  const sum: RunSummary = { claimed: 0, completed: 0, released: 0, retried: 0, failed: 0, stale: 0 };
  const started = Date.now();
  const { model, costReported } = deps.ai.model();
  const maxJobs = opts.maxJobs ?? 20;

  while (Date.now() - started < opts.budgetMs && sum.claimed < maxJobs) {
    const { data, error } = await deps.rpc("assessment_claim", { p_model: model, p_cost_reported: costReported, p_limit: 1, p_lease_seconds: LEASE_SECONDS });
    if (error) { deps.log?.("assessment claim failed"); return { ...sum, reason: "claim_error" }; }
    const job = (data as { job: string; token: string }[] | null)?.[0];
    if (!job) break;
    sum.claimed++;
    const r = await runJob(deps, job.job, job.token, opts.renewEveryMs ?? RENEW_EVERY_MS);
    if (r === "completed") sum.completed++;
    else if (r === "released") { sum.completed++; sum.released++; }
    else if (r === "retry" || r === "held") sum.retried++;
    else if (r === "failed") sum.failed++;
    else sum.stale++;
  }
  return sum;
}

async function runJob(deps: EngineDeps, job: string, token: string, renewEveryMs: number): Promise<string> {
  const usage: UsageRow[] = [];
  let lost = false;
  const renew = setInterval(async () => {
    const { data } = await deps.rpc("assessment_renew", { p_job: job, p_token: token, p_lease_seconds: LEASE_SECONDS });
    if (data !== true) lost = true;
  }, renewEveryMs);
  try {
    if (!deps.ai.configured()) throw new JobError("ai_unconfigured");
    const { data: input, error } = await deps.rpc("assessment_input", { p_job: job, p_token: token });
    if (error || !input) return "stale";
    const result = await assess(deps, input as Input, usage, () => lost);
    if (lost) return report(deps, job, token, "stale_lease", usage);
    const { data: done, error: cErr } = await deps.rpc("assessment_complete", { p_job: job, p_token: token, p_result: result, p_usage: usage });
    if (cErr) { deps.log?.("assessment complete failed"); return "error"; }
    const d = done as { ok?: boolean; reason?: string; state?: string; released?: boolean };
    if (d.ok && d.state) return d.state;               // handed to assessment_fail (invalid output)
    if (!d.ok) return d.reason ?? "stale";
    return d.released ? "released" : "completed";
  } catch (e) {
    const err = e as { code?: unknown; usage?: Usage };
    const code = typeof err?.code === "string" && /^[a-z_]{1,40}$/.test(err.code) ? err.code : "ai_error";
    if (err?.usage && typeof err.usage === "object") usage.push(usageRow(err.usage, false));
    if (code === "ai_error") deps.log?.("assessment job error");   // fixed text: no student data in logs
    return report(deps, job, token, code, usage);
  } finally {
    clearInterval(renew);
  }
}

async function report(deps: EngineDeps, job: string, token: string, code: string, usage: UsageRow[]): Promise<string> {
  const { data } = await deps.rpc("assessment_fail", { p_job: job, p_token: token, p_code: code, p_retryable: RETRYABLE.has(code), p_usage: usage });
  const d = (data ?? {}) as { ok?: boolean; state?: string };
  return d.ok ? (d.state ?? "failed") : "stale";
}

async function assess(deps: EngineDeps, input: Input, usage: UsageRow[], lost: () => boolean) {
  const flags = new Set<Flag>();
  const items: Record<string, CleanItem> = {};
  const feedback: string[] = [];
  let audioBytes = 0;
  const todo = input.items.slice(0, MAX_ITEMS);   // the rest are left out and the database flags the result "partial"

  for (const it of todo) {
    if (lost()) break;
    const nonce = newNonce();
    let parts: Part[];
    let system: string;
    if (it.type === "open") {
      const answer = it.answer ?? "";
      if (injectionSuspected(answer)) flags.add("suspected_injection");
      const p = writingPrompt({ prompt: it.prompt, answer, level: input.level, passage: input.passage }, nonce);
      system = p.system;
      parts = [{ text: p.user }];
    } else {
      const file = await deps.download(it.audio_path ?? "");
      if (!file) { flags.add("no_audio"); continue; }
      audioBytes += file.byteLength;
      if (audioBytes > MAX_AUDIO_BYTES) { flags.add("audio_too_long"); continue; }
      const ext = (it.audio_path ?? "").split(".").pop() ?? "";
      const p = speakingPrompt({ prompt: it.prompt, level: input.level }, nonce);
      system = p.system;
      parts = [{ text: p.user }, { inlineData: { mimeType: MIME[ext] ?? "audio/webm", data: Buffer.from(file).toString("base64") } }];
    }
    const { data, usage: u } = await deps.ai.generateJson(parts, it.type === "open" ? WRITING_SCHEMA : SPEAKING_SCHEMA, {
      system, temperature: 0.1, maxOutput: it.type === "open" ? 2000 : 3500, reasoningBudget: 1024,
    });
    usage.push(usageRow(u, true));
    const checked = checkItem(it.type, data, { prompt: it.prompt, answer: it.type === "open" ? (it.answer ?? "") : null });
    if ("error" in checked) throw new JobError("invalid_output");
    if (it.type === "speak" && injectionSuspected(checked.item.transcript ?? "")) flags.add("suspected_injection");
    checked.flags.forEach((f) => flags.add(f));
    items[it.id] = checked.item;
    if (checked.item.feedback) feedback.push(todo.length > 1 ? `${shortPrompt(it.prompt)}: ${checked.item.feedback}` : checked.item.feedback);
  }
  return {
    items, flags: [...flags], feedback: feedback.join("\n\n").slice(0, 2000),
    model: usage[0]?.model ?? deps.ai.model().model, prompt_version: PROMPT_VERSION,
  };
}

const shortPrompt = (p: string) => {
  const one = p.replace(/\s+/g, " ").trim();
  return one.length > 60 ? `${one.slice(0, 57)}…` : one;
};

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

