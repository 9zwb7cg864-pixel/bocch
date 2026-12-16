// node --test iap.test.mjs。実データ・外部通信は使わず、署名確認後の決済を模擬する。
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, settle, SS_GEAR } from "./ss_acct.js";

const now = Date.parse("2026-12-17T00:00:00Z") / 1000, pack = "bp960";
const profile = own => ({ "ss-prof": JSON.stringify({ rk: { own, eq: 0 } }) });

async function fixture() {
  let rows = new Map(), tail = Promise.resolve();
  const store = map => ({
    get: async key => structuredClone(map.get(key)),
    put: async (key, value) => map.set(key, structuredClone(value)),
    delete: async key => map.delete(key)
  });
  const st = {
    get: k => store(rows).get(k),
    put: (k, v) => store(rows).put(k, v),
    delete: k => store(rows).delete(k),
    transaction(fn) {
      const pending = tail.then(async () => {
        const draft = structuredClone(rows), result = await fn(store(draft));
        rows = draft;
        return result;
      });
      tail = pending.catch(() => {});
      return pending;
    }
  };
  async function post(action, data = {}, status = 200) {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const response = await ssAcct({ ctx: { storage: st }, env: {} }, req, {}, action, now);
    assert.equal(response.status, status, action);
    return response.json();
  }
  async function user() {
    const { id, sec } = await post("new");
    await post("age", { id, sec, band: "adult" });
    const read = () => st.get("a:" + id);
    const update = async patch => st.put("a:" + id, { ...await read(), ...patch });
    const api = (action, args, status) => post(action, { id, sec, ...args }, status);
    const hh = (await read()).sh;
    const give = (tid, extra = {}) => settle(st, now, { id, hh, pack, key: "iap:" + tid, tid, live: true, ...extra });
    return { id, read, update, api, give };
  }
  return { ...await user(), st, user };
}

for (const source of ["log", "bpPaid"]) {
  for (const action of ["me", "iapchk", "bpc"]) {
    test(source + " から今季のパスを復元する " + action, async () => {
      const f = await fixture();
      await f.update({ age: "u16", mon: { "2026-12": 4500 }, bpc: { s: 1, p: [8], f: [10] } });
      if (source === "log") await f.update({ log: [{ t: now - 40, pack, iap: "one" }] });
      else await f.st.put("bpPaid:" + f.id + ":1", "iap:one");
      const result = await f.api(action, { pack, row: "p", t: 3 }, action === "iapchk" ? 409 : 200);
      if (action === "iapchk") assert.equal(result.err, "already");
      else assert.equal(result.bpu, 1);
      const a = await f.read();
      assert.equal(a.bpu, 1);
      assert.deepEqual(a.bpc.p, action === "bpc" ? [8, 3] : [8]);
      assert.equal(a.mon["2026-12"], 4500);
      assert.equal(a.spent, 0);
      assert.equal(a.gem, 60);
      assert.equal((await f.api("bpc", { row: "p", t: 8 }, 409)).err, "have");
    });
  }
}

test("過去の購入、返金、保留だけなら解放しない", async () => {
  const f = await fixture();
  await f.update({ log: [{ pack, t: now - 70 * 86400 }, { pack, t: now, rf: "JP" }, { pack, t: now, held: 1 }] });
  await f.st.put("bpPaid:" + f.id + ":0", "iap:old");
  assert.equal((await f.api("me")).bpu, 0);
  assert.equal((await f.api("bpc", { row: "p", t: 3 }, 403)).err, "locked");
  assert.equal((await f.api("iapchk", { pack })).ok, 1);
});

test("購入元の UUID は同じアカウントだけに有効。別の端末からの再送も1回だけ", async () => {
  const a = await fixture(), b = await a.user();
  const { appAccountToken: token } = await a.api("iapchk", { pack });
  assert.match(token, /^[0-9a-f-]{36}$/);
  assert.equal((await a.api("iapchk", { pack: "p120" })).appAccountToken, token);
  assert.notEqual((await b.api("iapchk", { pack })).appAccountToken, token);
  for (const appAccountToken of [token, "", null, 7]) {
    assert.equal((await b.give("one", { appAccountToken })).err, "account");
    assert.equal(await a.st.get("e:iap:one"), undefined);
  }
  const order = { appAccountToken: token.toUpperCase() };
  const two = await Promise.all([a.give("one", order), a.give("one", order)]);
  assert.equal(two.filter(x => x.dup).length, 1);
  assert.equal((await a.read()).spent, 960);
  assert.equal((await b.give("one")).err, "account");
  assert.equal((await a.give("one", { ...order, pack: "p120" })).err, "mismatch");
  assert.equal((await a.give("two", order)).held, 1);
  assert.equal((await a.give("two", order)).held, 1);
  assert.equal((await a.read()).log.length, 1);
  assert.equal((await b.read()).spent, 0);
  assert.equal((await a.api("iap", { jws: "invalid", appAccountToken: token }, 400)).err, "verify");
});

test("上限を超えた決済は何度送っても保留。旧版・試験購入の扱いを維持する", async () => {
  const f = await fixture();
  await f.update({ age: "u16", mon: { "2026-12": 4500 } });
  assert.equal((await f.api("iapchk", { pack }, 403)).err, "limit");
  assert.equal((await f.give("first")).held, 1);
  await f.update({ age: "adult" });
  assert.equal((await f.give("first")).held, 1);
  await f.give("sandbox", { pack: "p120", sb: true, live: false });
  await f.give("legacy", { pack: "p120" });
  assert.equal((await f.give("legacy", { pack: "p120" })).dup, 1);
  const a = await f.read();
  assert.equal(a.gem, 180);
  assert.equal(a.spent, 120);
  assert.equal(a.bpu, undefined);
});

test("初回特典は2つの決済、再送、受取通知、2台の保存を経ても1本", async () => {
  const f = await fixture(), base = profile({ 0: 1 });
  await f.update({ p: base });
  await Promise.all(["one", "two"].map(t => f.give(t, { pack: "p1220" })));
  const gift = (await f.read()).srGift;
  assert.equal(SS_GEAR.rk[gift.id], "SR");
  assert.notEqual(gift.id, "100");
  assert.equal(gift.count, 1);
  await f.give("one", { pack: "p1220" });
  const me = await f.api("me");
  assert.equal(me.gem, 60 + 2 * 680);
  assert.equal(me.sr, 0);
  assert.equal(me.srNotice, 1);
  assert.deepEqual(me.gear.rk, [gift.id]);
  await f.api("srack");
  assert.equal((await f.api("srack")).srNotice, 0);
  const p = profile({ 0: 1, [gift.id]: 1 });
  for (const dv of ["first", "second"]) await f.api("save", { p, bs: base, bq: 1, nq: 2, dv });
  const a = await f.read();
  assert.deepEqual(a.srGift, gift);
  assert.equal(JSON.parse(a.p["ss-prof"]).rk.own[gift.id], 1);
});

test("旧版で受け取った人には再付与せず、全種類所持時は1本分だけ増やす", async () => {
  const f = await fixture();
  await f.update({ spent: 1220 });
  await f.api("srack");
  assert.equal((await f.api("me")).srGift, undefined);
  const other = await f.user();
  const own = Object.fromEntries(Object.keys(SS_GEAR.rk).map(id => [id, 1]));
  await other.update({ spent: 1220, p: profile(own) });
  const gift = (await other.api("me")).srGift;
  assert.equal(gift.count, 2);
  assert.deepEqual((await other.api("me")).srGift, gift);
});

test("付与記録と今季の索引を残して履歴だけが消えた取引は、再送しても使用額を増やさない", async () => {
  const f = await fixture();
  await f.give("one");
  await f.update({ log: [], bpu: 0 });
  assert.equal((await f.give("one")).dup, 1);
  const a = await f.read();
  assert.equal(a.bpu, 1);
  assert.equal(a.spent, 960);
  assert.equal(a.mon["2026-12"], 960);
  assert.equal((await f.give("two")).held, 1);
});
