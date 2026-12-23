// 12/22：ランキングの部の線を決めるための、レートごとの人数の集計 orkc（持ち主だけ・見るだけ・人数だけ）
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
const now = Date.parse("2026-12-22T05:00:00+09:00") / 1000;
test("orkc は人数だけを返し、何も書かない", async () => {
  const M = new Map(); let writes = 0;
  const st = { get: async k => structuredClone(M.get(k)), put: async () => { writes++; }, delete: async () => { writes++; }, transaction: async f => f(st),
    list: async ({ prefix, startAfter, limit = Infinity }) => new Map([...M].filter(([k]) => k.startsWith(prefix) && (!startAfter || k > startAfter)).sort(([a], [b]) => a < b ? -1 : 1).slice(0, limit)) };
  const add = (i, v) => M.set("a:" + String(i).padStart(5, "0"), { id: "id" + i, nm: "なまえ" + i, rs: 1, pt: now - 60, ...v });
  for (let i = 0; i < 2300; i++) add(i, { rt: 1000 + i % 50, rw: 3, rl: 2 });
  add(3000, { rt: 1500, rw: 60, rl: 60, drt: 1234, drw: 1, drl: 0, pt: now - 8 * 86400 });
  add(3001, { rt: 1500, rw: 0, rl: 0 });            // ランク戦なし
  add(3002, { rt: 1500, rw: 5, rl: 5, rs: 0 });     // 前のシーズンのまま
  add(3003, { rt: 1500, rw: 5, rl: 5, ban: 1 });    // 停止中
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  const post = async b => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/orkc", { method: "POST", body: JSON.stringify(b) }), {}, "orkc", now); return { s: r.status, j: await r.json() }; };
  assert.equal((await post({ code: "bad" })).s, 401);
  writes = 0;
  const all = { s: { n: 0, act: 0, by: {}, gm: [0, 0, 0, 0, 0, 0] }, d: { n: 0, act: 0, by: {} } }; let start = "", calls = 0, read = 0;
  do {
    const { s, j } = await post({ code, start }); assert.equal(s, 200); assert.ok(j.read <= 1000); calls++; read += j.read;
    const { next, ...body } = j; assert.ok(!/なまえ|id\d|a:/.test(JSON.stringify(body)));
    for (const k of ["s", "d"]) { all[k].n += j[k].n; all[k].act += j[k].act; for (const [q, n] of Object.entries(j[k].by)) all[k].by[q] = (all[k].by[q] | 0) + n; }
    j.s.gm.forEach((n, i) => all.s.gm[i] += n); start = next;
  } while (start && calls < 20);
  assert.equal(calls, 3); assert.equal(read, 2304);
  assert.equal(all.s.n, 2301); assert.equal(all.s.act, 2300);
  assert.deepEqual(all.s.by, { 1000: 460, 1010: 460, 1020: 460, 1030: 460, 1040: 460, 1500: 1 });
  assert.deepEqual(all.s.gm, [0, 2300, 0, 0, 0, 1]);
  assert.deepEqual(all.d, { n: 1, act: 0, by: { 1230: 1 } });
  assert.equal(writes, 0);
});
