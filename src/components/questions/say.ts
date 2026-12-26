/**
 * The examiner's voice: the browser's own speech, with an English voice only
 * (another language's voice reads English badly). Free, nothing is sent to a
 * paid service. Resolves false when nothing could be spoken, so the caller
 * shows the text; it never hangs, whatever the browser does.
 */
let voices: Promise<SpeechSynthesisVoice | null> | undefined;

function englishVoice(): Promise<SpeechSynthesisVoice | null> {
  return (voices ??= new Promise((resolve) => {
    const pick = () => {
      const en = speechSynthesis.getVoices().filter((v) => /^en\b/i.test(v.lang.replace("_", "-")));
      return en.find((v) => /^en-GB/i.test(v.lang)) ?? en.find((v) => v.default) ?? en[0] ?? null;
    };
    const now = pick();
    if (now) return resolve(now);
    // the list often arrives a moment later
    const end = () => { clearTimeout(id); speechSynthesis.removeEventListener?.("voiceschanged", end); const v = pick(); if (!v) voices = undefined; resolve(v); };
    const id = setTimeout(end, 1500);
    speechSynthesis.addEventListener?.("voiceschanged", end);
  }));
}

/** One sentence at a time: some browsers go silent in the middle of a long one. */
const sentences = (text: string) => text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];

export async function say(text: string): Promise<boolean> {
  if (typeof speechSynthesis === "undefined") return false;
  const voice = await englishVoice();
  if (!voice) return false;
  speechSynthesis.cancel();
  for (const s of sentences(text)) if (!(await sayOne(s, voice))) return false;
  return true;
}

function sayOne(text: string, voice: SpeechSynthesisVoice): Promise<boolean> {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.rate = 0.95;
    let started = false;
    const end = (ok: boolean) => { clearTimeout(silent); clearTimeout(long); if (!ok) speechSynthesis.cancel(); resolve(ok); };
    const silent = setTimeout(() => { if (!started) end(false); }, 4000);
    const long = setTimeout(() => end(started), 5000 + text.length * 150);   // far longer than reading it takes
    u.onstart = () => { started = true; };
    u.onend = () => end(true);
    u.onerror = () => end(false);
    speechSynthesis.speak(u);
  });
}

/**
 * The examiner's own recording. False when it does not start within three
 * seconds or breaks off, so that the caller falls back to say(); it never
 * hangs either.
 */
let playing: HTMLAudioElement | null = null;
export function playClip(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const a = new Audio(url);
    playing = a;
    let started = false;
    const end = (ok: boolean) => { clearTimeout(slow); clearTimeout(long); a.onended = a.onerror = a.onplaying = a.onpause = null; a.pause(); if (playing === a) playing = null; resolve(ok); };
    const slow = setTimeout(() => { if (!started) end(false); }, 3000);
    const long = setTimeout(() => end(started), 60_000);
    a.onplaying = () => { started = true; };
    a.onended = () => end(true);
    a.onerror = () => end(false);
    a.onpause = () => { if (!a.ended) end(started); };   // stopSaying, or the browser took the sound away
    a.play().catch(() => end(false));
  });
}

export const stopSaying = () => { playing?.pause(); if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); };
