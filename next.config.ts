import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import { resolveSupabaseConfig } from "./src/lib/supabase/config-check";

// Sent with every response. No iframes are used, so nobody may frame the app
// (clickjacking); the microphone is for speaking answers on our own pages.
// A full script CSP is left out: Next.js inline scripts would need nonces.
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), payment=(), usb=(), microphone=(self)" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // The Jamy platform pages moved out of the centre workspace (role separation P1).
  async redirects() {
    return [{ source: "/admin/:path*", destination: "/platform/:path*", permanent: false }];
  },
  // Worksheet uploads (PDF/DOCX/images) go through a Server Action; Vercel caps
  // request bodies at 4.5 MB, so files are limited to 4 MB in the app.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  // ffmpeg turns recordings into WAV for the speech models (src/lib/assessment/speech/convert.ts).
  // It is a program, not code, so the pages and the route that mark or ask follow-ups name it here.
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: Object.fromEntries(["/api/assessments/dispatch", "/exam/homework/*", "/student/**", "/homework/**"].map((r) => [r, ["./node_modules/ffmpeg-static/ffmpeg"]])),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// A build or dev server with a missing, mismatched or forbidden Supabase
// configuration stops here with the reason, before anything goes live
// (rules in src/lib/supabase/config-check.ts). `next typegen` loads this file
// in the build phase too but only writes types, so it is let through; the
// clients run the same check again on every request.
export default function config(phase: string): NextConfig {
  const typegen = process.argv.slice(2).includes("typegen");
  if ((phase === PHASE_PRODUCTION_BUILD || phase === PHASE_DEVELOPMENT_SERVER) && !typegen) {
    resolveSupabaseConfig({
      url: process.env.NEXT_PUBLIC_SUPABASE_URL,
      publicKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      stage: process.env.NEXT_PUBLIC_APP_STAGE,
      vercelEnv: process.env.VERCEL_ENV,
    });
  }
  return nextConfig;
}
