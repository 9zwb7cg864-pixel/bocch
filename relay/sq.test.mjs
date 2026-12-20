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
  const user = async cc => { const { id, sec } = await post("new", {}, cc); return { id, cc, sq: (data = {}) => post("sq", { id, sec, v: 2, ...data }, cc) }; };
  const setRt = (u, rt) => { const a = rows.get("a:" + u.id); a.rt = rt; rows.set("a:" + u.id, a); };
  return { user, setRt, tick: s => { now += s; }, leave: async (...us) => { for (const u of us) await u.sq({ x: 1 }); } };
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

test("ランク戦：レートが1200離れた人とは、すぐには組まれない。待つほど広がり、25秒たてば誰とでも組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("JP");
  f.setRt(a, 800); f.setRt(b, 2000);
  assert.ok("w" in await a.sq());
  assert.ok("w" in await b.sq());
  for (let i = 0; i < 4; i++) { f.tick(5); assert.ok("w" in await a.sq(), "25秒までは組まれない"); assert.ok("w" in await b.sq()); }
  f.tick(5); const j = await a.sq();
  assert.ok(j.m, "25秒で組まれる");
  assert.equal((await b.sq()).m.code, j.m.code);
});

test("ランク戦：レート差200なら、2秒待てば組まれる", async () => {
  const f = await fixture(), a = await f.user("JP"), b = await f.user("JP");
  f.setRt(a, 1000); f.setRt(b, 1200);
  assert.ok("w" in await a.sq());
  assert.ok("w" in await b.sq());
  f.tick(2); const j = await a.sq();
  assert.ok(j.m, "差200は2秒で組まれる");
  assert.equal((await b.sq()).m.code, j.m.code);
});
