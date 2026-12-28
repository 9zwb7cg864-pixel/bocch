// 12/28：バトル履歴を ss-v1-acct の外（ss-v1-rh:N）へ・置き場の大きさの見張りと安全弁
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, DB_CAP, dbStateForTest } from "./ss_acct.js";
import { rhStoreFetch, rhShard, RH_N } from "./rhstore.js";
const c = v => v === undefined ? undefined : structuredClone(v);
function mkStore(size) {
  const M = new Map();
  const st = { M, get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => { let n = 0; for (const x of [].concat(k)) n += M.delete(x) ? 1 : 0; return Array.isArray(k) ? n : n > 0; },
    list: async (o = {}) => new Map([...M].filter(([k]) => k.startsWith(o.prefix || "") && (!o.start || k >= o.start) && (!o.startAfter || k > o.startAfter)).sort((x, y) => x[0] < y[0] ? -1 : 1).slice(0, o.limit || 1e9).map(([k, v]) => [k, c(v)])),
    transaction: async f => f(st), sql: { databaseSize: size } };
  return st;
}
function mkEnv(now) {
  const shards = new Map(), names = [];
  const TOPIC = { idFromName: n => n, get: n => ({ fetch: async req => { names.push(n); if (!shards.has(n)) shards.set(n, mkStore(1)); const u = new URL(req.url); return rhStoreFetch(shards.get(n), req, u.pathname.split("/")[2], now()); } }) };
  return { TOPIC, shards, names };
}
test("rhput は新しい置き場へ・前の置き場の分は消える・rhget は新しい置き場→前の置き場の順", async () => {
  let NOW = 1798500000;
  const st = mkStore(1000), E = mkEnv(() => NOW), obj = { ctx: { storage: st, waitUntil: p => p }, env: { TOPIC: E.TOPIC } };
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, NOW); return { s: r.status, j: await r.json() }; };
  const o = (await post("new", {})).j; assert.ok(o.id);
  // 12/28 より前に預けた分（前の置き場）は、新しい置き場に無ければそのまま読める
  st.M.set("rh:" + o.id, { t: NOW - 86400, d: "T0xE", n: 3, dv: "old" }); st.M.set("rht:" + o.id, NOW - 86400);
  let g = await post("rhget", { id: o.id, sec: o.sec }); assert.equal(g.j.d, "T0xE"); assert.equal(g.j.dv, "old");
  // 預け直すと、中身は ss-v1-rh:N に置かれ、ss-v1-acct には時刻だけが残る
  NOW += 100;
  const big = "A".repeat(300000);
  const p = await post("rhput", { id: o.id, sec: o.sec, d: big, n: 50, dv: "dev1" }); assert.equal(p.j.ok, 1);
  assert.equal(st.M.has("rh:" + o.id), false); assert.equal(st.M.get("rht:" + o.id), NOW);
  const sh = "ss-v1-rh:" + rhShard(o.id); assert.ok(E.shards.get(sh).M.get("rh:" + o.id).d === big);
  g = await post("rhget", { id: o.id, sec: o.sec }); assert.equal(g.j.d, big); assert.equal(g.j.n, 50); assert.equal(g.j.dv, "dev1");
  // 30日すぎた分は読まない
  NOW += 31 * 86400; g = await post("rhget", { id: o.id, sec: o.sec }); assert.equal(g.j.none, 1); assert.equal(E.shards.get(sh).M.has("rh:" + o.id), false);
  // アカウントを消すと、新しい置き場の分も消える
  NOW += 100; await post("rhput", { id: o.id, sec: o.sec, d: "QUJD", n: 1, dv: "d" }); assert.ok(E.shards.get(sh).M.has("rh:" + o.id));
  assert.equal((await post("adel", { id: o.id, sec: o.sec })).j.ok, 1); await new Promise(r => setTimeout(r, 0));
  assert.equal(E.shards.get(sh).M.has("rh:" + o.id), false);
});
test("新しい置き場の片づけ：預けるたびに30日より前の分を少しずつ消す", async () => {
  const now = 1798500000, st = mkStore(1);
  for (let i = 0; i < 50; i++) { const id = "u" + String(i).padStart(3, "0"); st.M.set("rh:" + id, { t: now - (i % 2 ? 40 : 1) * 86400, d: "x" }); st.M.set("rt:" + id, now - (i % 2 ? 40 : 1) * 86400); }
  const put = id => rhStoreFetch(st, new Request("https://relay/ss-v1-rh/put", { method: "POST", body: JSON.stringify({ id, row: { t: now, d: "QQ==", n: 1 } }) }), "put", now);
  for (let i = 0; i < 6; i++) assert.equal((await put("new" + i)).status, 200);
  const left = [...st.M.keys()].filter(k => k.startsWith("rh:u"));
  assert.equal(left.length, 25); assert.ok(left.every(k => st.M.get(k).t > now - 30 * 86400));
  assert.ok([...st.M.keys()].filter(k => k.startsWith("rh:new")).length === 6);
  assert.equal((await rhStoreFetch(st, new Request("https://relay/ss-v1-rh/put", { method: "POST", body: JSON.stringify({ id: "z", row: { d: "x".repeat(1250001) } }) }), "put", now)).status, 400);
});
test("アカウント番号は16個の置き場に散らばる", () => {
  const n = new Array(RH_N).fill(0); for (let i = 0; i < 1600; i++) n[rhShard(Math.random().toString(36).slice(2, 12))]++;
  assert.ok(n.every(x => x > 50), n.join(","));
});
test("置き場の大きさ：v2res に割合を出し、いっぱい近くでは控えと記録だけを止めて、保存と試合の結果は通す", async () => {
  let NOW = 1798500000;
  const st = mkStore(Math.floor(DB_CAP * 0.5)), E = mkEnv(() => NOW), obj = { ctx: { storage: st }, env: { TOPIC: E.TOPIC } };
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, NOW); return { s: r.status, j: await r.json() }; };
  let v = await post("v2res", {}); assert.equal(v.j.db, 0.5); assert.equal(v.j.dbw, 0); assert.equal(v.j.dbs, 0);
  const o = (await post("new", {})).j;
  assert.equal((await post("bk", { id: o.id, sec: o.sec, p: { "ss-lang": "ja" } })).j.ok, 1);
  // いっぱい近く（97%以上）。大きさは30秒に1回だけ読み直す
  st.sql.databaseSize = Math.floor(DB_CAP * 0.98); dbStateForTest(st).t = 0;
  v = await post("v2res", {}); assert.equal(v.j.dbw, 1); assert.equal(v.j.dbs, 1);
  assert.equal((await post("bk", { id: o.id, sec: o.sec, p: { "ss-lang": "ja" } })).s, 503);
  const before = [...st.M.keys()].filter(k => /^(hd|pw|pv|lg):/.test(k)).length;
  const s1 = await post("save", { id: o.id, sec: o.sec, p: { "ss-lang": "en" }, dv: "devA" }); assert.notEqual(s1.s, 503);
  assert.equal(st.M.get("a:" + o.id).p["ss-lang"], "en");   // 保存そのものは通る
  assert.equal([...st.M.keys()].filter(k => /^(hd|pw|pv|lg):/.test(k)).length, before);   // 控え・記録は増えない
  assert.ok(dbStateForTest(st).skip > 0);
  // いっぱい近くでも、消したアカウントの記録と控えは片づける（Codex の指摘）
  st.M.set("lg:" + o.id, { e: [] }); st.M.set("hd:" + o.id + ":2026-12-27", { t: 1 }); st.M.set("pw:" + o.id + ":0", { t: 1 }); st.M.set("dl:" + o.id + ":devA", { t: 1 });
  assert.equal((await post("adel", { id: o.id, sec: o.sec })).j.ok, 1);
  assert.equal([...st.M.keys()].filter(k => k.includes(o.id) && /^(lg|hd|pw|dl):/.test(k)).length, 0);
  // 下がれば元に戻る
  st.sql.databaseSize = Math.floor(DB_CAP * 0.6); dbStateForTest(st).t = 0;
  v = await post("v2res", {}); assert.equal(v.j.dbs, 0);
  const o2 = (await post("new", {})).j;
  assert.equal((await post("bk", { id: o2.id, sec: o2.sec, p: { "ss-lang": "ja" } })).j.ok, 1);
});
