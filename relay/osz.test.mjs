// 12/25：osz（置き場の大きさと種類ごとの量を見るだけ）
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
test("osz は種類ごとに数え、続きを返し、何も変えない", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const list = async (o = {}) => { const ks = [...M.keys()].sort().filter(k => (!o.prefix || k.startsWith(o.prefix)) && (!o.start || k >= o.start) && (!o.end || k < o.end)).slice(0, o.limit || 1e9); return new Map(ks.map(k => [k, c(M.get(k))])); };
  let writes = 0;
  const st = { get: async k => c(M.get(k)), put: async (k, v) => { writes++; M.set(k, c(v)); }, delete: async k => { M.delete(k); }, list, transaction: async f => f(st), sql: { databaseSize: 12345 } };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, Date.UTC(2026, 11, 25, 5) / 1000); return { s: r.status, j: await r.json() }; };
  for (let i = 0; i < 1200; i++) M.set("hd:u" + String(i).padStart(5, "0") + ":20447", { p: { x: "y".repeat(50) }, t: 1798000000 + i });
  for (let i = 0; i < 30; i++) M.set("rd:m" + i, { t: 1797000000 + i });
  M.set("zz", 1);
  assert.equal((await post("osz", { code: "bad" })).s, 401);
  writes = 0;
  const r = await post("osz", { code });
  assert.equal(r.s, 200); assert.equal(r.j.size, 12345);
  assert.equal(r.j.by["hd:"].n, 1200); assert.equal(r.j.by["rd:"].n, 30); assert.equal(r.j.by["(なし)"].n, 1);
  assert.equal(r.j.by["rd:"].t0, 1797000000); assert.equal(r.j.next, "");
  const p = await post("osz", { code, pfx: "rd:" });
  assert.equal(p.j.n, 30); assert.equal(p.j.by["rd:"].n, 30);
  assert.equal(writes, 0);   // 書き込みなし（合言葉が合った時に前の失敗の印を消すだけ）
});
test("osweep は古い控え・記録だけを消し、dry では消さず、最近の分は受け付けない", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const list = async (o = {}) => { const ks = [...M.keys()].sort().filter(k => (!o.prefix || k.startsWith(o.prefix)) && (!o.start || k >= o.start) && (!o.end || k < o.end)).slice(0, o.limit || 1e9); return new Map(ks.map(k => [k, c(M.get(k))])); };
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => { for (const x of [].concat(k)) M.delete(x); }, list, transaction: async f => f(st) };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } }, now = Date.UTC(2026, 11, 25, 5) / 1000;
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, now); return { s: r.status, j: await r.json() }; };
  for (let i = 0; i < 700; i++) { M.set("hd:u" + i + ":2026-12-1" + (i % 10), { t: 1 }); M.set("rd:m" + i, { t: now - (i % 2 ? 30 : 1) * 86400 }); }
  M.set("a:u1", { id: "u1", t: 1 }); M.set("pw:u1:0", { t: 1 });
  assert.equal((await post("osweep", { code, kind: "a" })).s, 400);
  assert.equal((await post("osweep", { code, kind: "hd", day: "2026-12-24" })).s, 400);   // 3日以内は消さない
  assert.equal((await post("osweep", { code, kind: "rd", before: now - 30 * 86400 })).s, 400);   // 試合の記録は消さない
  for (let i = 0; i < 10; i++) M.set("tnLog:" + i, { t: now - (i % 2 ? 30 : 1) * 86400 });
  assert.equal((await post("osweep", { code, kind: "tnLog", before: now - 86400 })).s, 400);
  const d = await post("osweep", { code, kind: "hd", day: "2026-12-15", dry: 1 });
  assert.equal(d.j.del, 350); assert.equal([...M.keys()].filter(k => k.startsWith("hd:")).length, 700);
  let r = await post("osweep", { code, kind: "hd", day: "2026-12-15" }), n = r.j.del;
  while (r.j.next) { r = await post("osweep", { code, kind: "hd", day: "2026-12-15", start: r.j.next }); n += r.j.del; }
  assert.equal(n, 350); assert.ok([...M.keys()].filter(k => k.startsWith("hd:")).every(k => k.slice(-10) >= "2026-12-15"));
  r = await post("osweep", { code, kind: "tnLog", before: now - 7 * 86400 });
  assert.equal(r.j.del, 5); assert.equal([...M.keys()].filter(k => k.startsWith("tnLog:")).length, 5);
  assert.equal([...M.keys()].filter(k => k.startsWith("rd:")).length, 700);
  assert.ok(M.has("a:u1") && M.has("pw:u1:0"));
});
test("osz は履歴（rh:）を読まない", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  let rhRead = 0;
  const list = async (o = {}) => { const ks = [...M.keys()].sort().filter(k => (!o.prefix || k.startsWith(o.prefix)) && (!o.start || k >= o.start) && (!o.end || k < o.end)).slice(0, o.limit || 1e9); for (const k of ks) if (k.startsWith("rh:")) rhRead++; return new Map(ks.map(k => [k, c(M.get(k))])); };
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async () => {}, list, transaction: async f => f(st), sql: { databaseSize: 1 } };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, Date.UTC(2026, 11, 25, 5) / 1000); return { s: r.status, j: await r.json() }; };
  for (let i = 0; i < 60; i++) { M.set("a:u" + i, { t: 1 }); M.set("rh:u" + i, { d: "x".repeat(1000) }); M.set("rht:u" + i, 1); M.set("sq:" + i, 1); }
  assert.equal((await post("osz", { code, pfx: "rh:" })).s, 400);
  const r = await post("osz", { code });
  assert.equal(rhRead, 0); assert.equal(r.j.by["a:"].n, 60); assert.equal(r.j.by["rht:"].n, 60); assert.equal(r.j.by["sq:"].n, 60); assert.equal(r.j.by["rh:"], undefined);
});
test("osz sql:1 は値を読まずに SQL で数える・osweep pw は3日より前だけ", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v); let listed = 0, q = null;
  const list = async (o = {}) => { listed++; const ks = [...M.keys()].sort().filter(k => (!o.prefix || k.startsWith(o.prefix)) && (!o.start || k >= o.start) && (!o.end || k < o.end)).slice(0, o.limit || 1e9); return new Map(ks.map(k => [k, c(M.get(k))])); };
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => { for (const x of [].concat(k)) M.delete(x); }, list, transaction: async f => f(st),
    sql: { databaseSize: 7, exec: (s, lo, hi) => { q = [s, lo, hi]; return [...M.keys()].sort().filter(k => k > lo && k < hi).slice(0, 1000).map(k => ({ key: k, l: M.get(k).length }))[Symbol.iterator](); } } };
  for (const [i, l] of [50, 200, 50].entries()) M.set("rh:u" + i, "x".repeat(l));
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } }, now = Date.UTC(2026, 11, 25, 12) / 1000;
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, now); return { s: r.status, j: await r.json() }; };
  const r = await post("osz", { code, pfx: "rh:", sql: 1 });
  assert.equal(r.j.sql, 1); assert.equal(r.j.n, 3); assert.equal(r.j.b, 300); assert.equal(r.j.max, 200); assert.equal(r.j.next, ""); assert.equal(listed, 0); assert.equal(q[1], "rh:"); assert.equal(q[2], "rh;");
  for (let i = 0; i < 10; i++) M.set("pw:u" + i + ":" + (i % 5), { t: now - (i % 2 ? 5 : 1) * 86400 });
  assert.equal((await post("osweep", { code, kind: "pw", before: now - 86400 })).s, 400);   // 3日以内は消さない
  const d = await post("osweep", { code, kind: "pw", before: now - 3 * 86400 });
  assert.equal(d.j.del, 5); assert.equal([...M.keys()].filter(k => k.startsWith("pw:")).length, 5);
});
test("osweep rh は rht: の時刻だけを見て、3日より前の預けた履歴を rh: と rht: の両方消す（12/28）", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  let reads = 0;
  const list = async (o = {}) => { const ks = [...M.keys()].sort().filter(k => (!o.prefix || k.startsWith(o.prefix)) && (!o.start || k >= o.start) && (!o.end || k < o.end)).slice(0, o.limit || 1e9); for (const k of ks) if (k.startsWith("rh:")) reads++; return new Map(ks.map(k => [k, c(M.get(k))])); };
  const st = { get: async k => { if (k.startsWith("rh:")) reads++; return c(M.get(k)); }, put: async (k, v) => M.set(k, c(v)), delete: async k => { for (const x of [].concat(k)) M.delete(x); }, list, transaction: async f => f(st) };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } }, now = Date.UTC(2026, 11, 28, 14) / 1000;
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, now); return { s: r.status, j: await r.json() }; };
  for (let i = 0; i < 700; i++) { const id = "u" + String(i).padStart(4, "0"), t = now - (i % 2 ? 10 : 1) * 86400; M.set("rht:" + id, t); M.set("rh:" + id, { t, d: "QUJD", n: 5 }); }
  M.set("a:u0001", { id: "u0001" });
  assert.equal((await post("osweep", { code, kind: "rh", before: now - 86400 })).s, 400);   // 3日以内は消さない
  const d = await post("osweep", { code, kind: "rh", before: now - 3 * 86400, dry: 1 });
  assert.equal(d.j.del, 700); assert.equal([...M.keys()].filter(k => k.startsWith("rh:")).length, 700);   // dry：数えるだけ（rh: と rht: で2つずつ）
  let start = "", n = 0;
  do { const r = await post("osweep", { code, kind: "rh", before: now - 3 * 86400, start }); assert.equal(r.s, 200); start = r.j.next; n++; } while (start && n < 20);
  assert.equal([...M.keys()].filter(k => k.startsWith("rh:")).length, 350);
  assert.equal([...M.keys()].filter(k => k.startsWith("rht:")).length, 350);
  for (const k of M.keys()) if (k.startsWith("rht:")) assert.ok(M.get(k) > now - 3 * 86400);
  assert.ok(M.has("a:u0001")); assert.equal(reads, 0);   // 大きい履歴は読まない
});
test("osweep の one・lim：1歩ずつ小さく消せる（12/28）", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const list = async (o = {}) => { const ks = [...M.keys()].sort().filter(k => (!o.prefix || k.startsWith(o.prefix)) && (!o.start || k >= o.start)).slice(0, o.limit || 1e9); return new Map(ks.map(k => [k, c(M.get(k))])); };
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => { for (const x of [].concat(k)) M.delete(x); }, list, transaction: async f => f(st) };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } }, now = Date.UTC(2026, 11, 28, 14) / 1000;
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, now); return { s: r.status, j: await r.json() }; };
  for (let i = 0; i < 95; i++) { const id = "u" + String(i).padStart(3, "0"); M.set("rht:" + id, now - 5 * 86400); M.set("rh:" + id, { d: "x" }); }
  const r1 = await post("osweep", { code, kind: "rh", before: now - 3 * 86400, one: 1, lim: 20 });
  assert.equal(r1.j.seen, 20); assert.equal(r1.j.del, 40); assert.ok(r1.j.next);
  let start = r1.j.next, n = 1;
  while (start && n < 30) { const r = await post("osweep", { code, kind: "rh", before: now - 3 * 86400, one: 1, lim: 20, start }); start = r.j.next; n++; }
  assert.equal([...M.keys()].length, 0); assert.ok(n >= 5 && n <= 7);
});
