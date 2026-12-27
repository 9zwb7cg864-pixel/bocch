// node --test iap.test.mjs。実データ・外部通信は使わず、決済と署名付きの通知を模擬する。
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { registerHooks } from "node:module";
import { ssAcct, settle, SS_GEAR, SS_COS, COSGA, COSGA_OFF, SS_PLINK, SS_SEA_PL } from "./ss_acct.js";

// Worker の基底クラスだけ差し替え、署名確認とアカウントへの中継は本体を通す。
const hooks = registerHooks({
  resolve(spec, context, next) {
    return spec === "cloudflare:workers" ? { shortCircuit: true, url: "data:text/javascript,export class DurableObject {}" } : next(spec, context);
  }
});
const { Topic, default: worker } = await import("./worker.js");
hooks.deregister();

const now = Date.parse("2026-12-17T00:00:00Z") / 1000, pack = "bp960";
const profile = own => ({ "ss-prof": JSON.stringify({ rk: { own, eq: 0 } }) });

function memoryStorage() {
  let rows = new Map(), tail = Promise.resolve();
  const store = map => ({
    list: async ({ prefix, startAfter = "", limit = Infinity }) => new Map(
      [...map].filter(([k]) => k.startsWith(prefix) && k > startAfter).sort(([a], [b]) => a < b ? -1 : 1).slice(0, limit)),
    get: async key => structuredClone(map.get(key)),
    put: async (key, value) => map.set(key, structuredClone(value)),
    delete: async key => map.delete(key)
  });
  const st = {
    list: opts => store(rows).list(opts),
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
  return st;
}

async function fixture(env = {}) {
  const st = memoryStorage();
  async function post(action, data = {}, status = 200, headers = {}) {
    const req = new Request("https://local.invalid/", { method: "POST", headers, body: JSON.stringify(data) });
    const response = await ssAcct({ ctx: { storage: st }, env: { SS_GO_EARLY: "1", ...env } }, req, {}, action, now);
    assert.equal(response.status, status, action);
    return response.json();
  }
  async function user() {
    const { id, sec } = await post("new");
    await post("age", { id, sec, band: "adult" });
    const read = () => st.get("a:" + id);
    const update = async patch => st.put("a:" + id, { ...await read(), ...patch });
    const api = (action, args, status, headers) => post(action, { id, sec, ...args }, status, headers);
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
      await f.update({ age: "u16", mon: { "2026-12": 4500 }, bpc: { s: 1, p: [8], f: [10] }, p: { "ss-prof": JSON.stringify({ bp: { s: 1, p: 1500 } }) } });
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

async function payments(env = {}) {
  const f = await fixture(env), secret = crypto.randomUUID();
  const acct = { ctx: { storage: f.st }, env: { STRIPE_WEBHOOK_SECRET: secret } };
  const target = { fetch: req => ssAcct(acct, req, {}, new URL(req.url).pathname.split("/").pop(), now) };
  const pay = { ctx: { storage: memoryStorage() }, env: { ...acct.env, TOPIC: { idFromName: n => n, get: () => target } } };
  env.STRIPE_WEBHOOK_SECRET = secret;
  env.TOPIC = { idFromName: n => n, get: name => {
    assert.equal(name, "bocch-v1-pay");
    return { fetch: req => Topic.prototype.pay.call(pay, req, {}, new URL(req.url).pathname.split("/").pop(), now) };
  } };
  async function send(type, object, { created = now, live = true, invalid = false, status = 200 } = {}) {
    const body = JSON.stringify({ id: crypto.randomUUID(), type, created, livemode: live, data: { object } });
    const sig = createHmac("sha256", invalid ? "invalid" : secret).update(now + "." + body).digest("hex");
    const request = new Request("https://local.invalid/", { method: "POST", headers: { "Stripe-Signature": "t=" + now + ",v1=" + sig }, body });
    const res = await Topic.prototype.pay.call(pay, request, {}, "hook", now);
    assert.equal(res.status, status, type);
    return res.json();
  }
  const link = (pack, sea) => Object.entries(sea ? SS_SEA_PL : SS_PLINK).find(([, k]) => k === pack)[0];
  const start = (sub, sea = false) => send("checkout.session.completed", {
    id: "cs_" + sub, subscription: sub, mode: "subscription", payment_link: link("pass", sea),
    client_reference_id: f.id, customer: "cus_" + sub, payment_status: "paid"
  });
  return { ...f, send, start, link, pay };
}

test("初回と更新を区別し、月をまたいだ再送や別の通知番号でも請求書ごとに1回だけ使用額に加算", async () => {
  const f = await payments(), sub = "sub_test";
  await f.update({ age: "u16", mon: { "2026-12": 4500 } });
  await f.start(sub);
  await f.start(sub);
  const bill = { id: "in_cycle", subscription: sub, currency: "jpy", amount_paid: 480, status: "paid", billing_reason: "subscription_cycle" };
  await f.send("invoice.paid", { ...bill, billing_reason: "subscription_create" });
  assert.equal((await f.read()).mon["2026-12"], 4980);
  const afterStart = await f.read();
  await Promise.all([f.send("invoice.paid", bill), f.send("invoice.payment_succeeded", bill)]);
  await f.send("invoice.paid", { ...bill, id: "in_previous", status_transitions: { paid_at: Date.parse("2026-11-30T14:59:59Z") / 1000 } });
  assert.deepEqual(await f.read(), { ...afterStart, mon: { "2026-12": 5460, "2026-11": 480 } });
  assert.equal((await f.api("iapchk", { pack: "p120" }, 403)).left, 0);
  assert.equal((await f.give("after", { pack: "p120" })).err, "limit");
});

test("半額契約と新形式の請求書。署名不正、他の契約、未払い、初月、テスト通知は数えない", async () => {
  const f = await payments(), sub = "sub_sea";
  await f.start(sub, true);
  await f.send("charge.succeeded", { id: "ch_sea", customer: "cus_" + sub, payment_method_details: { card: { country: "TH" } } });
  const bill = { id: "in_sea", parent: { subscription_details: { subscription: { id: sub } } }, currency: "jpy", amount_paid: 240,
    status_transitions: { paid_at: Date.parse("2026-11-30T15:00:00Z") / 1000 }, billing_reason: "subscription_cycle" };
  await f.send("invoice.paid", bill, { invalid: true, status: 400 });
  await f.send("invoice.paid", bill, { live: false });
  for (const patch of [{ subscription: "else", parent: null }, { status: "open" }, { amount_paid: 0 }, { currency: "usd" }, { billing_reason: "subscription_create" }]) {
    await f.send("invoice.paid", { ...bill, ...patch });
  }
  await f.send("invoice.payment_failed", bill);
  assert.equal((await f.read()).mon["2026-12"], 240);
  assert.equal((await f.api("renew", { sub, invoice: bill.id, yen: 240, paidAt: now }, 403)).err, "forbidden");
  await f.send("invoice.payment_succeeded", bill);
  assert.equal((await f.read()).mon["2026-12"], 480);
  assert.equal((await f.read()).spent, 240);
});

test("ウェブの2件の購入を事前確認できても確定時に超過分は保留。再送でも付与しない", async () => {
  const f = await payments();
  await f.update({ age: "u20", mon: { "2026-12": 9880 } });
  const pay = id => f.send("checkout.session.completed", { id, payment_link: f.link("p120"), payment_status: "paid", client_reference_id: f.id });
  for (let i = 0; i < 2; i++) assert.ok((await f.api("link", { pack: "p120" })).url);
  await Promise.all([pay("first"), pay("second")]);
  await pay("first");
  await pay("second");
  const a = await f.read();
  assert.equal(a.mon["2026-12"], 10000);
  assert.equal(a.spent, 120);
  assert.equal(a.log.length, 1);
  assert.deepEqual(a.payHold.map(p => p.why), ["limit"]);
});

test("月パスの更新記録に失敗したら通知の再送を求め、再試行しても加算は1回", async () => {
  const f = await payments(), sub = "sub_retry";
  await f.start(sub);
  const bill = { id: "in_retry", subscription: sub, currency: "jpy", amount_paid: 480, billing_reason: "subscription_cycle" };
  const transaction = f.st.transaction;
  f.st.transaction = fn => transaction(async tx => { await fn(tx); throw Error("write failed"); });
  await f.send("invoice.paid", bill, { status: 503 });
  f.st.transaction = transaction;
  assert.equal((await f.read()).mon["2026-12"], 480);
  assert.equal(await f.st.get("renew:" + bill.id), undefined);
  await f.send("invoice.paid", bill);
  await f.send("invoice.paid", bill);
  assert.equal((await f.read()).mon["2026-12"], 960);
});

test("承認待ちの間に別の端末で購入。残額がなくなったら承認後も再送時も付与しない", async () => {
  const f = await payments(), before = 4880;
  await f.update({ age: "u16", mon: { "2026-12": before } });
  const { appAccountToken } = await f.api("iapchk", { pack: "p120" });
  await f.api("link", { pack: "p120" });
  await f.send("checkout.session.completed", { id: "cs_second", payment_status: "paid", payment_link: f.link("p120"), client_reference_id: f.id });
  const pending = { pack: "p120", appAccountToken };
  const first = await f.give("pending", pending);
  assert.equal(first.err, "limit");
  assert.equal(first.held, 1);
  assert.equal(first.id, undefined);
  assert.equal((await f.give("pending", pending)).held, 1);
  const a = await f.read();
  assert.equal(a.mon["2026-12"], 5000);
  assert.equal(a.gem, 120);
  assert.equal(a.payHold.length, 1);
});

test("別端末の旧アプリと新アプリで同時に決済しても、上限に収まる1件だけ付与", async () => {
  const f = await fixture();
  await f.update({ age: "u20", mon: { "2026-12": 9390 } });
  const { appAccountToken } = await f.api("iapchk", { pack: "p610" });
  const old = () => f.give("old", { pack: "p610" });
  const current = () => f.give("new", { pack: "p610", appAccountToken });
  const results = await Promise.all([old(), current(), old(), current()]);
  assert.equal(results.filter(x => x.held).length, 2);
  assert.equal(results.filter(x => x.dup).length, 1);
  const a = await f.read();
  assert.equal(a.mon["2026-12"], 10000);
  assert.equal(a.spent, 610);
  assert.equal(a.gem, 380);
  assert.equal(a.payHold.length, 1);
});

test("月末の購入が翌月に初めて届くときも決済月の枠を見る。再送で別の月に移さない", async () => {
  const f = await payments(), paidAt = Date.parse("2026-11-30T14:59:59Z") / 1000;
  await f.update({ age: "u16", mon: { "2026-11": 4880 } });
  const session = { id: "cs_late", payment_link: f.link("p120"), client_reference_id: f.id, payment_status: "paid" };
  await f.send("checkout.session.async_payment_succeeded", session, { created: paidAt });
  await f.send("checkout.session.completed", session);
  const held = await f.give("late", { pack: "p120", paidAt });
  assert.equal(held.err, "limit");
  assert.equal((await f.give("late", { pack: "p120" })).held, 1);
  assert.deepEqual((await f.read()).mon, { "2026-11": 5000 });
  assert.equal((await f.give("today", { pack: "p120", paidAt: paidAt + 1 })).a.mon["2026-12"], 120);
});

test("契約状態の通知では加算せず、更新後は承認待ちと新しい購入の両方で残額を確認する", async () => {
  const f = await payments(), sub = "sub_pending", pk = "p120";
  await f.update({ age: "u16", mon: { "2026-12": 4040 } });
  await f.start(sub);
  const { appAccountToken } = await f.api("iapchk", { pack: pk });
  const status = () => f.send("customer.subscription.updated", { id: sub, status: "active", current_period_end: now + 32 * 86400 });
  await status();
  assert.equal((await f.api("me")).mon, 4520);
  await f.send("invoice.paid", { id: "in_next", subscription: sub, currency: "jpy", amount_paid: 480, billing_reason: "subscription_cycle" });
  await status();
  assert.equal((await f.api("me")).mon, 5000);
  for (const action of ["link", "iapchk"]) assert.equal((await f.api(action, { pack: pk }, 403)).left, 0);
  const late = await f.give("pending", { pack: pk, appAccountToken });
  assert.equal(late.held, 1);
  assert.equal(late.err, "limit");
  assert.equal((await f.read()).gem, 60);
});

test("削除時は利用期限を過ぎても自動更新を確認。解約予約後は削除でき、遅れて届いた通知では復活しない", async () => {
  const f = await payments(), sub = "sub_del";
  await f.start(sub);
  const status = (cancel, created, state = "past_due") => f.send("customer.subscription.updated", {
    id: sub, status: state, current_period_end: state === "active" ? now + 60 : now - 1, cancel_at_period_end: cancel
  }, { created });
  await status(false, now);
  await status(true, now - 1);
  await f.update({ cl: "team" });
  const clan = { id: "team", mem: [{ id: f.id }] };
  await f.st.put("cl:team", clan);
  assert.equal((await f.api("me")).passRenewing, true);
  assert.equal((await f.api("adel", {}, 409)).err, "pass");
  assert.deepEqual(await f.st.get("cl:team"), clan);
  await status(true, now + 1);
  assert.equal((await f.api("adel", {}, 409)).err, "pass");
  await status(true, now + 2, "active");
  await status(false, now + 1, "active");
  assert.equal((await f.api("me")).passRenewing, false);
  assert.equal((await f.api("adel")).ok, 1);
  assert.equal(await f.st.get("cl:team"), undefined);
  await f.send("customer.subscription.deleted", { id: sub, status: "canceled" });
  assert.equal(await f.read(), undefined);
  assert.equal((await f.st.get("del:" + f.id)).spent, 480);
});

test("月パスが上限やカードの判定で保留でも、契約終了の通知まで削除しない", async () => {
  for (const sea of [false, true]) {
    const f = await payments(), sub = "sub_held";
    await f.update({ age: "u16", mon: { "2026-12": 4900 } });
    await f.start(sub, sea);
    if (sea) await f.send("charge.succeeded", { id: "ch_hold", customer: "cus_" + sub, payment_method_details: { card: { country: "JP" } } });
    assert.equal((await f.api("me")).pass, false);
    assert.equal((await f.api("adel", {}, 409)).err, "pass");
    await f.send("customer.subscription.deleted", { id: sub, status: "canceled" });
    assert.equal((await f.api("adel")).ok, 1);
  }
});

test("アプリの投稿特典は入口と受け取りを停止。ウェブで取得済みのキャラを残す", async () => {
  const f = await fixture(), app = { Origin: "capacitor://localhost" };
  assert.ok((await f.api("me")).xc);
  for (const headers of [app, { Referer: "capacitor://localhost/" }]) {
    const view = await f.api("me", {}, 200, headers);
    for (const k of ["xc", "xg", "xs"]) assert.ok(!(k in view));
  }
  for (const action of ["xclaim", "xshare"]) assert.equal((await f.api(action, {}, 403, app)).err, "forbidden");
  assert.equal((await f.api("xclaim", {}, 400)).err, "url");
  await f.update({ chars: ["frank"], xg: 1 });
  assert.deepEqual((await f.api("me", {}, 200, app)).chars, ["frank"]);
});

test("契約が複数あれば最後の解約まで削除を止める。契約のないアカウントはそのまま削除できる", async () => {
  const f = await payments(), other = await f.user();
  await f.start("sub_1");
  await f.start("sub_2");
  await f.send("customer.subscription.deleted", { id: "sub_2", status: "canceled" });
  assert.equal((await f.api("adel", {}, 409)).err, "pass");
  assert.equal((await other.api("adel")).ok, 1);
  await f.send("customer.subscription.deleted", { id: "sub_1", status: "canceled" });
  assert.equal((await f.api("adel")).ok, 1);
});

test("旧データの以前の契約、付与保留、カード対象外を拾い、個別に解約を確認する", async () => {
  const f = await payments();
  await f.update({ subsIndexed: undefined, pass: { sub: "sub_new", st: "canceled" }, payHold: [{ sub: "sub_hold" }] });
  for (let n = 0; n < 130; n++) await f.st.put("s:other" + n, "other");
  await f.st.put("s:sub_old", f.id);
  await f.st.put("payhold:cs:test", { id: f.id, sub: "sub_archive" });
  await f.st.put("seahold", [{ id: f.id, sub: "sub_card" }]);
  await f.pay.ctx.storage.put("sp:cus:test", { id: f.id, sub: "sub_pending" });
  await f.pay.ctx.storage.put("sp:ch:other", { id: "other", sub: "sub_other" });
  for (const id of ["sub_old", "sub_hold", "sub_archive", "sub_card", "sub_pending"]) {
    assert.equal((await f.api("adel", {}, 409)).err, "pass");
    await f.send("customer.subscription.deleted", { id });
  }
  assert.equal((await f.api("passcheck")).ok, 1);
  assert.equal((await f.api("adel")).ok, 1);
  assert.equal((await f.api("adel", {}, 401)).err, "verify");
});

test("カードの確認待ちにも削除を拒否。終了の通知が購入より先でも再送で復活しない", async () => {
  const f = await payments();
  await f.start("sub_wait", true);
  assert.equal((await f.api("adel", {}, 409)).err, "pass");
  await f.send("customer.subscription.deleted", { id: "sub_wait" });
  await f.send("customer.subscription.deleted", { id: "sub_early" });
  await f.start("sub_early");
  await f.start("sub_early");
  await f.send("customer.subscription.updated", { id: "sub_early", status: "active" });
  assert.equal((await f.read()).spent, 480);
  assert.equal((await f.api("adel", { sec: "incorrect" }, 401)).err, "verify");
  assert.equal((await f.api("adel")).ok, 1);
});

test("契約の照合失敗、再開通知の遅れ、照合中の別契約は削除を止める", async t => {
  const f = await payments({ STRIPE_SECRET: crypto.randomUUID() });
  await f.start("sub_test");
  await f.send("customer.subscription.updated", { id: "sub_test", status: "active", cancel_at_period_end: true });
  const calls = [];
  let mode;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([url, init.method || "GET"]);
    if (mode === "error") throw Error("offline");
    if (mode === "new") await f.start("sub_other");
    return Response.json({ id: "sub_test", status: "active", cancel_at_period_end: mode !== "resumed" });
  });
  for (mode of ["error", "resumed", "new"]) {
    assert.equal((await f.api("adel", {}, 409)).err, "pass");
    assert.ok(await f.read());
  }
  assert.deepEqual(calls, Array(3).fill(["https://api.stripe.com/v1/subscriptions/sub_test", "GET"]));
  await f.send("customer.subscription.deleted", { id: "sub_other" });
  mode = "cancel";
  assert.equal((await f.api("adel")).ok, 1);
});

test("旧版のカード照合待ちを確認できない時は記録もアカウントも消さない", async () => {
  const env = {}, f = await payments(env);
  await f.update({ subsIndexed: undefined });
  env.STRIPE_WEBHOOK_SECRET = "invalid";
  assert.equal((await f.api("adel", {}, 409)).err, "pass");
  assert.equal((await f.read()).subsIndexed, undefined);
});

test("中継でアプリの判定を上書きし、同じ端末のブラウザは投稿できる", async () => {
  const f = await fixture();
  await f.update({ p: { "ss-xs": "1", "ss-xseen": "1" } });
  const env = { TOPIC: { idFromName: n => n, get: () => ({ fetch: req =>
    f.api("me", {}, 200, req.headers) }) } };
  const view = (origin, tag) => worker.fetch(new Request("https://local.invalid/ss-v1-acct/me", {
    method: "POST", headers: { Origin: origin, "X-App": tag }
  }), env);
  const app = await view("capacitor://localhost", "0");
  assert.equal(app.xc, undefined);
  assert.equal(app.p?.["ss-xs"], undefined);
  const web = await view("https://sausagesmash.com", "1");
  assert.ok(web.xc);
  assert.equal(web.p["ss-xs"], "1");
  assert.equal(web.p["ss-xseen"], "1");
});

test("解約予約の期日を過ぎたが終了通知が来ない間は削除を止める", async () => {
  const f = await payments();
  await f.start("sub_late");
  await f.send("customer.subscription.updated", { id: "sub_late", status: "active", cancel_at_period_end: true, current_period_end: now - 1 });
  assert.equal((await f.api("adel", {}, 409)).err, "pass");
  await f.send("customer.subscription.deleted", { id: "sub_late" });
  assert.equal((await f.api("adel")).ok, 1);
});

test("ブラウザ版で半額のリンクを使うのは対象国のジェムと月パスだけ", async () => {
  const f = await fixture();
  for (const pack of ["p120", "pass", "bp960"]) {
    const link = async cc => (await f.api("link", { pack }, 200, { "X-CC": cc })).url;
    const normal = await link("JP");
    for (const cc of ["ID", "TH"]) assert.equal((await link(cc)) === normal, pack === "bp960");
  }
});

test("衣装ガチャ：ノーマル・レアは全キャラから、スーパーレアは選んだキャラだけ。ジェムを引いた分だけ減らしてサーバーに記録。足りない・準備中のキャラは何も変えない", async () => {
  const f = await fixture();
  await f.update({ gem: 450 });
  const ten = await f.api("cosga", { n: 10, ch: "frank" });
  assert.equal(ten.got.length, 10);
  for (const [k, r] of ten.got) { assert.equal(SS_COS[k][1], r); if (r === "SR") assert.equal(SS_COS[k][0], "frank"); }
  assert.ok(ten.got.some(([, r]) => r !== "N"));
  assert.ok(!ten.got.some(([k]) => /_santa$/.test(k)));
  assert.equal(ten.gem, 50);
  const a = await f.read();
  for (const [k] of ten.got) assert.ok(a.cos.includes(k) && ten.cos.includes(k));
  assert.equal(ten.cgp, a.cgp | 0);
  assert.equal((await f.api("cosga", { n: 10, ch: "frank" }, 402)).err, "gem");
  assert.equal((await f.api("cosga", { n: 1, ch: "bologna" }, 409)).err, "soon");
  assert.equal((await f.api("cosga", { n: 1, ch: "x" }, 400)).err, "bad");
  assert.equal((await f.read()).gem, 50);
});

test("衣装ガチャの天井：スーパーレアが出ないまま100回目はスーパーレア。数は全キャラで共通、スーパーレアで0に戻る", async () => {
  const f = await fixture();
  await f.update({ gem: 400, cgp: 99 });
  const one = await f.api("cosga", { n: 1, ch: "wiener" });
  assert.equal(one.got[0][1], "SR");
  assert.equal(one.cgp, 0);
  await f.update({ gem: 400, cgp: 95 });
  const ten = await f.api("cosga", { n: 10, ch: "sausage" });
  const i = ten.got.findIndex(([, r]) => r === "SR");
  assert.ok(i >= 0 && i <= 4);
  assert.equal(ten.cgp, 9 - ten.got.map(([, r]) => r).lastIndexOf("SR"));
  assert.equal(COSGA.ten, 100);
  assert.equal(SS_COS[one.got[0][0]][0], "wiener");
});

test("衣装ガチャ：何度引いてもノーマル・レアは別のキャラの衣装もまざって出る", async () => {
  const f = await fixture();
  await f.update({ gem: 4000 });
  const chs = new Set();
  for (let i = 0; i < 10; i++) for (const [k, r] of (await f.api("cosga", { n: 10, ch: "sausage" })).got) { if (r !== "SR") chs.add(SS_COS[k][0]); else assert.equal(SS_COS[k][0], "sausage"); }
  assert.ok(chs.size >= 4);
});

test("衣装ガチャのかぶり：サーバーで持っていた衣装と同じ回で先に出た衣装は3つ目が1", async () => {
  const f = await fixture();
  const all = Object.keys(SS_COS).filter(k => SS_COS[k][1] !== "SR" || SS_COS[k][0] === "chorizo");
  await f.update({ gem: 400, cos: all.slice(0, all.length - 1) });
  const ten = await f.api("cosga", { n: 10, ch: "chorizo" });
  const last = all[all.length - 1], seen = new Set();
  for (const [k, , d] of ten.got) { assert.equal(d, k !== last || seen.has(k) ? 1 : 0); seen.add(k); }
});

test("衣装ガチャの10連券：券があればジェムを使わず1枚減らして引く。券がなければ tk、同じ番号の送り直しは二重に引かない", async () => {
  const f = await fixture();
  await f.update({ gem: 0, ctk10: 1 });
  const ten = await f.api("cosga", { n: 10, ch: "frank", tk: 1, rq: "r1" });
  assert.equal(ten.got.length, 10);
  assert.equal(ten.gem, 0);
  assert.equal(ten.ctk10, 0);
  const again = await f.api("cosga", { n: 10, ch: "frank", tk: 1, rq: "r1" });
  assert.deepEqual(again.got, ten.got);
  assert.equal((await f.read()).ctk10, 0);
  assert.equal((await f.api("cosga", { n: 10, ch: "frank", tk: 1, rq: "r2" }, 402)).err, "tk");
  await f.update({ gem: 40, ctk10: 3 });
  const one = await f.api("cosga", { n: 1, ch: "frank", tk: 1, rq: "r3" });
  assert.equal(one.gem, 0);
  assert.equal(one.ctk10, 3);
});

test("衣装ガチャは 12/19 0:00（日本時間）より前はサーバーでも受け付けず、ジェムも減らない（ランチボックスは先に使える）", async () => {
  const f = await fixture({ SS_GO_EARLY: "0" });
  await f.update({ gem: 450 });
  assert.equal((await f.api("cosga", { n: 10, ch: "frank" }, 409)).err, "soon");
  assert.notEqual((await f.api("lunchStart", { mode: "cpu", seat: 0, mask: 1 }, 409)).err, "soon");   // ランチボックスは 12/18 から使える（ここでは人の対戦ではないので別の理由で断られる）
  assert.equal((await f.read()).gem, 450);
});

test("衣装ガチャから外したスーパーレアは出ない（どのキャラも4着）", async () => {
  const f = await fixture();
  for (const ch of ["frank", "sausage"]) {
    await f.update({ gem: 100000 });
    for (let i = 0; i < 30; i++) for (const [k] of (await f.api("cosga", { n: 10, ch })).got) assert.ok(!COSGA_OFF.has(k), k);
  }
});

test("衣装ガチャにまだ出ていないボロニアの衣装は入らず、ボロニアを選んでも引けない", async () => {
  const f = await fixture();
  await f.update({ gem: 100000 });
  for (let i = 0; i < 40; i++) for (const [k] of (await f.api("cosga", { n: 10, ch: "sausage" })).got) assert.notEqual(SS_COS[k][0], "bologna", k);
  await assert.rejects(() => f.api("cosga", { n: 1, ch: "bologna" }), /409/);   // ボロニアは引けない（準備中）
});

test("ギアガチャを券で引くと言われた時、券が無ければジェムを使わない", async () => {
  const f = await fixture();
  await f.update({ gem: 500, gtk: 0 });
  const kind = Object.keys(SS_GEAR).find(k => k !== "rk") || Object.keys(SS_GEAR)[0];
  assert.equal((await f.api("gacha", { kind, n: 1, tk: 1 }, 402)).err, "tk");
  assert.equal((await f.read()).gem, 500);
});

test("アプリ1.0.4（av 7）からは 12/19 より前でも衣装ガチャを引ける。ブラウザと古いアプリは引けない", async () => {
  const f = await fixture({ SS_GO_EARLY: "0" });
  await f.update({ gem: 450 });
  assert.equal((await f.api("cosga", { n: 1, ch: "frank" }, 409)).err, "soon");
  assert.equal((await f.api("cosga", { n: 1, ch: "frank", av: 6 }, 409, { "X-App": "1" })).err, "soon");
  const ok = await f.api("cosga", { n: 1, ch: "frank", av: 7 }, 200, { "X-App": "1" });
  assert.equal(ok.got.length, 1);
});

test("審査用：12/19 より前にアプリ1.0.4で開くと、ランチボックスを1つだけもらえる。ブラウザと古いアプリはもらえない", async () => {
  const f = await fixture({ SS_GO_EARLY: "0" });
  assert.equal((await f.api("lunch", {})).lunch.count, 0);
  assert.equal((await f.api("lunch", { av: 6 }, 200, { "X-App": "1" })).lunch.count, 0);
  assert.equal((await f.api("lunch", { av: 7 }, 200, { "X-App": "1" })).lunch.count, 1);
  assert.equal((await f.api("me", { av: 7 }, 200, { "X-App": "1" })).lunch.count, 1);
});

test("パスの50段目をサーバーで受け取ったのに限定ラケットが写しに無い人には、開いた時に1回だけ入る", async () => {
  const f = await fixture();
  const prof = { lv: 3, rk: { own: { 0: 1, 5: 1 }, eq: 5 } };
  await f.update({ bpu: 1, bpc: { s: 1, p: [3, 50] }, p: { "ss-prof": JSON.stringify(prof) }, pt: 1, pd: "dev" });
  await f.api("me", {});
  const a = await f.read(), pr = JSON.parse(a.p["ss-prof"]);
  assert.equal(pr.rk.own[100], 1); assert.equal(pr.rk.own[5], 1); assert.equal(pr.rk.eq, 5); assert.equal(pr.lv, 3);
  assert.equal(a.rkLim, 1); assert.equal(a.pd, "srv"); assert.ok(a.pt > 1);
  // 2回目は写しを書きかえない
  const pt = a.pt; await f.update({ p: { "ss-prof": JSON.stringify({ ...pr, lv: 4 }) }, pd: "dev" }); await f.api("me", {});
  const b = await f.read(); assert.equal(JSON.parse(b.p["ss-prof"]).lv, 4); assert.equal(b.pd, "dev");
});

test("50段目を受け取っていない人・アップグレードしていない人には入らない", async () => {
  for (const patch of [{ bpu: 1, bpc: { s: 1, p: [3, 49] } }, { bpu: 0, bpc: { s: 1, p: [50] } }]) {
    const f = await fixture();
    await f.update({ ...patch, p: { "ss-prof": JSON.stringify({ rk: { own: { 0: 1 }, eq: 0 } }) } });
    await f.api("me", {});
    const a = await f.read(); assert.equal(JSON.parse(a.p["ss-prof"]).rk.own[100], undefined); assert.equal(a.rkLim, undefined);
  }
});

test("有償ジェム：買った分だけ有償に数え、使う時は無償から先に減らす。試しの買い物は数えない", async () => {
  const f = await fixture();
  await f.give("paid1", { pack: "p610" });
  let a = await f.read();
  assert.equal(a.gem, 60 + 320);   // はじめましての60（無償）＋買った320（有償）
  assert.equal(a.gp, 320); assert.equal(a.gy, 610);
  assert.equal((await f.api("me")).gp, 320);
  await f.api("cosga", { n: 1, ch: "frank" });   // 40個使う → 無償の60から減る
  a = await f.read(); assert.equal(a.gem, 340); assert.equal(a.gp, 320);
  await f.api("cosga", { n: 1, ch: "frank" });   // さらに40個 → 無償は20しかないので、有償が20減る
  a = await f.read(); assert.equal(a.gem, 300); assert.equal(a.gp, 300); assert.equal(a.gy, Math.round(610 * 300 / 320));
  await f.give("sb1", { pack: "p120", sb: 1 });   // 試しの買い物
  a = await f.read(); assert.equal(a.gem, 360); assert.equal(a.gp, 300);
});

test("有償ジェム：前からある残高は買った記録から出す（残っているジェムを有償から数える）", async () => {
  const f = await fixture();
  await f.update({ gem: 500, log: [{ t: now - 99, pack: "p610", yen: 610, live: true }, { t: now - 98, pack: "p120", yen: 120, live: true }, { t: now - 97, pack: "p120", yen: 120, sb: 1 }] });
  assert.equal((await f.api("me")).gp, 380);
  await f.update({ gem: 100 });
  assert.equal((await f.api("me")).gp, 100);
});
