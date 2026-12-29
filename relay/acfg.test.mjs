import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import { digest } from "./security.js";

test("チート対策の強さ：持ち主が oac で変えると me の ac に出る。幅の外は断る・非常止め・始めに戻す", async t => {
  const rows = new Map(), code = crypto.randomUUID();
  const storage = { get: async k => structuredClone(rows.get(k)), put: async (k, v) => { rows.set(k, structuredClone(v)); }, delete: async k => rows.delete(k), transaction: fn => fn(storage),
    list: async ({ prefix = "", limit = 1000 } = {}) => new Map([...rows].filter(([k]) => k.startsWith(prefix)).slice(0, limit)) };
  const obj = { ctx: { storage }, env: { OWNER_HASH: await digest("ss-owner:" + code) }, passStatus: async () => 401 };
  t.after(() => clearInterval(obj.ssMon?.tkI));
  const now = 1798540000;
  const post = async (a, b, at = now) => { const r = await ssAcct(obj, new Request("https://local.invalid/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, at); return { s: r.status, j: await r.json() }; };
  const A = (await post("new", {})).j, key = { id: A.id, sec: A.sec };
  assert.deepEqual((await post("me", key)).j.ac, {});
  assert.equal((await post("oac", { code: "x", set: { v: 180 } })).s, 401);
  const r = await post("oac", { code, set: { v: 180, sv: 1, dry: ["svm", "BAD!"] } }, now + 1); assert.deepEqual(r.j.ac, { v: 180, sv: 1, dry: ["svm"] });
  assert.deepEqual((await post("me", key, now + 2)).j.ac, { v: 180, sv: 1, dry: ["svm"] });
  assert.deepEqual([(await post("oac", { code, set: { v: 20 } }, now + 3)).s], [400]);   // 幅の外（弱めすぎ・強めすぎ）は入れない
  assert.deepEqual([(await post("oac", { code, set: { zz: 1 } }, now + 3)).s], [400]);
  assert.deepEqual((await post("oac", { code, off: 1 }, now + 4)).j.ac, { v: 180, sv: 1, dry: ["svm"], off: 1 });
  assert.deepEqual((await post("oac", { code, set: { v: null, dry: [] }, off: 0 }, now + 5)).j.ac, { sv: 1 });
  assert.deepEqual((await post("oac", { code, clear: 1 }, now + 6)).j.ac, {});
  assert.deepEqual((await post("me", key, now + 7)).j.ac, {});
  assert.equal((await post("oac", { code }, now + 8)).j.log.length, 4);
  // 別の入れ物（メモリが空）でも、保存した値を読む
  await post("oac", { code, set: { r: 4 } }, now + 9); delete obj.acfg; obj.acfgT = 0;
  assert.deepEqual((await post("me", key, now + 10)).j.ac, { r: 4 });
});

test("動きの記録から、人の反応より速い人を自動で一覧に入れる（ふつうの人は入れない・1試合だけでは入れない）", async t => {
  const rows = new Map(), code = crypto.randomUUID();
  const storage = { get: async k => structuredClone(rows.get(k)), put: async (k, v) => { rows.set(k, structuredClone(v)); }, delete: async k => rows.delete(k), transaction: fn => fn(storage),
    list: async ({ prefix = "", limit = 1000 } = {}) => new Map([...rows].filter(([k]) => k.startsWith(prefix)).slice(0, limit)) };
  const obj = { ctx: { storage }, env: { OWNER_HASH: await digest("ss-owner:" + code) }, passStatus: async () => 401 };
  t.after(() => clearInterval(obj.ssMon?.tkI));
  let now = 1798550000;
  const post = async (a, b) => { now += 60; const r = await ssAcct(obj, new Request("https://local.invalid/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, now); return { s: r.status, j: await r.json() }; };
  const mk = async () => (await post("new", {})).j;
  const fast = { n: 50, pf: 0.99, mvn: 50, mvm: 0.1 }, human = { n: 50, pf: 0.55, mvn: 40, mvm: 0.35 };
  const X = await mk(), H = await mk(), O1 = await mk(), O2 = await mk();
  await post("mst", { id: O1.id, sec: O1.sec, op: X.id, o: fast, s: human });
  assert.equal((await post("oobf", { code })).j.n, 0);   // 1試合だけでは入れない
  await post("mst", { id: O2.id, sec: O2.sec, op: X.id, o: fast, s: human });
  await post("mst", { id: O1.id, sec: O1.sec, op: H.id, o: human, s: human });
  await post("mst", { id: O2.id, sec: O2.sec, op: H.id, o: human, s: human });
  const f = (await post("oobf", { code })).j; assert.equal(f.n, 1); assert.equal(f.list[0].id, X.id); assert.deepEqual(f.list[0].why, ["mv", "pf"]);
  assert.equal((await post("oobf", { code, del: X.id })).j.n, 0);
});
