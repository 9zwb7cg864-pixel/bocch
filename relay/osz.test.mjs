// 12/25：osz（置き場の大きさと種類ごとの量を見るだけ）
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
test("osz は種類ごとに数え、続きを返し、何も変えない", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const list = async (o = {}) => { const ks = [...M.keys()].sort().filter(k => (!o.prefix || k.startsWith(o.prefix)) && (!o.start || k >= o.start)).slice(0, o.limit || 1e9); return new Map(ks.map(k => [k, c(M.get(k))])); };
  let writes = 0;
  const st = { get: async k => c(M.get(k)), put: async (k, v) => { writes++; M.set(k, c(v)); }, delete: async k => { M.delete(k); }, list, transaction: async f => f(st), sql: { databaseSize: 12345 } };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, Date.UTC(2026, 11, 25, 5) / 1000); return { s: r.status, j: await r.json() }; };
  for (let i = 0; i < 1200; i++) M.set("hd:u" + String(i).padStart(5, "0") + ":20447", { p: { x: "y".repeat(50) }, t: 1798000000 + i });
  for (let i = 0; i < 30; i++) M.set("rd:m" + i, { t: 1797000000 + i });
  M.set("zz", 1);
  assert.equal((await post("osz", { code: "bad" })).s, 401);
  writes = 0;
  const r = await post("osz", { code });
  assert.equal(r.s, 200); assert.equal(r.j.size, 12345);
  assert.equal(r.j.by["hd:"].n, 1200); assert.equal(r.j.by["rd:"].n, 30); assert.equal(r.j.by["(なし)"].n, 1);
  assert.equal(r.j.by["rd:"].t0, 1797000000); assert.equal(r.j.next, "");
  const p = await post("osz", { code, pfx: "rd:" });
  assert.equal(p.j.n, 30); assert.equal(p.j.by["rd:"].n, 30);
  assert.equal(writes, 0);   // 書き込みなし（合言葉が合った時に前の失敗の印を消すだけ）
});
