import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ssAcct, BNS, BNT } from "./ss_acct.js";
import * as Bn from "./banners.js";

const T0 = Date.parse("2026-12-28T03:00:00Z") / 1000, PASS = "test-pass-123";
function fixture() {
  const map = new Map(), store = {
    async get(k) { return structuredClone(map.get(k)); }, async put(k, v) { map.set(k, structuredClone(v)); }, async delete(k) { map.delete(k); },
    async list({ prefix = "" }) { return structuredClone(new Map([...map].filter(([k]) => k.startsWith(prefix)))); }, async transaction(fn) { return fn(store); }
  };
  const obj = { env: { OWNER_HASH: createHash("sha256").update("ss-owner:" + PASS).digest("hex") }, ctx: { storage: store }, passStatus: async () => 401 };
  return { store, async post(action, data = {}, { t = T0, lang = "ja", status = 200 } = {}) {
    const res = await ssAcct(obj, new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data), headers: { "Accept-Language": lang } }), {}, action, t), j = await res.json();
    assert.equal(res.status, status, action + " " + JSON.stringify(j).slice(0, 200)); return j;
  } };
}
const tr = Object.fromEntries(Bn.LANGS.map(l => [l, ["T-" + l, "S-" + l, "H-" + l, ["B-" + l], "U-" + l]]));
const bn = (o = {}) => ({ id: "test1", t1: T0 + 86400, t: "帯", s: "小", h: "見出し", b: ["本文"], u: "https://sausagesmash.com/", ul: "見る", tr, ...o });

test("帯：足す・言語・入れ替え・時間切れ・下げる。訳や合言葉は遊ぶ人に出ない", async () => {
  const f = fixture(), me = await f.post("new"), get = o => f.post("me", { id: me.id, sec: me.sec }, o);
  const v0 = await get(); const act = v0.bn ? v0 : null; assert.ok(act, "me の答えに bn がある");
  await f.post("bnset", { code: "ちがう", bn: bn() }, { status: 401 });
  assert.equal((await get()).bn.length, v0.bn.length);
  await f.post("bnset", { code: PASS, bn: bn() });
  let v = await get(); assert.equal(v.bn[0].id, "test1"); assert.equal(v.bn[0].t, "帯"); assert.equal("tr" in v.bn[0], false); assert.equal(v.bn.length, v0.bn.length + 1);
  v = await get({ lang: "ko-KR" }); assert.deepEqual([v.bn[0].t, v.bn[0].b[0], v.bn[0].ul], ["T-ko", "B-ko", "U-ko"]);
  await f.post("bnset", { code: PASS, bn: bn({ t: "帯2" }) }); v = await get(); assert.equal(v.bn.filter(x => x.id === "test1").length, 1); assert.equal(v.bn[0].t, "帯2");
  assert.equal((await get({ t: T0 + 86400 })).bn.some(x => x.id === "test1"), false);
  await f.post("bndel", { code: PASS, id: "test1" }); assert.deepEqual((await get()).bn.map(x => x.id), v0.bn.map(x => x.id));
  await f.post("bndel", { code: PASS, id: "test1" }, { status: 400 });
});
test("帯：最初からある帯も下げられ、同じ id で入れ替えられる", async () => {
  const f = fixture(), me = await f.post("new"), ids = async () => (await f.post("me", { id: me.id, sec: me.sec })).bn.map(x => x.id);
  assert.ok((await ids()).includes("ny1227"));
  await f.post("bndel", { code: PASS, id: "ny1227" }); assert.equal((await ids()).includes("ny1227"), false);
  await f.post("bnset", { code: PASS, bn: bn({ id: "ny1227" }) }); assert.equal((await ids()).filter(x => x === "ny1227").length, 1);
});
test("帯：おかしい中身は断る", () => {
  const e = o => Bn.clean(bn(o), T0).err;
  assert.equal(e({}), undefined); assert.equal(e({ id: "a b" }), "id"); assert.equal(e({ t1: (T0 + 86400) * 1000 }), "time"); assert.equal(e({ t1: T0 - 1 }), "time");
  assert.equal(e({ u: "javascript:alert(1)" }), "url"); assert.equal(e({ c: ["red", "#000000"] }), "color"); assert.equal(e({ b: [] }), "text");
  assert.equal(e({ tr: { en: tr.en } }), "tr"); assert.equal(e({ tr: null, notr: 1 }), undefined); assert.equal(e({ p: { o: [["a", "A"]] } }), "poll");
  assert.equal(Bn.clean(bn({ t: "<b>帯</b>" }), T0).x.t, "b帯/b");
});
test("帯：投票の選択肢は途中で変えられない", async () => {
  const f = fixture(), p = { max: 1, o: [["a", "A"], ["b", "B"]] };
  await f.post("bnset", { code: PASS, bn: bn({ p }) }); await f.post("bnset", { code: PASS, bn: bn({ p, t: "直し" }) });
  await f.post("bnset", { code: PASS, bn: bn({ p: { max: 1, o: [["a", "A"], ["c", "C"]] } }) }, { status: 400 });
});
test("帯：最初からある帯は6言語そろっている", () => { for (const x of BNS) for (const l of Bn.LANGS) { const w = BNT[x.id]?.[l]; assert.ok(w, x.id + " " + l); assert.equal(w[3].length, x.b.length, x.id + " " + l); } });
