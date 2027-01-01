import "server-only";
import { isBusy } from "./busy.ts";
import { guarded } from "./guard.ts";
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl, supabaseConfig } from "@/lib/supabase/config";
import { telegramConfig, telegramReadiness } from "@/lib/telegram/server";
import { recoveryMessage } from "@/lib/telegram/recovery-message.ts";

/**
 * Password recovery for students without an email (0097). The code goes from
 * the database to the student's own Telegram and nowhere else: not to the
 * administrator, not into a log, not back to the caller.
 */

/** Can links be sent at all here? */
export const recoveryReady = async () => (await telegramReadiness()).ready;

/** Makes the code of a reset and sends the link. False: nothing was sent and the reset is dead. */
export async function sendRecoveryLink(resetId: string): Promise<boolean> {
  const tg = telegramConfig(), admin = createAdminClient();
  if (!tg || !admin) return false;
  const { data, error } = await admin.rpc("send_password_reset", { p_reset: resetId });
  const to = data?.[0];
  if (error || !to) { console.error("recovery: no code"); return false; }   // fixed texts: no code, no chat
  const sent = await tg.send("sendMessage", {
    chat_id: to.chat_id, text: recoveryMessage(`${siteUrl()}/recover#${to.code}`),
    link_preview_options: { is_disabled: true }, protect_content: true,
  });
  if (sent.ok) return true;
  console.error("recovery: not delivered", sent.status);
  const { error: open } = await admin.rpc("cancel_password_reset", { p_reset: resetId });
  if (open) console.error("recovery: not cancelled");
  return false;
}

/** Is this the password of that login? Checked in a sign-in of its own, which is ended at once. "busy": it couldn't be checked; "tries": too many wrong ones. */
export async function isPasswordOf(email: string, password: string): Promise<boolean | "busy" | "tries"> {
  const { url, publishableKey } = supabaseConfig();
  const once = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const answer = await guarded(email, () => once.auth.signInWithPassword({ email, password }));
  if (answer === "tries") return answer;
  const { error } = answer;
  if (error) return isBusy(error) ? "busy" : false;
  await once.auth.signOut({ scope: "local" });
  return true;
}
