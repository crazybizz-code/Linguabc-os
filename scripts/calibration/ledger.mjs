// Registers each calibration call in the staging database before it is sent,
// so that the overall AI limit covers it (claim_calibration_ai, 0090).
import { createClient } from "@supabase/supabase-js";
import { PRODUCTION_PROJECT_REF } from "../../src/lib/supabase/config-check.ts";

export class NotRegistered extends Error { name = "NotRegistered"; }

export async function ledger(env = process.env) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL, key = env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY of staging: every calibration call is counted there.");
  if (url.includes(PRODUCTION_PROJECT_REF) || env.NEXT_PUBLIC_APP_STAGE === "production") throw new Error("Calibration never runs against production.");
  const db = createClient(url, key, { auth: { persistSession: false } });
  return {
    /** Throws NotRegistered, and then nothing may be sent. */
    async start(model, input, output, audio) {
      const { data: id, error } = await db.rpc("claim_calibration_ai", { p_model: model, p_max_input: input, p_max_output: output, p_max_audio: audio });
      if (error || typeof id !== "number") throw new NotRegistered(error?.message ?? "the database did not register the call");
      return {
        /** `u`: the usage, or the error the call ended with. What nobody can price stays at its reservation. */
        async finish(u, ok) {
          const usage = u instanceof Error ? u.usage ?? null : u;
          const unknown = usage ? usage.unknown === true : u?.chargeUnknown === true || typeof u?.code !== "string";
          const { error: e } = await db.rpc("finish_ai_usage", { p_id: id, p_model: usage?.model ?? model, p_prompt: usage?.prompt ?? 0, p_completion: usage?.completion ?? 0,
            p_reasoning: usage?.reasoning ?? 0, p_audio: usage?.audio ?? 0, p_provider_cost: usage?.cost ?? null, p_ok: ok, p_charge_unknown: unknown });
          const ref = usage?.ref ?? u?.ref;
          if (unknown && ref) await db.rpc("note_ai_ref", { p_id: id, p_ref: ref });
          if (e) console.error("a call's cost was not recorded; it stays counted at its reservation");
        },
      };
    },
  };
}
