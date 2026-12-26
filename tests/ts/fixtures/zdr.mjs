// OpenRouter's public list of zero-retention hosts, as a stand-in server
// answers it: every route has its strict hosts, at its own highest price.
import { ROUTES, sentParameters } from "../../../src/lib/ai/routes.ts";

export const strictRow = (r, tag, over = {}) => ({ model_id: r.model, tag, safety_retention: false, supported_parameters: sentParameters(r), pricing: { prompt: String(r.maxPrice.prompt / 1e6), completion: String(r.maxPrice.completion / 1e6) }, ...over });
export const zdrRows = () => Object.values(ROUTES).flatMap((r) => (r.hosts ?? ["some-host/zdr"]).map((tag) => strictRow(r, tag)));
/** Answers the list request; false when the request is for something else. */
export function answerZdr(req, res, rows = zdrRows()) {
  if (req.method !== "GET" || !req.url.endsWith("/api/v1/endpoints/zdr")) return false;
  res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ data: rows })); return true;
}
