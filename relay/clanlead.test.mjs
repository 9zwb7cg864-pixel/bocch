// 12/21：まちがえてリーダーを譲った人を、運営が戻す道具 ocld（持ち主だけ）。dry は見るだけ、fid でリーダーを付けかえ、前のリーダーは副リーダー
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
test("ocld でリーダーを戻す", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => M.delete(k), list: async () => new Map(), transaction: async f => f(st) };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } };
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, 1800000000); return { s: r.status, j: await r.json() }; };
  M.set("cl:abcd1234", { id: "abcd1234", n: "横浜", mem: [{ id: "u1", k: "k1", nm: "tachibana", fid: "39131762", r: 1, t: 1 }, { id: "u2", k: "k2", nm: "B", fid: "11112222", r: 2, t: 2 }, { id: "u3", k: "k3", nm: "C", fid: "33334444", r: 0, t: 3 }], req: [] });
  assert.equal((await post("ocld", { code: "bad", cid: "abcd1234", fid: "39131762" })).s, 401);
  const d = await post("ocld", { code, cid: "abcd1234", dry: 1, fid: "39131762" });
  assert.equal(d.j.mem.find(x => x.fid === "39131762").r, 1); assert.equal(M.get("cl:abcd1234").mem[1].r, 2);   // 見るだけでは変わらない
  assert.equal((await post("ocld", { code, cid: "abcd1234", fid: "99999999" })).s, 404);
  const r = await post("ocld", { code, cid: "abcd1234", fid: "39131762" });
  assert.equal(r.j.ok, 1);
  const m = M.get("cl:abcd1234").mem;
  assert.deepEqual(m.map(x => x.r), [2, 1, 0]);
  assert.equal(M.get("cl:abcd1234").ldl.length, 1);
  assert.equal((await post("ocld", { code, cid: "abcd1234", fid: "39131762" })).j.same, 1);
});
