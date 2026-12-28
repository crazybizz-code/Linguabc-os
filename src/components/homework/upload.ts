import { createClient } from "@/lib/supabase/client";
import { AUDIO_BUCKET, extOf, FILES_BUCKET, fileProblem, isPicture, mimeOf, playsEverywhere, RARE_SOUND, type HomeworkFile } from "@/lib/homework/files";

/** Larger than any phone or laptop shows it; keeps small print in a chart readable. */
const LONGEST = 2000;
const FAILED = "The file could not be uploaded. Check your connection and try again.";

/**
 * Drawn again in the browser: small enough for a phone's data, the right way
 * up, and without the place and phone a photo carries inside it.
 */
async function redraw(file: File): Promise<{ blob: Blob; ext: string; w: number; h: number } | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, LONGEST / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext("2d");
    if (!g) return null;
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);   // JPEG has no transparency
    g.drawImage(img, 0, 0, w, h);
    const make = (type: string, q?: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));
    // drawings stay sharp as PNG, photos are far smaller as JPEG
    const png = file.type === "image/png" ? await make("image/png") : null;
    if (png && png.size <= 1.5 * 1024 * 1024) return { blob: png, ext: "png", w, h };
    const jpg = await make("image/jpeg", 0.88);
    return jpg && { blob: jpg, ext: "jpg", w, h };
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

export async function uploadHomeworkFile(centerId: string, file: File, kinds: ("picture" | "document" | "audio")[]): Promise<{ file?: HomeworkFile; error?: string }> {
  try {
    const problem = fileProblem(file.name, file.size, new Uint8Array(await file.slice(0, 1024).arrayBuffer()), kinds);
    if (problem) return { error: problem };
    if (kinds.includes("audio") && !playsEverywhere(extOf(file.name)!, new Uint8Array(await file.arrayBuffer()))) return { error: RARE_SOUND };
    let ext = extOf(file.name)!, size = {};
    // the type goes by the name: Chrome calls an M4A "audio/x-m4a", some phones say nothing, and the bucket would refuse both
    let blob = new Blob([file], { type: mimeOf(ext) });
    if (isPicture(file.name)) {
      const drawn = await redraw(file);
      if (!drawn) return { error: "This picture cannot be read. Save it as PNG or JPG." };
      ({ ext, blob } = drawn); size = { w: drawn.w, h: drawn.h };
    }
    const path = `${centerId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await createClient().storage.from(kinds.includes("audio") ? AUDIO_BUCKET : FILES_BUCKET).upload(path, blob, { contentType: mimeOf(ext), upsert: false });
    if (error) return { error: FAILED };
    return { file: { path, name: file.name.replace(/\.[^.]+$/, "").slice(0, 190) + `.${ext}`, ...size } };
  } catch { return { error: FAILED }; }
}

/** Takes a file away that nothing uses yet; the database keeps the ones in use. */
export const dropFile = (path: string, bucket = FILES_BUCKET) => void createClient().storage.from(bucket).remove([path]);
