/**
 * Turns a student's recording into what the speech models take: WAV, 16 kHz,
 * one channel. Phones record WebM, Ogg or MP4, and no host that keeps nothing
 * takes those. The original stays in storage, untouched; the copy is made in
 * memory of one request and thrown away.
 *
 * Marking, follow-up questions and calibration all use this one function: a
 * model must be calibrated on exactly what it will hear later.
 *
 * The file comes from outside, so ffmpeg gets it only after our own reader
 * has recognised it (duration.ts), is told its format instead of guessing,
 * may open nothing but local files, sees none of our environment, and is
 * stopped after a while. Server only.
 */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpeg from "ffmpeg-static";
import { measureRecording } from "../duration.ts";
import { GRACE_SECONDS, MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from "../providers.ts";
import { readWav } from "./wav.ts";

const DEMUXER = { "audio/webm": "matroska", "audio/ogg": "ogg", "audio/mp4": "mov" } as const;
const STOP_AFTER_MS = 20_000;
/** Decoded speech may differ from the length in the file by padding, not by more. */
const SLACK_SECONDS = 1;

/** Null when it cannot be done, or when the copy is not as long as the original: then nothing is sent. */
export async function toWav(file: Uint8Array): Promise<Uint8Array | null> {
  const bin = ffmpeg as unknown as string | null, rec = file.byteLength <= MAX_AUDIO_BYTES ? measureRecording(file) : null;
  if (!bin || !rec || rec.seconds > MAX_AUDIO_SECONDS + GRACE_SECONDS) return null;
  let dir: string | null = null;
  try {
    dir = await mkdtemp(join(tmpdir(), "recording-"));
    const from = join(dir, "in"), to = join(dir, "out.wav");
    await writeFile(from, file, { mode: 0o600 });
    await new Promise<void>((done, fail) => execFile(bin, [
      "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-f", DEMUXER[rec.mime], "-i", from, "-map", "0:a:0", "-map_metadata", "-1", "-fflags", "+bitexact",
      "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-t", String(MAX_AUDIO_SECONDS + GRACE_SECONDS + SLACK_SECONDS), "-f", "wav", to,
    ], { env: {} as NodeJS.ProcessEnv, timeout: STOP_AFTER_MS, killSignal: "SIGKILL" }, (e) => (e ? fail(e) : done())));
    const wav = new Uint8Array(await readFile(to)), w = readWav(wav);
    return w && Math.abs(w.samples.length / w.rate - rec.seconds) <= SLACK_SECONDS ? wav : null;
  } catch { return null; }   // ffmpeg's own words may quote the file: never logged
  finally { if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined); }
}
