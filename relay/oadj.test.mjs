// 12/23：oadj の d:1（ダブルスのレート）と、試合の番号 m での二重の補填の止め
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
test("oadj d:1 はダブルスだけ変え、同じ試合は2回入れない", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => M.delete(k), list: async () => new Map(), transaction: async f => f(st) };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, Date.UTC(2026, 11, 23, 3) / 1000); return { s: r.status, j: await r.json() }; };
  M.set("a:u1", { id: "u1", nm: "SBK", rs: 1, rt: 1408, rw: 10, rl: 5, drt: 1455, drw: 23, drl: 5 });
  const r = await post("oadj", { code, id: "u1", d: 1, rt: 30, rl: -1, m: "q5u3kjzcmx", why: "test" });
  assert.equal(r.s, 200); assert.equal(r.j.d, 1);
  assert.deepEqual(r.j.after, { rt: 1485, rw: 23, rl: 4 });
  const a = M.get("a:u1");
  assert.equal(a.rt, 1408); assert.equal(a.rw, 10); assert.equal(a.rl, 5);   // シングルスは変わらない
  assert.equal(a.drt, 1485); assert.equal(a.drl, 4);
  const lbk = [...M.keys()].find(k => k.startsWith("lbd:")); assert.ok(lbk); assert.equal(M.get(lbk).u1[0], 1485);
  const r2 = await post("oadj", { code, id: "u1", d: 1, rt: 30, rl: -1, m: "q5u3kjzcmx" });
  assert.equal(r2.j.dup, 1); assert.equal(M.get("a:u1").drt, 1485);   // 2回目は入らない
  const r3 = await post("oadj", { code, id: "u1", rt: 5, m: "q5u3kjzcmx" });   // 同じ番号でもシングルスは別
  assert.deepEqual(r3.j.after, { rt: 1413, rw: 10, rl: 5 }); assert.equal(M.get("a:u1").drt, 1485);
  const r4 = await post("oadj", { code, id: "u1", rt: 1 });   // 番号なしは今までどおり何度でも
  assert.equal(r4.j.after.rt, 1414);
  for (let i = 0; i < 25; i++) await post("oadj", { code, id: "u1", rt: 1 });   // 表示用の履歴が流れても
  assert.equal((await post("oadj", { code, id: "u1", d: 1, rt: 30, rl: -1, m: "q5u3kjzcmx" })).j.dup, 1);   // 同じ試合は入らない
  M.set("a:u2", { id: "u2", nm: "Z", rs: 1, drt: 0, drw: 1, drl: 9 });
  assert.equal((await post("oadj", { code, id: "u2", d: 1, rt: 30 })).j.after.rt, 30);   // 0 は 0 のまま足す
});
