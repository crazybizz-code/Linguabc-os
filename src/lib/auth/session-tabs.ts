import { LOGIN_PATHS } from "./portals.ts";

const SIGN_OUT_KEY = "jamy.auth.signed-out";
const NOTICE_COOKIE = "jamy_signout_notice=1";
const CHANNEL_NAME = "jamy.auth.session";

/** Request fresh server content when this browser signs out in another tab. */
export function listenForSignOut(win: Window): () => void {
  let initial: string | null = null;
  try { initial = win.localStorage.getItem(SIGN_OUT_KEY); } catch { /* storage may be disabled */ }
  let reloading = false;
  const reload = () => {
    if (reloading || LOGIN_PATHS.includes(win.location.pathname)) return;
    reloading = true;
    win.location.reload();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === SIGN_OUT_KEY && event.newValue !== initial) reload();
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    try { if (win.localStorage.getItem(SIGN_OUT_KEY) !== initial) reload(); } catch { /* unavailable */ }
  };
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent) => { if (event.data === "signed-out") reload(); };
  } catch { /* BroadcastChannel may be unavailable */ }
  win.addEventListener("storage", onStorage);
  win.addEventListener("pageshow", onPageShow);
  return () => {
    win.removeEventListener("storage", onStorage);
    win.removeEventListener("pageshow", onPageShow);
    channel?.close();
  };
}

/** Called on the login page, after the server has set the sign-out notice. */
export function notifyOtherTabs(win: Window, doc: Document): void {
  if (!doc.cookie.split(";").some((part) => part.trim() === NOTICE_COOKIE)) return;
  doc.cookie = "jamy_signout_notice=; Path=/; Max-Age=0; SameSite=Lax";
  try { win.localStorage.setItem(SIGN_OUT_KEY, String(Date.now()) + "-" + String(Math.random())); } catch { /* unavailable */ }
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.postMessage("signed-out");
    channel.close();
  } catch { /* unavailable */ }
}
