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

// viewport-fit: the page reaches the edges of a phone and leaves room for the
// notch and the home bar itself (safe-area insets, globals.css).
// interactive-widget: on Android the keyboard makes the page shorter, so a
// message box or a save button stays above it.
export const viewport: Viewport = { themeColor: "#12392B", viewportFit: "cover", interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full"><SessionTabs />{children}</body>
    </html>
  );
}
