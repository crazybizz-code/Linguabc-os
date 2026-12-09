import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Provider keys (a centre's Payme key) are encrypted here before they reach
 * the database, with PAYMENT_KEYS_SECRET (32 bytes, base64), which lives only
 * in the server environment. A copy of the database alone does not reveal
 * them. Format: v1:<iv>:<tag>:<ciphertext>, each part base64, AES-256-GCM.
 * The centre id is bound in as associated data, so a key cannot be moved to
 * another centre's row.
 */
function secret(): Buffer | null {
  const raw = process.env.PAYMENT_KEYS_SECRET;
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

export function paymentKeysConfigured() {
  return secret() !== null;
}

export function sealKey(plain: string, centerId: string): string {
  const key = secret();
  if (!key) throw new Error("PAYMENT_KEYS_SECRET is not set");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(centerId));
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${ct.toString("base64")}`;
}

export function openKey(sealed: string, centerId: string): string | null {
  const key = secret();
  const m = /^v1:([^:]+):([^:]+):([^:]+)$/.exec(sealed);
  if (!key || !m) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(m[1], "base64"));
    d.setAAD(Buffer.from(centerId));
    d.setAuthTag(Buffer.from(m[2], "base64"));
    return Buffer.concat([d.update(Buffer.from(m[3], "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
