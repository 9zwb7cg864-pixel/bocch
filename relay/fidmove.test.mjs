import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import { digest } from "./security.js";

const now = 1797985000;
test("番号が別のアカウントへ移ったら、前のアカウントが otr の fh に残る", async t => {
  const rows = new Map(), code = crypto.randomUUID();
  const storage = {
    get: async k => structuredClone(rows.get(k)),
    put: async (k, v) => { if (typeof k === "object") for (const x in k) rows.set(x, structuredClone(k[x])); else rows.set(k, structuredClone(v)); },
    delete: async k => rows.delete(k),
    transaction: fn => fn(storage),
    list: async ({ prefix = "", limit = 1000 } = {}) => new Map([...rows].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a < b ? -1 : 1).slice(0, limit)),
  };
  const obj = { ctx: { storage }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  t.after(() => clearInterval(obj.ssMon?.tkI));
  const call = async (a, b, at) => (await ssAcct(obj, new Request("https://local.invalid/" + a, { method: "POST", body: JSON.stringify(b) }), b, a, at)).json();
  const prof = JSON.stringify({ name: "テスト", fid: "12345678", lv: 3, games: 5, coin: 10 });
  const save = (x, at) => call("save", { id: x.id, sec: x.sec, p: { "ss-prof": prof }, dv: "abcdefgh" }, at);
  const A = await call("new", {}, now), B = await call("new", {}, now + 10);
  await save(A, now + 20); await save(A, now + 40);
  assert.deepEqual((await call("otr", { code, fid: "12345678" }, now + 50)).fh, []);
  await save(B, now + 60);
  const o = await call("otr", { code, fid: "12345678" }, now + 70);
  assert.equal(o.fx, B.id);
  assert.deepEqual(o.fh, [{ id: A.id, to: B.id, t: now + 60 }]);
});
