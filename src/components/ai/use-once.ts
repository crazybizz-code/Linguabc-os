"use client";

import { useRef } from "react";

/**
 * One press of a button that costs money. The same attempt is sent again
 * until an answer arrives, so that an answer lost on the way is given again
 * and not paid for twice (src/lib/ai/once.ts).
 */
export function useOnce() {
  const attempt = useRef<string | undefined>(undefined);
  return async <T extends { error?: string }>(send: (attempt: string) => Promise<T>): Promise<T | { error: string }> => {
    attempt.current ??= crypto.randomUUID();
    try {
      const r = await send(attempt.current);
      if (!r.error) attempt.current = undefined;
      return r;
    } catch {
      return { error: "The answer did not arrive. Try again: it is not made twice." };
    }
  };
}
