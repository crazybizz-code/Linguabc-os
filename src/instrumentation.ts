import type { Instrumentation } from "next";
import { errorAlertText, sendAlert, shouldAlert } from "@/lib/ops/alert";

/**
 * Server errors go to the ops Telegram chat (ALERT_CHAT_ID), at most once per
 * page per 10 minutes per server instance. Only the page, kind and digest are
 * sent (see src/lib/ops/alert.ts). Without ALERT_CHAT_ID nothing is sent.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const chat = process.env.ALERT_CHAT_ID;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!chat || !token) return;
  // a redirect or notFound() is not an error
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  if (digest && /^NEXT_(REDIRECT|HTTP_ERROR_FALLBACK|NOT_FOUND)/.test(digest)) return;
  if (!shouldAlert(context.routePath ?? "?")) return;
  await sendAlert(token, chat, errorAlertText({ routePath: context.routePath, routeType: context.routeType, digest, method: request.method }, new Date()));
};
