/**
 * Pictures, documents and the teacher's own recordings in homework: rules
 * shared by the browser, the server and the tests. The database and the
 * buckets check them again (0100).
 */

/** Private: {center}/{uuid}.{png|jpg|webp|pdf|docx}. Who may open one is app.can_open_homework_file. */
export const FILES_BUCKET = "homework-files";
export const AUDIO_BUCKET = "listening-audio";
/** Files of Library sets live in Jamy's own bucket (0110); everything else in the centre's folder. */
export const bucketOf = (path: string) => (path.startsWith("library/") ? "library-files" : FILES_BUCKET);
export const MAX_FILES = 10;
/** Links are signed for this long; the players and pictures ask for a new one when it runs out. */
export const SIGNED_FOR = 2 * 60 * 60;

/** A picture of a question, a shared list or the text. `alt`: what it shows, for who cannot see it and for the AI marker. */
export type Picture = { path: string; alt?: string; w?: number; h?: number };
export type HomeworkFile = Picture & { name: string };

type Kind = "picture" | "document" | "audio";
const TYPES: Record<string, { mime: string; kind: Kind; mb: number }> = {
  png: { mime: "image/png", kind: "picture", mb: 25 },
  jpg: { mime: "image/jpeg", kind: "picture", mb: 25 },
  webp: { mime: "image/webp", kind: "picture", mb: 25 },
  pdf: { mime: "application/pdf", kind: "document", mb: 25 },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "document", mb: 25 },
  // formats that play on every phone; Ogg and AMR do not
  mp3: { mime: "audio/mpeg", kind: "audio", mb: 50 },
  m4a: { mime: "audio/mp4", kind: "audio", mb: 50 },
  wav: { mime: "audio/wav", kind: "audio", mb: 50 },
};
export const accept = (...kinds: Kind[]) => [...Object.entries(TYPES).filter(([, v]) => kinds.includes(v.kind)).map(([k]) => `.${k}`), ...(kinds.includes("picture") ? [".jpeg"] : [])].join(",");

export function extOf(name: string): string | null {
  const e = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "", x = e === "jpeg" ? "jpg" : e;
  return Object.hasOwn(TYPES, x) ? x : null;
}
export const mimeOf = (ext: string) => TYPES[ext].mime;
export const isPicture = (path: string) => TYPES[extOf(path) ?? ""]?.kind === "picture";

/** Whether the first bytes are what the name says: a renamed file would be stored but never open. */
export function looksLike(ext: string, b: Uint8Array): boolean {
  const s = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  switch (ext) {
    case "png": return s(1, 4) === "PNG";
    case "jpg": return b[0] === 0xff && b[1] === 0xd8;
    case "webp": return s(0, 4) === "RIFF" && s(8, 12) === "WEBP";
    case "pdf": return s(0, 1024).includes("%PDF-");
    case "docx": return s(0, 4) === "PK\x03\x04";
    case "mp3": return s(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0);
    case "m4a": return s(4, 8) === "ftyp";
    case "wav": return s(0, 4) === "RIFF" && s(8, 12) === "WAVE";
    default: return false;
  }
}

/**
 * Whether the sound inside plays on every phone and computer: an M4A can hold
 * Apple Lossless (a setting of the iPhone's Voice Memos), a WAV an old telephone
 * codec. `b`: the whole file. What cannot be told is let through.
 */
export function playsEverywhere(ext: string, b: Uint8Array): boolean {
  const code = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (ext === "m4a") {
    for (let i = 0; i + 20 <= b.length; i++) if (b[i] === 0x73 && code(i) === "stsd") return ["mp4a", "Opus"].includes(code(i + 16));
    return true;
  }
  if (ext === "wav") {
    for (let i = 12; i + 10 <= b.length;) {   // chunks: name, size, content
      const size = b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] * 2 ** 24);
      if (code(i) === "fmt ") return [1, 3, 0xfffe].includes(b[i + 8] | (b[i + 9] << 8));
      i += 8 + size + (size % 2);
    }
  }
  return true;
}
export const RARE_SOUND = "This recording does not play on every phone. Save it as MP3 and add it again.";

/** Why this file cannot be used here, or null. `head`: its first kilobyte. */
export function fileProblem(name: string, size: number, head: Uint8Array, kinds: Kind[]): string | null {
  const ext = extOf(name), type = ext ? TYPES[ext] : undefined;
  if (!ext || !type || !kinds.includes(type.kind)) {
    return kinds.includes("audio") ? "Use an MP3, M4A or WAV recording." : kinds.includes("document") ? "Use a picture (PNG, JPG, WEBP), a PDF or a Word file (DOCX)." : "Use a PNG, JPG or WEBP picture.";
  }
  if (size > type.mb * 1024 * 1024) return type.kind === "audio" ? "The recording is larger than 50 MB. Save it as MP3." : "The file is larger than 25 MB.";
  if (!looksLike(ext, head)) return "This file is damaged or has the wrong extension. Save it again and retry.";
  return null;
}
