// node --test ffwait.test.mjs。1対1のランダム対戦の途中抜け（rff）：
// ①片方の「試合を始めた」登録（rstart）が届かなくても、その人の鍵つきの合図が来ていれば申し出で決まる
// ②合図が止まった側がリードしていた／終わりの合図（fin）を送っていた時は、その人の結果を15秒まで待つ（待っても来なければ相手に加点し、リード側の減点は止める）
// 実際の受け口（ssAcct）を通す。
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";

let seq = 0;
async function fixture() {
  const rows = new Map();
  let tail = Promise.resolve(), now = Math.floor(Date.parse("2026-12-19T20:00:00+09:00") / 1000) + (seq++) * 7200;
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
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const res = await ssAcct({ ctx: { storage }, env: {} }, req, {}, action, now);
    const j = await res.json(); j._s = res.status; return j;
  };
  const user = async () => {
    const { id, sec } = await post("new", {});
    { const ac = rows.get("a:" + id); if (ac) { const pr = (() => { try { return JSON.parse(ac.p?.["ss-prof"] || "{}"); } catch { return {}; } })(); ac.p = { ...(ac.p || {}), "ss-prof": JSON.stringify({ ...pr, lv: Math.max(5, pr.lv | 0) }) }; } }
    const api = (action, data) => post(action, { id, sec, ...data });
    return { id, api, hb: (m, s, extra = {}) => post("rhb", { m, id, sec, s, sv: 1, q: 1, ...extra }), rt: async () => (await api("me", {})).rt };
  };
  return { user, rows, post, tick: s => { now += s; }, now: () => now };
}
const mid = () => "ffw" + Math.random().toString(36).slice(2, 12);
// 片方（u）だけが合図を送り続け、もう片方は黙っている時間（秒）。ふつうの端末は5秒おきに送る
const alone = async (f, u, m, sc, secs) => { for (let t = 0; t < secs; t += 4) { f.tick(Math.min(4, secs - t)); await u.hb(m, sc); } };

test("片方の rstart が届かなくても、その人の鍵つきの合図があれば、相手が切れた時に残った側の勝ちになる（9-0 の件）", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 });          // b の rstart は届かない
  await a.hb(m, [0, 0]); await b.hb(m, [0, 0]);
  assert.equal(f.rows.get("rf:" + m).b, b.id, "b の最初の鍵つきの合図で登録が埋まる");
  for (let i = 1; i <= 9; i++) { f.tick(5); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  await alone(f, a, m, [9, 0], 14);                       // b は 14 秒合図が無い（切れた）
  const j = await a.api("rff", { m, sc: [9, 0], sv: 1 });
  assert.ok(j.d > 0, "a の勝ち: " + JSON.stringify({ d: j.d, err: j.err, wait: j.wait }));
  assert.equal(f.rows.get("rf:" + m).y, "win_stopped");
});

test("rf に登録の続きが無くても、rff の時に相手の鍵つきの合図がメモリにあれば決まる", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await b.hb(m, [0, 0]);                                  // b の合図が、a の rstart より先に届いた（この時は rf が無いので埋まらない）
  await a.api("rstart", { m, op: b.id, q: 1 });
  assert.equal(f.rows.get("rf:" + m).b, undefined);
  f.tick(5); await a.hb(m, [3, 0]); await b.hb(m, [0, 3]);
  await alone(f, a, m, [3, 0], 14);
  const j = await a.api("rff", { m, sc: [3, 0], sv: 1 });
  assert.ok(j.d > 0, JSON.stringify({ d: j.d, err: j.err }));
  assert.equal(f.rows.get("rf:" + m).b, b.id);
});

test("相手の合図がまったく無い（本当に試合をしていた証拠が無い）時は、今までどおり決めない", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 });
  await a.hb(m, [5, 0]); f.tick(20); await a.hb(m, [5, 0]);
  const j = await a.api("rff", { m, sc: [5, 0], sv: 1 });
  assert.equal(j.err, "no");
  assert.equal(j._s, 404);
});

test("鍵なしの合図（古い版）では登録を埋めず、申し出でも決めない", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 });
  await a.hb(m, [0, 0]);
  await f.post("rhb", { m, id: b.id, s: [0, 0], sv: 0 });   // b の鍵なしの合図（だれでも b の番号で送れる）
  assert.equal(f.rows.get("rf:" + m).b, undefined);
  await alone(f, a, m, [4, 0], 14);
  const j = await a.api("rff", { m, sc: [4, 0], sv: 1 });
  assert.equal(j.err, "no");
});

test("止まった側がリードしていた時は、最初の申し出から15秒まで結果を待ち、届いた勝ちで決まる（11-6 の件）", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 1; i <= 8; i++) { f.tick(5); await a.hb(m, [i, Math.min(i, 5)]); await b.hb(m, [Math.min(i, 5), i]); }
  // a は 8-5 でリード。そのあと a の合図がサーバーに届かなくなる（a の端末では試合が進んで勝っている）
  await alone(f, b, m, [5, 8], 13);
  const rb0 = await b.rt(), ra0 = await a.rt();
  const w1 = await b.api("rff", { m, sc: [5, 8], sv: 0 });
  assert.equal(w1.wait, 1, "すぐには決めない");
  await alone(f, b, m, [5, 8], 3); assert.equal((await b.api("rff", { m, sc: [5, 8], sv: 0 })).wait, 1);
  await alone(f, b, m, [5, 8], 3);
  const ra = a.api("rate", { m, op: b.id, win: true });   // a の勝ちの結果が遅れて届く（相手の結果を4秒待つ）
  await new Promise(r => setTimeout(r, 50));
  const j = await b.api("rff", { m, sc: [5, 8], sv: 0 });
  assert.ok(j.d < 0, "b の負け（a の結果どおり）: " + JSON.stringify({ d: j.d, wait: j.wait, why: j.why }));
  assert.equal(f.rows.get("rf:" + m).y, "done_lose");
  assert.equal(j.m, m, "途中抜けの確定結果にも試合番号が付く");
  assert.equal((await ra).m, m, "先に届いた rate の返事にも試合番号が付く");
  assert.equal(await a.rt(), ra0 - j.d, "a は勝ちの分だけ上がる");
  assert.equal(await b.rt(), rb0 + j.d);
  const again = await a.api("rate", { m, op: b.id, win: true });
  assert.equal(again.m, m, "聞き直しても同じ試合番号を返す");
  assert.equal(again.d, -j.d, "あとから聞き直した a には決まった勝ちが返る");
});

test("止まった側がリードしていても、15秒たって結果が来なければ相手に加点する", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 1; i <= 4; i++) { f.tick(5); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  await alone(f, b, m, [0, 4], 13);
  assert.equal((await b.api("rff", { m, sc: [0, 4], sv: 0 })).wait, 1);
  for (let i = 0; i < 4; i++) { await alone(f, b, m, [0, 4], 3); const w = await b.api("rff", { m, sc: [0, 4], sv: 0 }); assert.equal(w.wait, 1, "15秒までは待つ " + i); }
  await alone(f, b, m, [0, 4], 3);
  const j = await b.api("rff", { m, sc: [0, 4], sv: 0 });
  assert.ok(j.d > 0, "b の勝ち: " + JSON.stringify({ d: j.d, wait: j.wait }));
  assert.equal(f.rows.get("rf:" + m).y, "win_stopped");
});

test("止まった側が負けていた時は、今までどおり待たずにすぐ決まる", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 1; i <= 6; i++) { f.tick(5); await a.hb(m, [Math.min(i, 2), i]); await b.hb(m, [i, Math.min(i, 2)]); }
  await alone(f, b, m, [6, 2], 13);
  const j = await b.api("rff", { m, sc: [6, 2], sv: 1 });
  assert.ok(j.d > 0, JSON.stringify({ d: j.d, wait: j.wait }));
  assert.equal(f.rows.get("rf:" + m).y, "win_stopped");
});

test("最後の点で送られた終わりの合図（fin）があれば、同点に見えても結果を待つ", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 1; i <= 10; i++) { f.tick(5); await a.hb(m, [i, i]); await b.hb(m, [i, i]); }
  f.tick(2); await a.hb(m, [10, 10], { fin: 1 });   // a の端末で試合が終わった（点数の動きより先に終わりの合図）
  await alone(f, b, m, [10, 10], 13);
  assert.equal((await b.api("rff", { m, sc: [10, 10], sv: 0 })).wait, 1);
});

test("止まった側が画面を離れていた（away）時は、待たずに今までどおり決まる", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 1; i <= 5; i++) { f.tick(5); await a.hb(m, [i, 0]); await b.hb(m, [0, i]); }
  f.tick(5); await a.hb(m, [5, 0], { aw: 9000 }); await b.hb(m, [0, 5]);
  const j = await b.api("rff", { m, sc: [0, 5], sv: 0 });
  assert.ok(j.d > 0, JSON.stringify({ d: j.d, wait: j.wait }));
  assert.equal(f.rows.get("rf:" + m).y, "win_away");
});

test("結果（rate）で決まった試合は、負けた側が登録を送り直して1人で合図・申し出をしても結果が変わらない", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 1; i <= 11; i++) { f.tick(5); await a.hb(m, [i, Math.min(i, 5)]); await b.hb(m, [Math.min(i, 5), i]); }
  const ra = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  const rb = await b.api("rate", { m, op: a.id, win: false }), d = (await ra).d;
  assert.ok(d > 0 && rb.d === -d, "ふつうに決まる " + JSON.stringify({ d, bd: rb.d }));
  const ra1 = await a.rt(), rb1 = await b.rt();
  const again = await b.api("rstart", { m, op: a.id, q: 1 });   // 負けた側が同じ試合の登録を送り直す
  assert.equal(again.done, 1);
  assert.equal(f.rows.get("rf:" + m), undefined, "決まった試合の登録は作り直さない");
  // 12/21：rate で決まった試合に申し出（rff）が来たら、404 ではなく決まった結果を返す（決め直さない）
  await alone(f, b, m, [5, 11], 14);
  { const j0 = await b.api("rff", { m, sc: [5, 11], sv: 0 }); assert.equal(j0.d, rb.d); assert.equal(j0.win, 0); }
  await alone(f, b, m, [5, 11], 16);
  { const j0 = await b.api("rff", { m, sc: [5, 11], sv: 0 }); assert.equal(j0.d, rb.d); assert.equal(j0.win, 0); }
  { const j0 = await a.api("rff", { m, sc: [11, 5], sv: 1 }); assert.equal(j0.d, d); assert.equal(j0.win, 1); }
  assert.equal(await a.rt(), ra1); assert.equal(await b.rt(), rb1);
  // 前の版のサーバーで登録が作り直されていた時も、申し出では決め直さず、決まった結果を返す
  f.rows.set("rf:" + m, { a: b.id, op: a.id, b: a.id, t: f.now() });
  await alone(f, b, m, [5, 11], 16);
  const j = await b.api("rff", { m, sc: [5, 11], sv: 0 });
  assert.equal(j.d, rb.d, "決まった結果（b の負け）を返す " + JSON.stringify({ d: j.d, err: j.err, wait: j.wait }));
  assert.equal(f.rows.get("rf:" + m).w, undefined, "決め直さない");
  assert.equal(await a.rt(), ra1); assert.equal(await b.rt(), rb1);
});

// 以下、l は判定上の負け側、w は加点側。日ごとの「分からない」保護を使い切った状態でも確かめる。
const dayOf = f => new Date((f.now() + 9 * 3600) * 1000).toISOString().slice(0, 10);
const account = (f, u) => f.rows.get("a:" + u.id);
function checkLoss(f, l, j, guard, doubles = false) {
  const a = account(f, l), prefix = doubles ? "d" : "";
  assert.equal(j.d, guard ? 0 : -16);
  assert.equal(a[prefix + "rt"] || 1000, 1000 + j.d);
  assert.equal(a[prefix + "rl"] | 0, guard ? 0 : 1);
  assert.equal(a[prefix + "rw"] | 0, 0);
  if (guard) {
    assert.ok(j.prot === 1 || j.lg === 1, "点数で守った印（rff は prot:1、rate・rate2 は lg:1）");   // 12/21：rate・rate2 は prot（ランク保護の残り）を数字で上書きしない
    assert.ok(j.why);
    assert.equal(a.lq?.length || 0, 0);
  }
}
function checkCount(f, route, guard) {
  const stats = f.rows.get("ffs:" + dayOf(f)) || {};
  assert.equal(stats["guard_" + route] | 0, guard ? 1 : 0);
}
async function pair(f, l, w, m) {
  await l.api("rstart", { m, op: w.id, q: 1 });
  await w.api("rstart", { m, op: l.id, q: 1 });
}
const routes = ["win_stopped", "win_gap", "win_away", "win_nohb", "lose_gap", "lose_away",
  "done_lose", "done_win", "score", "rate_single_lose", "rate_single_win", "rate_same_away", "rate_same_score", "rate"];
for (const route of routes) for (const guard of [true, false]) {
  test(route + (guard ? " リード側は±0" : " 劣勢なら減点") + "、再送は一度だけ", async () => {
    const f = await fixture(), l = await f.user(), w = await f.user(), m = mid();
    await pair(f, l, w, m);
    const s = guard ? [8, 4] : [4, 8], rev = [...s].reverse();
    account(f, l).dcp = { d: dayOf(f), n: 2 };
    const report = (u, win) => f.rows.set("rm:" + m, { id: u.id, op: u === w ? l.id : w.id, win, t: f.now() });
    const loss = () => l.api("rate", { m, op: w.id, win: false });
    const gain = () => w.api("rate", { m, op: l.id, win: true });
    const ff = () => w.api("rff", { m, sc: rev });
    const self = () => l.api("rff", { m });
    let j;
    if (route.startsWith("rate")) {
      await l.hb(m, route === "rate_single_win" || route === "rate_same_score" ? [4, 8] : s,
        route === "rate_same_away" ? { aw: 9000 } : {});
      // 同じ申告で両者が互いのリードを示すと無効。先に届いた申し出にだけリードが残る場合を作る。
      await w.hb(m, rev);
      if (route === "rate_same_score") {
        assert.equal((await w.api("rff", { m })).wait, 1);
        await w.hb(m, [8, 4]);
      }
      if (route.startsWith("rate_single")) {
        const win = route.endsWith("win");
        report(win ? w : l, win); f.tick(21);
        j = await (win ? gain() : loss());
      } else {
        report(w, !route.startsWith("rate_same"));
        j = await loss();
      }
      assert.equal(f.rows.get("rd:" + m)?.g | 0, +guard);
    } else if (route === "win_nohb") {
      f.rows.set("hs:" + m, { [l.id]: { s, t: f.now() } });
      await w.hb(m, rev);
      assert.equal((await w.api("rff", { m })).wait, 1);
      await alone(f, w, m, [8, 4], 16); j = await ff();
    } else if (route === "score") {
      await w.hb(m, rev); await l.hb(m, s);
      assert.equal((await w.api("rff", { m, sc: [5, 4] })).wait, 1);
      for (let i = 0; i < 4; i++) { f.tick(4); await w.hb(m, [9, 4]); await l.hb(m, [4, 9]); }
      j = await ff();
    } else if (route.startsWith("done")) {
      // done_lose の本人の申し出は相手の1点リード（12/21：同点の時は相手の勝ちをそのまま通さない）。相手の合図にだけ最後の点が残る。
      await w.hb(m, rev); await l.hb(m, route === "done_lose" ? [4, 5] : s);
      if (route === "done_lose") { report(w, true); j = await self(); }
      else { report(l, false); j = await ff(); }
    } else {
      await l.hb(m, s, route.endsWith("away") ? { aw: 9000 } : {});
      await w.hb(m, rev);
      if (route.endsWith("gap") || route === "win_stopped") await alone(f, w, m, rev, 13);
      if (route.endsWith("gap")) await l.hb(m, s);
      const call = route.startsWith("lose") ? self : ff;
      j = await call();
      if (j.wait) {
        for (let i = 0; i < 5; i++) { f.tick(3); await w.hb(m, rev); if (route === "win_gap") await l.hb(m, s); }
        j = await call();
      }
    }
    assert.equal(j.d, route.startsWith("lose") || ["done_lose", "rate", "rate_single_lose", "rate_same_away", "rate_same_score"].includes(route) ? (guard ? 0 : -16) : 16);
    const rf = f.rows.get("rf:" + m);
    if (!route.startsWith("rate")) assert.equal(rf.y, route);
    assert.equal(rf?.g | 0, +guard);
    if (guard || !route.startsWith("rate")) checkLoss(f, l, await self(), guard);
    checkLoss(f, l, await loss(), guard);
    assert.equal((await gain()).d, 16);
    assert.equal(account(f, w).rw, 1);
    assert.equal(account(f, l).dcp.n, 2);
    checkCount(f, route, guard);
  });
}

for (const route of ["rate2", "rate2_single_win", "rate2_single_lose", "dq_leave", "dq_leave_nohb"]) {
  for (const guard of [true, false]) test(route + (guard ? " チームのリードを保護" : " 劣勢なら減点") + "、再送も確認", async () => {
    const f = await fixture(), code = mid().slice(0, 10), m = code + "r1";
    const l = await f.user(), mate = await f.user(), w = await f.user(), other = await f.user();
    const A = [l.id, mate.id], B = [w.id, other.id];
    f.rows.set("dqx:" + code, { t: f.now(), A, B, done: 1, rp: {}, pt: [1, 1] });
    const result = async (u, win) => {
      const j = await u.api("rate2", { code, n: 1, win });
      assert.equal(j.m, m, "再戦の番号には r1 が付く");
      return j;
    };
    const leave = u => u.api("dqff", { code, n: 1 });
    const dq = route.startsWith("dq_leave");
    const s = guard ? [11, 7] : [7, 11];
    if (route === "dq_leave_nohb") {
      await mate.hb(m, s);
      assert.equal((await leave(mate)).wait, 1);
      f.tick(13); await w.hb(m, [...s].reverse());
      assert.equal((await leave(w)).done, 1);
    } else if (dq) {
      await l.hb(m, [7, 11]); await alone(f, w, m, [...s].reverse(), 13);
      assert.equal((await leave(w)).done, 1);
    } else {
      await l.hb(m, [7, 11]); await w.hb(m, route === "rate2_single_win" ? [...s].reverse() : [11, 7]);
      if (route !== "rate2_single_win") f.rows.get("hs:" + m)[other.id] = { s: [...s].reverse(), verified: true, t: f.now() };
      const win = route === "rate2_single_win";
      assert.equal((await result(win ? w : l, win)).wait, 1);
      if (route !== "rate2") f.tick(21);
      if (route === "rate2_single_lose") checkLoss(f, l, await result(l, false), guard, true);
      else assert.equal((await result(w, true)).d, 16);
      const pairs = [...f.rows].find(([k]) => k.startsWith("lbp:"))[1];
      assert.equal(pairs[A.sort().join("+")]?.[6] || 0, guard ? 0 : 1);
    }
    checkLoss(f, l, await result(l, false), guard, true);
    if (dq) {
      assert.equal((await leave(mate)).d, 0);
      assert.equal(account(f, mate).drl | 0, 0);
      assert.equal(account(f, l).lq?.length || 0, !guard && route === "dq_leave" ? 1 : 0);
    } else checkLoss(f, mate, await result(mate, false), guard, true);
    assert.equal(f.rows.get("dqx:" + m).g | 0, +guard);
    for (const u of [w, other]) {
      assert.equal((await result(u, true)).d, 16);
      assert.equal(account(f, u).drw, 1);
    }
    checkCount(f, dq ? "dq_leave" : route, guard);
  });
}

test("最後の1点の直後に切断。10-10は減点し、11-9は同日3回とも保護する", async () => {
  const f = await fixture(), l = await f.user(), w = await f.user();
  for (const guard of [true, true, true, false]) {
    const m = mid(), s = guard ? [11, 9] : [10, 10];
    await pair(f, l, w, m);
    await l.hb(m, [10, 9]); await w.hb(m, [9, 10]);
    f.tick(1); await l.hb(m, s, { fin: 1 });
    await alone(f, w, m, [...s].reverse(), 13);
    assert.equal((await w.api("rff", { m })).wait, 1);
    await alone(f, w, m, [...s].reverse(), 16);
    assert.ok((await w.api("rff", { m })).d > 0);
    const j = await l.api("rff", { m });
    assert.equal(j.prot, +guard);
    assert.equal(guard ? j.d === 0 : j.d < 0, true);
  }
  assert.equal(account(f, l).rl, 1);
  assert.equal(account(f, l).dcp, undefined);
  assert.equal(f.rows.get("ffs:" + dayOf(f)).guard_win_stopped, 3);
});

test("rate の最初の負け申告が待っている間に相手の結果が届いても±0", async () => {
  const f = await fixture(), l = await f.user(), w = await f.user(), m = mid();
  await pair(f, l, w, m);
  await l.hb(m, [11, 5]); await w.hb(m, [5, 11]);
  const pending = l.api("rate", { m, op: w.id, win: false });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal((await w.api("rate", { m, op: l.id, win: true })).d, 16);
  checkLoss(f, l, await pending, true);
  checkCount(f, "rate", true);
});

// 1.0.6 のサーバー（12/21）：単独報告（solo）はレートを動かさない（ranked・referee・lunch のテストで確かめる）。リードの守りの道としては調べない
test.skip("古い版との solo でもリード時は再送を含めて±0", async () => {
  const f = await fixture(), l = await f.user(), m = mid();
  const w = await f.user(); await pair(f, l, w, m);
  await w.hb(m, [3, 5]); await l.hb(m, [5, 3]);
  for (let i = 0; i < 2; i++) checkLoss(f, l, await l.api("rate", { m, solo: 1, win: false }), true);
  checkCount(f, "rate_solo", true);
});

test("最初の合図にだけ残るリードを守る。同点のサーブ判定は従来の1日2回だけ", async () => {
  const f = await fixture(), l = await f.user(), w = await f.user();
  for (let i = 0; i < 4; i++) {
    const m = mid();
    await pair(f, l, w, m);
    await l.hb(m, [10, 10], { sv: 0 }); await w.hb(m, i ? [10, 10] : [9, 11]);
    const call = () => w.api("rff", { m, sc: [10, 10], sv: 1 });
    assert.equal((await call()).wait, 1);
    for (let t = 0; t < 4; t++) { f.tick(4); await l.hb(m, [10, 10], { sv: 0 }); await w.hb(m, [10, 10]); }
    assert.ok((await call()).d > 0);
    const j = await l.api("rff", { m });
    assert.equal(j.prot, i < 3 ? 1 : 0);
    assert.equal(account(f, l).dcp?.n || 0, Math.min(i, 2));
  }
  const stats = f.rows.get("ffs:" + dayOf(f));
  assert.equal(stats.guard_score_serve, 1);
  assert.equal(stats.protect, 2);
  assert.equal(stats.protect_over, 1);
});

// 左は負け判定側の [自分, 相手]、右は勝ち判定側の [自分, 相手]。
const evidence = [
  ["本人だけがリードを申告", [10, 0], [11, 3], false],
  ["相手もリードを確認", [7, 5], [5, 7], true],
  ["相手の点数に1点差", [7, 6], [7, 7], "leave"],
  ["相手の点数に2点差", [7, 6], [8, 7], "leave"],
  ["勝ち側10対9・負け側9対8", [9, 8], [10, 9], "leave"],
  ["切断後に相手が3点加算", [7, 6], [9, 7], false],
  ["差が2点でも本人の得点が不一致", [8, 6], [8, 7], false],
];
for (const route of ["rate", "rff", "solo", "rate2", "dq_leave"]) {
  for (const [label, mine, theirs, expected] of evidence) (route === "solo" ? test.skip : test)(route + " " + label, async () => {   // solo は上の理由で調べない
    const protect = expected === "leave" ? route === "rff" || route === "dq_leave" : expected;
    const f = await fixture(), l = await f.user(), w = await f.user(), m = mid().slice(0, 10);
    const doubles = route === "rate2" || route === "dq_leave";
    if (doubles) {
      const mate = await f.user(), other = await f.user();
      f.rows.set("dqx:" + m, { t: f.now(), A: [l.id, mate.id], B: [w.id, other.id], rp: {} });
    } else await pair(f, l, w, m);
    await l.hb(m, mine, route === "rff" ? { aw: 9000 } : {});
    await w.hb(m, theirs);
    let j;
    if (doubles) {
      if (route === "dq_leave") {
        await alone(f, w, m, theirs, 13);
        assert.equal((await w.api("dqff", { code: m })).done, 1);
      } else assert.equal((await w.api("rate2", { code: m, win: true })).wait, 1);
      j = await l.api("rate2", { code: m, win: false });
    } else if (route === "rff") {
      j = await l.api("rff", { m, sc: mine });
      assert.equal(f.rows.get("rf:" + m).y, "lose_away");
    } else {
      if (route === "rate") f.rows.set("rm:" + m, { id: w.id, op: l.id, win: true, t: f.now() });
      j = await l.api("rate", { m, win: false, op: w.id, solo: route === "solo" });
    }
    const a = account(f, l);
    assert.equal(j.d, protect ? 0 : route === "solo" ? -8 : -16);
    assert.equal(j.prot === 1 || j.lg === 1 ? 1 : 0, +protect);
    assert.equal(a[doubles ? "drt" : "rt"] ?? 1000, 1000 + j.d);
    assert.equal(a[doubles ? "drl" : "rl"] | 0, protect ? 0 : 1);
    checkCount(f, route === "rff" ? "lose_away" : route === "solo" ? "rate_solo" : route, protect);
  });
}

for (const first of [[4, 8], [8, 4], null]) test("rff 勝ち側の最初の合図 " + JSON.stringify(first) + " を固定し、後の sc と合図を除外", async () => {
  const f = await fixture(), l = await f.user(), w = await f.user(), m = mid();
  await pair(f, l, w, m);
  const protect = first?.[0] === 4, later = protect ? [8, 4] : [4, 8];
  await w.hb(m, first);
  assert.equal((await w.api("rff", { m, sc: later })).wait, 1);
  await alone(f, w, m, later, 16);
  assert.equal((await w.api("rff", { m, sc: later })).d, 16);
  checkLoss(f, l, await l.api("rff", { m }), protect);
  checkCount(f, "win_nohb", protect);
});

// 1.0.6 のサーバー（12/21）：単独報告（solo）はレートを動かさない（ranked・referee・lunch のテストで確かめる）。リードの守りの道としては調べない
test.skip("solo 相手の登録がなく本人の控えしかない時は減点", async () => {
  const f = await fixture(), l = await f.user(), m = mid();
  f.rows.set("hs:" + m, { [l.id]: { s: [10, 0], verified: true, t: f.now() } });
  assert.equal((await l.api("rate", { m, solo: 1, win: false })).d, -8);
  checkCount(f, "rate_solo", false);
});

test("相手名義の鍵なしの点数は、その後に点数なしの鍵つき合図が届いても保護に使わない", async () => {
  const f = await fixture(), l = await f.user(), w = await f.user(), m = mid();
  await pair(f, l, w, m);
  await f.post("rhb", { m, id: w.id, s: [0, 10] });
  await w.hb(m, null);
  await l.hb(m, [10, 0], { aw: 9000 });
  checkLoss(f, l, await l.api("rff", { m, sc: [10, 0] }), false);
});

test("rff 最初の申し出時に勝ち側の点数が控えだけに残っていても、その後の更新に影響されない", async () => {
  const f = await fixture(), l = await f.user(), w = await f.user(), m = mid();
  await pair(f, l, w, m);
  f.rows.set("hs:" + m, { [w.id]: { s: [4, 8], verified: true, t: f.now() } });
  assert.equal((await w.api("rff", { m, sc: [9, 8] })).wait, 1);
  await alone(f, w, m, [11, 8], 16);
  assert.equal((await w.api("rff", { m })).d, 16);
  checkLoss(f, l, await l.api("rff", { m }), true);
});

for (const first of [10, 11]) test("dq_leave 初回の勝ち側 " + first + "対9 で2点差の例外を判定する", async () => {
  const f = await fixture(), code = mid().slice(0, 10);
  const l = await f.user(), mate = await f.user(), w = await f.user(), other = await f.user();
  f.rows.set("dqx:" + code, { t: f.now(), A: [l.id, mate.id], B: [w.id, other.id], rp: {} });
  await l.hb(code, [9, 8]); await w.hb(code, [first, 9]);
  assert.equal((await w.api("dqff", { code })).wait, 1);
  await alone(f, w, code, [first === 10 ? 11 : 10, 9], 13);
  assert.equal((await w.api("dqff", { code })).done, 1);
  checkLoss(f, l, await l.api("rate2", { code, win: false }), first === 10, true);
});

for (const same of [true, false]) test((same ? "rate_same" : "rate") + " 先に途中抜けの申し出があっても2点差を許さない", async () => {
  const f = await fixture(), l = await f.user(), w = await f.user(), m = mid();
  await pair(f, l, w, m);
  await l.hb(m, [9, 8]); await w.hb(m, [10, 9]);
  assert.equal((await w.api("rff", { m })).wait, 1);
  if (same) await l.hb(m, [9, 8], { aw: 9000 });
  f.rows.set("rm:" + m, { id: w.id, op: l.id, win: !same, t: f.now() });
  checkLoss(f, l, await l.api("rate", { m, op: w.id, win: false }), false);
});

<<<<<<< HEAD
test("10-10 の同点で相手の「勝った」が先に届いた時は、相手の勝ちのまま、申し出た側は守る負け（12/21 くうさんの件）", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 1; i <= 10; i++) { f.tick(5); await a.hb(m, [i, i]); await b.hb(m, [i, i]); }
  const ra0 = await a.rt(), rb0 = await b.rt();
  const ra = a.api("rate", { m, op: b.id, win: true });   // a は 12-10 で勝ったと送る（b の画面は最後の2点が届かず 10-10・サーブ権あり）
  await new Promise(r => setTimeout(r, 50));
  const j = await b.api("rff", { m, sc: [10, 10], sv: 1 });
  assert.equal(f.rows.get("rf:" + m)?.y, "done_tie");
  assert.equal(j.d, 0); assert.equal(j.prot, 1); assert.equal(j.why, "done");
  assert.equal(await b.rt(), rb0, "b のレートは減らない");
  await ra;
  assert.ok(await a.rt() > ra0, "結果を送った a の勝ちは消えない");
  assert.ok((await a.api("rate", { m, op: b.id, win: true })).d > 0, "a が聞き直しても勝ち");
=======
// 12/21（Codex の指摘）：今の本番（12/20-ref）で決まった試合の記録（loss が無い）に、新しいサーバーへ結果が送り直された時
test("古い形の決まった記録（loss なし）の再送は、普通の負けとして返し、ランク保護の印を付けない", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  f.rows.set("rd:" + m, { t: f.now(), both: true, w: a.id, l: b.id, d: 16 });
  const jb = await b.api("rate", { m, op: a.id, win: false });
  assert.equal(jb.d, -16); assert.ok(!jb.pg, JSON.stringify(jb).slice(0, 120));
  const ja = await a.api("rate", { m, op: b.id, win: true });
  assert.equal(ja.d, 16); assert.ok(!ja.pg);
  const jr = await b.api("rff", { m });
  assert.equal(jr.d, -16); assert.equal(jr.win, 0); assert.ok(!jr.pg);
});
test("古い形の始めの登録（started なし）は、2人目の登録で始めた時刻を残す", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid(), t0 = f.now() - 30;
  f.rows.set("rf:" + m, { a: a.id, op: b.id, t: t0 });
  await b.api("rstart", { m, op: a.id, q: 1 });
  assert.equal(f.rows.get("rf:" + m).started, t0);
  assert.equal(f.rows.get("rf:" + m).b, b.id);
>>>>>>> origin/main
});
