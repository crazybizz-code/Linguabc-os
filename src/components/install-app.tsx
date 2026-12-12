"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";

/**
 * "Install the app": Android Chrome gets its own install prompt; iPhone and
 * iPad get the two Safari steps (Safari cannot be prompted); where Jamy is
 * already installed, or the browser cannot install it, nothing is shown.
 * Texts come in from the page, so this works with the landing page copy and
 * with t() inside the app.
 */
export type InstallTexts = {
  title: string;      // card heading
  text: string;       // card line
  button: string;     // "Install the app"
  iosStep1: string;   // tap Share
  iosStep2: string;   // Add to Home Screen
  iosSafari: string;  // "open this page in Safari first" (Chrome on iPhone cannot install)
  hide: string;       // dismiss
};

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type Mode = "none" | "android" | "ios" | "ios-other";
const DISMISS_KEY = "jamy-install-dismissed";

function detect(): Mode {
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (standalone) return "none";
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(ua) ? "ios-other" : "ios";
  return "none";   // Android shows up through beforeinstallprompt
}

const noSubscribe = () => () => {};
function readDismissed(): boolean {
  try { return Boolean(localStorage.getItem(DISMISS_KEY)); } catch { return false; }   // storage blocked: show it
}

export function InstallApp({ texts, variant = "card", dismissible = true }: { texts: InstallTexts; variant?: "card" | "button"; dismissible?: boolean }) {
  // read once on the client; the server renders nothing ("none")
  const detected = useSyncExternalStore(noSubscribe, detect, () => "none" as Mode);
  const storedDismiss = useSyncExternalStore(noSubscribe, readDismissed, () => false);
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [open, setOpen] = useState(false);
  const [dismissedNow, setDismissedNow] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as PromptEvent); };
    const onInstalled = () => { setInstalled(true); setPrompt(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  const mode: Mode = installed ? "none" : prompt ? "android" : detected;
  const hidden = dismissible && (storedDismiss || dismissedNow);
  if (mode === "none" || hidden) return null;

  const install = async () => {
    if (mode === "android" && prompt) {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice.catch(() => ({ outcome: "dismissed" }));
      if (outcome === "accepted") setInstalled(true);
      setPrompt(null);
    } else {
      setOpen((v) => !v);
    }
  };
  const dismiss = () => {
    setDismissedNow(true);
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* fine */ }
  };

  const steps = mode === "ios-other" ? (
    <p className="mt-3 rounded-[12px] bg-[#F5ECE8] px-3 py-2.5 text-[13px] text-[#46564E]">{texts.iosSafari}</p>
  ) : mode === "ios" && open ? (
    <ol className="mt-3 space-y-2 rounded-[12px] bg-[#F5ECE8] px-3 py-2.5 text-[13px] text-[#2B3A33]">
      <li className="flex items-center gap-2"><span className="font-semibold">1.</span> <Share className="h-4 w-4 shrink-0 text-[#2F6FE4]" /> {texts.iosStep1}</li>
      <li className="flex items-center gap-2"><span className="font-semibold">2.</span> <SquarePlus className="h-4 w-4 shrink-0" /> {texts.iosStep2}</li>
    </ol>
  ) : null;

  if (variant === "button") {
    return (
      <div>
        <button type="button" onClick={install}
          className="inline-flex items-center gap-2 rounded-[14px] px-5 py-3 text-[14.5px] font-medium text-[#FAF5EF] ring-1 ring-white/25 hover:bg-white/10">
          <Download className="h-4 w-4" /> {texts.button}
        </button>
        {steps && <div className="max-w-sm text-left">{steps}</div>}
      </div>
    );
  }

  return (
    <div className="rounded-[16px] border border-[#E3D6CD] bg-[#FCF8F4] p-4">
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-[10px]" />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[#17211D]">{texts.title}</p>
          <p className="text-[12.5px] text-[#5F6B66]">{texts.text}</p>
        </div>
        {dismissible && (
          <button type="button" onClick={dismiss} aria-label={texts.hide} className="rounded-full p-1 text-[#8A9A91] hover:bg-[#F1E4DC]"><X className="h-4 w-4" /></button>
        )}
      </div>
      {mode !== "ios-other" && (
        <button type="button" onClick={install}
          className="mt-3 inline-flex items-center gap-2 rounded-[10px] bg-[#12392B] px-3.5 py-2 text-[13px] font-medium text-[#FAF5EF] hover:bg-[#0E2E22]">
          <Download className="h-4 w-4" /> {texts.button}
        </button>
      )}
      {steps}
    </div>
  );
}
