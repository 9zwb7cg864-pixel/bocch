// node --test sqguard.test.mjs。シングルスの相手探し（sq）：同じ人を2つの試合に組まない（12/19）。
// 組まれた直後の6秒・対戦中（試合の始めの登録 rstart と本人の鍵つきの合図 rhb が続く間）は、別のタブ・すぐの探し直しでも別の人と組まない。
// 結果が決まったら、すぐ次の相手を探せる。実際の受け口（ssAcct）を通す。
import test from "node:test";
import assert from "node:assert/strict";
import * as M0 from "./ss_acct.js";

let seq = 0;
let rsN = 0;
async function fixture() {
  const rows = new Map();
  let mod = M0;   // restart()：サーバーの入れかわり（メモリだけ空になり、ストレージは残る）
  let tail = Promise.resolve(), now = Math.floor(Date.parse("2026-12-19T23:00:00+09:00") / 1000) + (seq++) * 7200;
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
  // 1.0.6 のサーバー（12/21）：ランダム対戦は新しい調整の版（bv:1）だけ・ランク戦はレベル5から・試合の登録は組まれた2人（sqLast）だけ。
  // 本物の端末と同じ形にそろえる（このテストは組み合わせの手順ではなく、試合の後の決め方を調べる）
  const pairSeed = (id, op, m) => {
    const p = rows.get("sqLast:" + id), q = rows.get("sqLast:" + op);
    if (p && q && p.op === op && q.op === id && p.code === q.code) return;
    const code = "t" + String(m || "x").slice(0, 10), t = now;
    rows.set("sqLast:" + id, { code, cs: false, t, op }); rows.set("sqLast:" + op, { code, cs: false, t, op: id });
  };
  const adapt = (action, data) => {
    if ((action === "sq" || action === "dq") && data && data.bv === undefined && !data.x && !data.q) data = { ...data, bv: 1 };
    if ((action === "rstart" || (action === "rate" && !data?.solo)) && data?.id && data?.op && !rows.get("rf:" + data.m) && !rows.get("rm:" + data.m)) pairSeed(data.id, data.op, data.m);
    return data;
  };
  const post = async (action, data) => {
    data = adapt(action, data);
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data), headers: { "X-CC": "JP" } });
    const res = await mod.ssAcct({ ctx: { storage }, env: {} }, req, {}, action, now);
    const j = await res.json(); j._s = res.status; return j;
  };
  const user = async () => {
    const { id, sec } = await post("new", {});
    { const ac = rows.get("a:" + id); if (ac) { const pr = (() => { try { return JSON.parse(ac.p?.["ss-prof"] || "{}"); } catch { return {}; } })(); ac.p = { ...(ac.p || {}), "ss-prof": JSON.stringify({ ...pr, lv: Math.max(5, pr.lv | 0) }) }; } }
    const api = (action, data) => post(action, { id, sec, ...data });
    return { id, api, sq: (data = {}) => api("sq", { v: 2, ...data }), hb: (m, s) => post("rhb", { m, id, sec, s, sv: 1, q: 1 }) };
  };
  return { user, post, rows, tick: s => { now += s; }, restart: async () => { mod = await import("./ss_acct.js?restart=" + (++rsN)); } };
}
const mid = () => "sqg" + Math.random().toString(36).slice(2, 12);
// 2人を組ませる（先に並んだ a が受け取る側、b が部屋を作る側）
async function pair(a, b) {
  assert.ok("w" in await a.sq());
  const j = await b.sq(); assert.equal(j.m && j.m.host, 1, "組まれる " + JSON.stringify(j));
  const k = await a.sq(); assert.equal(k.m && k.m.code, j.m.code);
  return j.m.code;
}

test("組まれた直後の6秒は、部屋を作った側がもう一度探しても、別の人と組まない", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user();
  await pair(a, b);
  assert.ok("w" in await c.sq());
  const again = await b.sq();                 // 古い版の2本目の探す流れ・別のタブ
  assert.ok("w" in again && !again.m, "組まない " + JSON.stringify(again));
  assert.ok("w" in await c.sq(), "c も b と組まれない");
  f.tick(3); assert.ok(!(await b.sq()).m);
});

test("受け取った側も、受け取ってから6秒は別の人と組まない", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user();
  await pair(a, b);
  assert.ok("w" in await c.sq());
  const again = await a.sq();
  assert.ok("w" in again && !again.m, JSON.stringify(again));
  assert.ok("w" in await c.sq());
});

test("「やめる」（x）だけでは、組まれた直後の印は消えない", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user();
  await pair(a, b);
  await b.sq({ x: 1 });
  assert.ok("w" in await c.sq());
  assert.ok(!(await b.sq()).m);
});

test("組まれた後、試合が始まらないまま6秒たてば、また組める（相手が来なかった時の探し直し）", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user();
  await pair(a, b);
  f.tick(7);
  assert.ok("w" in await c.sq());
  const j = await b.sq();
  assert.ok(j.m, "組まれる " + JSON.stringify(j));
  assert.equal((await c.sq()).m.code, j.m.code);
});

test("対戦が始まったら（両方の rstart・鍵つきの合図）、ほかのタブから探しても組まない。結果が決まったらすぐ組める", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user(), m = mid();
  await pair(a, b);
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  for (let i = 1; i <= 4; i++) { f.tick(4); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  assert.ok("w" in await c.sq());
  const again = await a.sq();
  assert.ok("w" in again && !again.m, "対戦中は組まない " + JSON.stringify(again));
  assert.ok("w" in await c.sq());
  const ra = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  await b.api("rate", { m, op: a.id, win: false }); await ra;
  const j = await a.sq();
  assert.ok(j.m, "結果が決まればすぐ組める " + JSON.stringify(j));
  assert.equal((await c.sq()).m.code, j.m.code);
});

test("始めの登録（rstart）が届いた時点で、ほかのタブで並んでいた分は列から外れる", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user(), m = mid();
  await pair(a, b);
  f.tick(7);
  assert.ok("w" in await a.sq());              // 別のタブがまた並んだ（組まれた直後の6秒は過ぎた）
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  const j = await c.sq();
  assert.ok("w" in j && !j.m, "対戦を始めた a とは組まない " + JSON.stringify(j));
});

test("合図が15秒より長く止まったら（試合をやめた）、また組める", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user(), m = mid();
  await pair(a, b);
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  f.tick(4); await a.hb(m, [1, 0]);
  f.tick(16);
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok(j.m, JSON.stringify(j));
});

test("鍵なしの合図（ほかの人でも送れる）では対戦中にしない＝相手探しを止められない", async () => {
  const f = await f0(), a = await f.user(), c = await f.user(), m = mid();
  await f.post("rhb", { m, id: a.id, s: [0, 0], sv: 0 });
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok(j.m, JSON.stringify(j));
});

test("途中抜け（rff）で決まった時も、すぐ次の相手を探せる", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user(), m = mid();
  await pair(a, b);
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  for (let i = 1; i <= 3; i++) { f.tick(4); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  for (let t = 0; t < 14; t += 4) { f.tick(4); await a.hb(m, [3, 0]); }   // b が切れた
  const d = await a.api("rff", { m, sc: [3, 0], sv: 1 });
  assert.ok(d.d > 0, JSON.stringify(d));
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok(j.m, JSON.stringify(j));
});

// 途中抜け（rff）で b の負けに決まった試合を作る
async function ffDone(f, a, b, m) {
  await pair(a, b);
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  for (let i = 1; i <= 3; i++) { f.tick(4); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  for (let t = 0; t < 14; t += 4) { f.tick(4); await a.hb(m, [3, 0]); }   // b が切れた
  const d = await a.api("rff", { m, sc: [3, 0], sv: 1 });
  assert.ok(d.d > 0, JSON.stringify(d));
}

test("途中抜け（rff）で決まった後に、その試合の鍵つきの合図や始めの登録が遅れて届いても、対戦中に戻さない", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), c = await f.user(), e = await f.user(), m = mid();
  await ffDone(f, a, b, m);
  f.tick(1); await a.hb(m, [3, 0]); await b.hb(m, [0, 3]);              // 遅れて届いた合図（古いタブから続く合図も同じ）
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });   // 送り直しの登録が遅れて届いた
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok(j.m, "a は次の相手と組める " + JSON.stringify(j));
  assert.equal((await c.sq()).m.code, j.m.code);
  assert.ok("w" in await e.sq());
  const k = await b.sq();
  assert.ok(k.m, "b も次の相手と組める " + JSON.stringify(k));
  assert.equal((await e.sq()).m.code, k.m.code);
});

test("サーバーが入れかわった後（メモリが空）も、途中抜けで決まった試合の合図・登録では対戦中にしない", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), m = mid();
  await ffDone(f, a, b, m);
  await f.restart();
  const c = await f.user();
  f.tick(1); await a.hb(m, [3, 0]); await a.api("rstart", { m, op: b.id, q: 1 });
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok(j.m, JSON.stringify(j));
  assert.equal((await c.sq()).m.code, j.m.code);
});

test("サーバーが入れかわった後も、結果（rate）で決まった試合の合図では対戦中にしない", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), m = mid();
  await pair(a, b);
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  for (let i = 1; i <= 3; i++) { f.tick(4); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  const ra = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  await b.api("rate", { m, op: a.id, win: false }); await ra;
  await f.restart();
  const c = await f.user();
  f.tick(1); await a.hb(m, [11, 3]);
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok(j.m, JSON.stringify(j));
});

test("サーバーが入れかわった後も、結果（rate）で決まった試合の始めの登録（rstart）が遅れて届いても対戦中にしない", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), m = mid();
  await pair(a, b);
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  for (let i = 1; i <= 3; i++) { f.tick(4); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  const ra = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  await b.api("rate", { m, op: a.id, win: false }); await ra;
  await f.restart();
  const c = await f.user();
  f.tick(1); await a.api("rstart", { m, op: b.id, q: 1 });   // 合図より先に、送り直しの登録が届いた
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok(j.m, JSON.stringify(j));
  assert.equal((await c.sq()).m.code, j.m.code);
});

test("結果（rate）で決まった後に遅れた登録（rstart）が届き、そのあとサーバーが入れかわっても、対戦中にしない", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), m = mid();
  await pair(a, b);
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  for (let i = 1; i <= 3; i++) { f.tick(4); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  const ra = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  await b.api("rate", { m, op: a.id, win: false }); await ra;
  f.tick(1); const d = await a.api("rstart", { m, op: b.id, q: 1 });   // 入れかわりの前に、遅れた登録が届く
  assert.equal(d.done, 1, JSON.stringify(d));
  assert.ok(!f.rows.has("rf:" + m), "決まった試合の登録を作り直さない");
  await f.restart();
  f.tick(1); await a.api("rstart", { m, op: b.id, q: 1 });   // 入れかわりの後にも、もう一度届く
  const c = await f.user();
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok(j.m, JSON.stringify(j));
  assert.equal((await c.sq()).m.code, j.m.code);
});

test("サーバーが入れかわった後も、続いている試合は合図で対戦中に戻る（決まっていない試合は今までどおり守る）", async () => {
  const f = await f0(), a = await f.user(), b = await f.user(), m = mid();
  await pair(a, b);
  await b.api("rstart", { m, op: a.id, q: 1 }); await a.api("rstart", { m, op: b.id, q: 1 });
  for (let i = 1; i <= 2; i++) { f.tick(4); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  await f.restart();
  const c = await f.user();
  f.tick(4); await a.hb(m, [3, 0]);
  assert.ok("w" in await c.sq());
  const j = await a.sq();
  assert.ok("w" in j && !j.m, "対戦中は組まない " + JSON.stringify(j));
});

const f0 = fixture;
