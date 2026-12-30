// node --test sq.test.mjs。シングルスの相手探し（sq）：同じ国の人を先に組み、国がちがう人とはカジュアルは6秒・ランク戦は15秒（12/30〜）待ってから組む。実際の受け口を通す。
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");

async function fixture(env = {}) {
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
    const res = await ssAcct({ ctx: { storage }, env }, req, {}, action, now);
    return res.json();
  };
  const user = async cc => {
    const { id, sec } = await post("new", {}, cc);
    rows.get("a:" + id).p = { "ss-prof": JSON.stringify({ lv: 5 }) };
    return { id, sec, cc, sq: (data = {}) => post("sq", { id, sec, v: 2, bv: 1, ...data }, cc) };
  };
  return { user, post, tick: s => { now += s; }, leave: async (...us) => { for (const u of us) await u.sq({ x: 1 }); } };
}

test("同じ国の人どうしは、すぐ組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("JP");
  assert.ok("w" in await a.sq());
  const j = await b.sq();
  assert.equal(j.m.host, 1);
  assert.equal((await a.sq()).m.code, j.m.code);
});

test("カジュアル：国がちがう人とは、6秒待つまで組まれない。6秒たてば組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("TH"), o = { cs: 1 };
  assert.ok("w" in await a.sq(o));
  assert.ok("w" in await b.sq(o));
  f.tick(2); assert.ok("w" in await a.sq(o)); assert.ok("w" in await b.sq(o));
  f.tick(2); assert.ok("w" in await a.sq(o)); assert.ok("w" in await b.sq(o));
  f.tick(2); const j = await a.sq(o);
  assert.ok(j.m, "6秒で組まれる");
  assert.equal((await b.sq(o)).m.code, j.m.code);
});

test("12/30：ランク戦は、国がちがう人とは15秒待つまで組まれない（6秒では組まない）。15秒たてば組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("TH");
  assert.ok("w" in await a.sq()); assert.ok("w" in await b.sq());
  for (let t = 2; t < 15; t += 2) { f.tick(2); assert.ok("w" in await a.sq(), t + "秒"); assert.ok("w" in await b.sq(), t + "秒"); }
  f.tick(1); const j = await a.sq();   // 15秒
  assert.ok(j.m, "15秒で組まれる");
  assert.equal((await b.sq()).m.code, j.m.code);
});

test("12/30：ランク戦の国ちがいの待ち（fw）は持ち主の道具 osqb で変えられ、前の動き（old）では6秒に戻る", async () => {
  const code = "testcode", f = await fixture({ OWNER_HASH: await sha("ss-owner:" + code) });
  assert.equal((await f.post("osqb", { code })).cfg.fw, 15);
  for (const set of [{ fw: -1 }, { fw: 601 }, { fw: "9" }]) assert.equal((await f.post("osqb", { code, set })).err, "bad");
  assert.equal((await f.post("osqb", { code, set: { fw: 8 } })).cfg.fw, 8);
  assert.equal((await f.post("osqb", { code, old: 1 })).cfg.fw, 6);
  const a = await f.user("JP"), b = await f.user("TH");
  assert.ok("w" in await a.sq()); assert.ok("w" in await b.sq());
  f.tick(2); await a.sq(); await b.sq(); f.tick(2); await a.sq(); await b.sq(); f.tick(2);
  assert.ok((await a.sq()).m, "old なら6秒で組まれる");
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

test("国がちがう人が6秒待っていても、同じ国の人が並んでいればそちらを先に選ぶ（カジュアル）", async () => {
  const f = await fixture(), th = await f.user("TH"), jp = await f.user("JP"), o = { cs: 1 };
  await th.sq(o); f.tick(2); await th.sq(o); f.tick(2);
  assert.ok("w" in await th.sq(o));   // th は4秒待った
  assert.ok("w" in await jp.sq(o));   // jp が並ぶ。th とは国がちがい、まだ6秒たっていない
  f.tick(2);                         // th が6秒待った所で、JP の人が来る（th とも組める時刻）
  const me = await f.user("JP"), j = await me.sq(o);
  assert.ok(j.m);
  assert.equal((await jp.sq(o)).m.code, j.m.code);
  assert.ok("w" in await th.sq(o));
  await f.leave(th);
});

test("国が分からない人（印なし）は、今までどおりだれとでもすぐ組まれる", async () => {
  const f = await fixture(), a = await f.user(""), b = await f.user("TH");
  await a.sq();
  assert.ok((await b.sq()).m);
});

test("調整の版（bv）がちがう人どうしは組まれない。同じ版どうしは組まれる", async () => {
  const f = await fixture({ SS_TEST_NOW: "1", SS_TEST_MIN_BV: "0" }), a = await f.user("JP"), b = await f.user("JP"), c = await f.user("JP");
  assert.ok("w" in await a.sq({ bv: 1 }));
  assert.ok("w" in await b.sq({ bv: 0 }));  // 古い版（bv を送らない）
  const j = await c.sq({ bv: 1 });
  assert.equal(j.m.host, 1);
  assert.equal((await a.sq({ bv: 1 })).m.code, j.m.code);
  f.tick(13);                                // 12秒待って誰とでも、になっても版はまたがない
  assert.ok("w" in await b.sq({ bv: 0 }));
  await f.leave(a, b, c);
});

test("古い版どうしは今まで通り組まれる（SQ_MIN_BV=0 の間）", async () => {
  const f = await fixture({ SS_TEST_NOW: "1", SS_TEST_MIN_BV: "0" }), a = await f.user("JP"), b = await f.user("JP");
  assert.ok("w" in await a.sq({ bv: 0 }));
  assert.equal((await b.sq({ bv: 0 })).m.host, 1);
  await f.leave(a, b);
});

test("組まれた後に、同じアカウントで別の版から受け取りに来ても渡さない", async () => {
  const f = await fixture({ SS_TEST_NOW: "1", SS_TEST_MIN_BV: "0" }), a = await f.user("JP"), b = await f.user("JP");
  assert.ok("w" in await a.sq({ bv: 0 }));
  assert.equal((await b.sq({ bv: 0 })).m.host, 1);
  const j = await a.sq({ bv: 1 });
  assert.ok(!j.m);
  await f.leave(a, b);
});

test("ダブルス：版がちがう2人組は待たせずに err ver を返す。同じ版の4人は組まれる", async () => {
  const f = await fixture({ SS_TEST_NOW: "1", SS_TEST_MIN_BV: "0" }), us = [];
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

test("12/30：国がちがう相手と組んだ数（ランク戦 sf・カジュアル cf）とカジュアルの組んだ数（c）を数える", async () => {
  const f = await fixture();
  const a = await f.user("JP"), b = await f.user("TH");   // ランク戦・国ちがい
  await a.sq(); await b.sq(); for (let t = 0; t < 7; t++) { f.tick(2); await a.sq(); await b.sq(); } f.tick(1);   // ランク戦の国ちがいは15秒（12/30〜）
  const j = await a.sq(); assert.ok(j.m); assert.equal((await b.sq()).m.code, j.m.code);
  const c = await f.user("JP"), d = await f.user("JP");   // カジュアル・同じ国
  await c.sq({ cs: 1 }); const k = await d.sq({ cs: 1 }); assert.ok(k.m);
  const e = await f.user("JP"), g = await f.user("ID");   // カジュアル・国ちがい
  await e.sq({ cs: 1 }); await g.sq({ cs: 1 }); f.tick(3); await e.sq({ cs: 1 }); await g.sq({ cs: 1 }); f.tick(3);
  const m = await e.sq({ cs: 1 }); assert.ok(m.m);
  const s = await f.post("sqst", {}), day = Object.values(s.days).find(x => x.s);
  assert.equal(day.s.n, 1); assert.equal(day.sf.n, 1);   // ランク戦は1組、そのうち国ちがい1組
  assert.equal(day.c.n, 2); assert.equal(day.cf.n, 1);   // カジュアルは2組、そのうち国ちがい1組
});
