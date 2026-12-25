// 12/25：バトル履歴の出し入れ（rhget/rhput）は同時に2件まで。こえた分は 503（中身を読まない）、終われば数が戻る
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, hvForTest } from "./ss_acct.js";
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
