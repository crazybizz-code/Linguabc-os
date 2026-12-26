/** Reads and cuts 16-bit PCM WAV files, for speech services that take only short ones. Pure. */
export type Wav = { rate: number; samples: Int16Array };

export function readWav(file: Uint8Array): Wav | null {
  if (file.length < 44) return null;
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const id = (at: number) => String.fromCharCode(...file.subarray(at, at + 4));
  if (id(0) !== "RIFF" || id(8) !== "WAVE") return null;
  let rate = 0;
  for (let at = 12; at + 8 <= file.length;) {
    const size = v.getUint32(at + 4, true), body = at + 8;
    if (id(at) === "fmt ") {
      if (size < 16 || body + 16 > file.length) return null;
      // plain PCM, one channel, 16 bits: what the converter makes
      if (v.getUint16(body, true) !== 1 || v.getUint16(body + 2, true) !== 1 || v.getUint16(body + 14, true) !== 16) return null;
      rate = v.getUint32(body + 4, true);
    } else if (id(at) === "data") {
      const n = Math.floor(Math.min(size, file.length - body) / 2);
      if (!rate || !n) return null;
      const samples = new Int16Array(n);
      for (let i = 0; i < n; i++) samples[i] = v.getInt16(body + i * 2, true);
      return { rate, samples };
    }
    at = body + size + (size & 1);
  }
  return null;
}

export function writeWav({ rate, samples }: Wav): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2), v = new DataView(out.buffer);
  const put = (at: number, s: string) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  put(0, "RIFF"); v.setUint32(4, out.length - 8, true); put(8, "WAVE"); put(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, samples[i], true);
  return out;
}

/**
 * Pieces of at most `most` seconds, cut at the quietest tenth of a second in
 * the last third of each, so that no word is cut if there is any pause at all.
 */
export function cutAtPauses(w: Wav, most: number): { from: number; wav: Wav }[] {
  const max = Math.floor(most * w.rate), step = Math.max(1, Math.floor(w.rate / 10)), out: { from: number; wav: Wav }[] = [];
  for (let from = 0; from < w.samples.length;) {
    let to = Math.min(w.samples.length, from + max);
    if (to < w.samples.length) {
      let best = Infinity;
      for (let at = from + Math.floor((max * 2) / 3), end = from + max; at + step <= end; at += step) {
        let loud = 0;
        for (let i = at; i < at + step; i++) loud += Math.abs(w.samples[i]);
        if (loud < best) { best = loud; to = at + (step >> 1); }
      }
    }
    out.push({ from: from / w.rate, wav: { rate: w.rate, samples: w.samples.subarray(from, to) } });
    from = to;
  }
  return out;
}
