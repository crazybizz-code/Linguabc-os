// A made-up Jamy Library package (scripts/library-import.mjs): texts from library.mjs, recordings of silence.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frameListening } from "../../../src/lib/ai/listening-frame.ts";
const sha = (b) => createHash("sha256").update(b).digest("hex");
/** Silence as MP3 (32 kbps, 48 kHz, mono): 24 ms a frame. Another length is another file. */
export const quiet = (frames) => { const f = Buffer.alloc(96); f.set([0xff, 0xfb, 0x14, 0xc4]); return Buffer.concat(Array(frames).fill(f)); };
/** The head of a PNG: enough for the checks, nothing to see. */
export const png = (w, h, salt = 0) => { const b = Buffer.alloc(64); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b[60] = salt; return b; };
/** files: library files. sound(name, section, frames) may give other bytes, or null: no recording. change(manifest, dir) spoils it for a test. */
export function makePackage(files, { sound = (n, s, k) => quiet(k), missing = [], change } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "library-package-")); for (const d of ["content/one", "audio"]) mkdirSync(join(dir, d), { recursive: true }); let k = 100;
  const items = files.map((f) => {
    const text = JSON.stringify(f, null, 1), json_file = `content/one/${f.external_id}.json`; writeFileSync(join(dir, json_file), text);
    const parts = f.material === "podcast" ? [[null, f.script]] : f.material === "listening_test" ? f.sections.map((s, i) => [s.id, frameListening(s.script, i, i * 10 + 1, i * 10 + 10)]) : [];
    const audio = parts.flatMap(([section_id, script]) => {
      const name = section_id ? `${f.external_id}-${section_id}` : f.external_id, b = missing.includes(name) ? null : sound(name, section_id, k += 10); if (!b) return [];
      writeFileSync(join(dir, "audio", `${name}.mp3`), b); return [{ name: `${name}.mp3`, sha256: sha(b), bytes: b.length, duration_seconds: (b.length / 96) * 0.024, section_id, script_sha256: sha(script) }];
    });
    return { external_id: f.external_id, title: f.title, material: f.material, json_file, json_sha256: sha(text), audio, missing_audio: missing.filter((m) => m.startsWith(f.external_id)) };
  });
  const manifest = { status: "draft_only", items }; change?.(manifest, dir); writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest)); return dir;
}
