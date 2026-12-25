import "server-only";
import { getStaffContext } from "@/lib/auth/current";
import { getPortalContext } from "@/lib/portal/context";
import type { ChatAudience, ChatPage, ChatThread } from "@/components/chat/types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** The signed-in person's workspace on this side of the app. The database checks every conversation again (0086). */
export const chatContext = (audience: ChatAudience) => (audience === "staff" ? getStaffContext() : getPortalContext(audience));

type Client = Awaited<ReturnType<typeof getStaffContext>>["supabase"];

export async function loadThreads(supabase: Client, search?: string): Promise<ChatThread[]> {
  const { data } = await supabase.rpc("chat_list", { p_search: search?.trim().slice(0, 80) || null });
  return data ?? [];
}

/** Null when this person may not open the conversation. */
export async function loadPage(supabase: Client, thread: string, before?: number): Promise<ChatPage | null> {
  if (!isId(thread)) return null;
  const { data, error } = await supabase.rpc("chat_open", { p_thread: thread, p_before: before ?? null });
  return error ? null : (data as unknown as ChatPage);
}

export async function unreadCount(supabase: Client): Promise<number> {
  const { data } = await supabase.rpc("chat_unread");
  return data ?? 0;
}
