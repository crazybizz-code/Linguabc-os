"use client";

import { useEffect } from "react";
import { listenForSignOut, notifyOtherTabs } from "@/lib/auth/session-tabs";

/** Keep other open pages in sync after a successful sign-out. */
export function SessionTabs() {
  useEffect(() => listenForSignOut(window), []);
  return null;
}

/** Only the server-set, short-lived notice can trigger this signal. */
export function SignOutNotice() {
  useEffect(() => { notifyOtherTabs(window, document); }, []);
  return null;
}
