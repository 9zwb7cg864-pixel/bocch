// 12/29：招いた側に10連券が入っていない（S.H.G さんの件）。受け取りの後に招いた側のアカウントが古い中身で上書きされた形を作り、
// 招待の画面を開いた時（ivme）に戻ること、持ち主の oiv で1人分の記録が読めて、渡せることを確かめる
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import * as Invite from "./invite.js";

const T0 = Date.parse("2027-01-05T03:00:00Z") / 1000;
const digest = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, "0")).join("");
const CODE = "testcode";

async function fixture() {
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
  const obj = { env: { OWNER_HASH: await digest("ss-owner:" + CODE) }, ctx: { storage: st }, passStatus: async () => 401 };
  async function post(action, data, status = 200) {
    const res = await ssAcct(obj, new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) }), {}, action, T0);
    const j = await res.json();
    assert.ok([].concat(status).includes(res.status), action + " " + res.status + " " + (j.err || ""));
    return j;
  }
  async function user() {
    const { id, sec } = await post("new", {});
    const read = () => st.get("a:" + id);
    const update = async f => st.put("a:" + id, { ...await read(), ...f });
    return { id, read, update, api: (action, data, s) => post(action, { id, sec, ...data }, s) };
  }
  let n = 0;
  const play = (...ids) => Invite.rated(st, "m" + (++n), ids, T0);
  // 招いた A と、A のコードを入れて5試合遊び、Google をつないだ B
  async function pair(A, g = "g-" + Math.random()) {
    const X = await user(), B = await user();
    await B.api("ivset", { code: (await A.api("ivme", {})).iv.code });
    for (let i = 0; i < 5; i++) await play(B.id, X.id);
    await B.update({ g });
    return B;
  }
  return { user, st, post, pair, owner: (action, data, s) => post(action, { code: CODE, ...data }, s) };
}

test("再現：受け取りの後に招いた側が古い中身で上書きされると、券も数も消える。招待の画面を開くと戻る（1回だけ）", async () => {
  const f = await fixture(), A = await f.user();
  const B1 = await f.pair(A); await B1.api("ivclaim", {});
  const B2 = await f.pair(A); await B2.api("ivclaim", {});
  await A.update({ gtk10: 0 });   // 2枚とも使った（S.H.G さんは 12/28 に2枚使用）
  const stale = await A.read();   // ほかの処理が読んだ、3人目の受け取りの前の中身
  const B3 = await f.pair(A);
  const j = await B3.api("ivclaim", {});
  assert.deepEqual([j.ok, j.to, j.gtk10], [1, 1, 1]);   // 招かれた側には入る
  assert.deepEqual([(await A.read()).ivk, (await A.read()).gtk10], [3, 1]);   // この時点では招いた側にも入っている
  await f.st.put("a:" + A.id, stale);   // 古い中身での上書き
  const lost = await f.st.get("a:" + A.id);
  assert.deepEqual([lost.ivk, lost.gtk10], [2, 0]);   // 報告と同じ形：「券をもらった友だち」2人のまま・券なし
  const me = await A.api("ivme", {});
  assert.deepEqual([me.fix, me.iv.cnt, me.gtk10, me.iv.unseen], [1, 3, 1, 3]);   // unseen はまだ見ていない3人分（戻した分を「入りました」で知らせる）
  const again = await A.api("ivme", { seen: 1 });
  assert.deepEqual([again.fix, again.iv.cnt, again.gtk10, again.iv.unseen], [undefined, 3, 1, 0]);   // 2回目は渡さない
  assert.equal((await A.read()).adj.filter(x => x.ivfix).length, 1);
});

test("上書きが無ければ、招待の画面を開いても何も変えない。12/29 より前の受け取り（控えなし）も変えない", async () => {
  const f = await fixture(), A = await f.user();
  const B1 = await f.pair(A); await B1.api("ivclaim", {});
  const me = await A.api("ivme", {});
  assert.deepEqual([me.fix, me.iv.cnt, me.gtk10], [undefined, 1, 1]);
  const C = await f.user(); await C.update({ ivk: 2, gtk10: 0 });   // 前の作りで2人分もらった人（ivr も ivp: も無い）
  const c = await C.api("ivme", {});
  assert.deepEqual([c.fix, c.iv.cnt, c.gtk10], [undefined, 2, 0]);
});

test("oiv：1人分の招待の様子と記録が見られる（番号・コードでも探せる）。合言葉が要る", async () => {
  const f = await fixture(), A = await f.user();
  const B = await f.pair(A); await B.api("ivclaim", {});
  await f.post("oiv", { code: "wrong", id: A.id }, 401);
  const r = await f.owner("oiv", { id: A.id });
  assert.equal(r.a.ivk, 1); assert.equal(r.codeOk, 1);
  assert.equal(r.friends.length, 1);
  assert.deepEqual([r.friends[0].a, r.friends[0].to, r.friends[0].fby, r.friends[0].fgot > 0], [B.id, 1, A.id, true]);
  const rb = await f.owner("oiv", { id: B.id });
  assert.equal(rb.by.id, A.id); assert.equal(rb.got.length, 1); assert.equal(rb.got[0].by, A.id);
  assert.equal((await f.owner("oiv", { iv: r.a.ivc.toLowerCase() })).a.id, A.id);
  await f.st.put("fx:12345678", A.id);
  assert.equal((await f.owner("oiv", { fid: "12345678" })).a.id, A.id);
  await f.owner("oiv", { id: "nobody" }, 404);
});

test("oiv add：受け取りずみの友だち1人分を招いた側に渡す。2回目・別の人が招いた人・まだ受け取っていない人は断る", async () => {
  const f = await fixture(), A = await f.user(), Z = await f.user();
  const B = await f.pair(A); await B.api("ivclaim", {});
  const stale = await A.read(); stale.ivk = 0; stale.gtk10 = 0; stale.ivu = 0; delete stale.ivr;   // 古い中身（控え ivp: は残る）
  await f.st.put("a:" + A.id, stale);
  // 控えにある分は dup（招待の画面で戻る）
  assert.equal((await f.owner("oiv", { id: A.id, add: B.id })).dup, 1);
  await f.st.delete("ivp:" + A.id);   // 控えも無い形（12/29 より前の受け取り）
  const g = await f.owner("oiv", { id: A.id, add: B.id }, 409);   // 記録では渡したことになっている＝消えたかは分からないので、again が無ければ断る
  assert.equal(g.err, "given"); assert.equal(g.log[0].to, 1);
  const r = await f.owner("oiv", { id: A.id, add: B.id, why: "test", again: 1 });
  assert.deepEqual([r.ok, r.before.ivk, r.after.ivk, r.after.gtk10, r.after.ivu], [1, 0, 1, 1, 1]);
  assert.equal((await f.owner("oiv", { id: A.id, add: B.id, again: 1 })).dup, 1);
  assert.equal((await A.api("ivme", {})).iv.cnt, 1);   // 画面を開いても二重に渡さない
  assert.equal((await f.owner("oiv", { id: Z.id, add: B.id }, 409)).err, "notby");
  const C = await f.user(); await C.api("ivset", { code: (await A.api("ivme", {})).iv.code });
  assert.equal((await f.owner("oiv", { id: A.id, add: C.id }, 409)).err, "notgot");
  const L = await f.st.get("ivlog");
  assert.equal(L.filter(x => x.own && x.again).length, 1);
});

test("ivlog：招いた側に渡さなかった理由を残す（5人まで）", async () => {
  const f = await fixture(), A = await f.user();
  for (let i = 0; i < 6; i++) { const B = await f.pair(A); await B.api("ivclaim", {}); }
  const L = await f.st.get("ivlog");
  assert.deepEqual(L.map(x => x.to), [1, 1, 1, 1, 1, 0]);
  assert.equal(L[5].why, "max");
  assert.deepEqual([(await A.read()).ivk, (await f.st.get("ivp:" + A.id)).ids.length], [5, 5]);
});

test("上書きの後、画面を開く前に別の友だちが受け取っても、5人をこえて渡さない（Codex の指摘）", async () => {
  const f = await fixture(), A = await f.user();
  for (let i = 0; i < 4; i++) { const B = await f.pair(A); await B.api("ivclaim", {}); }
  const stale = await A.read();   // 4人分の状態
  const B5 = await f.pair(A); await B5.api("ivclaim", {});
  await f.st.put("a:" + A.id, stale);   // 5人目の分が上書きで消える
  const B6 = await f.pair(A);
  assert.equal((await B6.api("ivclaim", {})).to, 0);   // 6人目：控えの5人目を先に戻すので上限
  const a = await A.read();
  assert.deepEqual([a.ivk, a.gtk10], [5, 5]);
  const me = await A.api("ivme", {});
  assert.deepEqual([me.fix, me.iv.cnt, me.gtk10], [undefined, 5, 5]);
  assert.equal((await f.st.get("ivlog")).at(-1).why, "max");
});

test("oiv add は5人をこえて渡さない（force は無い）。何度画面を開いても増えない", async () => {
  const f = await fixture(), A = await f.user();
  for (let i = 0; i < 5; i++) { const B = await f.pair(A); await B.api("ivclaim", {}); }
  const B6 = await f.pair(A); await B6.api("ivclaim", {});   // 6人目は招いた側に入らない
  assert.equal((await f.owner("oiv", { id: A.id, add: B6.id, force: 1 }, 409)).err, "max");
  for (let i = 0; i < 3; i++) await A.api("ivme", {});
  const a = await A.read();
  assert.deepEqual([a.ivk, a.gtk10, a.ivr.length], [5, 5, 5]);
});

test("oiv add：前の作りで渡して残っている友だち（控えなし・記録は to:1）は、again が無ければ二重に渡さない（Codex の指摘）", async () => {
  const f = await fixture(), A = await f.user();
  const B = await f.pair(A); await B.api("ivclaim", {});
  const a0 = await A.read(); delete a0.ivr; await f.st.put("a:" + A.id, a0); await f.st.delete("ivp:" + A.id);   // 前の作りの形（ivk 1・券1）
  assert.equal((await f.owner("oiv", { id: A.id, add: B.id }, 409)).err, "given");
  const a = await A.read();
  assert.deepEqual([a.ivk, a.gtk10], [1, 1]);
});
