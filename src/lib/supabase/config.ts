/**
 * Supabase connection settings for this deployment.
 *
 * There are no defaults: NEXT_PUBLIC_SUPABASE_URL and the matching public
 * key must be set, and only a deployment labelled
 * NEXT_PUBLIC_APP_STAGE=production may use the production project (rules in
 * ./config-check.ts). next.config.ts runs the same check at build time, so
 * a misconfigured deployment fails to build instead of going live.
 *
 * Each variable is read by its literal name so Next.js can inline the
 * NEXT_PUBLIC_ ones into the browser bundle.
 */
import { resolveSupabaseConfig, type SupabaseConfig } from "./config-check";

let cached: SupabaseConfig | undefined;

/** The checked URL and public key. Throws SupabaseConfigError when misconfigured. */
export function supabaseConfig(): SupabaseConfig {
  cached ??= resolveSupabaseConfig({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publicKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    stage: process.env.NEXT_PUBLIC_APP_STAGE,
    vercelEnv: process.env.VERCEL_ENV ?? process.env.NEXT_PUBLIC_VERCEL_ENV,
  });
  return cached;
}

/** Public origin of this app, used in auth email links. */
export function siteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}
