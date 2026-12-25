"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, RotateCcw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/i18n/client";
import { clock, MIN_BYTES, openMicrophone, pickFormat, record, RECORDINGS, uploadTake } from "@/lib/recorder";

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
    createClient().storage.from(RECORDINGS).createSignedUrl(value, 3600)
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
    if (!format) {
      setError(t("This browser cannot record. Open the homework in Chrome or Safari."));
      return;
    }
    setState("asking");
    let stream: MediaStream;
    try {
      stream = await openMicrophone();
    } catch {
      setState("idle");
      setError(t("Allow the microphone for this site, then try again."));
      return;
    }
    const { recorder: r, blob: take } = record(stream, format[0]);
    rec.current = r;
    void take.then(async (blob) => {
      stream.getTracks().forEach((tr) => tr.stop());
      if (timer.current) clearInterval(timer.current);
      if (blob.size < MIN_BYTES) { setState("idle"); setError(t("Nothing was recorded. Check your microphone.")); return; }
      setState("uploading");
      const { path, error: upErr } = await uploadTake(`${centerId}/${homeworkId}/${studentId}`, questionId, format[1], blob);
      if (!path) { setState("idle"); setError(t(upErr!)); return; }
      if (value) void createClient().storage.from(RECORDINGS).remove([value]);   // the old take; refused silently once submitted
      setUrl(URL.createObjectURL(blob));
      setState("idle");
      onRecorded(path);
    });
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
