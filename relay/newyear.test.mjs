// node --test newyear.test.mjs。お正月のおみくじ：無料・札・ジェムの支払い、70回・120回で確定、重複なし、期間、送り直し
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, SS_COS } from "./ss_acct.js";
import { START, END, COS, cosNow, BIG, ODDS, TOP, TOP2, KOB_DAY, SHOP, TITLE, RACKET, rated, draw, buy, info } from "./newyear.js";

const day = 86400, prof = a => JSON.parse(a.p["ss-prof"]);
async function fixture() {
  let rows = new Map(), tail = Promise.resolve();
  const S = m => ({ async get(k) { return structuredClone(Array.isArray(k) ? new Map(k.filter(i => m.has(i)).map(i => [i, m.get(i)])) : m.get(k)); }, async put(k, v) { m.set(k, structuredClone(v)); }, async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) { return structuredClone(new Map([...m].filter(([k]) => k.startsWith(prefix)))); } });
  const st = { get: k => S(rows).get(k), put: (k, v) => S(rows).put(k, v), delete: k => S(rows).delete(k), list: o => S(rows).list(o),
    transaction(fn) { const r = tail.then(async () => { const d = structuredClone(rows), o = await fn(S(d)); rows = d; return o; }); tail = r.catch(() => {}); return r; } };
  async function post(action, data, t = START, status = 200) {
    const r = await ssAcct({ env: {}, ctx: { storage: st } }, new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) }), {}, action, t), j = await r.json();
    assert.equal(r.status, status, action + " " + (j.err || "")); return j; }
  async function user() { const { id, sec } = await post("new", {}, START - 60), read = () => st.get("a:" + id); let q = 0;
    return { id, read, update: async f => st.put("a:" + id, { ...await read(), ...f }), api: (a, d, ...x) => post(a, { id, sec, ...d }, ...x), pull: (pay, o = {}, ...x) => post("nyga", { id, sec, pay, rq: "r" + q++, ...o }, ...x) }; }
  return { st, user };
}

test("期間の外では引けない。割合は100%。ふつうの衣装ガチャには混ざらない", async () => {
  const f = await fixture(), u = await f.user();
  assert.equal(ODDS.reduce((s, o) => s + o[1], 0), 100);
  for (const k of Object.keys(COS)) assert.equal(SS_COS[k], undefined);
  assert.equal((await u.api("me", {}, START - 1)).ny.active, false); assert.equal((await u.api("me", {}, START)).ny.free, 1);
  assert.equal((await u.pull("free", {}, START - 1, 410)).err, "ended"); assert.equal((await u.pull("free", {}, END, 410)).err, "ended");
  await u.pull("free", {}, END - 1);
  assert.equal((await u.api("me", {}, END)).ny.active, false); assert.equal((await u.api("me", {}, END + 8 * day)).ny, undefined);
});

test("無料は1日1回。0時に戻る。同時に押しても1回。送り直しは同じ結果", async () => {
  const f = await fixture(), u = await f.user();
  const r = await Promise.all([u.pull("free", { rq: "same" }), u.pull("free", { rq: "same" })]);
  assert.deepEqual(r[0].got, r[1].got); assert.equal((await u.read()).ny27.n, 1);
  assert.equal((await u.pull("free", {}, START + day - 1, 409)).err, "free");
  assert.equal((await u.api("me", {}, START + day)).ny.free, 1); await u.pull("free", {}, START + day);
  await u.pull("free", { n: 10 }, START + 2 * day, 400); await u.pull("x", {}, START, 400); await u.api("nyga", { pay: "free" }, START + 3 * day, 400);
});

test("ジェムは足りる時だけ引かれる。無償から先に減る", async () => {
  const f = await fixture(), u = await f.user(); await u.update({ gem: 39, gp: 0, gy: 0 });
  assert.equal((await u.pull("gem", {}, START, 402)).need, 1); assert.equal((await u.read()).gem, 39);
  await u.update({ gem: 500, gp: 200, gy: 320 }); const j = await u.pull("gem", { n: 10 }), a = await u.read();
  const back = j.got.filter(g => g[1] === "gem").reduce((s, g) => s + g[2], 0);
  assert.equal(j.got.length, 10); assert.equal(a.gem, 100 + back); assert.equal(a.gp, 100); assert.equal(a.gy, 160);
});

test("70回目までに大吉、120回目に大大吉。数え方は別々。晴れ着はかぶらず、そろうとジェム", async () => {
  const a = { id: "x", gem: 1e6, cos: [] }, m = new Map(), tx = { get: async k => structuredClone(m.get(k)), put: async (k, v) => void m.set(k, structuredClone(v)) };
  const got = []; for (let i = 0; i < 36; i++) got.push(...(await draw(tx, a, { pay: "gem", n: 10 }, START + 5, {}, { clamp() {}, soon: ["hotdog"], rnd: () => .999 })).got);
  got.forEach((g, i) => { assert.equal(g[0] === "dai", (i + 1) % TOP === 0, String(i)); assert.equal(g[0] === "dd", i + 1 === TOP2, String(i)); });
  assert.deepEqual(got[TOP2 - 1], ["dd", "cos", BIG]); assert.ok(got.slice(0, TOP2 - 1).every(g => g[2] !== BIG));
  assert.deepEqual([...a.cos].sort(), cosNow(["hotdog"]).sort()); assert.deepEqual(got[279], ["dai", "gem", 120]); assert.equal(a.ny27.n, 360);
  assert.equal((await tx.get("ny27:stats")).gem, 14400);
  const z = { id: "z", gem: 0, cos: [], ny27: { p: TOP - 1, p2: TOP2 - 1, n: 0, fuda: 2, kob: 0, free: -1, d: -1, dn: 0 } }, one = async () => (await draw(tx, z, { pay: "fuda", n: 1 }, START, {}, { clamp() {}, rnd: () => .999 })).got[0][0];
  assert.deepEqual([await one(), await one()], ["dd", "dai"]);   // 同時に確定した時は、大吉が次の回に残る
});

test("大吉は持っているキャラの晴れ着を先に出す。大大吉はソーセージだけで、持っていたらジェム", async () => {
  const tx = { get: async () => undefined, put: async () => {} }, o = r => ({ clamp() {}, soon: ["hotdog"], rnd: () => r });
  for (const r of [.006, .019]) { const a = { id: "x", gem: 1e4, cos: [], chars: ["wiener"] }, g = []; for (let i = 0; i < 4; i++) g.push((await draw(tx, a, { pay: "gem", n: 1 }, START, {}, o(r))).got[0]);
    assert.equal(g[0][2], "wiener_hitsuji"); assert.equal(new Set(g.slice(0, 3).map(x => x[2])).size, 3); assert.ok(!a.cos.includes(BIG)); assert.deepEqual(g[3], ["dai", "gem", 120]); }
  const a = { id: "y", gem: 1e4, cos: [] }; for (const w of [["dd", "cos", BIG], ["dd", "gem", 120]]) assert.deepEqual((await draw(tx, a, { pay: "gem", n: 1 }, START, {}, o(.004))).got[0], w);
});

test("画面に出す割合どおりに出る（20万回）", async () => {
  const c = {}, tx = { get: async () => undefined, put: async () => {} }, a = { id: "x", gem: 1e9, cos: Object.keys(COS) };
  for (let i = 0; i < 20000; i++) { a.ny27 && (a.ny27.p = a.ny27.p2 = 0); for (const g of (await draw(tx, a, { pay: "gem", n: 10 }, START, {}, { clamp() {} })).got) c[g[0]] = (c[g[0]] | 0) + 1; }
  const w = {}; for (const [k, p] of ODDS) w[k] = (w[k] || 0) + p; assert.equal(Object.values(w).reduce((x, y) => x + y), 100);
  for (const k in w) assert.ok(Math.abs(c[k] / 2000 - w[k]) < .4, k + " " + c[k] / 2000);
});

test("中吉はレア・吉の半分はノーマルの衣装。仲間のキャラの、まだ持っていないものだけ。なくなったらコイン", async () => {
  const pool = { cosR: [["sausage_r", "sausage"], ["sausage_r2", "sausage"], ["frank_r", "frank"]], cosN: [["sausage_n", "sausage"], ["wiener_n", "wiener"]] };
  const pull = async (a, r, b = {}) => (await draw({ get: async () => undefined, put: async () => {} }, a, { pay: "gem", n: 1, ...b }, START, {}, { clamp() {}, pool, rnd: () => r })).got[0];
  const a = { id: "x", gem: 1e4, cos: [], chars: [] };
  assert.deepEqual([(await pull(a, .05))[2], (await pull(a, .05))[2], await pull(a, .05)], ["sausage_r", "sausage_r2", ["chu", "coin", 300]]);
  assert.deepEqual([await pull(a, .15), await pull(a, .15), await pull(a, .25)], [["kichi", "cos", "sausage_n"], ["kichi", "coin", 100], ["kichi", "gtk", 1]]);
  a.chars = ["frank", "wiener"]; assert.deepEqual([await pull(a, .05), await pull(a, .15, { own: ["wiener_n"] })], [["chu", "cos", "frank_r"], ["kichi", "coin", 100]]); assert.ok(!a.cos.includes("wiener_n"));
  const f = await fixture(), u = await f.user(); await u.update({ gem: 40000, chars: ["chorizo"] }); const got = []; for (let i = 0; i < 40; i++) got.push(...(await u.pull("gem", { n: 10 })).got);
  const cs = got.filter(g => ["chu", "kichi"].includes(g[0]) && g[1] === "cos").map(g => g[2]); assert.ok(cs.length > 30); assert.equal(new Set(cs).size, cs.length);
  for (const k of cs) { assert.ok(["sausage", "chorizo"].includes(SS_COS[k][0])); assert.notEqual(SS_COS[k][1], "SR"); } const m = await u.api("me"); assert.ok(cs.every(k => m.cos.includes(k)));
});

test("試合で小判がたまる。同じ試合は1回、1日40枚まで、次の日に戻る。停止中・期間外は数えない", async () => {
  const f = await fixture(), u = await f.user(), v = await f.user(); let k = 0; const play = (w, l, t) => rated(f.st, "m" + k++, [w.id], [l.id], t, {}), kob = async w => (await w.read()).ny27.kob;
  await rated(f.st, "one", [u.id], [v.id], START, {}); await rated(f.st, "one", [u.id], [v.id], START, {}); assert.deepEqual([await kob(u), await kob(v)], [3, 1]);
  for (let i = 0; i < 30; i++) await play(u, v, START + i);
  assert.deepEqual([await kob(u), await kob(v)], [KOB_DAY, 31]); assert.equal((await u.api("me")).ny.kn, KOB_DAY);
  await play(u, v, START + day); assert.equal(await kob(u), KOB_DAY + 3); assert.equal((await u.api("me", {}, START + day)).ny.kn, 3);
  await play(u, v, END); assert.equal(await kob(u), KOB_DAY + 3);
  await u.update({ ban: { t: 1 } }); await play(u, v, START + 2 * day); assert.equal(await kob(u), KOB_DAY + 3); await u.pull("free", {}, START + 2 * day, 403);
});

test("小判のお店：足りる時だけ、1日の数まで、1つだけの物は1回。送り直しで二重に買わない", async () => {
  const f = await fixture(), u = await f.user(); let q = 0; const buyIt = (k, o = {}, ...x) => u.api("nybuy", { k, rq: "b" + q++, ...o }, ...x), set = async kob => { const a = await u.read(); await u.update({ ny27: { p: 0, p2: 0, n: 0, fuda: 0, free: -1, d: -1, dn: 0, ...a.ny27, kob } }); };
  await u.update({ p: { "ss-prof": JSON.stringify({ coin: 100, lv: 5 }) } });
  assert.equal((await buyIt("fuda", {}, START, 402)).need, 10); await set(9); assert.equal((await buyIt("fuda", {}, START, 402)).need, 1);
  await set(400); const same = await Promise.all([buyIt("fuda", { rq: "same" }), buyIt("fuda", { rq: "same" })]); assert.equal(same[0].ny.fuda, 1); assert.equal((await u.read()).ny27.kob, 390);
  await buyIt("fuda"); assert.equal((await buyIt("fuda", {}, START, 409)).err, "sold"); await buyIt("fuda", {}, START + day);
  for (let i = 0; i < 3; i++) await buyIt("coin"); assert.equal((await buyIt("coin", {}, START, 409)).err, "sold"); assert.equal(prof(await u.read()).coin, 1000);
  await buyIt("gtk"); assert.equal((await u.read()).gtk, 1);
  await set(300); const j = await buyIt("rk"); assert.ok(j.gear.rk.includes(RACKET)); assert.equal((await buyIt("rk", {}, START + day, 409)).err, "have");
  await buyIt("title"); const a = await u.read(); assert.ok(a.titles.includes(TITLE)); assert.equal(a.title, TITLE); assert.equal(a.ny27.kob, 50); assert.equal((await buyIt("title", {}, START, 409)).err, "have");
  assert.deepEqual((await u.api("me")).ny.shop.filter(x => !x[4]).map(x => x[3]), [0, 0]); await buyIt("x", {}, START, 400); await buyIt("fuda", {}, END, 410); await u.api("nybuy", { k: "fuda" }, START, 400);
  assert.equal(SHOP.length, 5); await u.pull("fuda"); await u.pull("fuda", {}, START + day); await u.pull("fuda", {}, START + day); assert.equal((await u.pull("fuda", {}, START + day, 402)).err, "fuda");
});

test("コインとガチャ券が付く。端末の古い保存が届いてもコインは消えない", async () => {
  const f = await fixture(), u = await f.user(); await u.update({ gem: 40000, cos: Object.keys(COS), p: { "ss-prof": JSON.stringify({ coin: 100, lv: 5 }) } });
  let coin = 0, tk = 0; for (let i = 0; i < 5; i++) for (const g of (await u.pull("gem", { n: 10 })).got) { if (g[1] === "coin") coin += g[2]; if (g[1] === "gtk") tk += g[2]; }
  const a = await u.read(); assert.equal(prof(a).coin, 100 + coin); assert.equal(a.gtk | 0, tk);
  assert.equal(info({}, START, {}).ny.fuda, 0);
});

test("ホットドッグが近日公開の間は門松が出ず、使えるようになると大吉に加わる（大吉の割合は変わらない）", async () => {
  const tx = { get: async () => undefined, put: async () => {} }, all = async soon => { const a = { id: "h", gem: 1e4, cos: [], chars: [] }, g = []; for (let i = 0; i < 5; i++) g.push((await draw(tx, a, { pay: "gem", n: 1 }, START, {}, { clamp() {}, soon, rnd: () => .006 })).got[0]); return [a.cos, g]; };
  const [c0, g0] = await all(["bologna", "hotdog"]), [c1, g1] = await all(["bologna"]);
  assert.ok(!c0.includes("hotdog_kadomatsu")); assert.equal(c0.length, 3); assert.deepEqual(g0[3], ["dai", "gem", 120]);
  assert.ok(c1.includes("hotdog_kadomatsu")); assert.equal(c1.length, 4); assert.deepEqual(g1[4], ["dai", "gem", 120]);
  assert.ok(!info({ id: "h" }, START + 5, {}, ["hotdog"]).ny.cos.includes("hotdog_kadomatsu")); assert.ok(info({ id: "h" }, START + 5, {}, []).ny.cos.includes("hotdog_kadomatsu"));
  const own = { id: "o", gem: 1e4, cos: [], chars: ["hotdog"] }; assert.equal((await draw(tx, own, { pay: "gem", n: 1 }, START, {}, { clamp() {}, soon: [], rnd: () => .006 })).got[0][2], "hotdog_kadomatsu");
});
