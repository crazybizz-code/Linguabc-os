import { createAdminClient } from "@/lib/supabase/admin";
import { openKey, sealKey } from "@/lib/payments/secret-box";
import { paymeAuthMatches } from "@/lib/payments/payme";

/**
 * Payme Merchant API for one centre (migration 0066). Payme posts JSON-RPC
 * here; the centre pastes this URL into its Payme cashier settings.
 *
 * The key is checked here (Basic auth, "Paycom:<key>") against the centre's
 * stored key, decrypted with PAYMENT_KEYS_SECRET. Everything else, including
 * amounts, states and the payment itself, happens in payme_rpc inside one
 * database transaction. Payme expects HTTP 200 with a JSON-RPC body even for
 * errors. Nothing from the body is logged.
 */
const MAX_BODY = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function rpcError(id: unknown, code: number, en: string, ru: string, uz: string, data?: string) {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message: { en, ru, uz }, ...(data ? { data } : {}) } });
}
const denied = (id: unknown) => rpcError(id, -32504, "Not allowed", "Недостаточно привилегий", "Ruxsat yo'q");

export async function POST(request: Request, ctx: RouteContext<"/api/payme/[center]">) {
  const { center } = await ctx.params;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return rpcError(null, -32600, "Too large", "Слишком большой запрос", "So'rov juda katta");
  const raw = await request.text();
  if (raw.length > MAX_BODY) return rpcError(null, -32600, "Too large", "Слишком большой запрос", "So'rov juda katta");
  let body: { id?: unknown; method?: unknown; params?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return rpcError(null, -32700, "Parse error", "Ошибка разбора JSON", "JSON xatosi");
  }
  const id = body?.id ?? null;
  if (!UUID.test(center)) return denied(id);

  const admin = createAdminClient();
  if (!admin) return rpcError(id, -32400, "Not configured", "Сервис не настроен", "Xizmat sozlanmagan");
  const { data: cfg, error: cfgErr } = await admin.rpc("payme_route_config", { p_center: center });
  if (cfgErr) return rpcError(id, -32400, "System error", "Системная ошибка", "Tizim xatosi");
  const row = Array.isArray(cfg) ? cfg[0] : null;
  const key = row ? openKey(row.key_cipher, center) : null;
  if (!key || !paymeAuthMatches(request.headers.get("authorization"), key)) return denied(id);

  if (typeof body.method !== "string" || typeof body.params !== "object" || body.params === null) {
    return rpcError(id, -32600, "Bad request", "Неверный запрос", "Noto'g'ri so'rov");
  }

  if (body.method === "ChangePassword") {
    const password = (body.params as { password?: unknown }).password;
    if (typeof password !== "string" || password.length < 8 || password.length > 200) {
      return rpcError(id, -32600, "Bad request", "Неверный запрос", "Noto'g'ri so'rov");
    }
    const { error } = await admin.rpc("payme_change_key", { p_center: center, p_key_cipher: sealKey(password, center) });
    if (error) return rpcError(id, -32400, "System error", "Системная ошибка", "Tizim xatosi");
    return Response.json({ jsonrpc: "2.0", id, result: { success: true } });
  }

  const { data, error } = await admin.rpc("payme_rpc", { p_center: center, p_method: body.method, p_params: body.params as never });
  if (error || !data) return rpcError(id, -32400, "System error", "Системная ошибка", "Tizim xatosi");
  return Response.json({ jsonrpc: "2.0", id, ...(data as object) });
}
