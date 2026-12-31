/**
 * Pictures, documents and recordings that belong to a Library set (0110). The
 * same rules for the importer in the browser and for the authors' own check
 * (scripts/library-kit.mjs). A file is stored under a name made from its
 * content: the same file is stored once, a corrected one never replaces it.
 */
import { extOf, fileProblem, isPicture, looksLike, mimeOf, playsEverywhere, RARE_SOUND } from "../homework/files.ts";

export const LIBRARY_FILES = "library-files", LIBRARY_SOUND = "library-audio";
export type Prepared = { name: string; bucket: string; path: string; mime: string; w?: number; h?: number };
/** A student opens it on a phone with mobile data. */
const MAX_PICTURE = 3 * 1024 * 1024, LONGEST = 4000, SHORTEST = 200;

/** Width and height from the first bytes of a PNG, JPG or WEBP; null when they are not there. */
export function pictureSize(ext: string, b: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), code = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (ext === "png") return b.length > 24 ? { w: v.getUint32(16), h: v.getUint32(20) } : null;
  if (ext === "webp" && b.length > 30) {
    if (code(12) === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (code(12) === "VP8L") { const n = v.getUint32(21, true); return { w: 1 + (n & 0x3fff), h: 1 + ((n >>> 14) & 0x3fff) }; }
    if (code(12) === "VP8 ") return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
  }
  if (ext === "jpg") for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: v.getUint16(i + 7), h: v.getUint16(i + 5) };
    i += 2 + v.getUint16(i + 2);
  }
  return null;
}

/** Whether a photo says where it was taken (the GPS block of its camera data). */
export function saysWhere(b: Uint8Array): boolean {
  for (let i = 2; i + 10 < b.length && b[i] === 0xff && b[i + 1] !== 0xda;) {
    const size = (b[i + 2] << 8) | b[i + 3];
    if (b[i + 1] === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 8)) === "Exif") {
      const t = i + 10, end = Math.min(b.length, i + 2 + size), little = b[t] === 0x49, n16 = (at: number) => (at + 1 < end ? (little ? b[at] | (b[at + 1] << 8) : (b[at] << 8) | b[at + 1]) : 0);
      const n32 = (at: number) => (little ? n16(at) + n16(at + 2) * 65536 : n16(at) * 65536 + n16(at + 2)), dir = t + n32(t + 4);
      for (let k = 0; k < n16(dir); k++) if (n16(dir + 2 + 12 * k) === 0x8825) return true;
    }
    i += 2 + size;
  }
  return false;
}

/** Checks one file and says where it is stored, or what is wrong with it. Messages name the file, nothing else. */
export async function prepareFile(name: string, b: Uint8Array<ArrayBuffer>): Promise<Prepared | { name: string; error: string }> {
  const no = (error: string) => ({ name, error }), ext = extOf(name);
  if (!ext || !/^[a-z0-9][a-z0-9-]{0,60}\.(png|jpg|webp|pdf|docx|mp3|m4a|wav)$/.test(name)) return no("name it like town-map.png: small letters, digits and dashes, then png, jpg, webp, pdf, docx, mp3, m4a or wav");
  const problem = fileProblem(name, b.length, b.subarray(0, 1024), ["picture", "document", "audio"]);
  if (problem) return no(looksLike(ext, b.subarray(0, 1024)) ? problem : "damaged, or it is another kind of file than its name says");
  const sound = mimeOf(ext).startsWith("audio/");
  if (sound && !playsEverywhere(ext, b)) return no(RARE_SOUND);
  let size = {};
  if (isPicture(name)) {
    const s = pictureSize(ext, b);
    if (!s || !s.w || !s.h) return no("damaged picture");
    if (b.length > MAX_PICTURE) return no("larger than 3 MB; students open it on a phone");
    if (Math.max(s.w, s.h) > LONGEST || Math.min(s.w, s.h) < SHORTEST) return no(`${s.w} x ${s.h} pixels; use ${SHORTEST} to ${LONGEST} on each side`);
    if (ext === "jpg" && saysWhere(b)) return no("this photo says where it was taken; save it again without that information");
    size = s;
  }
  const x = [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].slice(0, 16).map((n) => n.toString(16).padStart(2, "0")).join("");
  const id = `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  return { name, bucket: sound ? LIBRARY_SOUND : LIBRARY_FILES, path: `${sound ? "sets" : "library"}/${id}.${ext}`, mime: mimeOf(ext), ...size };
}
