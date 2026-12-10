"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, RotateCcw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/i18n/client";

const SPEAKING_BUCKET = "speaking-answers";   // also in src/lib/speaking.ts

/**
 * Formats the browser can record, best first. AAC in mp4 (Safari, Chrome 126+)
 * and Ogg (Firefox) are formats the AI accepts; WebM is the last resort.
 */
const FORMATS: [string, string][] = [
  ["audio/mp4;codecs=mp4a.40.2", "m4a"], ["audio/mp4", "m4a"], ["audio/ogg;codecs=opus", "ogg"],
  ["audio/webm;codecs=opus", "webm"], ["audio/webm", "webm"],
];

function pickFormat() {
  if (typeof MediaRecorder === "undefined") return null;
  return FORMATS.find(([m]) => MediaRecorder.isTypeSupported(m)) ?? null;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Records a spoken answer and uploads it to the private bucket at
 * {center}/{homework}/{student}/{question}-{random}.{ext}. The database
 * (0060) only lets the student upload there before submitting, and
 * save_submission checks the saved path is that recording.
 */
export function SpeakRecorder({
  centerId, homeworkId, studentId, questionId, maxSeconds = 120, value, onRecorded, disabled,
}: {
  centerId: string;
  homeworkId: string;
  studentId: string;
  questionId: string;
  maxSeconds?: number;
  value: string | undefined;
  onRecorded: (path: string) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const [state, setState] = useState<"idle" | "asking" | "recording" | "uploading">("idle");
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // the saved take, played through a short signed link
  useEffect(() => {
    let live = true;
    if (!value) return;
    createClient().storage.from(SPEAKING_BUCKET).createSignedUrl(value, 3600)
      .then(({ data }) => { if (live && data) setUrl((u) => u ?? data.signedUrl); });
    return () => { live = false; };
  }, [value]);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
    rec.current?.stream.getTracks().forEach((tr) => tr.stop());
  }, []);

  async function start() {
    setError(null);
    const format = pickFormat();
    if (!format || !navigator.mediaDevices?.getUserMedia) {
      setError(t("This browser cannot record. Open the homework in Chrome or Safari."));
      return;
    }
    setState("asking");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setState("idle");
      setError(t("Allow the microphone for this site, then try again."));
      return;
    }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream, { mimeType: format[0], audioBitsPerSecond: 48_000 });
    rec.current = r;
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      if (timer.current) clearInterval(timer.current);
      const blob = new Blob(chunks, { type: format[0].split(";")[0] });
      if (blob.size < 2000) { setState("idle"); setError(t("Nothing was recorded. Check your microphone.")); return; }
      setState("uploading");
      const rand = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
      const path = `${centerId}/${homeworkId}/${studentId}/${questionId}-${rand}.${format[1]}`;
      const storage = createClient().storage.from(SPEAKING_BUCKET);
      const { error: upErr } = await storage.upload(path, blob, { contentType: blob.type, upsert: false });
      if (upErr) {
        setState("idle");
        setError(/row-level security|403|Unauthorized/i.test(upErr.message)
          ? t("This homework is closed for recordings.")
          : t("The recording could not be uploaded. Check your connection and record again."));
        return;
      }
      if (value) void storage.remove([value]);   // the old take; refused silently once submitted
      setUrl(URL.createObjectURL(blob));
      setState("idle");
      onRecorded(path);
    };
    r.start(1000);
    setSecs(0);
    setState("recording");
    const began = Date.now();
    timer.current = setInterval(() => {
      const s = (Date.now() - began) / 1000;
      setSecs(s);
      if (s >= maxSeconds && r.state === "recording") r.stop();
    }, 250);
  }

  const stop = () => { if (rec.current?.state === "recording") rec.current.stop(); };

  return (
    <div className="mt-3 space-y-2">
      {state === "recording" ? (
        <div className="flex items-center gap-3">
          <button type="button" onClick={stop}
            className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-[#B4483D] px-4 text-[13.5px] font-medium text-white">
            <Square className="h-4 w-4 fill-current" /> {t("Stop")}
          </button>
          <span className="flex items-center gap-2 text-[13px] tabular-nums text-[#B4483D]" aria-live="polite">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#B4483D]" aria-hidden />
            {clock(secs)} / {clock(maxSeconds)}
          </span>
        </div>
      ) : (
        <button type="button" onClick={start} disabled={disabled || state !== "idle"}
          className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-[#12392B] px-4 text-[13.5px] font-medium text-white disabled:opacity-60">
          {state === "idle" ? (value ? <RotateCcw className="h-4 w-4" /> : <Mic className="h-4 w-4" />) : <Loader2 className="h-4 w-4 animate-spin" />}
          {state === "asking" ? t("Waiting for the microphone…") : state === "uploading" ? t("Uploading…")
            : value ? t("Record again") : t("Record your answer")}
        </button>
      )}
      {state !== "recording" && <p className="text-[11.5px] text-muted-foreground">{t("Up to {time}. Recording stops by itself.", { time: clock(maxSeconds) })}</p>}
      {url && value && state === "idle" && <audio controls src={url} className="h-10 w-full" />}
      {error && <p className="text-[12px] text-[#B4483D]">{error}</p>}
    </div>
  );
}
