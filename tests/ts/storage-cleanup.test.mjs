import test from "node:test";
import assert from "node:assert/strict";
import { cleanStorage } from "../../src/lib/storage-cleanup.ts";

const world = (due, { fail, broken } = {}) => {
  const log = { removed: [], done: [] };
  return { log, deps: {
    rpc: async (fn, a) => (fn === broken ? { data: null, error: { message: "x" } } : fn === "storage_cleanup_find" ? { data: 3, error: null } : fn === "storage_cleanup_due" ? { data: due, error: null } : (log.done.push(...a.p_ids), { data: a.p_ids.length, error: null })),
    remove: async (b, n) => { if (b === fail) return false; log.removed.push(...n.map((x) => `${b}/${x}`)); return true; } } };
};
const rows = [{ id: "1", bucket: "homework-files", name: "a.png" }, { id: "2", bucket: "speaking-answers", name: "b.webm" }, { id: "3", bucket: "library-audio", name: "c.mp3" }];

test("storage cleanup: removes only what the database hands out, and only from the upload buckets", async () => {
  const w = world(rows); assert.deepEqual(await cleanStorage(w.deps), { found: 3, removed: 2 });
  assert.deepEqual(w.log, { removed: ["homework-files/a.png", "speaking-answers/b.webm"], done: ["1", "2"] });
});
test("storage cleanup: off, a failed removal and a database error remove nothing and claim nothing", async () => {
  const off = world([]); assert.deepEqual(await cleanStorage(off.deps), { found: 3, removed: 0 }); assert.deepEqual(off.log.removed, []);
  const f = world(rows, { fail: "homework-files" }); assert.equal((await cleanStorage(f.deps)).removed, 1); assert.deepEqual(f.log.done, ["2"]);
  for (const broken of ["storage_cleanup_find", "storage_cleanup_due"]) { const b = world(rows, { broken }); assert.equal((await cleanStorage(b.deps)).removed, 0); assert.deepEqual(b.log.removed, []); }
});
