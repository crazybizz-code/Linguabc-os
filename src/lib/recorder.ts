/** Recording a spoken answer in the browser, for homework and for the speaking test. */
import { createClient } from "@/lib/supabase/client";
import { playsEverywhere, RARE_SOUND } from "@/lib/homework/files";

export const RECORDINGS = "speaking-answers";   // also in src/lib/speaking.ts

/**
 * Formats the browser can record, best first. AAC in mp4 (Safari, Chrome 126+)
 * and Ogg (Firefox) are formats the AI accepts; WebM is the last resort.
 */
const FORMATS: [string, string][] = [
  ["audio/mp4;codecs=mp4a.40.2", "m4a"], ["audio/mp4", "m4a"], ["audio/ogg;codecs=opus", "ogg"],
  ["audio/webm;codecs=opus", "webm"], ["audio/webm", "webm"],
];

export function pickFormat() {
  if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  return FORMATS.find(([m]) => MediaRecorder.isTypeSupported(m)) ?? null;
}

export const openMicrophone = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });

/** Less is an empty container, not speech. */
export const MIN_BYTES = 2000;

/** A recording made with the phone's own recorder, for browsers that cannot record (the one inside Telegram, for example). */
export const RECORDED: Record<string, string> = { m4a: "audio/mp4", mp4: "audio/mp4", mp3: "audio/mpeg", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wav: "audio/wav", webm: "audio/webm" };
export const MAX_TAKE_MB = 10;
export async function fromFile(file: File, maxSeconds: number): Promise<{ blob?: Blob; ext?: string; error?: string }> {
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "", mime = RECORDED[ext];
  if (!mime) return { error: "Use an M4A, MP3, OGG or WAV recording." };
  if (file.size > MAX_TAKE_MB * 1024 * 1024) return { error: "The recording is too large. Record a shorter answer." };
  if (file.size < MIN_BYTES) return { error: "Nothing was recorded. Check your microphone." };
  if (!playsEverywhere(ext === "mp4" ? "m4a" : ext, new Uint8Array(await file.arrayBuffer()))) return { error: RARE_SOUND };
  const url = URL.createObjectURL(file);
  const seconds = await new Promise<number>((done) => {
    const a = new Audio(); a.preload = "metadata";
    a.onloadedmetadata = () => done(a.duration); a.onerror = () => done(NaN); setTimeout(() => done(NaN), 8000);
    a.src = url;
  });
  URL.revokeObjectURL(url);
  // unknown (some phones do not say) is let through: the teacher hears it
  if (Number.isFinite(seconds) && seconds > maxSeconds + 5) return { error: "This recording is longer than the time for this question. Record a shorter answer." };
  return { blob: new Blob([file], { type: mime }), ext: ext === "mp4" ? "m4a" : ext === "oga" || ext === "opus" ? "ogg" : ext };
}

/** Keeps the screen on while recording: a phone that locks itself stops the microphone. */
export async function stayAwake(): Promise<() => void> {
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  return () => void lock?.release().catch(() => undefined);
}

/** Starts recording; `blob` arrives when the recorder stops. The caller owns the stream. */
export function record(stream: MediaStream, mime: string): { recorder: MediaRecorder; blob: Promise<Blob> } {
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48_000 });
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const blob = new Promise<Blob>((resolve) => { recorder.onstop = () => resolve(new Blob(chunks, { type: mime.split(";")[0] })); });
  recorder.start(1000);
  return { recorder, blob };
}

/** Uploads a take to {center}/{homework}/{student}/{question}-{random}.{ext}; the database decides whether it may. */
export async function uploadTake(folder: string, questionId: string, ext: string, blob: Blob): Promise<{ path?: string; error?: string }> {
  const path = `${folder}/${questionId}-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}.${ext}`;
  let error: { message: string } | null = null;
  // A phone loses its connection for a moment: try again before the student has to.
  for (const wait of [0, 1000, 3000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    ({ error } = await createClient().storage.from(RECORDINGS).upload(path, blob, { contentType: blob.type, upsert: false }).catch((e) => ({ error: e as Error })));
    if (!error || (wait && /already exists|duplicate/i.test(error.message))) return { path };   // the earlier try did arrive
    if (/row-level security|403|Unauthorized/i.test(error.message)) break;
  }
  return { error: /row-level security|403|Unauthorized/i.test(error?.message ?? "") ? "This homework is closed for recordings."
    : "The recording could not be uploaded. Check your connection and record again." };
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
