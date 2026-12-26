import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";
import { followupModel } from "@/lib/ai/features";
import { AiFailed, aiReady, generateJson, type Usage } from "@/lib/ai/gemini";
import { runOnce } from "@/lib/ai/once";
import { recordAiUsage, usageOf } from "@/lib/ai/usage";
import { routeOf } from "@/lib/ai/routes";
import { audioConfigured, notConfiguredMessage, speak, speechLimit } from "@/lib/ai/voice";
import { audioPart, openRecording } from "@/lib/assessment/providers";
import { toWav } from "@/lib/assessment/speech/convert";
import { examinerLine } from "@/lib/exams";
import type { Question } from "@/lib/questions";
import { SPEAKING_BUCKET } from "@/lib/speaking";
import { checkFollowup, followupPrompt, FOLLOWUP_OUTPUT, FOLLOWUP_REASONING, FOLLOWUP_SCHEMA } from "./followup";

/** The speaking test's examiner: one recorded voice, and a question about what the student said (0092). Server-only. */
type Client = Awaited<ReturnType<typeof createClient>>;
export const CLIP_BUCKET = "examiner-voice";
const CLIP_LINK = 2 * 60 * 60, PARALLEL = 4;
/** One person speaks every line; FISH_EXAMINER_VOICE names another of the configured voices. */
const cast = (): Record<string, string> => { const v = (process.env.FISH_EXAMINER_VOICE ?? "").trim(); return v ? { Examiner: v } : {}; };

/** The recording of a line belongs to its words, the voice and the model: change one and it is recorded anew. */
const clipHash = (line: string) => createHash("sha256").update(JSON.stringify([line.trim(), cast(), speechLimit("x").model])).digest("hex");
const linesOf = (questions: Question[]) => [...new Map(questions.filter((q) => q.type === "speak").map((q) => { const l = examinerLine(q).trim(); return [clipHash(l), l] as const; }))];

/** How many of a test's lines have a recording. RLS: the centre's staff. */
export async function clipCount(supabase: Client, centerId: string, questions: Question[]): Promise<{ made: number; of: number; ready: boolean }> {
  const lines = linesOf(questions);
  const { data } = await supabase.from("examiner_clips").select("hash").eq("center_id", centerId).in("hash", lines.map(([h]) => h));
  return { made: data?.length ?? 0, of: lines.length, ready: audioConfigured("centre") };
}

/** Links to the recordings of these questions, by question id. Call only for a test the student has started. */
export async function clipLinks(centerId: string, questions: Question[]): Promise<Record<string, string>> {
  try {
    const admin = createAdminClient();
    // an AI question has no recording: the browser's voice or the text
    const own = questions.filter((q) => q.type === "speak" && q.asked !== "ai").map((q) => [q.id, clipHash(examinerLine(q))] as const);
    if (!admin || !own.length) return {};
    const { data: rows } = await admin.from("examiner_clips").select("hash, path").eq("center_id", centerId).in("hash", own.map(([, h]) => h));
    if (!rows?.length) return {};
    const { data } = await admin.storage.from(CLIP_BUCKET).createSignedUrls(rows.map((r) => r.path), CLIP_LINK);
    const byPath = new Map((data ?? []).filter((d) => d.signedUrl && !d.error).map((d) => [d.path, d.signedUrl]));
    const byHash = new Map(rows.map((r) => [r.hash, byPath.get(r.path)]));
    return Object.fromEntries(own.flatMap(([id, h]) => { const u = byHash.get(h); return u ? [[id, u]] : []; }));
  } catch { return {}; }   // a test never waits for its voice
}

/**
 * Records the lines of a test that have no recording yet: one paid request
 * for all of them, through the same gate as every other recording. Lines
 * already recorded stay when a later one fails, and are not paid for again.
 */
export async function recordExaminer(supabase: Client, centerId: string, questions: Question[], attempt?: string): Promise<{ made?: number; error?: string }> {
  if (!audioConfigured("centre")) return { error: notConfiguredMessage() };
  const admin = createAdminClient();
  if (!admin) return { error: "Something went wrong. Try again." };
  const lines = linesOf(questions);
  const { data: have, error } = await supabase.from("examiner_clips").select("hash").eq("center_id", centerId).in("hash", lines.map(([h]) => h));
  if (error) return { error: "Something went wrong. Try again." };
  const missing = lines.filter(([h]) => !have.some((x) => x.hash === h));
  if (!missing.length) return { made: 0 };
  const script = (l: string) => `Examiner: ${l.replace(/\s+/g, " ")}`;
  const limits = missing.map(([, l]) => speechLimit(script(l)));
  const r = await runOnce<{ made: number }>(supabase, {
    center: centerId, kind: "audio", what: ["examiner", missing.map(([h]) => h)], attempt, fresh: true,   // missing now, whatever was made before
    limit: { ...limits[0], input: limits.reduce((n, x) => n + x.input, 0) },
  }, async () => {
    const usage: Usage = { model: limits[0].model, prompt: 0, completion: 0, reasoning: 0, audio: 0, cost: null };
    let failure: unknown;
    const record = async ([hash, line]: readonly [string, string]) => {
      try {
        const s = await speak(script(line), cast(), { supabase, centerId, purpose: "homework" });
        usage.prompt += s.bytes; usage.model = s.model; if (s.unknown) usage.unknown = true;
        const path = `${centerId}/${hash}.mp3`;
        const up = await admin.storage.from(CLIP_BUCKET).upload(path, s.audio, { contentType: "audio/mpeg", upsert: true });
        const row = up.error ? up : await admin.from("examiner_clips").upsert({ center_id: centerId, hash, path }, { onConflict: "center_id,hash", ignoreDuplicates: true });
        if (row.error) throw new Error("The recording could not be saved. Try again.");
      } catch (e) {
        const u = usageOf(e), failed = e instanceof Error && "code" in e;
        if (failed && u) { usage.prompt += u.prompt; if (u.unknown) usage.unknown = true; }
        failure ??= e;
      }
    };
    for (let i = 0; i < missing.length && !failure; i += PARALLEL) await Promise.all(missing.slice(i, i + PARALLEL).map(record));
    // what was spoken before is on the bill, with what the failed line cost
    if (failure) throw new AiFailed(failure instanceof Error ? failure.message : "The voice service had a problem. Try again shortly.", "ai_error", usage);
    return { value: { made: missing.length }, usage };
  });
  return r.value ? { made: r.value.made } : { error: r.error };
}

/** Browsers record WebM, Ogg or MP4 (src/lib/recorder.ts); a model that takes none of them gets a WAV copy. */
const HEARABLE = ["audio/webm", "audio/ogg", "audio/mp4", "audio/wav"];
/** Whether AI follow-ups can work at all here, before a student waits for one: a model is set, takes our recordings and has a host that keeps nothing. */
export async function followupsReady(): Promise<boolean> {
  const model = followupModel();
  return !!model && !!routeOf(model)?.audio?.some((m) => HEARABLE.includes(m)) && aiReady("speaking_exam", model);
}

/**
 * Asks for one follow-up. The database decides whether it may be paid for
 * (claim_followup) and whether it still counts when it arrives
 * (save_followup). Null: ask the author's question. Never throws.
 */
export async function askFollowup(submissionId: string, questionId: string): Promise<string | null> {
  const model = followupModel(), admin = createAdminClient();
  if (!model || !admin || !(await followupsReady())) return null;
  const { data } = await admin.rpc("claim_followup", { p_submission: submissionId, p_question: questionId, p_model: model, p_max_output: FOLLOWUP_OUTPUT + FOLLOWUP_REASONING });
  const c = data as { state?: string; prompt?: string; id?: number; path?: string; after?: string; asked?: string[]; level?: string | null } | null;
  if (c?.state === "asked") return c.prompt ?? null;
  if (c?.state !== "run" || typeof c.id !== "number") return null;
  let usage: Usage | null = null, ok = false, question: string | null = null;
  try {
    const { data: file } = await admin.storage.from(SPEAKING_BUCKET).download(c.path!);
    let rec = openRecording(file ? new Uint8Array(await file.arrayBuffer()) : null);
    const takes = routeOf(model)!.audio!;
    if (!("why" in rec) && !takes.includes(rec.mime)) {   // never sent in a format nobody has checked
      const wav = takes.includes("audio/wav") ? await toWav(rec.bytes) : null;
      rec = wav ? { bytes: wav, mime: "audio/wav", seconds: rec.seconds } : { why: "unassessable" };
    }
    if (!("why" in rec)) {
      const p = followupPrompt({ after: c.after ?? "", asked: c.asked ?? [], level: c.level ?? null });
      const r = await generateJson<unknown>([{ text: p.user }, audioPart(rec)], FOLLOWUP_SCHEMA, { feature: "speaking_exam", model, system: p.system, temperature: 0.6, maxOutput: FOLLOWUP_OUTPUT, reasoningBudget: FOLLOWUP_REASONING });
      usage = r.usage;
      question = checkFollowup(r.data, c.asked ?? []);
      ok = question != null;
      if (question && (await admin.rpc("save_followup", { p_request: c.id, p_prompt: question })).data !== true) question = null;
    }
  } catch (e) { usage ??= usageOf(e); question = null; }
  await recordAiUsage(c.id, usage, ok);
  return question;
}
