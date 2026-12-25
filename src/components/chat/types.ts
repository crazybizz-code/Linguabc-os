export type ChatAudience = "staff" | "student" | "parent";
export type ChatThread = {
  thread_id: string; kind: string; title: string; announcements_only: boolean;
  last_message_at: string | null; preview: string | null; unread: number;
};
export type ChatMessage = {
  id: string; seq: number; body: string | null; at: string; name: string; role: string;
  mine: boolean; deleted: boolean; can_delete: boolean;
};
export type ChatPage = {
  thread_id: string; kind: "group" | "student"; group_id: string | null; student_id: string | null; title: string;
  announcements_only: boolean; can_post: boolean; can_close: boolean; more: boolean; messages: ChatMessage[];
};
export const chatBase = (a: ChatAudience) => (a === "staff" ? "/chat" : `/${a}/chat`);

/** Newer copies replace older ones; a tombstone never turns back into text. */
export function mergeMessages(old: ChatMessage[], fresh: ChatMessage[]): ChatMessage[] {
  const byId = new Map(old.map((m) => [m.id, m]));
  for (const m of fresh) if (!byId.get(m.id)?.deleted) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}
