"use server";

import { chatContext, isId, loadPage, unreadCount } from "@/lib/chat";
import type { ChatAudience, ChatPage } from "./types";

type Result = { error?: string };
/** Messages the database writes for the person carry the hint "chat"; anything else is a refusal or a fault. */
const refusal = (e: { hint?: string | null; code?: string } | null): Result =>
  !e ? {} : { error: e.hint === "chat" && "message" in e ? String(e.message) : e.code === "42501" ? "You can no longer open this conversation." : "Could not send. Please try again." };

export async function chatPage(audience: ChatAudience, thread: string, before?: number): Promise<ChatPage | null> {
  const { supabase } = await chatContext(audience);
  return loadPage(supabase, thread, typeof before === "number" ? before : undefined);
}

export async function sendChat(audience: ChatAudience, thread: string, body: string): Promise<Result> {
  const { supabase } = await chatContext(audience);
  if (!isId(thread) || typeof body !== "string") return { error: "Could not send. Please try again." };
  if (!body.trim()) return { error: "Write a message." };
  const { error } = await supabase.rpc("chat_send", { p_thread: thread, p_body: body.slice(0, 4000) });
  return refusal(error);
}

export async function deleteChat(audience: ChatAudience, message: string): Promise<Result> {
  const { supabase } = await chatContext(audience);
  if (!isId(message)) return { error: "Could not delete the message." };
  const { error } = await supabase.rpc("chat_delete", { p_message: message });
  return error ? { error: "Could not delete the message." } : {};
}

export async function readChat(audience: ChatAudience, thread: string, seq: number): Promise<void> {
  const { supabase } = await chatContext(audience);
  if (isId(thread) && Number.isSafeInteger(seq)) await supabase.rpc("chat_mark_read", { p_thread: thread, p_seq: seq });
}

export async function setAnnouncementsOnly(thread: string, on: boolean): Promise<Result> {
  const { supabase } = await chatContext("staff");
  if (!isId(thread)) return { error: "Could not save. Please try again." };
  const { error } = await supabase.rpc("chat_set_announcements", { p_thread: thread, p_on: on === true });
  return error ? { error: "Could not save. Please try again." } : {};
}

export async function chatUnread(audience: ChatAudience): Promise<number> {
  const { supabase } = await chatContext(audience);
  return unreadCount(supabase);
}
