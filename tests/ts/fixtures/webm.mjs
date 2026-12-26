// A WebM made by hand: `n` packets of 60 ms, a header that claims `claimed` ms, and clusters timed `step` ms apart.
export function webm(n, { claimed = 0, step = 60, codec = "A_OPUS", packet = [0x18, 1, 2] } = {}) {
  const el = (id, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length | 0x10000000); return Buffer.concat([Buffer.from(id, "hex"), len, data]); };
  const uint = (x) => { const b = Buffer.alloc(4); b.writeUInt32BE(x); return b; };
  const f64 = Buffer.alloc(8); f64.writeDoubleBE(claimed);
  const parts = [el("1a45dfa3", el("4282", Buffer.from("webm"))), Buffer.from("1853806701ffffffffffffff", "hex"),
    el("1549a966", Buffer.concat([el("2ad7b1", uint(1_000_000)), el("4489", f64)])),
    el("1654ae6b", el("ae", Buffer.concat([el("d7", Buffer.from([1])), el("86", Buffer.from(codec))])))];
  for (let i = 0; i < n; i++) parts.push(el("1f43b675", Buffer.concat([el("e7", uint(i * step)), el("a3", Buffer.from([0x81, 0, 0, 0x80, ...packet]))])));
  return new Uint8Array(Buffer.concat(parts));
}
