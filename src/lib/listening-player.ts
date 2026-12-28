/**
 * Plays the parts of a listening test once each, in order, with a short gap.
 * One Audio object, outside React's tree. `blocked` asks for a tap: the
 * browser wants one, the connection was lost, or a call stopped the sound;
 * `retry` goes on at the same second.
 */
const GAP_MS = 3000;
export function createPlayer(sections: { audio?: string | null }[], on: { track: (i: number) => void; finished: () => void; blocked: (b: boolean) => void }) {
  const el = new Audio();
  el.preload = "auto";
  let current = -1, lost = -1, stopped = false;
  const seek = async (at: number) => {
    if (at <= 0) return;
    await new Promise<void>((resolve) => { el.onloadedmetadata = () => resolve(); setTimeout(resolve, 4000); });
    el.currentTime = at;
  };
  const go = async () => { try { await el.play(); on.blocked(false); } catch { on.blocked(true); } };
  const play = async (i: number, at = 0): Promise<void> => {
    const src = sections[i]?.audio;
    if (!src || stopped) return;
    current = i; lost = -1;
    on.track(i);
    el.src = src;
    await seek(at);
    await go();
  };
  el.onended = () => {
    const next = current + 1;
    if (next < sections.length && sections[next].audio) setTimeout(() => void play(next), GAP_MS);
    else { current = sections.length; on.finished(); }
  };
  el.onerror = () => { if (stopped || lost >= 0) return; lost = el.currentTime; on.blocked(true); };
  el.onpause = () => { if (!stopped && !el.ended && !el.error) on.blocked(true); };
  return {
    play,
    retry: async () => {
      if (lost >= 0) { const at = lost; lost = -1; el.src = sections[current]?.audio ?? ""; await seek(at); }
      await go();
    },
    /** For good: the test is over or the page is left. */
    pause: () => { stopped = true; el.pause(); },
    setVolume: (v: number) => { el.volume = v; },
  };
}
export type Player = ReturnType<typeof createPlayer>;

/** The length of each part in seconds; 0 when it cannot be read. */
export const durationsOf = (sections: { audio?: string | null }[]) => Promise.all(sections.map((s) => new Promise<number>((resolve) => {
  if (!s.audio) return resolve(0);
  const a = new Audio(); a.preload = "metadata"; a.src = s.audio;
  a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : 0);
  a.onerror = () => resolve(0);
  setTimeout(() => resolve(0), 15_000);
})));
