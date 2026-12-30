// 12/22：ランク戦で組んでよいレート差の上限（cap）と、様子の記録（sqst）・持ち主の道具（osqb）。カジュアルは今までどおり
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
const code = "testcode";
async function fixture() {
  const rows = new Map(); let now = Math.floor(Date.parse("2026-12-22T12:00:00+09:00") / 1000);
  const st = { async get(k) { return structuredClone(rows.get(k)); }, async put(k, v) { rows.set(k, structuredClone(v)); }, async delete(k) { rows.delete(k); }, async list() { return new Map(); }, transaction: f => f(st) };
  const env = { OWNER_HASH: await digest("ss-owner:" + code) };
  const post = async (action, data) => (await ssAcct({ ctx: { storage: st }, env }, new Request("https://x/", { method: "POST", body: JSON.stringify(data) }), {}, action, now)).json();
  const user = async (rt, q = "sq") => { const { id, sec } = await post("new", {}), a = rows.get("a:" + id); a.p = { "ss-prof": JSON.stringify({ lv: 5 }) }; a.rt = rt; a.drt = rt; a.rs = 1; return { id, go: (d = {}) => post(q, { id, sec, v: 2, bv: 1, ...(q === "dq" ? { g: id, gn: 1, nm: "a" } : {}), ...d }) }; };
  // 全員が2秒おきに呼び、組まれるまでの秒数を返す（組まれなければ -1）
  const run = async (us, sec, d) => { for (let s = 0; s <= sec; s += 2) { for (const u of us) if ((await u.go(d)).m) return s; now += 2; } return -1; };
  const clear = async us => { for (const u of us) await u.go({ x: 1 }); now += 60; };
  return { rows, post, user, run, clear, tick: s => { now += s; } };
}
test("レート差400までは待てば組む。401は何分待っても組まない", async () => {
  const f = await fixture();
  let us = [await f.user(1000), await f.user(1100)]; assert.equal(await f.run(us, 60), 0); await f.clear(us);
  us = [await f.user(1000), await f.user(1300)]; assert.equal(await f.run(us, 60), 18); await f.clear(us);
  us = [await f.user(1000), await f.user(1400)]; assert.equal(await f.run(us, 60), 28); await f.clear(us);
  us = [await f.user(1000), await f.user(1401)]; assert.equal(await f.run(us, 300), -1); await f.clear(us);
});
test("長く待っている人がいても、来たばかりの離れた人とは組まない", async () => {
  const f = await fixture(), a = await f.user(2000), b = await f.user(1200);
  assert.equal(await f.run([a], 120), -1); assert.ok("w" in await b.go()); await f.clear([a, b]);
});
test("2人とも1700以上なら上限なし。片方だけ1700以上なら400まで", async () => {
  const f = await fixture();
  let us = [await f.user(2564), await f.user(1700)]; assert.equal(await f.run(us, 200), 76); await f.clear(us);
  us = [await f.user(2564), await f.user(1699)]; assert.equal(await f.run(us, 300), -1); await f.clear(us);
});
test("カジュアルは今までどおり12秒で誰とでも組む", async () => {
  const f = await fixture(), us = [await f.user(1000), await f.user(2500)];
  assert.equal(await f.run(us, 60, { cs: 1 }), 12); await f.clear(us);
  const s = await f.post("sqst", {}), dy = s.days["2026-12-22"];   // カジュアルはランク戦の記録（s・t）に入れない。12/30 から別の c（組んだ数）にだけ数える
  assert.deepEqual(Object.keys(dy), ["c"]); assert.equal(dy.c.n, 1);
});
test("ダブルスはチームの平均で見る", async () => {
  const f = await fixture();
  let us = []; for (const r of [1000, 1000, 1400, 1400]) us.push(await f.user(r, "dq")); assert.equal(await f.run(us, 60), 28); await f.clear(us);
  us = []; for (const r of [1000, 1000, 1500, 1500]) us.push(await f.user(r, "dq")); assert.equal(await f.run(us, 200), -1); await f.clear(us);
});
test("持ち主はサーバーを入れ替えずに幅を変えられ、前の動きにも戻せる", async () => {
  const f = await fixture(), us = [await f.user(1000), await f.user(1900)];
  assert.equal((await f.post("osqb", { code: "bad", old: 1 })).err, "auth");
  for (const set of [{ cap: -1 }, { cap: "9" }, { x: 1 }, { s: 0 }, { constructor: 1 }]) assert.equal((await f.post("osqb", { code, set })).err, "bad");
  assert.equal(f.rows.has("sqCfg"), false);
  assert.equal(await f.run(us, 60), -1); await f.clear(us);
  assert.deepEqual((await f.post("osqb", { code, old: 1 })).cfg, { b0: 120, s: 40, cap: 0, top: 0, any: 25, fw: 6 });
  assert.equal(await f.run(us, 60), 20); await f.clear(us);
  assert.equal((await f.post("osqb", { code, def: 1 })).cfg.cap, 400);
  assert.equal((await f.post("osqb", { code, set: { cap: 900 } })).cfg.cap, 900);
  assert.equal(await f.run(us, 100), 78); await f.clear(us);
});
test("待った秒数・レート差・やめた人を数え、名前や番号は入れない", async () => {
  const f = await fixture(), a = await f.user(1000), b = await f.user(1300), c = await f.user(3000), d = await f.user(2990);
  await f.run([a, b], 60); await f.run([c, d], 10); f.tick(70);
  const e = await f.user(500); await f.run([e], 20); await f.clear([e]);
  const s = await f.post("sqst", {}), o = s.days["2026-12-22"], sum = x => x.reduce((p, q) => p + q, 0);
  assert.equal(o.s.n, 1); assert.deepEqual(o.s.d, [0, 0, 0, 1, 0, 0, 0]); assert.deepEqual(o.s.w, [0, 0, 2, 0, 0, 0, 0]); assert.equal(sum(o.s.q), 1);
  assert.equal(o.t.n, 1); assert.equal(o.t.d[0], 1);
  assert.ok(f.rows.has("sqst:2026-12-22")); for (const u of [a, b, c, d, e]) assert.ok(!JSON.stringify(s).includes(u.id));
});
