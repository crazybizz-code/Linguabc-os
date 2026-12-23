/** Standard JSON Schema → Gemini's OpenAPI-style schema (upper-case type names). */
export function toGoogleSchema(s: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "additionalProperties") continue;
    if (k === "type" && typeof v === "string") out.type = v.toUpperCase();
    else if (k === "type" && Array.isArray(v)) {   // ["number", "null"] is NUMBER + nullable here
      out.type = String(v.find((t) => t !== "null")).toUpperCase();
      if (v.includes("null")) out.nullable = true;
    }
    else if (k === "properties" && v && typeof v === "object")
      out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, toGoogleSchema(pv as Record<string, unknown>)]));
    else if (k === "items" && v && typeof v === "object") out.items = toGoogleSchema(v as Record<string, unknown>);
    else out[k] = v;
  }
  return out;
}
