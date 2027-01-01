import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { LOGIN_PATHS } from "@/lib/auth/portals";
import { FIRST_PASSWORD, hasOurLogin, whileTemporary, type LoginState } from "@/lib/auth/first-password";
import { answered, unreachable, unreachablePage } from "@/lib/auth/session-check";

// The voice-worker webhook has no session: it is signed (HMAC) and checked per job (see its route).
const PUBLIC_PATHS = [...LOGIN_PATHS, "/register", "/join", "/forgot-password", "/recover", "/auth", "/api/audio-jobs/callback", "/api/telegram/webhook", "/api/telegram/dispatch", "/api/assessments/dispatch", "/manifest.webmanifest", "/api/health", "/api/support/webhook", "/c"];

/**
 * Refreshes the Supabase session cookie on every request and sends
 * signed-out visitors to /login. Authorisation itself is enforced by
 * Row Level Security in the database, not here.
 *
 * "Signed out" is only what the sign-in service said. When it can't be
 * reached (an app opened from the home screen before the phone is online
 * again, a restart), the cookie is kept and the page tries again by itself.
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
        setAll: (toSet, headers) => {
          toSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          // a page that carries a new session must not be kept by any cache
          Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
        },
      },
    },
  );

  const { data, error } = await answered(supabase.auth.getClaims());
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;
  // "/" itself is the public landing page (exact match only: "/" is a prefix of every path)
  const isPublic = path === "/" || PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  if (!signedIn && unreachable(error)) {
    if (!isPublic || path === "/") return unreachablePage();
    return NextResponse.next({ request });   // supabase-js forgets the session when it is refused for being one of too many: this device keeps its cookie
  }
  if (!signedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = path === "/" ? "" : `?next=${encodeURIComponent(path)}`;
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));   // an ended session's cookie goes away too
    return redirect;
  }
  // A temporary password opens nothing (0113). The database enforces it; here the student is brought to the page where they change it.
  if (signedIn && hasOurLogin(data?.claims)) {
    const go = whileTemporary(path, PUBLIC_PATHS);
    if (go !== "go on" && ((await supabase.rpc("my_login_state")).data as LoginState | null)?.must_change) {
      const answer = go === "refuse" ? NextResponse.json({ error: "Choose your own password first." }, { status: 403 }) : NextResponse.redirect(new URL(FIRST_PASSWORD, request.url), 303);
      response.cookies.getAll().forEach((c) => answer.cookies.set(c));
      return answer;
    }
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
