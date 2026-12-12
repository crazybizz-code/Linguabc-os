import { createAdminClient } from "@/lib/supabase/admin";
import { sameSecret, telegramApiBase, telegramSender } from "@/lib/telegram/api";
import { handleSupportUpdate, type SupportStore, type SupportUpdate } from "@/lib/support/relay";

export const maxDuration = 30;

/**
 * Webhook of the support bot (@JamySupportBot). Telegram sends the secret
 * header set with setWebhook; nothing in the body is read before it matches.
 * 200 only once an update is handled (or was handled before); 500 makes
 * Telegram retry. Logs carry a fixed reason only, never message content.
 */
type Config = { token?: string; chat?: string; secret?: string };
let cached: { at: number; value: Config } | null = null;

/** Vercel settings first; otherwise Vault (0076), cached for 5 minutes per instance. */
async function config(admin: NonNullable<ReturnType<typeof createAdminClient>>): Promise<Config> {
  const env: Config = { token: process.env.SUPPORT_BOT_TOKEN, chat: process.env.SUPPORT_CHAT_ID, secret: process.env.SUPPORT_WEBHOOK_SECRET };
  if (env.token && env.chat && env.secret) return env;
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.value;
  const { data } = await admin.rpc("support_config" as never);
  const value = (data ?? {}) as Config;
  cached = { at: Date.now(), value };
  return value;
}

export async function POST(request: Request) {
  const admin = createAdminClient();
  if (!admin) return new Response(null, { status: 503 });
  const cfg = await config(admin).catch(() => ({}) as Config);
  if (!sameSecret(request.headers.get("x-telegram-bot-api-secret-token"), cfg.secret)) {
    return new Response(null, { status: 401 });
  }
  const token = cfg.token;
  const groupId = Number(cfg.chat);
  if (!token || !Number.isSafeInteger(groupId) || groupId >= 0) return new Response(null, { status: 503 });

  let update: SupportUpdate;
  try {
    update = JSON.parse(await request.text());
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!update || !Number.isSafeInteger(update.update_id)) return new Response(null, { status: 400 });

  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(fn as never, args as never);
    if (error) throw new Error(`db ${fn}`);
    return data as unknown;
  };
  const claimed = await rpc("support_claim", { p_update_id: update.update_id }).catch(() => null);
  if (claimed === null) return new Response(null, { status: 500 });
  if (claimed === false) return new Response(null, { status: 200 });   // handled before

  const store: SupportStore = {
    link: async (g, u) => { await rpc("support_link", { p_group_message_id: g, p_user_chat_id: u }); },
    owner: async (g) => { const v = await rpc("support_owner", { p_group_message_id: g }); return typeof v === "number" ? v : v == null ? null : Number(v); },
    takeAck: async (u, name, username) => (await rpc("support_take_ack", { p_user_chat_id: u, p_name: name, p_username: username })) === true,
  };
  try {
    await handleSupportUpdate(update, { send: telegramSender(token, fetch, 10_000, telegramApiBase(process.env.TELEGRAM_API_BASE)), store, groupId });
    return new Response(null, { status: 200 });
  } catch {
    console.error("support webhook: handler failed");
    await rpc("support_release", { p_update_id: update.update_id }).catch(() => null);
    return new Response(null, { status: 500 });
  }
}
