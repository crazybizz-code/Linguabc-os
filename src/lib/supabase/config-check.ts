/**
 * Which Supabase project this deployment may talk to.
 *
 * Pure (reads no environment), so the same rules run in next.config.ts at
 * build time, on the server, in the browser and in the unit tests.
 *
 * Rules:
 * - The URL and the public key must both be set. Nothing falls back to the
 *   production project any more: a missing variable stops the build and
 *   every request with a configuration error.
 * - The public key must match the URL where that can be checked (a legacy
 *   JWT key carries its project ref; the production publishable key is
 *   known), and it must never be a secret key.
 * - Only a deployment labelled NEXT_PUBLIC_APP_STAGE=production may use the
 *   production project, and never a Vercel Preview deployment. The label is
 *   needed because a separate Vercel staging project builds in its own
 *   "Production" scope, so VERCEL_ENV alone cannot tell staging from
 *   production.
 */

/** The production project. Public values, used only to recognise production, never as a default. */
export const PRODUCTION_PROJECT_REF = "qycffcuuavtlojkxrkiz";
export const PRODUCTION_PUBLISHABLE_KEY = "sb_publishable_tNly7XWNt77Ygp010EPBvw_7K3aUEa0";

export const APP_STAGES = ["production", "staging", "preview", "local"] as const;
export type AppStage = (typeof APP_STAGES)[number];

export type SupabaseEnv = {
  /** NEXT_PUBLIC_SUPABASE_URL */
  url?: string;
  /** NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, or NEXT_PUBLIC_SUPABASE_ANON_KEY */
  publicKey?: string;
  /** NEXT_PUBLIC_APP_STAGE */
  stage?: string;
  /** VERCEL_ENV (server) or NEXT_PUBLIC_VERCEL_ENV (browser) */
  vercelEnv?: string;
};

export type SupabaseConfig = {
  url: string;
  publishableKey: string;
  /** The project ref, when the URL is a hosted Supabase project. */
  projectRef: string | null;
  production: boolean;
};

export class SupabaseConfigError extends Error {
  constructor(message: string) {
    super(`Supabase configuration error: ${message}`);
    this.name = "SupabaseConfigError";
  }
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "host.docker.internal"]);
const HOSTED = /^([a-z0-9]{20})\.supabase\.co$/;

function clean(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

/** The payload of a JWT-shaped key, or null if it is not one. */
function jwtPayload(key: string): Record<string, unknown> | null {
  const parts = key.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
    const v: unknown = JSON.parse(json);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function resolveSupabaseConfig(env: SupabaseEnv): SupabaseConfig {
  const url = clean(env.url);
  const publicKey = clean(env.publicKey);
  const rawStage = clean(env.stage)?.toLowerCase();
  const vercelEnv = clean(env.vercelEnv)?.toLowerCase();

  if (!url) {
    throw new SupabaseConfigError(
      "NEXT_PUBLIC_SUPABASE_URL is not set. Set it to this deployment's own Supabase project URL; the app no longer falls back to production.",
    );
  }
  if (!publicKey) {
    throw new SupabaseConfigError(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set. Set it to the publishable key of the project in NEXT_PUBLIC_SUPABASE_URL.",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SupabaseConfigError("NEXT_PUBLIC_SUPABASE_URL is not a valid URL.");
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname))) {
    throw new SupabaseConfigError("NEXT_PUBLIC_SUPABASE_URL must use https (http is allowed only for a local stack).");
  }
  const projectRef = HOSTED.exec(parsed.hostname)?.[1] ?? null;
  const production = projectRef === PRODUCTION_PROJECT_REF;

  // The public key: never a secret, and the same project as the URL.
  if (publicKey.startsWith("sb_secret_")) {
    throw new SupabaseConfigError("the public key is a secret key. Never put a secret key in a NEXT_PUBLIC_ variable.");
  }
  const jwt = jwtPayload(publicKey);
  if (jwt) {
    if (jwt.role !== "anon") {
      throw new SupabaseConfigError("the public key is not an anon key. Never put a service-role key in a NEXT_PUBLIC_ variable.");
    }
    const keyRef = typeof jwt.ref === "string" ? jwt.ref : null;
    if (keyRef && keyRef !== projectRef) {
      throw new SupabaseConfigError(
        `the public key belongs to project ${keyRef}, but NEXT_PUBLIC_SUPABASE_URL points to ${projectRef ?? parsed.host}.`,
      );
    }
  } else if (!publicKey.startsWith("sb_publishable_")) {
    throw new SupabaseConfigError("the public key does not look like a Supabase publishable or anon key.");
  }
  if (publicKey === PRODUCTION_PUBLISHABLE_KEY && !production) {
    throw new SupabaseConfigError(
      "the public key is the production project's, but NEXT_PUBLIC_SUPABASE_URL points elsewhere. Use that project's own key.",
    );
  }

  // The deployment's stage.
  if (rawStage && !(APP_STAGES as readonly string[]).includes(rawStage)) {
    throw new SupabaseConfigError(`NEXT_PUBLIC_APP_STAGE must be one of ${APP_STAGES.join(", ")} (got "${rawStage}").`);
  }
  const stage = rawStage as AppStage | undefined;
  if (vercelEnv === "preview" && stage === "production") {
    throw new SupabaseConfigError("a Vercel Preview deployment cannot be labelled NEXT_PUBLIC_APP_STAGE=production.");
  }
  if (production && stage !== "production") {
    const where = stage ?? (vercelEnv === "preview" ? "preview" : vercelEnv ? `Vercel ${vercelEnv}, unlabelled` : "unlabelled");
    throw new SupabaseConfigError(
      `this deployment (${where}) points at the production project. Only a deployment with NEXT_PUBLIC_APP_STAGE=production may use it; ` +
        "preview, staging and local deployments must use their own Supabase project.",
    );
  }
  if (!production && stage === "production") {
    throw new SupabaseConfigError("NEXT_PUBLIC_APP_STAGE=production, but NEXT_PUBLIC_SUPABASE_URL is not the production project.");
  }

  return { url, publishableKey: publicKey, projectRef, production };
}

/**
 * The server's secret key must be a secret key for the same project as the
 * URL, where the key shape allows checking (legacy JWT keys carry the ref).
 */
export function checkSecretKey(key: string, config: Pick<SupabaseConfig, "projectRef">): void {
  if (key.startsWith("sb_publishable_")) {
    throw new SupabaseConfigError("SUPABASE_SECRET_KEY is a publishable key; use the project's secret key.");
  }
  const jwt = jwtPayload(key);
  if (jwt) {
    if (jwt.role !== "service_role") throw new SupabaseConfigError("SUPABASE_SECRET_KEY is not a service-role key.");
    const keyRef = typeof jwt.ref === "string" ? jwt.ref : null;
    if (keyRef && keyRef !== config.projectRef) {
      throw new SupabaseConfigError(
        `SUPABASE_SECRET_KEY belongs to project ${keyRef}, but NEXT_PUBLIC_SUPABASE_URL points to ${config.projectRef ?? "a local stack"}.`,
      );
    }
  } else if (!key.startsWith("sb_secret_")) {
    throw new SupabaseConfigError("SUPABASE_SECRET_KEY does not look like a Supabase secret or service-role key.");
  }
}
