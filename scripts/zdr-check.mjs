// Which providers of a model keep nothing at all, by OpenRouter's public list.
// Free: one GET, no key, nothing is sent. Strict means on the list AND not
// "Safety Retention" (which may keep prompts to look for abuse).
//   node scripts/zdr-check.mjs google/gemini-3.7-flash mistralai/voxtral-small-24b-2507
// Exit code 1 when a model has no strict provider.
const models = process.argv.slice(2);
if (!models.length) { console.error("Name one or more models, e.g. openai/gpt-6.1-terra"); process.exit(2); }
const get = async (path) => { const r = await fetch(`https://openrouter.ai/api/v1/${path}`, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`${path}: ${r.status}`); return (await r.json()).data; };
const [zdr, all] = await Promise.all([get("endpoints/zdr"), get("models")]);
const SENT = ["structured_outputs", "reasoning", "temperature", "max_tokens"];   // what our requests ask for (src/lib/ai/gemini.ts)
const usd = (x) => (x == null ? "-" : `$${+(Number(x) * 1e6).toFixed(4)}`);
let missing = 0;
for (const id of models) {
  const info = all.find((m) => m.id === id), rows = zdr.filter((e) => e.model_id === id), strict = rows.filter((e) => e.safety_retention === false);
  if (!strict.length) missing++;
  console.log(`\n${id}: ${info ? `takes ${info.architecture.input_modalities.join(", ")}` : "not in the model list"}${info?.expiration_date ? `; RETIRES ${info.expiration_date}` : ""}`);
  console.log(strict.length ? "  strict zero retention:" : `  NO strict provider${rows.length ? ` (${rows.length} with Safety Retention only)` : ""}`);
  for (const e of strict) console.log(`    ${e.tag}: in ${usd(e.pricing.prompt)}, out ${usd(e.pricing.completion)}, audio ${usd(e.pricing.audio)} per million; does not list: ${SENT.filter((p) => !e.supported_parameters.includes(p)).join(", ") || "nothing"}`);
}
process.exit(missing ? 1 : 0);
