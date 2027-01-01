// node --test banqueue.test.mjs。停止中の人は、シングルス・ダブルスの列に並べず、組まれない（1/1）。並んでいる途中で止めても、すぐ列から外れる
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import { digest } from "./security.js";

async function fixture() {
  const rows = new Map(), code = crypto.randomUUID();
  let now = Math.floor(Date.parse("2027-01-01T21:00:00+09:00") / 1000);
  const storage = { get: async k => structuredClone(rows.get(k)), put: async (k, v) => { if (k && typeof k === "object") { for (const [kk, vv] of Object.entries(k)) rows.set(kk, structuredClone(vv)); } else rows.set(k, structuredClone(v)); }, delete: async k => rows.delete(k), list: async () => new Map(), transaction: fn => fn(storage) };
  const obj = { ctx: { storage }, env: { OWNER_HASH: await digest("ss-owner:" + code) }, passStatus: async () => 401 };
  const post = async (action, data) => { const r = await ssAcct(obj, new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data), headers: { "X-CC": "JP" } }), {}, action, now); return { s: r.status, j: await r.json() }; };
  const user = async () => { const { j } = await post("new", {}); rows.get("a:" + j.id).p = { "ss-prof": JSON.stringify({ lv: 9 }) };
    return { id: j.id, sec: j.sec, sq: (d = {}) => post("sq", { id: j.id, sec: j.sec, v: 2, bv: 1, ...d }), dq: (d = {}) => post("dq", { id: j.id, sec: j.sec, bv: 1, ...d }) }; };
  return { rows, code, post, user, tick: s => { now += s; }, obj };
}

test("停止中の人はシングルスの列に並べない・ほかの人と組まれない", async t => {
  const f = await fixture(); t.after(() => clearInterval(f.obj.ssMon?.tkI));
  const a = await f.user(), b = await f.user();
  const ra = f.rows.get("a:" + a.id); ra.ban = { t: 1, why: "試験" }; f.rows.set("a:" + a.id, ra);
  const r1 = await a.sq(); assert.equal(r1.s, 403); assert.equal(r1.j.err, "ban");
  const r2 = await b.sq(); assert.ok("w" in r2.j); assert.ok(!r2.j.m);
  assert.equal((await a.sq({ x: 1 })).j.ok, 1);   // 並ぶのをやめる知らせは通す
  await b.sq({ x: 1 });
});

test("並んでいる途中で止めた人は、すぐ列から外れて組まれない", async t => {
  const f = await fixture(); t.after(() => clearInterval(f.obj.ssMon?.tkI));
  const a = await f.user(), b = await f.user();
  assert.ok("w" in (await a.sq()).j);
  assert.equal((await f.post("oban", { code: f.code, id: a.id, on: 1, why: "試験" })).j.ok, 1);
  const r = await b.sq(); assert.ok(!r.j.m, "止めた人と組まれた"); assert.ok("w" in r.j);
  await b.sq({ x: 1 });
  // 止めていない2人はふつうに組まれる（比べる元）
  const c = await f.user(), d = await f.user();
  assert.ok("w" in (await c.sq()).j); assert.ok((await d.sq()).j.m);
});

test("停止中の人はダブルスの列にも並べない", async t => {
  const f = await fixture(); t.after(() => clearInterval(f.obj.ssMon?.tkI));
  const a = await f.user();
  const ra = f.rows.get("a:" + a.id); ra.ban = { t: 1 }; f.rows.set("a:" + a.id, ra);
  const r = await a.dq({ cs: 1 }); assert.equal(r.s, 403); assert.equal(r.j.err, "ban");
  assert.equal((await a.dq({ x: 1 })).j.ok, 1);   // 並ぶのをやめる知らせは通す
});
