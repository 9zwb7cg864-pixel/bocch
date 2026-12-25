// 12/25：自動の片づけ（古い控え・記録を、ふだんの処理の合間に少しずつ消す）
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, __PR } from "./ss_acct.js";
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
const NOW = Date.UTC(2026, 11, 25, 12) / 1000, D = 86400;
const jd = t => new Date(t * 1000 + 9 * 3600e3).toISOString().slice(0, 10);
function mkStore(M, o = {}) {
  const c = v => v === undefined ? undefined : structuredClone(v);
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)),
    delete: async k => { if (o.failDel) throw new Error("del fail"); for (const x of [].concat(k)) M.delete(x); },
    list: async (q = {}) => { if (o.slow) { const t = Date.now(); while (Date.now() - t < o.slow); } const ks = [...M.keys()].sort().filter(k => (!q.prefix || k.startsWith(q.prefix)) && (!q.start || k >= q.start)).slice(0, q.limit || 1e9); return new Map(ks.map(k => [k, c(M.get(k))])); },
    transaction: async f => f(st) };
  return st;
}
const fill = M => {
  for (let i = 0; i < 60; i++) {
    M.set("hd:u" + i + ":" + jd(NOW - 5 * D), { t: NOW - 5 * D }); M.set("hd:u" + i + ":" + jd(NOW - 1 * D), { t: NOW - D });
    M.set("pw:u" + i + ":0", { t: NOW - 4 * D }); M.set("pw:u" + i + ":1", { t: NOW - 3600 });
    M.set("rd:m" + i, { t: NOW - 40 * D }); M.set("rd:n" + i, { t: NOW - 600 });
    M.set("rf:m" + i, { e: NOW - 31 * D }); M.set("rf:n" + i, { e: NOW - 3600 });   // 今日の分（朝の数えに要る）は残る
    M.set("dqx:m" + i, { t: NOW - 35 * D }); M.set("tnLog:m" + i, { t: NOW - 45 * D }); M.set("tnLog:n" + i, { t: NOW - 2 * D });
    M.set("a:u" + i, { id: "u" + i, t: 1 }); M.set("rh:u" + i, { t: 1 }); M.set("rm:m" + i, { t: NOW - 60 * D });
  }
};
const call = (obj, a = "v2res", b = {}) => ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, NOW);
const settle = () => new Promise(r => setTimeout(r, 5));
const reset = () => Object.assign(__PR(), { busy: 0, next: 0, ki: 0, cur: "", off: null, steps: 0, seen: 0, del: 0, bytes: 0, rounds: 0, rest: 0, ms: 0, maxMs: 0, err: "", errN: 0 });
const run = async (obj, n) => { for (let i = 0; i < n; i++) { __PR().next = 0; await call(obj); await settle(); } };

test("古い控え・記録だけを消し、口座・履歴・最近の分・今日の試合の記録は残す", async () => {
  reset(); const M = new Map(); fill(M); const obj = { ctx: { storage: mkStore(M) }, env: {} };
  await run(obj, 80);
  const left = p => [...M.keys()].filter(k => k.startsWith(p));
  assert.ok(__PR().rounds >= 1, "一回り");
  assert.equal(left("hd:").length, 60); assert.ok(left("hd:").every(k => k.endsWith(jd(NOW - D))));
  assert.deepEqual(left("pw:").sort(), [...Array(60)].map((_, i) => "pw:u" + i + ":1").sort());
  assert.ok(left("rd:").every(k => k.startsWith("rd:n")) && left("rd:").length === 60);
  assert.ok(left("rf:").every(k => k.startsWith("rf:n")) && left("rf:").length === 60);
  assert.equal(left("dqx:").length, 0); assert.equal(left("rm:").length, 0);
  assert.ok(left("tnLog:").every(k => k.startsWith("tnLog:n")) && left("tnLog:").length === 60);
  assert.equal(left("a:").length, 60); assert.equal(left("rh:").length, 60);
});

test("混んでいる時・間をあけていない時は動かない。遅い歩みの後は休む", async () => {
  reset(); const M = new Map(); fill(M); const obj = { ctx: { storage: mkStore(M, { slow: 300 }) }, env: {} };
  // 間をあけないで続けて呼んでも、1歩しか進まない
  for (let i = 0; i < 10; i++) { await call(obj); } await new Promise(r => setTimeout(r, 400));
  assert.equal(__PR().steps, 1);
  assert.ok(__PR().next - Date.now() > 20000, "遅い歩みの後は30秒休む");
  // 処理中が多い時（列づまり・混雑）は歩まない
  reset(); const many = []; const s2 = mkStore(M), g0 = s2.get; let hold = 1;
  s2.get = k => hold && String(k).startsWith("a:") ? new Promise(() => {}) : g0(k);   // 口座の読み込みが終わらない処理を30件
  const obj2 = { ctx: { storage: s2 }, env: {} };
  for (let i = 0; i < 30; i++) many.push(call(obj2, "me", { id: "u1" }).catch(() => {}));
  await settle(); __PR().next = 0; await call(obj2); await settle();
  assert.equal(__PR().steps, 0); assert.ok(__PR().rest >= 1);
});

test("消すのに失敗しても返事は変わらず、休んでから続ける。止める・動かすの道具", async () => {
  reset(); const M = new Map(); fill(M); const st = mkStore(M, { failDel: 1 });
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  const r = await call(obj); assert.equal(r.status, 200); await settle();
  assert.equal(__PR().errN, 1); assert.ok(__PR().next - Date.now() > 20000);
  const off = await (await call(obj, "oprune", { code, off: 1 })).json(); assert.equal(off.off, 1); assert.ok(M.has("prn:off"));
  const n0 = M.size;
  reset(); __PR().off = null;   // 入れ物が作り直された時も、置き場の印を見て止まったまま
  const obj2 = { ctx: { storage: mkStore(M) }, env: obj.env }; await run(obj2, 5);
  assert.equal(__PR().del, 0); assert.equal(M.size, n0);
  await call(obj2, "oprune", { code, on: 1 }); await run(obj2, 3);
  assert.ok(__PR().del > 0); assert.ok(!M.has("prn:off"));
  assert.equal((await call(obj2, "oprune", { code: "bad" })).status >= 400, true);
});
