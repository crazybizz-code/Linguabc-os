import type { NextConfig } from "next";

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
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
