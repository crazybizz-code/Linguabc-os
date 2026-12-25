/** Recording a spoken answer in the browser, for homework and for the speaking test. */
import { createClient } from "@/lib/supabase/client";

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
  const { error } = await createClient().storage.from(RECORDINGS).upload(path, blob, { contentType: blob.type, upsert: false });
  if (!error) return { path };
  return { error: /row-level security|403|Unauthorized/i.test(error.message) ? "This homework is closed for recordings."
    : "The recording could not be uploaded. Check your connection and record again." };
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
