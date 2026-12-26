/**
 * How long a recording really is, read from the file itself before any of it
 * is sent to the AI (audio is billed by the second). Nothing the browser
 * says is used: not the file name, not its type, not a length in the header
 * alone. Each format is measured from its audio packets, and where the file
 * also carries times, the longer of the two counts.
 *
 * Only what the recorder can produce is read (src/lib/recorder.ts): Opus in
 * WebM or Ogg, AAC or Opus in MP4. Anything else, or a file that does not add up,
 * gives null, and is never sent. Pure.
 */
export type Recording = { seconds: number; mime: "audio/webm" | "audio/ogg" | "audio/mp4" };

class Damaged extends Error {}
const bad = (): never => { throw new Damaged(); };

export function measureRecording(file: Uint8Array): Recording | null {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  try {
    if (file.length < 16) return null;
    const head = v.getUint32(0);
    const r: Recording | null = head === 0x1a45dfa3 ? { seconds: webm(file, v), mime: "audio/webm" }
      : head === 0x4f676753 ? { seconds: ogg(file, v), mime: "audio/ogg" }
      : v.getUint32(4) === fourcc("ftyp") ? { seconds: mp4(file, v), mime: "audio/mp4" } : null;
    return r && Number.isFinite(r.seconds) && r.seconds > 0 ? r : null;
  } catch { return null; }   // Damaged, or a read past the end of the file
}

const fourcc = (s: string) => ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;

/** Milliseconds in one Opus packet, from its first two bytes (RFC 6716, section 3). */
function opusMs(first: number, second: number | undefined): number {
  const config = first >> 3, code = first & 3;
  const frame = config < 12 ? [10, 20, 40, 60][config & 3] : config < 16 ? [10, 20][config & 1] : [2.5, 5, 10, 20][config & 3];
  const frames = code === 0 ? 1 : code < 3 ? 2 : (second ?? bad()) & 63;
  const ms = frame * frames;
  return frames > 0 && ms <= 120 ? ms : bad();
}

// ------------------------------------------------------------------ WebM
const OPEN = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0x1549a966, 0xa0]);   // Segment, Cluster, Tracks, TrackEntry, Info, BlockGroup

function webm(f: Uint8Array, v: DataView): number {
  const vint = (at: number, keep: boolean): [value: number, length: number, unknown: boolean] => {
    const b = v.getUint8(at), length = Math.clz32(b) - 23;
    if (length > 8) bad();
    let value = keep ? b : b & (0xff >> length), ones = (b | (0xff << (8 - length) & 0xff)) === 0xff;
    for (let i = 1; i < length; i++) { const x = v.getUint8(at + i); value = value * 256 + x; ones &&= x === 0xff; }
    return [value, length, ones];
  };
  const uint = (at: number, size: number) => { if (size > 6) bad(); let n = 0; for (let i = 0; i < size; i++) n = n * 256 + v.getUint8(at + i); return n; };
  let at = 0, scale = 1_000_000, cluster = 0, tracks = 0, stated = 0;
  let packets = 0, from = Infinity, to = 0;
  while (at < f.length) {
    const [id, idLength] = vint(at, true);
    const [size, sizeLength, unknown] = vint(at + idLength, false);
    const data = at + idLength + sizeLength;
    if (OPEN.has(id)) { at = data; continue; }        // look inside
    const end = data + size;
    if (unknown || end > f.length) bad();
    if (id === 0x2ad7b1) scale = uint(data, size) || bad();
    else if (id === 0x4489) stated = size === 4 ? v.getFloat32(data) : size === 8 ? v.getFloat64(data) : 0;
    else if (id === 0xe7) cluster = uint(data, size);
    else if (id === 0xd7) { if (++tracks > 1) bad(); }
    else if (id === 0x86 && new TextDecoder().decode(f.subarray(data, end)).replace(/\0+$/, "") !== "A_OPUS") bad();
    else if (id === 0xa3 || id === 0xa1) {
      const [, track] = vint(data, false);
      const packet = data + track + 3;
      if (packet >= end || (v.getUint8(packet - 1) & 0x06) !== 0) bad();   // empty, or several frames laced together
      const ms = opusMs(v.getUint8(packet), packet + 1 < end ? v.getUint8(packet + 1) : undefined);
      const time = (cluster + v.getInt16(data + track)) * scale / 1e6;
      packets += ms; from = Math.min(from, time); to = Math.max(to, time + ms);
    }
    at = end;
  }
  if (tracks !== 1 || packets === 0) bad();
  return Math.max(packets, to - from, stated > 0 ? stated * scale / 1e6 : 0) / 1000;
}

// ------------------------------------------------------------------- Ogg
function ogg(f: Uint8Array, v: DataView): number {
  let at = 0, serial = -1, index = 0, ms = 0, granule = 0, skip = 0;
  let start: number[] = [], open = false;   // the first bytes of the packet being read
  while (at < f.length) {
    if (v.getUint32(at) !== 0x4f676753) bad();
    const s = v.getUint32(at + 14, true);
    if (serial < 0) serial = s; else if (serial !== s) bad();   // a second stream
    const position = v.getBigInt64(at + 6, true);
    if (position > 0) granule = Math.max(granule, Number(position));
    const count = v.getUint8(at + 26);
    let data = at + 27 + count;
    for (let i = 0; i < count; i++) {
      const size = v.getUint8(at + 27 + i);
      if (data + size > f.length) bad();
      if (!open) { start = []; open = true; }
      for (let k = 0; k < size && start.length < 19; k++) start.push(f[data + k]);
      data += size;
      if (size === 255) continue;   // the packet goes on
      open = false;
      if (index === 0) {
        if (String.fromCharCode(...start.slice(0, 8)) !== "OpusHead" || start.length < 12) bad();
        skip = start[10] | (start[11] << 8);
      } else if (index > 1 && start.length > 0) ms += opusMs(start[0], start[1]);
      index++;
    }
    at = data;
  }
  if (ms === 0) bad();
  return Math.max(ms / 1000, (granule - skip) / 48_000);
}

// ------------------------------------------------------------------- MP4
const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
type Box = { type: number; at: number; from: number; to: number };

function mp4(f: Uint8Array, v: DataView): number {
  const boxes = (from: number, to: number): Box[] => {
    const out: Box[] = [];
    while (from < to) {
      let size = v.getUint32(from), head = 8;
      const type = v.getUint32(from + 4);
      if (size === 1) { size = Number(v.getBigUint64(from + 8)); head = 16; } else if (size === 0) size = to - from;
      if (size < head || from + size > to) bad();
      out.push({ type, at: from, from: from + head, to: from + size });
      from += size;
    }
    return out;
  };
  const all = (list: Box[], type: string) => list.filter((b) => b.type === fourcc(type));
  const one = (list: Box[], type: string): Box => { const x = all(list, type); return x.length === 1 ? x[0] : bad(); };
  const inside = (b: Box) => boxes(b.from, b.to);

  const top = boxes(0, f.length);
  const moov = inside(one(top, "moov"));
  const mdia = inside(one(inside(one(moov, "trak")), "mdia"));     // one track: the voice
  const mdhd = one(mdia, "mdhd");
  const long = v.getUint8(mdhd.from) === 1;
  const timescale = v.getUint32(mdhd.from + (long ? 20 : 12)) || bad();
  const stbl = inside(one(inside(one(mdia, "minf")), "stbl"));

  // what the voice is packed as
  const stsd = one(stbl, "stsd");
  const entry = boxes(stsd.from + 8, stsd.to);
  if (entry.length !== 1 || v.getUint16(entry[0].from + 8) !== 0) bad();
  const opus = entry[0].type === fourcc("Opus");
  if (!opus && entry[0].type !== fourcc("mp4a")) bad();
  const rate = opus ? 48_000 : aacRate(v, one(boxes(entry[0].from + 28, entry[0].to), "esds").from + 4);

  let samples = 0, units = 0;
  const stts = one(stbl, "stts");
  for (let i = 0, n = v.getUint32(stts.from + 4); i < n; i++) {
    const count = v.getUint32(stts.from + 8 + i * 8);
    samples += count; units += count * v.getUint32(stts.from + 12 + i * 8);
  }
  const stsz = one(stbl, "stsz");
  const listed = v.getUint32(stsz.from + 8);
  samples = Math.max(samples, listed);
  if (opus && samples > 0) bad();   // browsers write Opus only in fragments, whose packets are read below
  let ms = 0;
  // recorded in pieces: each fragment lists its own samples
  const mvex = all(moov, "mvex");
  const trex = mvex.length ? all(inside(mvex[0]), "trex") : [];
  const usual = trex.length ? v.getUint32(trex[0].from + 12) : 0, usualSize = trex.length ? v.getUint32(trex[0].from + 16) : 0;
  let clock = 0;
  for (const moof of all(top, "moof")) for (const traf of all(inside(moof), "traf")) {
    const t = inside(traf), tfhd = one(t, "tfhd"), fl = v.getUint32(tfhd.from) & 0xffffff;
    const q = tfhd.from + 8 + (fl & 1 ? 8 : 0) + (fl & 2 ? 4 : 0);
    const each = fl & 8 ? v.getUint32(q) : usual, eachSize = fl & 0x10 ? v.getUint32(q + (fl & 8 ? 4 : 0)) : usualSize;
    const base = fl & 1 ? Number(v.getBigUint64(tfhd.from + 8)) : moof.at;
    let here = 0;
    for (const trun of all(t, "trun")) {
      const g = v.getUint32(trun.from) & 0xffffff, n = v.getUint32(trun.from + 4);
      const step = (g & 0x100 ? 4 : 0) + (g & 0x200 ? 4 : 0) + (g & 0x400 ? 4 : 0) + (g & 0x800 ? 4 : 0);
      const r = trun.from + 8 + (g & 1 ? 4 : 0) + (g & 4 ? 4 : 0);
      if (n > f.length || r + n * step > trun.to || (opus && !(g & 1))) bad();
      let packet = g & 1 ? base + v.getInt32(trun.from + 8) : 0;
      for (let i = 0; i < n; i++) {
        here += g & 0x100 ? v.getUint32(r + i * step) : each;
        if (!opus) continue;
        const size = g & 0x200 ? v.getUint32(r + i * step + (g & 0x100 ? 4 : 0)) : eachSize;
        if (size < 1 || packet < 0 || packet + size > f.length) bad();
        ms += opusMs(f[packet], size > 1 ? f[packet + 1] : undefined);
        packet += size;
      }
      samples += n;
    }
    units += here;
    const tfdt = all(t, "tfdt")[0];
    if (tfdt) clock = Math.max(clock, (v.getUint8(tfdt.from) === 1 ? Number(v.getBigUint64(tfdt.from + 4)) : v.getUint32(tfdt.from + 4)) + here);
  }
  if (samples === 0) bad();
  // an AAC packet is 1,024 samples, whatever the times in the file say
  return Math.max(units / timescale, clock / timescale, opus ? ms / 1000 : samples * 1024 / rate);
}

/** The decoder's own sample rate, from the AAC configuration in an esds box. */
function aacRate(v: DataView, p: number): number {
  const tag = (want: number) => { if (v.getUint8(p++) !== want) bad(); let b; do { b = v.getUint8(p++); } while (b & 0x80); };
  tag(3); p += 2; if (v.getUint8(p++) !== 0) bad();
  tag(4); if (v.getUint8(p) !== 0x40) bad(); p += 13;      // MPEG-4 audio, not MP3 in an MP4
  tag(5);
  const config = v.getUint16(p), type = config >> 11;
  if (type !== 2 && type !== 5 && type !== 29) bad();      // AAC-LC and its two extensions
  return AAC_RATES[(config >> 7) & 15] ?? bad();
}
