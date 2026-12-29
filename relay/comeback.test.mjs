// node --test comeback.test.mjs（shutout.test.mjs の作りを写した）。本人確認、試合、保存、開封はすべて実際の受け口を通す。
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";

const midnight = Date.parse("2026-12-18T00:00:00+09:00") / 1000;
const profile = (coin = 20, lv = 1, xp = 30, lxNo) => ({ "ss-prof": JSON.stringify({ coin, lv, xp, games: 2, lxNo }) });

async function fixture(count = 2, env = { SS_GO_EARLY: "1", SS_RANK: "1" }) {
  const rows = new Map();
  let tail = Promise.resolve(), now = midnight - 7200;
  const storage = {
    async get(k) { return structuredClone(rows.get(k)); },
    async put(k, v) { rows.set(k, structuredClone(v)); },
    async delete(k) { rows.delete(k); },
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
  // 1.0.6 のサーバー（12/21）：シングルスの試合の登録（rstart・rate）は組まれた2人（sqLast）だけ。本物の端末と同じく、組まれた記録を先に置く
  const pairSeed = (id, op, m) => {
    const p = rows.get("sqLast:" + id), q = rows.get("sqLast:" + op);
    if (p && q && p.op === op && q.op === id && p.code === q.code) return;
    const code = "t" + String(m || "x").slice(0, 10);
    rows.set("sqLast:" + id, { code, cs: false, t: now, op }); rows.set("sqLast:" + op, { code, cs: false, t: now, op: id });
  };
  const post = async (action, data, status = 200) => {
    if ((action === "rstart" || (action === "rate" && !data?.solo)) && data?.id && data?.op && !rows.get("rf:" + data.m) && !rows.get("rm:" + data.m)) pairSeed(data.id, data.op, data.m);
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const res = await ssAcct({ ctx: { storage }, env }, req, {}, action, now);
    const j = await res.json();
    assert.equal(res.status, status, action + " " + (j.err || ""));
    return j;
  };
  const users = [];
  for (let i = 0; i < count; i++) {
    const { id, sec } = await post("new", {});
    const api = (action, data, status) => post(action, { id, sec, ...data }, status);
    users.push({ id, api, state: async () => (await api("lunch")).lunch });
  }
  const start = async (mode = "friend", m = "", mask = (1 << count) - 1) => {
    for (const [seat, u] of users.entries()) {
      const j = await u.api("lunchStart", { mode, mask, m, seat });
      if (!m) m = j.m;
      assert.equal(j.m, m);
    }
    now += 8;
    for (const [seat, u] of users.entries()) await u.api("lunchPlay", { m, seat, sc: seat & 1 ? [0, 2] : [2, 0] });
    now += 40;
    return m;
  };
  const end = (m, seat, extra, status) => users[seat].api("lunchEnd", {
    m, seat, sc: seat & 1 ? [7, 11] : [11, 7], win: !(seat & 1), ...extra
  }, status);
  return { users, start, end, storage, setTime: t => { now = t; }, advance: s => { now += s; } };
}

async function rankedPair(a, b) {
  for (const u of [a, b]) {
    await u.api("save", { p: profile(20, 5) });
    await u.api("sq", { v: 2, bv: 1 });
  }
  assert.ok((await a.api("sq", { v: 2, bv: 1 })).m);
}



// 12/29「チョリソー303」さん：ランダムの1対1で 8-10（相手のマッチポイント）から 12-10 で勝っても「大逆転」が付かない。
// 途中の点数（lunchPlay）は最初の2点の時の1回だけで、相手のマッチポイントは届かなかった。合図（rhb）の点数で見る
const fin = (m, seat) => ({ m, seat, sc: seat & 1 ? [10, 12] : [12, 10], win: !(seat & 1) });
const titlesOf = async u => (await u.api("ttl")).titles || [];
async function play(name, beats) {
  const { users: [a, b], start } = await fixture();
  const m = "matchcb" + name + "1234".slice(name.length - 1);
  await rankedPair(a, b);
  await a.api("rstart", { m, op: b.id });
  await b.api("rstart", { m, op: a.id });
  await start("rand", m);
  for (const [u, s] of beats({ a, b })) assert.ok((await u.api("rhb", { m, s, sv: 1, q: 1 })).ok);
  await a.api("lunchEnd", fin(m, 0)); await b.api("lunchEnd", fin(m, 1));
  const first = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  await b.api("rate", { m, op: a.id, win: false });
  await first;
  return { a: await titlesOf(a), b: await titlesOf(b) };
}
test("12/29 ランダムで 8-10 から 12-10：両方の合図に相手のマッチポイントがあれば大逆転が付く", async () => {
  const t = await play("a", ({ a, b }) => [[a, [3, 5]], [b, [5, 3]], [a, [8, 10]], [b, [10, 8]], [a, [12, 10]], [b, [10, 12]]]);
  assert.ok(t.a.includes("comeback")); assert.ok(!t.b.includes("comeback"));
});
test("12/29 くらべ：勝った側の合図だけ（相手の合図にマッチポイントが無い）では付かない", async () => {
  const t = await play("b", ({ a, b }) => [[a, [8, 10]], [b, [5, 3]], [b, [10, 12]]]);
  assert.ok(!t.a.includes("comeback"));
});
test("12/29 くらべ：ずっとリードして 12-10 なら付かない", async () => {
  const t = await play("c", ({ a, b }) => [[a, [10, 8]], [b, [8, 10]], [a, [12, 10]], [b, [10, 12]]]);
  assert.ok(!t.a.includes("comeback")); assert.ok(!t.b.includes("comeback"));
});
test("12/29 くらべ：鍵なしの合図は使わない", async () => {
  const { users: [a, b], start } = await fixture();
  const m = "matchcbd1234";
  await rankedPair(a, b);
  await a.api("rstart", { m, op: b.id }); await b.api("rstart", { m, op: a.id });
  await start("rand", m);
  await a.api("rhb", { m, s: [8, 10], sv: 1, q: 1, sec: "" }); await b.api("rhb", { m, s: [10, 8], sv: 1, q: 1, sec: "" });
  await a.api("lunchEnd", fin(m, 0)); await b.api("lunchEnd", fin(m, 1));
  const first = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  await b.api("rate", { m, op: a.id, win: false });
  await first;
  assert.ok(!(await titlesOf(a)).includes("comeback"));
});
