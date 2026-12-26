// 12/22：消したアカウントの持ち物の控え（dela:）・odrs で作り直したアカウントへ移す・obpu でパスを有料に戻す・消したアカウントの me は gone
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
test("削除の控えと戻す道具", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => M.delete(k),
    list: async o => new Map([...M].filter(([k]) => k.startsWith(o.prefix || "") && (!o.startAfter || k > o.startAfter)).sort((x, y) => x[0] < y[0] ? -1 : 1).slice(0, o.limit || 1000).map(([k, v]) => [k, c(v)])), transaction: async f => f(st) };
  const code = "testcode", obj = { ctx: { storage: st }, env: { OWNER_HASH: await digest("ss-owner:" + code) } }, NOW = 1797900000;
  const post = async (a, b, now = NOW) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, now); return { s: r.status, j: await r.json() }; };
  const o = (await post("new", {})).j; assert.ok(o.id && o.sec);
  const sn = (await post("obpu", { code, id: o.id, dry: 1 })).j.sn;
  const A = M.get("a:" + o.id); A.gem = 300; A.bpu = sn; A.bpc = { s: sn, f: [10], p: [5, 10] }; A.gear = { rk: ["65"] }; A.cos = ["sausage_santa"]; A.spent = 960; A.gp = 120; A.gy = 610; A.ctk10 = 1; A.cgp = 99; A.titles = ["holyNight"]; A.rt = 1500;
  A.p = { "ss-prof": JSON.stringify({ name: "テスト", fid: "80127120", bp: { s: sn, p: 4125, cp: { 5: 1, 10: 1 }, cf: { 10: 1 } } }) }; M.set("a:" + o.id, A);
  M.set("dela:000", { t: NOW - 31 * 86400, gem: 1 });   // 30日すぎた控えは消える
  for (let i = 0; i < 60; i++) M.set("dela:a" + String(i).padStart(3, "0"), { t: NOW - 86400, gem: 1 });   // 期限内の控えが50件より多くても
  M.set("dela:zzz", { t: NOW - 40 * 86400, gem: 1 });   // 後ろの期限切れも、何回かの削除で順に消える
  const d = await post("adel", { id: o.id, sec: o.sec }); assert.equal(d.j.ok, 1);
  assert.equal(M.has("a:" + o.id), false); assert.equal(M.has("dela:000"), false); assert.equal(M.has("dela:zzz"), true);
  const D = M.get("dela:" + o.id); assert.equal(D.gem, 300); assert.equal(D.gp, 120); assert.equal(D.gy, 610); assert.equal(D.ctk10, 1); assert.equal(D.cgp, 99); assert.deepEqual(D.titles, ["holyNight"]); assert.equal(D.rest.rt, 1500); assert.equal(D.rest.shs, undefined); assert.equal(D.rest.p, undefined); assert.equal(D.fid, "80127120"); assert.equal(D.bpu, sn);
  const me = await post("me", { id: o.id, sec: o.sec }); assert.equal(me.s, 401); assert.equal(me.j.err, "gone");
  assert.equal((await post("me", { id: "zzzzzzzzzz", sec: "x" })).j.err, "auth");   // ほかは今までどおり
  const n = (await post("new", {})).j; const B = M.get("a:" + n.id); B.p = A.p; M.set("a:" + n.id, B);   // 手元の進み具合が移った新しいアカウント
  // obpu：見るだけ・有料にする・2回目は same
  const v = (await post("obpu", { code, id: n.id, dry: 1 })).j; assert.equal(v.bpu, 0); assert.equal(v.tier, 27); assert.deepEqual(v.cp, [5, 10]); assert.equal(v.canGem, 120);
  assert.equal((await post("obpu", { code: "bad", id: n.id, on: 1 })).s, 401);
  // odrs：見るだけでは変わらない
  const dry = (await post("odrs", { code, from: o.id, to: n.id, dry: 1 })).j; assert.equal(dry.plan.gem, 300); assert.equal(dry.plan.bpu, 1); assert.equal(M.get("a:" + n.id).gem, 60);
  const r = (await post("odrs", { code, from: o.id, to: n.id, why: "test" })).j; assert.equal(r.ok, 1);
  const T = M.get("a:" + n.id); assert.equal(T.gem, 360); assert.equal(T.bpu, sn); assert.deepEqual(T.bpc.p, [5, 10]); assert.deepEqual(T.gear.rk, ["65"]); assert.deepEqual(T.cos, ["sausage_santa"]); assert.equal(T.gp, 120); assert.equal(T.gy, 610); assert.equal(T.ctk10, 1); assert.equal(T.cgp, 99); assert.deepEqual(T.titles, ["holyNight"]); assert.equal(M.get("title:" + n.id), "holyNight"); assert.equal(T.spent, 960);
  assert.equal(r.to.canGem, 120);   // 15・20・25 段はまだ受け取れる
  assert.equal((await post("odrs", { code, from: o.id, to: n.id })).j.same, 1); assert.equal(M.get("a:" + n.id).gem, 360);   // 2回目は移さない
  const on = (await post("obpu", { code, id: n.id, on: 1 })).j; assert.equal(on.same, 1);
  for (let i = 0; i < 3 && M.has("dela:zzz"); i++) { const x = (await post("new", {})).j; assert.equal((await post("adel", { id: x.id, sec: x.sec })).j.ok, 1); }
  assert.equal(M.has("dela:zzz"), false); assert.equal(M.has("dela:a000"), true);   // 後ろの期限切れも消え、期限内は残る
  const C = (await post("new", {})).j; const on2 = (await post("obpu", { code, id: C.id, on: 1, why: "t" })).j; assert.equal(on2.ok, 1); assert.equal(on2.bpu, 1); assert.equal(M.get("a:" + C.id).adj.at(-1).bpu, sn);
});
test("引き継ぎコードは1回だけ・ほかの端末をすべてログアウト", async () => {
  const M = new Map(), c = v => v === undefined ? undefined : structuredClone(v);
  const st = { get: async k => c(M.get(k)), put: async (k, v) => M.set(k, c(v)), delete: async k => M.delete(k),
    list: async o => new Map([...M].filter(([k]) => k.startsWith(o.prefix || "") && (!o.startAfter || k > o.startAfter)).sort((x, y) => x[0] < y[0] ? -1 : 1).slice(0, o.limit || 1000).map(([k, v]) => [k, c(v)])), transaction: async f => f(st) };
  const obj = { ctx: { storage: st }, env: {} }, NOW = 1797900000;
  const post = async (a, b) => { const r = await ssAcct(obj, new Request("https://x/ss-v1-acct/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, NOW); return { s: r.status, j: await r.json() }; };
  const o = (await post("new", {})).j;
  const code = (await post("code", { id: o.id, sec: o.sec, pw: "abcd1234" })).j.code; assert.ok(code);
  const t1 = await post("take", { code, pw: "abcd1234" }); assert.equal(t1.j.id, o.id);
  const t2 = await post("take", { code, pw: "abcd1234" }); assert.equal(t2.s, 401);   // 2回目は使えない
  assert.equal(M.get("a:" + o.id).code, undefined);
  const code2 = (await post("code", { id: o.id, sec: o.sec, pw: "abcd1234" })).j.code; assert.ok(code2 && code2 !== code);   // 出し直すと新しいコード
  const t3 = (await post("take", { code: code2, pw: "abcd1234" })).j;
  // 端末は3つ（o・t1・t3）。o で「ほかをログアウト」
  const L = await post("lout", { id: o.id, sec: o.sec }); assert.equal(L.j.ok, 1); assert.equal(L.j.n, 2);
  assert.equal((await post("me", { id: o.id, sec: o.sec })).s, 200);
  const m1 = await post("me", { id: o.id, sec: t1.j.sec }); assert.equal(m1.s, 401); assert.equal(m1.j.err, "out");
  assert.equal((await post("adel", { id: o.id, sec: t3.sec })).s, 401);   // 外した鍵では削除もできない
  assert.equal((await post("me", { id: o.id, sec: "zzzz" })).j.err, "auth");
  const code3 = (await post("code", { id: o.id, sec: o.sec, pw: "abcd1234" })).j.code;
  await post("lout", { id: o.id, sec: o.sec }); assert.equal((await post("take", { code: code3, pw: "abcd1234" })).s, 401);   // ログアウトで出してあったコードも無効
});
