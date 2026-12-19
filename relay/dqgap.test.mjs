// node --test dqgap.test.mjs。ダブルスのランダムで「もう一度」で続けた試合の記録（dqx:<部屋>r<n>）の作り方。
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";

const T0 = Date.parse("2026-12-18T12:00:00+09:00") / 1000;

async function fixture() {
  const rows = new Map();
  let tail = Promise.resolve(), now = T0 - 600;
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
  const post = async (action, data) => {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const res = await ssAcct({ ctx: { storage }, env: {} }, req, {}, action, now);
    return { status: res.status, ...(await res.json()) };
  };
  const users = [];
  for (let i = 0; i < 4; i++) {
    const { id, sec } = await post("new", {});
    users.push({ id, api: (action, data) => post(action, { id, sec, ...data }) });
  }
  now = T0;
  const [a, b, c, d] = users.map(u => u.id);
  const code = "q" + Math.random().toString(36).slice(2, 11).replace(/[^a-z0-9]/g, "x");
  // 席 0・2 が A チーム、1・3 が B チーム（ゲームの席の並びと同じ）
  const base = { A: [a, c], B: [b, d], t: T0, rp: {}, pt: [0, 0] };
  await storage.put("dqx:" + code, base);
  const rt = async () => Promise.all(users.map(async u => (await storage.get("a:" + u.id)).drt || 1000));
  // n 試合目の結果を、各チーム1人ずつ送る（aw＝A チームが勝ったか）
  const play = async (n, aw) => {
    const r0 = await users[0].api("rate2", { code, n, win: aw });
    if (r0.status !== 200) return r0;
    return users[1].api("rate2", { code, n, win: !aw });
  };
  const at = n => storage.get("dqx:" + code + (n ? "r" + n : ""));
  const tick = s => { now += s; };
  return { users, storage, code, base, play, at, rt, tick, post };
}

test("いつもの続き：1つ前の試合が決まっていれば次の番号の記録を作る（今までどおり）", async () => {
  const f = await fixture();
  assert.equal((await f.play(0, true)).status, 200);
  assert.equal((await f.at(0)).done, 1);
  f.tick(120);
  assert.equal((await f.play(1, false)).status, 200);
  assert.equal((await f.at(1)).done, 1);
  f.tick(120);
  assert.equal((await f.play(2, true)).status, 200);
  assert.equal((await f.at(2)).done, 1);
  const r = await f.rt();
  assert.ok(r[0] > 1000 && r[1] < 1000, "2勝1敗の A が上");
});

test("1試合ぶん結果が届かなくても、次の試合からは数える（3つ前まで）", async () => {
  const f = await fixture();
  assert.equal((await f.play(0, true)).status, 200);
  const r0 = await f.rt();
  f.tick(120);
  // 1試合目（n=1）は、だれの結果も届かなかった（古い版の部屋で「もう一度」が先に始まった時など）
  f.tick(120);
  const j = await f.play(2, true);
  assert.equal(j.status, 200, "前は 400 bad で、部屋を出るまで数えられなかった");
  assert.equal(await f.at(1), undefined, "飛ばした番号の記録は作らない");
  assert.equal((await f.at(2)).done, 1);
  const r1 = await f.rt();
  assert.ok(r1[0] > r0[0] && r1[2] > r0[2] && r1[1] < r0[1] && r1[3] < r0[3], "2試合目のレートが動く");
  f.tick(120);
  assert.equal((await f.play(3, false)).status, 200, "その後もいつもどおり続く");
  assert.equal((await f.at(3)).done, 1);
});

test("さかのぼっていちばん近い記録が決まっていない・4つ以上あいた時は今までどおり作らない", async () => {
  const f = await fixture();
  // 最初の試合（n=0）も決まっていない（結果が1つも届いていない）
  assert.equal((await f.users[0].api("rate2", { code: f.code, n: 2, win: true })).status, 400);
  assert.equal(await f.at(2), undefined);
  // 最初の試合が決まった後でも、4つ以上あいた番号は作らない
  assert.equal((await f.play(0, true)).status, 200);
  f.tick(60);
  assert.equal((await f.users[0].api("rate2", { code: f.code, n: 5, win: true })).status, 400);
  assert.equal(await f.at(5), undefined);
  // 3つあき（n=1〜3 が無い）までは作る
  assert.equal((await f.play(4, true)).status, 200);
  assert.equal((await f.at(4)).done, 1);
});

test("1つ前の記録があって結果が1つも無い時は、今までどおり作らない", async () => {
  const f = await fixture();
  assert.equal((await f.play(0, true)).status, 200);
  await f.storage.put("dqx:" + f.code + "r1", { ...f.base, t: f.base.t + 60, rp: {} });
  f.tick(120);
  assert.equal((await f.users[0].api("rate2", { code: f.code, n: 2, win: true })).status, 400);
  assert.equal(await f.at(2), undefined);
});

test("部屋を作ってから3時間を過ぎた部屋の続きは作らない", async () => {
  const f = await fixture();
  assert.equal((await f.play(0, true)).status, 200);
  f.tick(3 * 3600 + 1);
  assert.equal((await f.users[0].api("rate2", { code: f.code, n: 2, win: true })).status, 400);
  assert.equal((await f.users[0].api("rate2", { code: f.code, n: 1, win: true })).status, 400);
});

test("片方のチームの結果だけの時の決め方は変わらない（相手の合図が無い試合は決めない）", async () => {
  const f = await fixture();
  assert.equal((await f.play(0, true)).status, 200);
  f.tick(120);
  // n=1 は届かず、n=2 は A チームの「勝った」だけ。相手チームの合図が無いので、20秒たって聞き直しても決めない
  const j1 = await f.users[0].api("rate2", { code: f.code, n: 2, win: true });
  assert.equal(j1.status, 200); assert.equal(j1.wait, 1);
  f.tick(25);
  const j2 = await f.users[2].api("rate2", { code: f.code, n: 2, win: true });
  assert.equal(j2.status, 200); assert.ok(j2.void || j2.wait, JSON.stringify(j2));
  assert.ok(!(await f.at(2)).done, "決まっていない");
});

test("部屋を作った人が抜けた時の申し出（dqff）も、1試合ぶん飛んだ番号で受け付ける", async () => {
  const f = await fixture();
  assert.equal((await f.play(0, true)).status, 200);
  f.tick(120);
  const j = await f.users[1].api("dqff", { code: f.code, n: 2 });
  assert.equal(j.status, 200, JSON.stringify(j));
  assert.ok(await f.at(2), "記録ができる");
  // 部屋を作った本人の申し出は、今までどおり断る
  assert.equal((await f.users[0].api("dqff", { code: f.code, n: 2 })).status, 400);
});
