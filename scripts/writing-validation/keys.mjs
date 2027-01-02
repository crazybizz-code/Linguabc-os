// Free, before the paid run: what OpenRouter itself says about the two keys in
// this terminal. Reads only (GET /key and GET /models/user); no prompt is sent
// and no key is printed.
//   node scripts/writing-validation/keys.mjs
const BASE = process.env.OPENROUTER_BASE_URL || "https://openrouter.ai", MODEL = "openai/gpt-6.1-terra";
const KEYS = { AI_WRITING_EXAM_OPENROUTER_API_KEY: 1.5, AI_HOMEWORK_MARKING_OPENROUTER_API_KEY: 0.5 };
let bad = 0;
const say = (ok, what) => { if (!ok) bad++; console.log(`  ${ok ? "ok    " : "WRONG "} ${what}`); };
if (process.env.AI_WRITING_EXAM_OPENROUTER_API_KEY === process.env.AI_HOMEWORK_MARKING_OPENROUTER_API_KEY) say(false, "the two keys are missing or the same");
for (const [name, max] of Object.entries(KEYS)) {
  console.log(name);
  const key = process.env[name]?.trim();
  if (!key) { say(false, "not set in this terminal"); continue; }
  const get = async (path) => {
    const r = await fetch(`${BASE}/api/v1/${path}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return (await r.json()).data;
  };
  try {
    const k = await get("key"), models = await get("models/user"), zdr = k.data_policy?.zdr_required;
    const open = Object.entries(zdr ?? {}).filter(([, on]) => on !== true).map(([m]) => m);
    console.log(`  key ${k.label}: compare it with the list on openrouter.ai`);
    say(typeof k.limit === "number" && k.limit <= max, `limit $${k.limit}, at most $${max}`);
    say(k.limit_reset == null, `no automatic reset (${k.limit_reset ?? "none"})`);
    say(k.usage === 0, `never used before ($${k.usage} spent, $${k.limit_remaining} left)`);
    say(zdr?.openai === true && !open.length, `zero retention required for every model${open.length ? `, not for: ${open.join(", ")}` : ""}`);
    say(k.data_policy?.paid_model_training_disabled === true && k.data_policy?.free_model_training_disabled === true, "no training on prompts, paid or free");
    say(models.some((m) => m.id === MODEL), `${MODEL} is open to this key under its guardrail`);
  } catch (e) { say(false, `could not be read: ${e.message}`); }
}
console.log(bad ? `${bad} wrong: do not start the paid run.` : "Both keys are as agreed.");
process.exit(bad ? 1 : 0);
