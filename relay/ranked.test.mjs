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
  const user = async (lv = 5, newer = false) => {
    const { id, sec } = await post("new", {});
    const read = () => storage.get("a:" + id);
    const api = (action, data) => post(action, { id, sec, ...data });
    const profile = { lv, games: 10, wins: 3, coin: 50, xp: 0, ms: { list: [{ id: "mt", p: 0 }] } };
    const p = pr => ({ "ss-prof": JSON.stringify(pr) });
    const a = await read();
    Object.assign(a, { p: p(profile), rt: 1100, drt: 1100, cl: id, cww: { wk: "2026-12-19", cid: id, n: 0 }, t: newer ? a.t : a.t - 86400 });   // ふつうは調整より前からあるアカウント（newer：調整の後に作った）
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
  const protect = (offset = -1) => {
    obj.env.SS_TEST_NOW = "1";
    obj.env.SS_TEST_PROTECT_FROM = now + offset;
  };
  const minBv = n => { obj.env.SS_TEST_NOW = "1"; obj.env.SS_TEST_MIN_BV = n; };
  return { user, modes, rows, protect, minBv, tick: s => { now += s; } };
}

async function singles(f, casual) {
  const a = await f.user(), b = await f.user();
  const q = casual ? { v: 2, bv: 1, cs: 1 } : { v: 2, bv: 1 };
  assert.equal((await a.api("sq", q)).w, 1);
  const { code } = (await b.api("sq", q)).m;
  assert.equal((await a.api("sq", q)).m.code, code);
  const m = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  for (const [u, op] of [[a, b], [b, a]]) await u.api("rstart", { m, op: op.id, cs: +!casual });
  return { a, b, m };
}

async function doubles(f, casual, players = []) {
  const seats = [];
  for (let i = players.length; i < 4; i++) players.push(await f.user());
  const q = i => players[i].api("dq", { gn: 2, bv: 1, g: "team" + (i >> 1), ...(casual ? { cs: 1 } : {}) });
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
    assert.deepEqual(await low.api(queue, { v: 2, bv: 1, lv: 99 }), { err: "lv" });
    f.minBv(0);
    assert.ok("w" in await low.api(queue, { v: 2, lv: 99 }));   // カジュアルを知らない古い版（bv を送らない）は断らない（SQ_MIN_BV=0 の間）
    f.minBv(1);
    await low.api(queue, { x: 1 });
    const others = queue === "dq" ? [await f.user(), await f.user()] : [];
    for (let i = 0; i < 5; i++) {
      assert.equal((await low.api(queue, { v: 2, bv: 1, cs: 1 })).w, 1);
      for (const u of [high, ...others]) assert.ok((await u.api(queue, { v: 2, bv: 1 })).w);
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
    const fr = await first;
    assert.equal(fr.d, casual ? 0 : 16);
    assert.equal(fr.cs, +casual);   // 先に送って待っていた側にも種類を返す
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
  assert.equal((await a.api("rstart", fake)).ok, 1);   // 12/22：列で組んでいない登録は受けるが、相手が同じ番号で登録しないと決めない
  assert.equal((await a.api("rate", fake)).err, "match");
  assert.equal((await a.api("rate", { m: m + "y", op: stranger.id, win: true })).err, "match");   // 登録も無い番号
  assert.equal((await a.api("rate", { m, solo: 1, win: true })).d, 0);
  assert.equal((await a.read()).rt, 1100);
  assert.equal(f.rows.has("matchCounts"), false);
});

test("同じ2人がカジュアルで組み直しても前のランク戦の切断判定は変わらない", async t => {
  const f = fixture(t), { a, b, m } = await singles(f, false);
  await b.api("rhb", { m, s: [2, 3] });
  f.tick(20);
  for (const u of [a, b, a]) await u.api("sq", { v: 2, bv: 1, cs: 1 });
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

async function finishSingles(f, a, b, m) {
  if (!m) {
    m = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    for (const [u, op] of [[a, b], [b, a]]) assert.equal((await u.api("rstart", { m, op: op.id })).ok, 1);
  }
  f.tick(25);
  const report = { m, op: a.id, win: false };
  const first = b.api("rate", report);
  for (let i = 0; i < 100 && !f.rows.has("rm:" + m); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(f.rows.has("rm:" + m));
  const won = await a.api("rate", { m, op: b.id, win: true });
  const lost = await first;
  const retry = await b.api("rate", report);
  assert.equal(retry.d, lost.d);
  assert.deepEqual(retry.prot, lost.prot);
  return { won, lost };
}

test("最初の5敗は減らず勝者は毎回上がる。6試合目は通常。ダブルスは同じ人でも別枠", async t => {
  const f = fixture(t);
  f.protect();
  const { a, b, m } = await singles(f, false);
  for (let i = 1; i <= 6; i++) {
    const before = (await a.read()).rt;
    const { won, lost } = await finishSingles(f, a, b, i === 1 ? m : null);
    assert.ok(won.d > 0);
    assert.equal((await a.read()).rt, before + won.d);
    assert.equal(lost.d, i <= 5 ? 0 : -won.d);
    assert.equal((await b.read()).rt, 1100 + lost.d);
    for (const result of [won, lost]) assert.deepEqual(result.prot, { s: Math.max(0, 5 - i), d: 5 });
  }
  const { seats, code } = await doubles(f, false, [a, b]);
  for (let n = 0; n < 6; n++) {
    f.tick(25);
    for (const [seat, u] of seats.entries()) {
      const win = seat % 2 === 1;
      const report = { code, n, win };
      const before = (await u.read()).drt;
      const j = await u.api("rate2", report);
      if (!seat) assert.equal(j.wait, 1);
      const result = await u.api("rate2", report);
      if (!seat) continue;
      assert.equal(result.prot.d, Math.max(0, 4 - n));
      if (win) assert.ok(result.d > 0);
      else if (n < 5) assert.equal(result.d, 0);
      else assert.ok(result.d < 0);
      if (seat === 1) assert.equal((await u.read()).drt, before + result.d);
    }
    assert.equal((await seats[0].api("rate2", { code, n, win: false })).pg, n < 5 ? 1 : 0);   // 先に送って待っていた側が聞き直しても、保護の印が返る
    for (const u of [a, b]) {
      assert.deepEqual((await u.api("me")).prot, { s: 0, d: Math.max(0, 4 - n) });
      assert.equal((await u.read()).drt === 1100, n < 5);
    }
  }
  f.protect();
  assert.deepEqual((await b.api("me")).prot, { s: 5, d: 5 });
});

test("設定前・開始時刻ちょうどに開始した試合は終了時に保護しない", async t => {
  const f = fixture(t);
  const { a, b, m } = await singles(f, false);
  assert.deepEqual((await a.api("me", { PROTECT_FROM: 1 })).prot, { s: 0, d: 0 });
  f.protect(0);
  const { lost } = await finishSingles(f, a, b, m);
  assert.ok(lost.d < 0);
  assert.deepEqual(lost.prot, { s: 5, d: 5 });
  const { seats, code } = await doubles(f, false);
  f.protect(10);
  await seats[0].api("rate2", { code, win: true });
  await seats[1].api("rate2", { code, win: false });
  await seats[0].api("rhb", { m: code + "r1", s: [0, 0] });
  f.tick(30);
  await seats[0].api("rate2", { code, n: 1, win: true });
  const j = await seats[1].api("rate2", { code, n: 1, win: false });
  assert.ok(j.d < 0);
  assert.equal(j.prot.d, 5);
});

test("カジュアルの勝敗はどちらも保護を消費しない", async t => {
  const f = fixture(t);
  f.protect();
  const { a, b, m } = await singles(f, true);
  await finishSingles(f, a, b, m);
  const { seats, code } = await doubles(f, true, [a, b]);
  for (const [i, u] of seats.entries()) await u.api("rate2", { code, win: i % 2 === 0 });
  for (const u of seats) assert.deepEqual((await u.api("me")).prot, { s: 5, d: 5 });
});

test("途中抜けも1試合。本人の減少は0、相手は上昇。切断判定と保護残数を区別", async t => {
  const f = fixture(t);
  f.protect();
  const { a, b, m } = await singles(f, false);
  await b.api("rhb", { m, s: [2, 3] });
  f.tick(20);
  await a.api("rhb", { m, s: [3, 2] });
  const rw0 = (await a.read()).rw | 0;
  const won = await a.api("rff", { m });
  assert.equal(won.d, 16);
  assert.equal((await a.read()).rw | 0, rw0 + 1);   // 抜けた相手への勝ちも勝ち数に入る
  assert.equal(won.pg, 0);
  assert.equal(won.prot, 0);
  assert.deepEqual(won.rateProt, { s: 4, d: 5 });
  assert.equal((await b.api("rff", { m })).d, 0);
  assert.equal((await b.api("rate", { m, op: a.id, win: false })).d, 0);
  assert.equal((await b.read()).rt, 1100);
  const { seats, code } = await doubles(f, false, [b, a]);
  await seats[0].api("rhb", { m: code, s: [2, 3] });
  f.tick(20);
  await seats[1].api("rhb", { m: code, s: [3, 2] });
  assert.equal((await seats[1].api("dqff", { code })).d, 16);
  assert.equal((await b.api("rate2", { code, win: false })).d, 0);
  assert.equal((await b.read()).drt, 1100);
  assert.deepEqual((await b.api("me")).prot, { s: 4, d: 4 });
  assert.deepEqual((await a.api("me")).prot, { s: 4, d: 5 });
});

// 12/21（1.0.6）：単独報告（solo）はレートも保護の枠も動かさない（同じ試合を、もとの番号の結果と二重に数えられるため）
test("単独報告ではレートも保護の枠も動かない（再送も同じ）", async t => {
  const f = fixture(t);
  f.protect();
  const { a, m } = await singles(f, false);
  const rt0 = (await a.api("me")).rt;
  for (let i = 0; i < 2; i++) {
    const j = await a.api("rate", { m: m + "x", solo: 1, win: false });
    assert.equal(j.d, 0);
    assert.equal(j.pg, undefined);
    assert.deepEqual(j.prot, { s: 5, d: 5 });
  }
  const j = await a.api("rate", { m: m + "y", solo: 1, win: true });
  assert.equal(j.d, 0);
  assert.equal(j.prot.s, 5);
  assert.equal((await a.api("me")).rt, rt0);
});

test("ダブルスで同じチームの2人の残数が違う場合にも個別に保護する", async t => {
  const f = fixture(t);
  f.protect();
  const { seats, code } = await doubles(f, false);
  for (let n = 0; n < 5; n++) {
    await seats[0].api("rate2", { code, n, win: true });
    await seats[1].api("rate2", { code, n, win: false });
  }
  const before = (await seats[0].read()).drt;
  const next = await doubles(f, false, [seats[0]]);
  await seats[0].api("rate2", { code: next.code, win: false });
  await next.seats[1].api("rate2", { code: next.code, win: true });
  assert.ok((await seats[0].read()).drt < before);
  assert.equal((await next.seats[2].read()).drt, 1100);
  assert.equal((await next.seats[2].api("me")).prot.d, 4);
});

test("公開の後（SQ_MIN_BV=1）は、調整前の古い版をランダム対戦に入れない", async t => {
  const f = fixture(t);
  f.minBv(1);
  const old = await f.user(), a = await f.user(), b = await f.user();
  assert.equal((await old.api("sq", { v: 2 })).err, "old");
  assert.equal((await old.api("dq", { gn: 2 })).err, "old");
  assert.equal((await a.api("sq", { v: 2, bv: 1, cs: 1 })).w, 1);
  assert.ok((await b.api("sq", { v: 2, bv: 1, cs: 1 })).m);
});

test("ランク保護中のダブルスでホストが抜けた負けは、レートもランクも減らさない", async t => {
  const f = fixture(t);
  f.protect();
  const { seats, code } = await doubles(f, false);
  await seats[0].api("rhb", { m: code, s: [2, 3], q: 1 });
  f.tick(20);
  await seats[1].api("rhb", { m: code, s: [3, 2] });
  assert.equal((await seats[1].api("dqff", { code })).d, 16);
  assert.equal((await seats[0].read()).drt, 1100);
  assert.ok(!((await seats[0].read()).lq || []).some(x => x.m === code));   // あとでランクを減らす控えを残さない
  const again = await seats[0].api("rate2", { code, win: false });   // 抜けたホストが戻って結果を聞いても、保護の印が返る
  assert.equal(again.d, 0);
  assert.equal(again.pg, 1);
});

test("ランク保護中のシングルスで抜けた負けを rate で聞き直しても、保護の印が返る", async t => {
  const f = fixture(t);
  f.protect();
  const { a, b, m } = await singles(f, false);
  await b.api("rhb", { m, s: [2, 3] });
  f.tick(20);
  await a.api("rhb", { m, s: [3, 2] });
  assert.ok((await a.api("rff", { m })).d > 0);
  const j = await b.api("rate", { m, op: a.id, win: false });
  assert.equal(j.d, 0);
  assert.equal(j.pg, 1);
});

// 12/21：調整の後に作ったアカウントは守らない（わざと負けて別のアカウントのレートを上げる使い方を防ぐ）
test("調整の後に作ったアカウントはランク保護の対象にしない", async t => {
  const f = fixture(t);
  f.protect();
  const a = await f.user(), b = await f.user(5, true);
  assert.deepEqual((await b.api("me")).prot, { s: 0, d: 0 });
  assert.deepEqual((await a.api("me")).prot, { s: 5, d: 5 });
  const q = { v: 2, bv: 1 };
  assert.equal((await a.api("sq", q)).w, 1);
  const { code } = (await b.api("sq", q)).m;
  assert.equal((await a.api("sq", q)).m.code, code);
  const { won, lost } = await finishSingles(f, a, b, null);
  assert.ok(won.d > 0);
  assert.equal(lost.d, -won.d);
  assert.equal((await b.read()).rt, 1100 - won.d);
  assert.equal((await b.read()).rateGuard, undefined);
  assert.deepEqual((await a.api("me")).prot, { s: 4, d: 5 });   // 前からある側はふつうに枠を使う
});

test("列で組んでいない2人（古い待ち合わせ部屋）でも、両方が同じ番号で始めた試合はランク戦として決まる（12/22）", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user();
  const m = "oldroom" + "abcde";
  for (const [u, op] of [[a, b], [b, a]]) assert.equal((await u.api("rstart", { m, op: op.id, q: 1 })).ok, 1);
  f.tick(90);
  const first = a.api("rate", { m, win: true, op: b.id });
  for (let i = 0; i < 100 && !f.rows.has("rm:" + m); i++) await new Promise(resolve => setTimeout(resolve, 5));
  const second = await b.api("rate", { m, win: false, op: a.id });
  assert.equal(second.d, -16);
  assert.equal((await first).d, 16);
  const A = await a.read(), B = await b.read();
  assert.deepEqual([A.rt, A.rw, B.rt, B.rl], [1116, 1, 1084, 1]);
  assert.equal((await f.modes()).ランク戦, 1);
});

test("列で組んでいない試合の途中抜けも、相手が登録していれば決まる・片方だけの登録では決めない（12/22）", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user(), c = await f.user();
  const m = "oldroomffxx1";
  for (const [u, op] of [[a, b], [b, a]]) await u.api("rstart", { m, op: op.id, q: 1 });
  await b.api("rhb", { m, s: [2, 3] });
  f.tick(20);
  await a.api("rhb", { m, s: [3, 2] });
  const r = await a.api("rff", { m });
  assert.ok(r.d > 0, JSON.stringify(r));
  const m2 = "oldroomffxx2";
  await a.api("rstart", { m: m2, op: c.id, q: 1 });
  f.tick(30);
  await a.api("rhb", { m: m2, s: [3, 2] });
  const r2 = await a.api("rff", { m: m2 });
  assert.ok(!(r2.d > 0));
  assert.equal((await c.read()).rt, 1100);
});
