// node --test shutout.test.mjs（lunch.test.mjs の作りを写した）。本人確認、試合、保存、開封はすべて実際の受け口を通す。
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


// 12/29 huamai さん：ランダムの1対1で 11-0 で勝っても「完封」が付かない。
// 両方のレートの報告が、片方（または両方）の箱の結果（lunchEnd）より先にそろうと、箱の加点だけして試合を閉じ、
// 後から届いた lunchEnd が closed になって、称号（完封・1点差・大逆転・ラケットクラッシャー）の判定が飛んでいた。
const shut = (m, seat) => ({ m, seat, sc: seat & 1 ? [0, 11] : [11, 0], win: !(seat & 1) });
const titlesOf = async u => (await u.api("ttl")).titles || [];
for (const [name, before] of [["勝った側だけ先に送った", [0]], ["負けた側だけ先に送った", [1]], ["どちらもまだ", []]]) {
  test("12/29 ランダムで 11-0：レートが先にそろっても完封が付く（" + name + "）", async () => {
    const { users: [a, b], start } = await fixture();
    const m = "matches" + ("abc"[before.length + before[0] | 0] || "z") + "1234";
    await rankedPair(a, b);
    await a.api("rstart", { m, op: b.id });
    await b.api("rstart", { m, op: a.id });
    await start("rand", m);
    const u = [a, b];
    for (const s of before) await u[s].api("lunchEnd", shut(m, s));
    const first = a.api("rate", { m, op: b.id, win: true });
    await new Promise(r => setTimeout(r, 30));
    await b.api("rate", { m, op: a.id, win: false });
    await first;
    assert.equal((await a.state()).points, 2);   // 箱はレートの確定で入る（今まで通り）
    assert.equal((await b.state()).points, 1);
    for (const s of [0, 1].filter(s => !before.includes(s))) assert.ok(!(await u[s].api("lunchEnd", shut(m, s))).err);
    assert.ok((await titlesOf(a)).includes("shutout"));
    assert.ok(!(await titlesOf(b)).includes("shutout"));
    assert.equal((await a.state()).points, 2);   // 箱を二重に足さない
    assert.equal((await b.state()).points, 1);
    assert.equal((await a.api("lunchEnd", shut(m, 0))).added, 2);   // 再送は同じ答え
  });
}

test("12/29 くらべ：両方の lunchEnd がレートより先なら、今までも完封が付く", async () => {
  const { users: [a, b], start } = await fixture();
  const m = "matches12345";
  await rankedPair(a, b);
  await a.api("rstart", { m, op: b.id });
  await b.api("rstart", { m, op: a.id });
  await start("rand", m);
  await a.api("lunchEnd", shut(m, 0)); await b.api("lunchEnd", shut(m, 1));
  const first = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  await b.api("rate", { m, op: a.id, win: false });
  await first;
  assert.ok((await titlesOf(a)).includes("shutout"));
});

test("12/29 持ち主の olv give ttl:shutout で、取りこぼした称号を付け直せる（ない鍵・持っている鍵は何もしない）", async () => {
  const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => M.delete(k), list: async () => new Map(), transaction: async f => f(st) };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  const { ssAcct } = await import("./ss_acct.js");
  const post = async (a, b) => (await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, Date.UTC(2026, 11, 29, 3) / 1000)).json();
  M.set("a:u1", { id: "u1", nm: "x", rs: 1, titles: ["firstWin"] });
  const r = await post("olv", { code, id: "u1", give: "ttl:shutout ttl:nope ttl:firstWin", why: "test" });
  assert.deepEqual(r.give, ["ttl:shutout"]);
  const a = M.get("a:u1");
  assert.deepEqual(a.titles, ["firstWin", "shutout"]);
  assert.ok(a.titleNew.includes("shutout"));
});

test("12/29 Codex の指摘：レートで箱だけ足した試合は、次の試合を始めても印を残し、同じ番号で登録し直して二重に足せない", async () => {
  const { users: [a, b], start, advance } = await fixture();
  const m = "matchesd1234";
  await rankedPair(a, b);
  await a.api("rstart", { m, op: b.id });
  await b.api("rstart", { m, op: a.id });
  await start("rand", m);
  const first = a.api("rate", { m, op: b.id, win: true });
  await new Promise(r => setTimeout(r, 30));
  await b.api("rate", { m, op: a.id, win: false });
  await first;
  assert.equal((await a.state()).points, 2);
  advance(6);
  for (const u of [a, b]) await u.api("lunchStart", { mode: "friend", mask: 3, seat: 0 });   // 次の試合へ（古い記録の整理が走る）
  advance(6);
  for (const [seat, u] of [a, b].entries()) await u.api("lunchStart", { mode: "rand", mask: 3, m, seat }, 409);   // 同じ番号では登録し直せない
  advance(10);
  const r = await a.api("lunchEnd", shut(m, 0));
  assert.equal(r.added, 2);   // 前の答えのまま
  advance(10);
  await a.api("lunchEnd", shut(m, 0));
  assert.equal((await a.state()).points, 2);
});
