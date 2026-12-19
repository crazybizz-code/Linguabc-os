import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { supabaseConfig } from "@/lib/supabase/config";
import { checkSecretKey } from "@/lib/supabase/config-check";

/**
 * Service-role client. Bypasses RLS — use only for the narrow server-side
 * jobs that need it (phone → email lookup at sign-in). Never import from
 * client code; "server-only" makes that a build error. The key must belong
 * to the same project as the checked URL (config-check.ts).
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  const config = supabaseConfig();
  checkSecretKey(key, config);
  return createClient<Database>(config.url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
