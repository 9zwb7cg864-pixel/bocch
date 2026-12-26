// node --test stall.test.mjs。サーバー（ss-v1-acct）が数秒止まった間の合図の空きは、切断の判定に数えない（12/20 20:31〜20:33 の件）
// 実際の受け口（ssAcct）を通す。
import test from "node:test";
import assert from "node:assert/strict";

import { ssAcct, stallNoteForTest } from "./ss_acct.js";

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
const mid = () => "stl" + Math.random().toString(36).slice(2, 12);
const alone = async (f, u, m, sc, secs) => { for (let t = 0; t < secs; t += 4) { f.tick(Math.min(4, secs - t)); await u.hb(m, sc); } };

// a（2-1 でリード）と b が5秒おきに合図。a の合図の間だけ 13 秒あいた（そのうち stall 秒はサーバーが止まっていた）。その直後に b が申し出る
async function run(stall) {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 0; i < 4; i++) { f.tick(5); await a.hb(m, [2, 1]); await b.hb(m, [1, 2]); }
  f.tick(4); await b.hb(m, [1, 2]);
  if (stall) stallNoteForTest(stall * 1000);
  f.tick(9); await a.hb(m, [2, 1]); await b.hb(m, [1, 2]);   // a の合図の間は 13 秒
  const ra0 = await a.rt(), rb0 = await b.rt();
  let j = null;
  for (let t = 0; t < 60; t += 3) {
    j = await b.api("rff", { m, sc: [1, 2], sv: 0 });
    if (!j.wait) break;
    f.tick(3); await a.hb(m, [2, 1]); await b.hb(m, [1, 2]);
  }
  await new Promise(r => setTimeout(r, 30));
  const rf = f.rows.get("rf:" + m);
  return { y: rf && rf.y, j, da: (await a.rt()) - ra0, db: (await b.rt()) - rb0 };
}

test("比べ：サーバーが止まっていなければ、13秒の空きはとぎれと判定し、リード側は±0", async () => {
  const r = await run(0);
  assert.equal(r.y, "win_gap", JSON.stringify(r));
  assert.equal(r.da, 0);
  assert.ok(r.db > 0);
});

test("13秒の空きのうち8秒がサーバーの止まりなら、とぎれたことにしない（リードしていた a は負けない）", async () => {
  const r = await run(8);
  assert.notEqual(r.y, "win_gap", JSON.stringify(r));
  assert.notEqual(r.y, "lose_gap");
  assert.ok(!(r.da < 0), "a は減らない: " + JSON.stringify(r));
});

test("止まりが短い（1秒）時は引いても12秒で、今までどおり", async () => {
  const r = await run(1);
  assert.equal(r.y, "win_gap", JSON.stringify(r));
});

test("止まりを引くのは止まりの後に届いた合図の間だけ（前に止まって、その後に本当に切れた a は負け）", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  stallNoteForTest(8000);                                  // 試合の前半にサーバーが止まった
  for (let i = 0; i < 4; i++) { f.tick(5); await a.hb(m, [2, 1]); await b.hb(m, [1, 2]); }
  await alone(f, b, m, [1, 2], 14);                       // その後 a が 14 秒合図なし（本当に切れた）
  let j = null;
  for (let t = 0; t < 40; t += 3) { j = await b.api("rff", { m, sc: [1, 2], sv: 0 }); if (!j.wait) break; await alone(f, b, m, [1, 2], 3); }
  await new Promise(r => setTimeout(r, 30));
  assert.ok(j.d > 0, "b の勝ち: " + JSON.stringify(j));
  assert.equal(f.rows.get("rf:" + m).y, "win_stopped");
});

test("問い合わせが来ないだけ（時計は動いている）の間は止まりに数えない：35秒だれも来ずに戻っても、合図の止まった人は負け", async () => {
  const f = await fixture(), a = await f.user(), b = await f.user(), m = mid();
  await a.api("rstart", { m, op: b.id, q: 1 }); await b.api("rstart", { m, op: a.id, q: 1 });
  for (let i = 0; i < 4; i++) { f.tick(5); await a.hb(m, [2, 1]); await b.hb(m, [1, 2]); }
  await new Promise(r => setTimeout(r, 2200));            // 本当の時計で2秒あまり、だれも来ない（時計は動いている）
  await alone(f, b, m, [1, 2], 14);                       // a は 14 秒合図なし
  let j = null;
  for (let t = 0; t < 40; t += 3) { j = await b.api("rff", { m, sc: [1, 2], sv: 0 }); if (!j.wait) break; await alone(f, b, m, [1, 2], 3); }
  await new Promise(r => setTimeout(r, 30));
  assert.ok(j.d > 0, "b の勝ち: " + JSON.stringify(j));
  assert.equal(f.rows.get("rf:" + m).y, "win_stopped");
});
