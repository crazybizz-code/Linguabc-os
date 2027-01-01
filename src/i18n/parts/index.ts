/**
 * Newer features keep their translations in their own file here, both
 * languages side by side, so parallel branches never edit the same lines.
 */
import { speaking } from "./speaking.ts";
import { learning } from "./learning.ts";
import { chat } from "./chat.ts";
import { centre } from "./centre.ts";
import { leadForm } from "./lead-form.ts";
import { library } from "./library.ts";
import { integrity } from "./integrity.ts";
import { latePay } from "./late-pay.ts";
import { portals } from "./portals.ts";
import { homework } from "./homework.ts";
import { limits } from "./limits.ts";
import { logins } from "./logins.ts";

const parts = { ...speaking, ...learning, ...chat, ...centre, ...leadForm, ...library, ...integrity, ...latePay, ...portals, ...homework, ...limits, ...logins };
export const part = (lang: "uz" | "ru"): Record<string, string> =>
  Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v[lang]]));
