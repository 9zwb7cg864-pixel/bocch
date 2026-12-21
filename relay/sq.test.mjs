// node --test sq.test.mjs。シングルスの相手探し（sq）：同じ国の人を先に組み、国がちがう人とは6秒待ってから組む。実際の受け口を通す。
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";

async function fixture() {
  const rows = new Map();
  let tail = Promise.resolve(), now = Math.floor(Date.parse("2026-12-19T12:00:00+09:00") / 1000);
  const storage = {
    async get(k) { return structuredClone(rows.get(k)); },
    async put(k, v) { rows.set(k, structuredClone(v)); },
    async delete(k) { rows.delete(k); },
    async list() { return new Map(); },
    transaction(fn) {
      const p = tail.then(async () => {
        const before = new Map(rows);
        try { return await fn(storage); }
        catch (e) { rows.clear(); for (const [k, v] of before) rows.set(k, v); throw e; }
      });
      tail = p.catch(() => {});
      return p;
    }
  };
  const post = async (action, data, cc) => {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data), headers: cc ? { "X-CC": cc } : {} });
    const res = await ssAcct({ ctx: { storage }, env: {} }, req, {}, action, now);
    return res.json();
  };
  const user = async cc => { const { id, sec } = await post("new", {}, cc); return { id, sec, cc, sq: (data = {}) => post("sq", { id, sec, v: 2, ...data }, cc) }; };
  return { user, post, tick: s => { now += s; }, leave: async (...us) => { for (const u of us) await u.sq({ x: 1 }); } };
}

test("同じ国の人どうしは、すぐ組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("JP");
  assert.ok("w" in await a.sq());
  const j = await b.sq();
  assert.equal(j.m.host, 1);
  assert.equal((await a.sq()).m.code, j.m.code);
});

test("国がちがう人とは、6秒待つまで組まれない。6秒たてば組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("TH");
  assert.ok("w" in await a.sq());
  assert.ok("w" in await b.sq());
  f.tick(2); assert.ok("w" in await a.sq()); assert.ok("w" in await b.sq());
  f.tick(2); assert.ok("w" in await a.sq()); assert.ok("w" in await b.sq());
  f.tick(2); const j = await a.sq();
  assert.ok(j.m, "6秒で組まれる");
  assert.equal((await b.sq()).m.code, j.m.code);
});

test("国がちがう人が先に待っていても、同じ国の人が来たらそちらと組む", async () => {
  const f = await fixture(), th = await f.user("TH"), a = await f.user("JP");
  await th.sq(); await a.sq();
  f.tick(1.8); await th.sq(); await a.sq();
  const b = await f.user("JP"), j = await b.sq();
  assert.ok(j.m);
  assert.equal((await a.sq()).m.code, j.m.code);
  assert.ok("w" in await th.sq());
  await f.leave(th);
});

test("国がちがう人が6秒待っていても、同じ国の人が並んでいればそちらを先に選ぶ", async () => {
  const f = await fixture(), th = await f.user("TH"), jp = await f.user("JP");
  await th.sq(); f.tick(2); await th.sq(); f.tick(2);
  assert.ok("w" in await th.sq());   // th は4秒待った
  assert.ok("w" in await jp.sq());   // jp が並ぶ。th とは国がちがい、まだ6秒たっていない
  f.tick(2);                         // th が6秒待った所で、JP の人が来る（th とも組める時刻）
  const me = await f.user("JP"), j = await me.sq();
  assert.ok(j.m);
  assert.equal((await jp.sq()).m.code, j.m.code);
  assert.ok("w" in await th.sq());
  await f.leave(th);
});

test("国が分からない人（印なし）は、今までどおりだれとでもすぐ組まれる", async () => {
  const f = await fixture(), a = await f.user(""), b = await f.user("TH");
  await a.sq();
  assert.ok((await b.sq()).m);
});

test("調整の版（bv）がちがう人どうしは組まれない。同じ版どうしは組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("JP"), c = await f.user("JP");
  assert.ok("w" in await a.sq({ bv: 1 }));
  assert.ok("w" in await b.sq());           // 古い版（bv を送らない）
  const j = await c.sq({ bv: 1 });
  assert.equal(j.m.host, 1);
  assert.equal((await a.sq({ bv: 1 })).m.code, j.m.code);
  f.tick(13);                                // 12秒待って誰とでも、になっても版はまたがない
  assert.ok("w" in await b.sq());
  await f.leave(a, b, c);
});

test("古い版どうしは今まで通り組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("JP");
  assert.ok("w" in await a.sq());
  assert.equal((await b.sq()).m.host, 1);
  await f.leave(a, b);
});

test("組まれた後に、同じアカウントで別の版から受け取りに来ても渡さない", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("JP");
  assert.ok("w" in await a.sq());
  assert.equal((await b.sq()).m.host, 1);
  const j = await a.sq({ bv: 1 });
  assert.ok(!j.m);
  assert.ok((await a.sq()).m, "組まれた版（古い版）の側は、あとから受け取れる");
  await f.leave(a, b);
});

test("ダブルス：版がちがう2人組は待たせずに err ver を返す。同じ版の4人は組まれる", async () => {
  const f = await fixture(), us = [];
  for (let i = 0; i < 6; i++) us.push(await f.user("JP"));
  const dq = (u, d) => u.sq.call ? f.post("dq", { id: u.id, sec: u.sec, ...d }) : null;
  const [a, b, c, d, e, g] = us;
  assert.ok(!(await dq(a, { g: "pt1", gn: 2, bv: 1 })).err);
  assert.equal((await dq(b, { g: "pt1", gn: 2 })).err, "ver");
  for (const u of [c, d, e]) assert.ok(!(await dq(u, { bv: 1 })).m);
  const j = await dq(g, { bv: 1 });
  assert.ok(j.m && j.m.code && j.m.bv === undefined);
  for (const u of us) await dq(u, { x: 1 });
});

test("ダブルス：古い版で組まれた人が新しい版で問い合わせても、列に並ばず、古い版の組み合わせは残る", async () => {
  const f = await fixture(), us = [];
  for (let i = 0; i < 7; i++) us.push(await f.user("JP"));
  const dq = (u, d) => f.post("dq", { id: u.id, sec: u.sec, ...d });
  const [a, b, c, d, x, y, z] = us;
  for (const u of [a, b, c]) await dq(u, {});
  const m0 = (await dq(d, {})).m; assert.ok(m0 && m0.code);
  assert.ok(!(await dq(a, { bv: 1 })).m);
  for (const u of [x, y, z]) assert.ok(!(await dq(u, { bv: 1 })).m);
  const ma = (await dq(a, {})).m; assert.equal(ma && ma.code, m0.code);
  for (const u of us) await dq(u, { x: 1 });
});

// 12/21（入れかえの準備）：1.0.6 のアプリが先に出る 23:30〜0時のあいだも、調整の版（bv）がちがう人とは組まない
test("調整の版がちがう人とは組まない。同じ版どうしは組む", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("JP"), c = await f.user("JP");
  assert.ok("w" in await a.sq({ bv: 1 }));
  const old = await b.sq();   // 古い版（bv なし）
  assert.ok(!old.m, "版がちがうので組まない");
  const j = await c.sq({ bv: 1 });
  assert.ok(j.m, "同じ版なら組む");
  assert.equal((await a.sq({ bv: 1 })).m.code, j.m.code);
});
