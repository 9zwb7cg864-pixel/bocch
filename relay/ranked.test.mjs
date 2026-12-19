import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { ssAcct } from "./ss_acct.js";

const hook = registerHooks({ resolve(s, c, next) {
  return s === "cloudflare:workers" ? { shortCircuit: true, url: "data:text/javascript,export class DurableObject {}" } : next(s, c);
} });
const { Topic } = await import("./worker.js");
hook.deregister();

function fixture(t) {
  let now = Date.parse("2026-12-19T12:00:00+09:00") / 1000;
  const rows = new Map();
  const storage = {
    get: async k => structuredClone(rows.get(k)),
    put: async (k, v) => rows.set(k, structuredClone(v)),
    delete: async k => rows.delete(k),
    list: async () => new Map(),
    transaction: async fn => fn(storage)
  };
  const obj = Object.assign(Object.create(Topic.prototype), { ctx: { storage }, env: {} });
  t.after(() => clearInterval(obj.ssMon?.tkI));
  const post = async (action, data) => {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    return (await ssAcct(obj, req, {}, action, now)).json();
  };
  const user = async (lv = 5) => {
    const { id, sec } = await post("new", {});
    const read = () => storage.get("a:" + id);
    const api = (action, data) => post(action, { id, sec, ...data });
    const profile = { lv, games: 10, wins: 3, coin: 50, xp: 0, ms: { list: [{ id: "mt", p: 0 }] } };
    const p = pr => ({ "ss-prof": JSON.stringify(pr) });
    const a = await read();
    Object.assign(a, { p: p(profile), rt: 1100, drt: 1100, cl: id, cww: { wk: "2026-12-19", cid: id, n: 0 } });
    await storage.put("a:" + id, a);
    await storage.put("cl:" + id, { mem: [{ id, t: 1 }] });
    const save = (m, win, dv = "device1") => api("save", { m, bs: p(profile), dv, nq: 1, p: p({ ...profile, games: 11, wins: 3 + win,
      coin: win ? 80 : 60, xp: win ? 72 : 32, ms: { list: [{ id: "mt", p: 1 }] } }) });
    return { id, api, read, save };
  };
  const modes = async () => {
    const stats = Object.assign(Object.create(Topic.prototype), { ctx: { storage }, passStatus: async () => 200,
      env: { TOPIC: { idFromName: s => s, get: () => obj } } });
    return (await (await stats.statView(new Request("https://relay/ss-v1-stats/view"), {})).json()).modes;
  };
  return { user, modes, rows, tick: s => { now += s; } };
}

async function singles(f, casual) {
  const a = await f.user(), b = await f.user();
  const q = casual ? { v: 2, cs: 1 } : { v: 2 };
  assert.equal((await a.api("sq", q)).w, 1);
  const { code } = (await b.api("sq", q)).m;
  assert.equal((await a.api("sq", q)).m.code, code);
  const m = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  for (const [u, op] of [[a, b], [b, a]]) await u.api("rstart", { m, op: op.id, cs: +!casual });
  return { a, b, m };
}

async function doubles(f, casual) {
  const players = [], seats = [];
  for (let i = 0; i < 4; i++) players.push(await f.user());
  const q = i => players[i].api("dq", { gn: 2, g: "team" + (i >> 1), ...(casual ? { cs: 1 } : {}) });
  for (const i of [0, 1, 2]) assert.equal((await q(i)).w, i + 1);
  let code;
  for (const i of [3, 0, 1, 2]) {
    const { m } = await q(i);
    code ||= m.code;
    assert.equal(m.code, code);
    seats[m.seat] = players[i];
  }
  return { seats, code };
}

async function progress(f, u, m, win, points, flakes) {
  const eligible = win !== null;
  assert.deepEqual(await u.api("matchReward", { m }), eligible ? { reward: 1, win } : { reward: 0 });
  const reply = await u.save(m, win);
  if (eligible) {
    assert.equal(reply.ok, 1);
    assert.deepEqual(await u.api("matchReward", { m }), { reward: 0 });
    assert.equal((await u.save(m, win, "device2")).mg, 1);
  } else assert.equal(reply.err, "match");
  const a = await u.read(), p = JSON.parse(a.p["ss-prof"]);
  assert.deepEqual([p.games, p.ms.list[0].p, p.coin, p.xp], eligible ? [11, 1, win ? 80 : 60, win ? 72 : 32] : [10, 0, 50, 0]);
  assert.equal(f.rows.get("lunch:" + u.id)?.points || 0, points);
  assert.equal(a.xm26?.flakes || 0, flakes);
}

for (const queue of ["sq", "dq"]) {
  test(queue + " は保存済みレベル5から。待ち時間が長くても別の列と組まない", async t => {
    const f = fixture(t), low = await f.user(4), high = await f.user();
    assert.deepEqual(await low.api(queue, { v: 2, lv: 99 }), { err: "lv" });
    const others = queue === "dq" ? [await f.user(), await f.user()] : [];
    for (let i = 0; i < 5; i++) {
      assert.equal((await low.api(queue, { v: 2, cs: 1 })).w, 1);
      for (const u of [high, ...others]) assert.ok((await u.api(queue, { v: 2 })).w);
      f.tick(4);
    }
    for (const u of [low, high, ...others]) await u.api(queue, { x: 1 });
  });
}

for (const casual of [true, false]) {
  const name = casual ? "カジュアル" : "旧版のランク戦（結果ではカジュアルと偽る）";
  test("シングルス " + name, async t => {
    const f = fixture(t), { a, b, m } = await singles(f, casual);
    assert.equal((await a.save(m, 1)).err, "wait");
    f.tick(25);
    const first = a.api("rate", { m, win: true, op: b.id, cs: +!casual });
    for (let i = 0; i < 100 && !f.rows.has("rm:" + m); i++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(f.rows.has("rm:" + m));
    const report = { m, win: false, op: a.id, cs: +!casual };
    const second = await b.api("rate", report);
    assert.equal(second.d, casual ? 0 : -16);
    assert.equal((await first).d, casual ? 0 : 16);
    await b.api("rate", report);
    const A = await a.read(), B = await b.read();
    assert.deepEqual([A.rt, B.rt, A.cww.n], casual ? [1100, 1100, 0] : [1116, 1084, 1]);
    await progress(f, a, m, 1, 2, 3);
    await progress(f, b, m, 0, 1, 1);
    assert.deepEqual(await f.modes(), { ランク戦: +!casual, カジュアル: +casual });
  });

  test("ダブルスと再戦 " + name, async t => {
    const f = fixture(t), { seats, code } = await doubles(f, casual);
    for (const n of [0, 1]) {
      const m = n ? code + "r1" : code;
      const each = async (action, data) => {
        for (const [seat, u] of seats.entries()) {
          const win = seat % 2 === 0;
          const j = await u.api(action, { seat, win, m, ...data(win) });
          assert.equal(j.err, undefined);
          if (action === "rate2" && !j.wait) assert.equal(j.d, casual ? 0 : (win ? 1 : -1) * (n ? 15 : 16));
        }
      };
      await each("lunchStart", () => ({ mode: "dq", mask: 15 }));
      f.tick(5);
      await each("lunchPlay", () => ({ sc: [2, 2] }));
      f.tick(20);
      await each("lunchEnd", win => ({ sc: win ? [11, 6] : [6, 11] }));
      await each("rate2", () => ({ code, n, cs: +!casual }));
    }
    for (const [seat, u] of seats.entries()) {
      const win = 1 - seat % 2, a = await u.read();
      assert.equal(a.drt, casual ? 1100 : win ? 1131 : 1069);
      assert.equal(a.cww.n, casual ? 0 : 2 * win);
      await progress(f, u, code + "r1", win, win ? 4 : 2, win ? 6 : 2);
    }
    assert.equal([...f.rows.keys()].some(k => k.startsWith("lbp:")), !casual);
    assert.deepEqual(await f.modes(), { ランク戦: casual ? 0 : 2, カジュアル: casual ? 2 : 0 });
  });
}

test("シングルスの途中抜けは勝者だけに加算。再申告でも一度だけ", async t => {
  const f = fixture(t), { a, b, m } = await singles(f, true);
  await b.api("rhb", { m, s: [2, 3] });
  f.tick(20);
  await a.api("rhb", { m, s: [3, 2] });
  for (let i = 0; i < 2; i++) assert.equal((await a.api("rff", { m })).d, 0);
  await progress(f, a, m, 1, 2, 3);
  await progress(f, b, m, null, 0, 0);
  assert.deepEqual([(await a.read()).rt, (await b.read()).rt, (await a.read()).cww.n], [1100, 1100, 0]);
  assert.equal((await f.modes()).カジュアル, 1);
});

test("ダブルスのホスト離脱は対戦相手2人だけに加算", async t => {
  const f = fixture(t), { seats, code } = await doubles(f, true);
  await seats[0].api("rhb", { m: code, s: [2, 3] });
  f.tick(20);
  await seats[1].api("rhb", { m: code, s: [3, 2] });
  for (const u of seats.slice(1)) assert.equal((await u.api("dqff", { code })).lv, 1);
  for (const [i, u] of seats.entries()) {
    const a = await u.read();
    assert.deepEqual([a.drt, a.cww.n], [1100, 0]);
    await progress(f, u, code, i % 2 ? 1 : null, i % 2 ? 2 : 0, i % 2 ? 3 : 0);
  }
  assert.equal((await f.modes()).カジュアル, 1);
});

test("組んでいない2人の申告では決めない。カジュアルの単独報告でも動かない", async t => {
  const f = fixture(t), { a, m } = await singles(f, true), stranger = await f.user();
  const fake = { m: m + "x", op: stranger.id, win: true };
  for (const action of ["rstart", "rate"]) assert.equal((await a.api(action, fake)).err, "match");
  assert.equal((await a.api("rate", { m, solo: 1, win: true })).d, 0);
  assert.equal((await a.read()).rt, 1100);
  assert.equal(f.rows.has("matchCounts"), false);
});

test("同じ2人がカジュアルで組み直しても前のランク戦の切断判定は変わらない", async t => {
  const f = fixture(t), { a, b, m } = await singles(f, false);
  await b.api("rhb", { m, s: [2, 3] });
  f.tick(20);
  for (const u of [a, b, a]) await u.api("sq", { v: 2, cs: 1 });
  await a.api("rhb", { m, s: [3, 2] });
  assert.equal((await a.api("rff", { m, cs: 1 })).d, 16);
  assert.equal((await b.api("rate", { m, op: a.id, win: false, cs: 1 })).d, -16);
  assert.equal((await a.read()).cww.n, 1);
  await progress(f, b, m, null, 0, 0);
  assert.equal((await f.modes()).ランク戦, 1);
});

test("ダブルスのランク戦でホストが抜けても区分は変わらない", async t => {
  const f = fixture(t), { seats, code } = await doubles(f, false);
  await seats[0].api("rhb", { m: code, s: [2, 3] });
  f.tick(20);
  await seats[1].api("rhb", { m: code, s: [3, 2] });
  assert.equal((await seats[1].api("dqff", { code, cs: 1 })).d, 16);
  assert.equal((await seats[0].read()).drt, 1084);
  assert.equal((await seats[2].read()).drt, 1100);
  await progress(f, seats[0], code, null, 0, 0);
});
