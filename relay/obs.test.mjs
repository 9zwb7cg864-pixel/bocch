// 動きの記録（mst・omst、12/27）：相手の画面が測った数字を残す・見る。持ち主の道具は合言葉が要る
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import { digest } from "./security.js";
const CODE = "test-owner-" + Math.random().toString(36).slice(2), ENV = { OWNER_HASH: await digest("ss-owner:" + CODE) };

const NOW = Date.parse("2026-12-27T12:00:00+09:00") / 1000;
function fixture() {
  const rows = new Map();
  const st = { async get(k) { return structuredClone(rows.get(k)); }, async put(k, v) { rows.set(k, structuredClone(v)); }, async delete(k) { return rows.delete(k); },
    async list({ prefix = "", startAfter = "", limit = Infinity } = {}) { const ks = [...rows.keys()].sort().filter(k => k.startsWith(prefix) && k > startAfter); return new Map(ks.slice(0, limit).map(k => [k, structuredClone(rows.get(k))])); },
    transaction(fn) { return fn(st); } };
  const post = async (action, data) => { const r = await ssAcct({ ctx: { storage: st }, env: ENV }, new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) }), {}, action, NOW); return { s: r.status, j: await r.json() }; };
  const setProf = async (id, pr) => { const a = rows.get("a:" + id); a.p = { "ss-prof": JSON.stringify(pr) }; rows.set("a:" + id, a); };
  return { rows, post, setProf };
}


test("mst：相手の番号に残り、同じ人の続けての送り直しは数えない・20件まで・形の違う値は捨てる", async () => {
  const f = fixture(); const A = (await f.post("new", {})).j, B = (await f.post("new", {})).j;
  const r = await f.post("mst", { id: A.id, sec: A.sec, op: B.id, m: "abc12345", o: { n: 20, avm: 0.41, mvm: "x", "bad key": 3, pf: 0.9 }, s: { n: 18 }, x: { v: 1 } });
  assert.equal(r.j.ok, 1);
  const L = f.rows.get("ob:" + B.id); assert.equal(L.length, 1); assert.equal(L[0].by, A.id);
  assert.deepEqual(L[0].o, { n: 20, avm: 0.41, pf: 0.9 });
  assert.equal((await f.post("mst", { id: A.id, sec: A.sec, op: B.id, o: { n: 1 } })).j.ok, 0);
  assert.equal((await f.post("mst", { id: A.id, sec: A.sec, op: A.id, o: { n: 1 } })).s, 400);
  for (let i = 0; i < 45; i++) { const C = (await f.post("new", {})).j; await f.post("mst", { id: C.id, sec: C.sec, op: B.id, o: { n: i } }); }
  assert.equal(f.rows.get("ob:" + B.id).length, 20);
});

test("omst：合言葉なしでは見られない・あれば平均と一覧", async () => {
  const f = fixture(); const A = (await f.post("new", {})).j, B = (await f.post("new", {})).j;
  await f.post("mst", { id: A.id, sec: A.sec, op: B.id, o: { n: 10, avm: 0.5 } });
  assert.notEqual((await f.post("omst", { id: B.id })).s, 200);
  const r = await f.post("omst", { code: CODE, id: B.id });
  assert.equal(r.s, 200); assert.equal(r.j.k, 1); assert.equal(r.j.avg.avm, 0.5);
  const t = await f.post("omst", { code: CODE, top: 5 }); assert.equal(t.s, 200); assert.ok(Array.isArray(t.j.top));
});
