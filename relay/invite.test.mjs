import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import * as Invite from "./invite.js";

const T0 = Date.parse("2027-01-05T03:00:00Z") / 1000, day = 86400;

function fixture() {
  let rows = new Map(), tail = Promise.resolve();
  const store = map => ({
    async get(k) { return structuredClone(map.get(k)); },
    async put(k, v) { map.set(k, structuredClone(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix }) { return structuredClone(new Map([...map].filter(([k]) => k.startsWith(prefix)))); }
  });
  const st = {
    get: k => store(rows).get(k), put: (k, v) => store(rows).put(k, v), delete: k => store(rows).delete(k), list: o => store(rows).list(o),
    transaction(fn) {
      const result = tail.then(async () => { const draft = structuredClone(rows), out = await fn(store(draft)); rows = draft; return out; });
      tail = result.catch(() => {});
      return result;
    }
  };
  const obj = { env: {}, ctx: { storage: st }, passStatus: async () => 401 };
  async function post(action, data, t = T0, status = 200) {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const res = await ssAcct(obj, req, {}, action, t);
    const j = await res.json();
    assert.ok([].concat(status).includes(res.status), action + " " + res.status + " " + (j.err || ""));
    return j;
  }
  async function user(t = T0) {
    const { id, sec } = await post("new", {}, t);
    const read = () => st.get("a:" + id);
    const update = async f => st.put("a:" + id, { ...await read(), ...f });
    const api = (action, data, ...args) => post(action, { id, sec, ...data }, ...args);
    return { id, read, update, api };
  }
  let n = 0;
  const play = (...ids) => Invite.rated(st, "m" + (++n), ids, T0);
  return { user, st, play };
}

test("招待コード：作る・入れる・自分や古いアカウントや招き合いは断る", async () => {
  const f = fixture(), A = await f.user(T0 - 30 * day), B = await f.user();
  const me = await A.api("ivme", {});
  assert.match(me.iv.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal((await A.api("ivme", {})).iv.code, me.iv.code);   // 2回目も同じコード
  assert.equal(me.iv.can, 0);   // 30日前に作ったアカウントは入れられない
  assert.equal((await A.api("ivset", { code: me.iv.code }, T0, 409)).err, "old");
  assert.equal((await B.api("ivset", { code: "ZZZZZZ" }, T0, 409)).err, "code");
  const bc = (await B.api("ivme", {})).iv.code;
  assert.equal((await B.api("ivset", { code: bc }, T0, 409)).err, "self");
  const j = await B.api("ivset", { code: me.iv.code.toLowerCase() });
  assert.deepEqual([j.iv.by, j.iv.n, j.iv.need, j.iv.can], [1, 0, 5, 0]);
  assert.equal((await B.api("ivset", { code: me.iv.code }, T0, 409)).err, "done");
  // 8日目は入れられない
  const C = await f.user(T0 - 8 * day);
  assert.equal((await C.api("ivset", { code: me.iv.code }, T0, 409)).err, "old");
  // 招き合い：B が招いた D に、D のコードを B が…（B は入力済み）。E→F、F→E を試す
  const E = await f.user(), F = await f.user(), ec = (await E.api("ivme", {})).iv.code, fc = (await F.api("ivme", {})).iv.code;
  await F.api("ivset", { code: ec });
  assert.equal((await E.api("ivset", { code: fc }, T0, 409)).err, "self");
});

test("試合数：招いた人との試合は数えない。同じ試合は1回。5試合で止まる", async () => {
  const f = fixture(), A = await f.user(), B = await f.user(), X = await f.user();
  await B.api("ivset", { code: (await A.api("ivme", {})).iv.code });
  await f.play(A.id, B.id);
  assert.equal((await B.api("me", {})).iv.n, 0);
  await Invite.rated(f.st, "same", [B.id, X.id], T0); await Invite.rated(f.st, "same", [B.id, X.id], T0);
  assert.equal((await B.api("me", {})).iv.n, 1);
  await f.play(B.id, X.id, A.id, "y");   // ダブルスで招いた人が入っている
  assert.equal((await B.api("me", {})).iv.n, 1);
  for (let i = 0; i < 8; i++) await f.play(X.id, B.id);
  assert.equal((await B.api("me", {})).iv.n, 5);
});

test("受け取り：5試合とログインが要る。同じ Google・Apple は二度使えない。招いた人は5人まで", async () => {
  const f = fixture(), A = await f.user(), X = await f.user(), code = (await A.api("ivme", {})).iv.code;
  const B = await f.user();
  await B.api("ivset", { code });
  assert.equal((await B.api("ivclaim", {}, T0, 409)).err, "wait");
  for (let i = 0; i < 5; i++) await f.play(B.id, X.id);
  assert.equal((await B.api("ivclaim", {}, T0, 409)).err, "login");
  await B.update({ g: "google-1" });
  const j = await B.api("ivclaim", {});
  assert.deepEqual([j.ok, j.to, j.gtk10, j.iv.got], [1, 1, 1, 1]);
  assert.equal((await B.api("ivclaim", {}, T0, 409)).err, "done");
  const a1 = await A.api("me", {});
  assert.deepEqual([a1.gtk10, a1.iv.cnt, a1.iv.unseen], [1, 1, 1]);
  assert.equal((await A.api("ivme", { seen: 1 })).iv.unseen, 0);
  // データを消して作り直した同じ Google では受け取れない
  const B2 = await f.user();
  await B2.api("ivset", { code });
  for (let i = 0; i < 5; i++) await f.play(B2.id, X.id);
  await B2.update({ g: "google-1" });
  assert.equal((await B2.api("ivclaim", {}, T0, 409)).err, "used");
  await B2.update({ g: "", ap: "apple-1" });
  await B2.api("ivclaim", {});
  // 招いた人は5人まで（6人目の受け取りは、招かれた人だけ）
  for (let k = 0; k < 4; k++) {
    const u = await f.user(); await u.api("ivset", { code });
    for (let i = 0; i < 5; i++) await f.play(u.id, X.id);
    await u.update({ g: "g-more-" + k });
    assert.equal((await u.api("ivclaim", {})).to, k < 3 ? 1 : 0);
  }
  const a2 = await A.api("me", {});
  assert.deepEqual([a2.gtk10, a2.iv.cnt], [5, 5]);
});

test("ギアガチャ10連券：10連で使える。券がない時はジェムで引かない", async () => {
  const f = fixture(), A = await f.user();
  await A.update({ gtk10: 1, gem: 0 });
  const j = await A.api("gacha", { kind: "rk", n: 10, tk: 1 });
  assert.equal(j.got.length, 10);
  assert.equal(j.gtk10, 0);
  await A.update({ gem: 1000 });
  assert.equal((await A.api("gacha", { kind: "rk", n: 10, tk: 1 }, T0, 402)).err, "tk");
  assert.equal((await A.read()).gem, 1000);
});
