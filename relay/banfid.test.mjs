import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import { digest } from "./security.js";

const now = 1798530000;
const setup = async t => {
  const rows = new Map(), code = crypto.randomUUID();
  const storage = {
    get: async k => structuredClone(rows.get(k)),
    put: async (k, v) => { if (typeof k === "object") for (const x in k) rows.set(x, structuredClone(k[x])); else rows.set(k, structuredClone(v)); },
    delete: async k => rows.delete(k),
    transaction: fn => fn(storage),
    list: async ({ prefix = "", limit = 1000 } = {}) => new Map([...rows].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a < b ? -1 : 1).slice(0, limit)),
  };
  const obj = { ctx: { storage }, env: { OWNER_HASH: await digest("ss-owner:" + code) }, passStatus: async () => 401 };
  t.after(() => clearInterval(obj.ssMon?.tkI));
  const post = async (a, b, at = now) => { const r = await ssAcct(obj, new Request("https://local.invalid/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, at); return { s: r.status, j: await r.json() }; };
  const prof = fid => JSON.stringify({ name: "テスト", fid, lv: 29, games: 229, coin: 10 });
  const save = (x, fid, at, dv = "abcdefgh") => post("save", { id: x.id, sec: x.sec, p: { "ss-prof": prof(fid) }, dv }, at);
  return { rows, code, post, save };
};

test("停止中でもアカウントは消せる。消す前に停止を覚えていて、同じ番号で作り直したアカウントも停止になる（覚えの無い古い停止でも）", async t => {
  const { rows, code, post, save } = await setup(t);
  const A = (await post("new", {})).j; await save(A, "11112222", now + 10);
  await post("oban", { code, id: A.id, on: 1, why: "試験", msg: "規約違反" }, now + 20);
  rows.delete("banf:11112222");   // 12/29 より前の停止（番号を覚えていない）のまね
  const d = await post("adel", { id: A.id, sec: A.sec }, now + 30); assert.equal(d.j.ok, 1);
  assert.equal(rows.has("a:" + A.id), false);
  assert.equal(rows.get("banf:11112222").id, A.id);
  const B = (await post("new", {}, now + 40)).j; await save(B, "11112222", now + 50, "qqqqqqqq");
  assert.deepEqual((await post("me", { id: B.id, sec: B.sec }, now + 60)).j.ban, { t: now + 50, m: "規約違反" });
});

test("停止した人のフレンド番号で別のアカウントが保存すると、そのアカウントも停止になる。別の番号は巻き込まない・解けば付かない", async t => {
  const { rows, code, post, save } = await setup(t);
  const A = (await post("new", {})).j; await save(A, "33334444", now + 10);
  await post("oban", { code, id: A.id, on: 1, why: "試験", msg: "規約違反" }, now + 20);
  assert.equal(rows.get("banf:33334444").id, A.id);
  const B = (await post("new", {}, now + 30)).j;
  await save(B, "33334444", now + 40, "zzzzzzzz");
  const v = (await post("me", { id: B.id, sec: B.sec }, now + 50)).j; assert.deepEqual(v.ban, { t: now + 40, m: "規約違反" });
  assert.deepEqual([(await save(B, "33334444", now + 60, "zzzzzzzz")).s], [403]);   // その後の保存は断る
  const C = (await post("new", {}, now + 70)).j; await save(C, "55556666", now + 80);
  assert.equal("ban" in (await post("me", { id: C.id, sec: C.sec }, now + 90)).j, false);
  await post("oban", { code, id: A.id, on: 0 }, now + 100); assert.equal(rows.has("banf:33334444"), false);
  const D = (await post("new", {}, now + 110)).j; await save(D, "33334444", now + 120, "yyyyyyyy");
  assert.equal("ban" in (await post("me", { id: D.id, sec: D.sec }, now + 130)).j, false);
});

test("停止したアカウント自身の保存（同じ番号）は、停止を二重に付けない", async t => {
  const { code, post, save } = await setup(t);
  const A = (await post("new", {})).j; await save(A, "77778888", now + 10);
  await post("oban", { code, id: A.id, on: 1, why: "試験" }, now + 20);
  await post("oban", { code, id: A.id, on: 0 }, now + 30);
  await save(A, "77778888", now + 40);
  assert.equal("ban" in (await post("me", { id: A.id, sec: A.sec }, now + 50)).j, false);
});

test("停止したアカウントの Google 連携を、作り直したアカウントでつなぐと停止になる（消した後でも）", async t => {
  const { rows, code, post, save } = await setup(t);
  const kp = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", kp.publicKey)), kid: "k1" };
  const of = globalThis.fetch; globalThis.fetch = async u => String(u).includes("googleapis.com/oauth2/v3/certs") ? new Response(JSON.stringify({ keys: [jwk] })) : of(u); t.after(() => { globalThis.fetch = of; });
  const b64 = x => Buffer.from(x).toString("base64url");
  const cred = async sub => { const h = b64(JSON.stringify({ alg: "RS256", kid: "k1" })), p = b64(JSON.stringify({ aud: "468117021162-36727fupsucv55kqbqg986pcr9pr3u37.apps.googleusercontent.com", iss: "accounts.google.com", exp: Math.floor(Date.now() / 1000) + 3600, sub }));
    return h + "." + p + "." + b64(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", kp.privateKey, new TextEncoder().encode(h + "." + p)))); };
  const A = (await post("new", {})).j; await save(A, "12121212", now + 10);
  assert.equal((await post("gauth", { id: A.id, sec: A.sec, cred: await cred("g-sub-1") }, now + 15)).j.linked, 1);
  await post("oban", { code, id: A.id, on: 1, why: "試験" }, now + 20);
  assert.equal(rows.get("banx:g:g-sub-1").id, A.id);
  assert.equal((await post("adel", { id: A.id, sec: A.sec }, now + 30)).j.ok, 1);
  const B = (await post("new", {}, now + 40)).j; await save(B, "34343434", now + 50, "pppppppp");   // 番号は変えて作り直した
  assert.equal("ban" in (await post("me", { id: B.id, sec: B.sec }, now + 55)).j, false);
  await post("gauth", { id: B.id, sec: B.sec, cred: await cred("g-sub-1") }, now + 60);
  assert.ok((await post("me", { id: B.id, sec: B.sec }, now + 70)).j.ban);
  const C = (await post("new", {}, now + 80)).j; await post("gauth", { id: C.id, sec: C.sec, cred: await cred("g-sub-2") }, now + 90);   // ほかの人の連携は巻き込まない
  assert.equal("ban" in (await post("me", { id: C.id, sec: C.sec }, now + 95)).j, false);
});
