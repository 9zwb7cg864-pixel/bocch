// 12/25：バトル履歴の出し入れ（rhget/rhput）は同時に2件まで。こえた分は 503（中身を読まない）、終われば数が戻る
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, hvForTest, gateForTest } from "./ss_acct.js";
test("rhget/rhput は同時に2件まで・ほかの処理は止めない・終われば戻る", async () => {
  let release; const gate = new Promise(r => { release = r; });
  const st = { get: async k => { await gate; return undefined; }, put: async () => {}, delete: async () => {}, list: async () => new Map(), transaction: async f => f(st) };
  const obj = { ctx: { storage: st }, env: {} }, now = Date.UTC(2026, 11, 25, 8) / 1000;
  const call = a => ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify({ id: "u1", k: "x" }) }), {}, a, now);
  const p1 = call("rhget"), p2 = call("rhput");
  await new Promise(r => setTimeout(r, 20));
  assert.equal(hvForTest().n, 2);
  const r3 = await call("rhget");
  assert.equal(r3.status, 503); assert.equal((await r3.json()).err, "busy");
  assert.equal(hvForTest().shed, 1);
  const pv = call("v2res");   // ほかの処理は数えない
  release(); await Promise.allSettled([p1, p2, pv]);
  assert.equal(hvForTest().n, 0);
  const r4 = await call("rhget"); assert.notEqual(r4.status, 503);
  assert.equal(hvForTest().n, 0);
});
test("大きい中身は処理中の合計が6MBまで・小さい中身は数えない", async () => {
  let release; const gate = new Promise(r => { release = r; });
  const st = { get: async () => undefined, put: async () => {}, delete: async () => {}, list: async () => new Map(), transaction: async f => f(st) };
  const obj = { ctx: { storage: st }, env: {} }, now = Date.UTC(2026, 11, 25, 8) / 1000;
  const call = (a, n) => { const body = new ReadableStream({ async start(c) { await gate; c.enqueue(new TextEncoder().encode("{}")); c.close(); } });
    return ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body, duplex: "half", headers: { "Content-Length": String(n) } }), {}, a, now); };
  const ps = [call("save", 2000000), call("save", 2000000), call("save", 1500000)];
  await new Promise(r => setTimeout(r, 20));
  assert.equal(hvForTest().bytes, 5500000);
  const r = await call("save", 1000000); assert.equal(r.status, 503);
  const small = call("save", 1000);   // 小さい中身は断らない
  release(); const rs = await Promise.all([...ps, small]);
  for (const x of rs) assert.notEqual(x.status, 503);
  assert.equal(hvForTest().bytes, 0);
});
test("同時に48件まで・残りは順番に待って全部通る・rate は待たない", async () => {
  let release; const gate = new Promise(r => { release = r; });
  const st = { get: async () => { await gate; return undefined; }, put: async () => {}, delete: async () => {}, list: async () => new Map(), transaction: async f => f(st) };
  const obj = { ctx: { storage: st }, env: {} }, now = Date.UTC(2026, 11, 25, 8) / 1000;
  const call = a => ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify({ id: "u1", k: "x" }) }), {}, a, now);
  const ps = []; for (let i = 0; i < 200; i++) ps.push(call("me"));
  await new Promise(r => setTimeout(r, 30));
  assert.equal(gateForTest().run, 48); assert.equal(gateForTest().q.length, 152);
  const pr = call("rate"); await new Promise(r => setTimeout(r, 10));
  assert.equal(gateForTest().run, 48);   // rate は列の外
  release(); const rs = await Promise.all([...ps, pr]);
  for (const x of rs) assert.notEqual(x.status, 503);
  assert.equal(gateForTest().run, 0); assert.equal(gateForTest().q.length, 0);
});
