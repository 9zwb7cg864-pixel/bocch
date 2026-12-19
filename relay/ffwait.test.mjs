// node --test ffwait.test.mjs。1対1のランダム対戦の途中抜け（rff）：
// ①片方の「試合を始めた」登録（rstart）が届かなくても、その人の鍵つきの合図が来ていれば申し出で決まる
// ②合図が止まった側がリードしていた／終わりの合図（fin）を送っていた時は、その人の結果を15秒まで待つ（待っても来なければ今までどおり止まった側の負け）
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
  const post = async (action, data) => {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const res = await ssAcct({ ctx: { storage }, env: {} }, req, {}, action, now);
    const j = await res.json(); j._s = res.status; return j;
  };
  const user = async () => {
    const { id, sec } = await post("new", {});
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
  await ra;
  assert.equal(await a.rt(), ra0 - j.d, "a は勝ちの分だけ上がる");
  assert.equal(await b.rt(), rb0 + j.d);
  const again = await a.api("rate", { m, op: b.id, win: true });
  assert.equal(again.d, -j.d, "あとから聞き直した a には決まった勝ちが返る");
});

test("止まった側がリードしていても、15秒たって結果が来なければ今までどおり止まった側の負け", async () => {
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
  await alone(f, b, m, [5, 11], 14);
  assert.equal((await b.api("rff", { m, sc: [5, 11], sv: 0 })).err, "no");
  await alone(f, b, m, [5, 11], 16);
  assert.equal((await b.api("rff", { m, sc: [5, 11], sv: 0 })).err, "no");
  // 前の版のサーバーで登録が作り直されていた時も、申し出では決め直さず、決まった結果を返す
  f.rows.set("rf:" + m, { a: b.id, op: a.id, b: a.id, t: f.now() });
  await alone(f, b, m, [5, 11], 16);
  const j = await b.api("rff", { m, sc: [5, 11], sv: 0 });
  assert.equal(j.d, rb.d, "決まった結果（b の負け）を返す " + JSON.stringify({ d: j.d, err: j.err, wait: j.wait }));
  assert.equal(f.rows.get("rf:" + m).w, undefined, "決め直さない");
  assert.equal(await a.rt(), ra1); assert.equal(await b.rt(), rb1);
});
