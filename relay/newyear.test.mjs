// node --test newyear.test.mjs。お正月のおみくじ：無料・札・ジェムの支払い、50回で確定、重複なし、期間、送り直し
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, SS_COS } from "./ss_acct.js";
import { START, END, COS, ODDS, TOP, NEED, FUDA_DAY, rated, draw, info } from "./newyear.js";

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

test("50回目までに必ず大吉。晴れ着はかぶらず、全部そろうとジェム。回数は1ずつ進む", async () => {
  const a = { id: "x", gem: 1e6, cos: [] }, m = new Map(), tx = { get: async k => structuredClone(m.get(k)), put: async (k, v) => void m.set(k, structuredClone(v)) };
  const got = []; for (let i = 0; i < 25; i++) got.push(...(await draw(tx, a, { pay: "gem", n: 10 }, START + 5, {}, { clamp() {}, rnd: () => .999 })).got);
  got.forEach((g, i) => assert.equal(g[0] === "dai", (i + 1) % TOP === 0, String(i)));
  assert.deepEqual([...a.cos].sort(), Object.keys(COS).sort()); assert.deepEqual(got[249], ["dai", "gem", 120]); assert.equal(a.ny27.n, 250);
  assert.equal((await tx.get("ny27:stats")).gem, 10000);
});

test("画面に出す割合どおりに出る（20万回）", async () => {
  const c = {}, tx = { get: async () => undefined, put: async () => {} }, a = { id: "x", gem: 1e9, cos: Object.keys(COS) };
  for (let i = 0; i < 20000; i++) { a.ny27 && (a.ny27.p = 0); for (const g of (await draw(tx, a, { pay: "gem", n: 10 }, START, {}, { clamp() {} })).got) c[g[0]] = (c[g[0]] | 0) + 1; }
  for (const [k, p] of ODDS) assert.ok(Math.abs(c[k] / 2000 - p) < .4, k + " " + c[k] / 2000);
});

test("試合の点で札がたまる。同じ試合は1回、1日2枚まで、次の日に戻る。停止中・期間外は数えない", async () => {
  const f = await fixture(), u = await f.user(), v = await f.user(); let k = 0; const play = (w, l, t) => rated(f.st, "m" + k++, [w.id], [l.id], t, {});
  await rated(f.st, "one", [u.id], [v.id], START, {}); await rated(f.st, "one", [u.id], [v.id], START, {}); assert.deepEqual([(await u.read()).ny27.pts, (await v.read()).ny27.pts], [3, 1]);
  for (let i = 0; i < 30; i++) await play(u, v, START + i);
  assert.equal((await u.read()).ny27.fuda, FUDA_DAY); assert.equal((await u.api("me")).ny.left, 0); assert.equal((await v.read()).ny27.fuda, FUDA_DAY);
  await play(u, v, START + day); assert.equal((await u.read()).ny27.pts, 3); assert.equal((await u.api("me", {}, START + day)).ny.left, FUDA_DAY);
  await u.pull("fuda"); await u.pull("fuda"); assert.equal((await u.pull("fuda", {}, START, 402)).err, "fuda");
  await play(u, v, END); assert.equal((await u.read()).ny27.pts, 3);
  await u.update({ ban: { t: 1 } }); await play(u, v, START + 2 * day); assert.equal((await u.read()).ny27.pts, 3); await u.pull("free", {}, START + 2 * day, 403);
  assert.equal(NEED, 10);
});

test("コインとガチャ券が付く。端末の古い保存が届いてもコインは消えない", async () => {
  const f = await fixture(), u = await f.user(); await u.update({ gem: 40000, cos: Object.keys(COS), p: { "ss-prof": JSON.stringify({ coin: 100, lv: 5 }) } });
  let coin = 0, tk = 0; for (let i = 0; i < 5; i++) for (const g of (await u.pull("gem", { n: 10 })).got) { if (g[1] === "coin") coin += g[2]; if (g[1] === "gtk") tk += g[2]; }
  const a = await u.read(); assert.equal(prof(a).coin, 100 + coin); assert.equal(a.gtk | 0, tk);
  assert.equal(info({}, START, {}).ny.fuda, 0);
});
