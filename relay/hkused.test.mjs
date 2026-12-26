// 12/27：1回使った引き継ぎコードは「見つかりません」ではなく「もう使った（used）」と答える。30日たったら印は片づける
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
test("使ったコードは used と答える", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => M.delete(k),
    list: async o => new Map([...M].filter(([k]) => k.startsWith(o.prefix || "") && (!o.startAfter || k > o.startAfter)).sort((x, y) => x[0] < y[0] ? -1 : 1).slice(0, o.limit || 1000).map(([k, v]) => [k, c(v)])), transaction: async f => f(st) };
  const obj = { ctx: { storage: st }, env: {} }, NOW = 1798300000;
  const post = async (a, b, now = NOW) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, now); return { s: r.status, j: await r.json() }; };
  const o = (await post("new", {})).j;
  const cd = (await post("code", { id: o.id, sec: o.sec, pw: "pan12345" })).j; assert.ok(cd.code, JSON.stringify(cd));
  const pk = await post("peek", { code: cd.code, pw: "pan12345" }); assert.equal(pk.j.id, o.id);
  const tk = await post("take", { code: cd.code, pw: "pan12345" }); assert.equal(tk.j.id, o.id); assert.ok(tk.j.sec);
  // 同じコードをもう一度：used（合言葉が合っていても・違っていても同じ。アカウントの中身は返さない）
  for (const pw of ["pan12345", "zzzz"]) { const r = await post("peek", { code: cd.code, pw }); assert.equal(r.s, 401); assert.equal(r.j.why, "used"); assert.equal(r.j.id, undefined); }
  const r2 = await post("take", { code: cd.code, pw: "pan12345" }); assert.equal(r2.j.why, "used"); assert.equal(r2.j.sec, undefined);
  // 欄が逆でも used
  assert.equal((await post("peek", { code: "pan12345", pw: cd.code })).j.why, "used");
  // 一度も無いコードは今までどおり nocode
  assert.equal((await post("peek", { code: "ABCDEFGHJK", pw: "pan12345" })).j.why, "nocode");
  // 30日すぎた印は used と言わない
  assert.equal((await post("peek", { code: cd.code, pw: "pan12345" }, NOW + 31 * 86400)).j.why, "nocode");
  // 新しいコードはふつうに使える
  const cd2 = (await post("code", { id: o.id, sec: o.sec, pw: "pan12345" })).j; assert.ok(cd2.code && cd2.code !== cd.code);
  assert.equal((await post("peek", { code: cd2.code, pw: "pan12345" })).j.id, o.id);
});
