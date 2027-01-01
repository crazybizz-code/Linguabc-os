// node --import: a program believes it talks to PRETEND_HOST and is answered by the local stack (PRETEND_LOCAL). Every other
// address is refused, so nothing of a test can reach a real project. FAULT="what:n" breaks the n-th request of a kind.
import http from "node:http";
import { appendFileSync } from "node:fs";
const HOST = process.env.PRETEND_HOST, LOCAL = process.env.PRETEND_LOCAL, ISS = process.env.PRETEND_ISS ?? `${HOST}/auth/v1`, [fault, nth] = (process.env.FAULT ?? "").split(":"), real = globalThis.fetch;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(LOCAL ?? "")) throw new Error("PRETEND_LOCAL has to be the local stack");
const own = new Map(), seen = {}; const lost = () => Object.assign(new TypeError("fetch failed"), { cause: "test: the connection was lost" }), die = () => process.kill(process.pid, "SIGKILL");
const kindOf = (m, p, body) => (m === "POST" && /^\/storage\/v1\/object\/(library-[a-z]+)\//.test(p) ? "upload" : /\/rpc\/import_library_batch$/.test(p) && JSON.parse(body).p_dry_run === false ? "batch" : /\/rpc\/save_library_/.test(p) ? "save" : /\/rpc\/delete_library_/.test(p) ? "delete" : m === "DELETE" && p.startsWith("/storage/") ? "remove" : null);
/** Half of an upload, then the line is dead. */
const half = (url, headers, body) => new Promise((ok) => { const r = http.request(url, { method: "POST", headers: { ...headers, "content-length": body.length } }); r.on("error", ok); r.write(body.subarray(0, Math.floor(body.length / 2)), () => setTimeout(() => { r.destroy(); ok(); }, 150)); });
globalThis.fetch = async (input, init) => {
  const q = new Request(input, init), u = new URL(q.url); if (u.origin !== HOST) { if (process.env.PRETEND_LOG) appendFileSync(process.env.PRETEND_LOG, `FOREIGN ${u.origin}\n`); throw new Error(`test: ${u.origin} is not reachable`); }
  const headers = Object.fromEntries(q.headers), auth = headers.authorization?.replace(/^Bearer /i, ""); if (own.has(auth)) headers.authorization = `Bearer ${own.get(auth)}`;
  const body = ["GET", "HEAD"].includes(q.method) ? undefined : Buffer.from(await q.arrayBuffer()), to = LOCAL + u.pathname + u.search, kind = kindOf(q.method, u.pathname, body), n = kind && (seen[kind] = (seen[kind] ?? 0) + 1);
  if (process.env.PRETEND_LOG && kind) appendFileSync(process.env.PRETEND_LOG, `${kind} ${n}\n`);
  const now = kind && n === Number(nth);
  if (kind === "upload" && fault === "down" && n >= Number(nth)) throw lost();
  if (now && (fault === "cut-upload" || fault === "kill-upload") && kind === "upload") { await half(to, headers, body); if (fault === "kill-upload") { die(); await new Promise(() => {}); } throw lost(); }
  const r = await real(to, { method: q.method, headers, body, redirect: "manual" });
  if (now && fault === `kill-${kind}-after`) { await r.arrayBuffer(); die(); await new Promise(() => {}); }
  if (now && fault === `lose-${kind}-answer`) { await r.arrayBuffer(); throw lost(); }
  if (/^\/auth\/v1\/(token|factors\/[^/]+\/verify)$/.test(u.pathname) && r.ok) {   // the hosted project signs with its own name
    const j = await r.json(), [h, c, s] = j.access_token.split("."), t = [h, Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(c, "base64url")), iss: ISS })).toString("base64url"), s].join("."); own.set(t, j.access_token);
    return Response.json({ ...j, access_token: t });
  }
  return r;
};
