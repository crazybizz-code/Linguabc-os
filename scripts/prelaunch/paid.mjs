// One paid run: every call is registered in the staging database before it is
// sent, and none is sent that could take the run above its limit. Used by
// scripts/ai-prelaunch.mjs and scripts/writing-validation.mjs.
import { routeOf } from "../../src/lib/ai/routes.ts";
import { NotRegistered } from "../calibration/ledger.mjs";

/** The most one call can cost: what the run sets aside before it is sent. */
const most = (c) => { const x = routeOf(c.model)?.maxPrice; return Math.max(0.05, x ? (c.input * x.prompt + c.output * x.completion + c.audio * 7) / 1e6 : 0.12); };
export function paidRun(book, max) {
  const run = { spent: 0, calls: 0, models: new Set(), call: async (c) => {
    if (run.spent + most(c) > max) throw new NotRegistered(`$${run.spent.toFixed(4)} spent, the limit is $${max}`);
    const open = await book.start(c.model, c.input, c.output, c.audio);
    run.calls++;
    let x;
    try { x = await c.send(); } catch (e) { run.spent += e?.usage?.cost ?? most(c); await open.finish(e, false); throw e; }
    run.spent += x.usage.cost ?? most(c); run.models.add(x.usage.model); await open.finish(x.usage, true);
    return x.data;
  } };
  return run;
}
