"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Answers, AnswerValue } from "@/lib/questions";
import { saveTest } from "../actions";

const SAVE_EVERY_MS = 3000;
/** Handed in this long before the server's deadline, so the last words are still accepted. */
const EARLY_MS = 4000;

/**
 * Answers of a running test: saved every few seconds when they changed (and
 * so tried again after a failure), handed in at the end. The database decides
 * when time is up.
 */
export function useTestSaving({ homeworkId, running, deadline, onDone }: { homeworkId: string; running: boolean; deadline: number | null; onDone: (late: boolean) => void }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const latest = useRef<Answers>({});
  const stored = useRef<Answers>({});   // what the server has
  const busy = useRef(false);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });

  const send = useCallback(async (submit: boolean) => {
    if (busy.current) return;
    busy.current = true;
    const now = latest.current;
    try {
      const r = await saveTest(homeworkId, now, submit);
      if (!r.test) { setError(r.error); return; }
      setError(undefined);
      stored.current = now;
      setSaved(latest.current === now);
      if (r.test.status !== "in_progress") done.current(!!r.test.late);
    } catch {
      setError("Not saved. Check your connection; the test keeps trying.");
    } finally { busy.current = false; }
  }, [homeworkId]);

  useEffect(() => {
    if (!running || deadline == null) return;
    const id = setInterval(() => {
      if (Date.now() >= deadline - EARLY_MS) void send(true);
      else if (latest.current !== stored.current) void send(false);
    }, SAVE_EVERY_MS);
    const last = setTimeout(() => void send(true), Math.max(0, deadline - EARLY_MS - Date.now()));
    return () => { clearInterval(id); clearTimeout(last); };
  }, [running, deadline, send]);

  return {
    answers, error, setError, saved, submitting,
    load: (a: Answers) => { setAnswers(a); latest.current = a; stored.current = a; },
    write: (id: string, v: AnswerValue) => { const next = { ...latest.current, [id]: v }; latest.current = next; setAnswers(next); setSaved(false); },
    handIn: async () => { setSubmitting(true); for (let i = 0; i < 20 && busy.current; i++) await new Promise((r) => setTimeout(r, 200)); await send(true); setSubmitting(false); },
  };
}
