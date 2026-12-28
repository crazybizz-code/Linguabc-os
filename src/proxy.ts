import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { LOGIN_PATHS } from "@/lib/auth/portals";

// The voice-worker webhook has no session: it is signed (HMAC) and checked per job (see its route).
const PUBLIC_PATHS = [...LOGIN_PATHS, "/register", "/join", "/forgot-password", "/recover", "/auth", "/api/audio-jobs/callback", "/api/telegram/webhook", "/api/telegram/dispatch", "/api/assessments/dispatch", "/manifest.webmanifest", "/api/health", "/api/support/webhook", "/c"];

/**
 * Refreshes the Supabase session cookie on every request and sends
 * signed-out visitors to /login. Authorisation itself is enforced by
 * Row Level Security in the database, not here.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, publishableKey } = supabaseConfig();

  const supabase = createServerClient(
    url,
    publishableKey,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          toSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;
  // "/" itself is the public landing page (exact match only: "/" is a prefix of every path)
  const isPublic = path === "/" || PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  if (!signedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = path === "/" ? "" : `?next=${encodeURIComponent(path)}`;
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
