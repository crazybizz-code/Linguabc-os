import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { SessionTabs } from "@/components/auth/session-tabs";

export const metadata: Metadata = {
  title: { default: "Jamy", template: "%s · Jamy" },
  description: "The operating system behind a well-run learning centre.",
  // installed on a phone: opens full-screen with its own name (manifest.ts for Android)
  appleWebApp: { capable: true, title: "Jamy", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#12392B" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full"><SessionTabs />{children}</body>
    </html>
  );
}
