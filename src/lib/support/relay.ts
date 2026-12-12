// Support bot (@JamySupportBot): people write to the bot, the message is
// copied into the private "Jamy Support" group, and a reply to it in the
// group is copied back to the person. Pure: Telegram and the database are
// passed in, so tests drive it with fakes.
//
// Trust: the webhook route checks Telegram's secret header first. Only
// private chats with people and the one configured group are handled;
// anything else is ignored. The person never sees who in the team replied.

import type { TgSend } from "../telegram/api.ts";

export type Lang = "uz" | "ru" | "en";
type User = { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string; language_code?: string };
type Chat = { id: number; type: string; title?: string };
type Msg = { message_id: number; from?: User; chat: Chat; text?: string; reply_to_message?: { message_id: number } };
export type SupportUpdate = { update_id: number; message?: Msg };

export type SupportStore = {
  /** Remember which person a message in the group belongs to. */
  link: (groupMessageId: number, userChatId: number) => Promise<void>;
  /** The person a group message belongs to, or null. */
  owner: (groupMessageId: number) => Promise<number | null>;
  /** True when the person should get the "we got your message" note (at most every 10 minutes, 0077). */
  takeAck: (userChatId: number, name: string, username: string | null) => Promise<boolean>;
};
export type SupportDeps = { send: TgSend; store: SupportStore; groupId: number };

export const TEXT: Record<Lang, { hello: string; ack: string }> = {
  uz: {
    hello: "👋 Assalomu alaykum! Bu Jamy qo‘llab-quvvatlash xizmati.\nSavolingizni shu yerga yozing: matn, rasm yoki ovozli xabar. Javob shu chatga keladi.",
    ack: "✅ Xabaringiz qabul qilindi. Odatda ish vaqtida bir necha soat ichida javob beramiz.",
  },
  ru: {
    hello: "👋 Здравствуйте! Это поддержка Jamy.\nНапишите вопрос сюда: текст, фото или голосовое сообщение. Ответ придёт в этот чат.",
    ack: "✅ Сообщение получено. Обычно отвечаем в течение нескольких часов в рабочее время.",
  },
  en: {
    hello: "👋 Hello! This is Jamy support.\nWrite your question here: text, a photo or a voice message. The answer comes to this chat.",
    ack: "✅ Got your message. We usually answer within a few hours during working hours.",
  },
};

export function langOf(code: string | undefined): Lang {
  const c = (code ?? "").toLowerCase();
  if (c.startsWith("ru")) return "ru";
  if (c.startsWith("en")) return "en";
  return "uz";
}

const clean = (v: unknown, max = 64) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").slice(0, max);

/** The line the team sees above each message: who wrote, so they can recognise repeat contacts. */
export function header(u: User): string {
  const name = clean([u.first_name, u.last_name].filter(Boolean).join(" ")) || "—";
  return `💬 ${name}${u.username ? ` (@${clean(u.username, 32)})` : ""} · id ${u.id} · ${langOf(u.language_code)}`;
}

export async function handleSupportUpdate(u: SupportUpdate, deps: SupportDeps): Promise<void> {
  const m = u.message;
  if (!m || !m.from || m.from.is_bot) return;

  // A person writing to the bot
  if (m.chat.type === "private" && m.chat.id === m.from.id) {
    const lang = langOf(m.from.language_code);
    if (/^\/start\b/.test(m.text ?? "")) {
      await must(deps.send("sendMessage", { chat_id: m.chat.id, text: TEXT[lang].hello }));
      return;
    }
    const head = await must(deps.send("sendMessage", { chat_id: deps.groupId, text: header(m.from), link_preview_options: { is_disabled: true } }));
    const copy = await must(deps.send("copyMessage", { chat_id: deps.groupId, from_chat_id: m.chat.id, message_id: m.message_id, reply_parameters: { message_id: idOf(head) } }));
    await deps.store.link(idOf(head), m.chat.id);
    await deps.store.link(idOf(copy), m.chat.id);
    const name = clean([m.from.first_name, m.from.last_name].filter(Boolean).join(" "));
    if (await deps.store.takeAck(m.chat.id, name, m.from.username ?? null)) {
      await deps.send("sendMessage", { chat_id: m.chat.id, text: TEXT[lang].ack });
    }
    return;
  }

  // The team replying in the support group
  if (m.chat.id === deps.groupId && m.reply_to_message) {
    const to = await deps.store.owner(m.reply_to_message.message_id);
    if (to == null) return;   // a reply to something that is not a person's message
    const r = await deps.send("copyMessage", { chat_id: to, from_chat_id: m.chat.id, message_id: m.message_id });
    if (r.ok) {
      await deps.store.link(idOf(r) || m.message_id, to);
      await deps.store.link(m.message_id, to);   // replying to your own answer also reaches the person
      await deps.send("setMessageReaction", { chat_id: m.chat.id, message_id: m.message_id, reaction: [{ type: "emoji", emoji: "👍" }] });
    } else {
      const why = r.blocked ? "the person blocked the bot" : `Telegram said ${r.status}`;
      await deps.send("sendMessage", { chat_id: m.chat.id, text: `⚠️ Not delivered: ${why}.`, reply_parameters: { message_id: m.message_id } });
    }
  }
}

function idOf(r: { result?: unknown }): number {
  const id = (r.result as { message_id?: unknown } | undefined)?.message_id;
  return typeof id === "number" ? id : 0;
}

async function must(p: ReturnType<TgSend>) {
  const r = await p;
  if (!r.ok) throw new Error(`telegram ${r.status}`);   // the route answers 500 and Telegram retries
  return r;
}
