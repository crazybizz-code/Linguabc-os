import { NextResponse, type NextRequest } from "next/server";
import { getPortalContext } from "@/lib/portal/context";
import { httpsUrl } from "@/lib/learning";

/**
 * The Join button posts here in a new tab. join_lesson decides whether this
 * student may join right now, records the time and returns the link, which
 * the page itself never contains. A refusal goes back to the timetable.
 */
export async function POST(request: NextRequest, { params }: RouteContext<"/student/schedule/join/[lessonId]">) {
  const { lessonId } = await params;
  const { supabase } = await getPortalContext("student");
  const { data } = await supabase.rpc("join_lesson", { p_lesson: lessonId });
  const url = data ? httpsUrl(data) : null;
  const response = NextResponse.redirect(url ?? new URL("/student/schedule?join=closed", request.nextUrl.origin), 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
