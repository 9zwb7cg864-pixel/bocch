// node --test starter.test.mjs。初心者パック：1人1回・払ったことのない人だけ・引換券とジェムが1回だけ付く
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, settle, SS_IAP, SS_PACKS, iapOldForTest as iapOld } from "./ss_acct.js";
import { ingest } from "./business.js";

const now = Date.parse("2026-12-26T00:00:00Z") / 1000, pack = "st480", APP = { "X-App": "1" };
function storage() {
  let rows = new Map(), tail = Promise.resolve();
  const S = m => ({ list: async ({ prefix = "", startAfter = "", limit = Infinity } = {}) => new Map([...m].filter(([k]) => k.startsWith(prefix) && k > startAfter).slice(0, limit)),
    get: async k => structuredClone(m.get(k)), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async k => m.delete(k) });
  return { list: o => S(rows).list(o), get: k => S(rows).get(k), put: (k, v) => S(rows).put(k, v), delete: k => S(rows).delete(k),
    transaction(fn) { const p = tail.then(async () => { const d = structuredClone(rows), r = await fn(S(d)); rows = d; return r; }); tail = p.catch(() => {}); return p; } };
}
async function user() {
  const st = storage(), post = async (action, data = {}, status = 200, headers = {}) => {
    const r = await ssAcct({ ctx: { storage: st }, env: { SS_GO_EARLY: "1" } }, new Request("https://local.invalid/", { method: "POST", headers, body: JSON.stringify(data) }), {}, action, now);
    assert.equal(r.status, status, action); return r.json(); };
  const { id, sec } = await post("new"); await post("age", { id, sec, band: "adult" });
  const read = () => st.get("a:" + id), hh = (await read()).sh;
  return { id, st, read, update: async p => st.put("a:" + id, { ...await read(), ...p }), api: (a, d, s, h = APP) => post(a, { id, sec, ...d }, s, h),
    give: (tid, x = {}) => settle(st, now, { id, hh, pack, key: "iap:" + tid, tid, live: true, ...x }), web: (ev, x = {}) => settle(st, now, { id, pack, key: ev, live: true, ...x }) };
}

test("買うと引換券1枚とジェム180個。送り直しでは増えず、その後は見せない", async () => {
  const f = await user(), g0 = (await f.read()).gem;
  assert.equal((await f.api("me")).st, 1);
  assert.equal((await f.api("iapchk", { pack })).ok, 1);
  const r = await Promise.all([f.give("a"), f.give("a")]);
  assert.equal(r.filter(x => x.dup).length, 1);
  const a = await f.read();
  assert.deepEqual([a.gem, a.cht, a.spent, a.gp, a.gy, a.log.length], [g0 + 180, 1, 480, 180, 480, 1]);
  assert.equal((await f.api("me")).st, 0);
  assert.equal((await f.api("iapchk", { pack }, 409)).err, "already");
  const b = await f.api("buy", { kind: "ch", k: "wiener", tk: 1 });
  assert.ok(b.chars.includes("wiener")); assert.equal(b.cht, 0); assert.equal(b.gem, g0 + 180);
  assert.equal((await f.give("a")).dup, 1); assert.equal((await f.read()).cht, 0);
});

test("2回目の支払いは渡さずに保留。ウェブとアプリをまたいでも1回だけ", async () => {
  const f = await user(), g0 = (await f.read()).gem;
  await f.web("cs1"); assert.equal((await f.web("cs1")).dup, 1);
  assert.equal((await f.web("cs2")).held, 1); assert.equal((await f.give("b")).held, 1);
  const a = await f.read(); assert.deepEqual([a.gem, a.cht, a.spent], [g0 + 180, 1, 480]);
  await f.update({ st1: 0, log: [], cht: 0 });   // 記録が消えても、支払いの合図が残っていれば渡さない
  assert.equal((await f.web("cs3")).held, 1);
});

test("払ったことがある人・キャラがそろっている人・上限の人には売らない", async () => {
  for (const p of [{ spent: 120 }, { pass: { end: now - 9 } }, { log: [{ t: now - 9, pack: "p120" }] }, { chars: ["chorizo", "frank", "wiener", "hotdog"] }, { chars: ["chorizo", "frank", "wiener"], cht: 1 }]) {
    const f = await user(); await f.update(p);
    assert.equal((await f.api("me")).st, 0, JSON.stringify(p)); assert.equal((await f.api("iapchk", { pack }, 409)).err, "already");
  }
  const f = await user(); await f.update({ age: "u16", mon: { "2026-12": 4600 } });
  assert.equal((await f.api("iapchk", { pack }, 403)).err, "limit");
});

test("ブラウザ版の支払いのページに自分の番号が付く。売上の集計に入る", async () => {
  const f = await user(), web = await f.api("me", {}, 200, {});
  assert.equal(web.st, 0 + !!(await import("./ss_acct.js")).SS_LINKS.st480);
  const l = await f.api("link", { pack }, 200, {}); assert.equal(l.url, "https://buy.stripe.com/28E7sMbVieZU0pY5debEA0f?client_reference_id=" + f.id);
  assert.equal((await import("./ss_acct.js")).SS_PLINK.plink_1UqWlVJtlikVXrFttpqivTdI, pack);
  assert.equal(SS_IAP["com.sausagesmash.game.start480"], pack); assert.equal(SS_PACKS[pack].yen, 480);
  const r = await f.give("z"), index = new Map(); ingest(index, "e:iap:z", r.receipt);
  assert.equal(index.get("e:iap:z").yen, 480);
});

test("課金の一覧からあふれた分も合計に残る。2回目からは数え直さない", async () => {
  const st = storage(); assert.equal((await iapOld(st)).n, 0); assert.equal(await st.get("iapold"), undefined);
  for (let i = 0; i < 620; i++) await st.put("e:iap:" + String(i).padStart(4, "0"), i < 10 ? { t: now - 9000 + i, id: "a" } : { t: now - 9000 + i, id: "a", yen: 120, live: true, sb: i === 11 ? 1 : 0 });
  await st.put("iaplog", Array.from({ length: 500 }, (_, i) => ({ t: now - 9000 + 120 + i, yen: 120, sb: 0 })));
  const o = await iapOld(st); assert.deepEqual([o.n, o.yen, o.u], [109, 109 * 120, 10]); assert.deepEqual(o.m["2026-12"], [109, 109 * 120]);
  await st.put("e:iap:0000", { t: 1, yen: 9 }); assert.deepEqual(await iapOld(st), o);
});
