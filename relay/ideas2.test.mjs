// node --test ideas2.test.mjs。新キャラ案の募集（第2弾）：第1弾に送った人もまた2案まで送れる・第1弾の案と混ざらない・締め切りで止まる
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ssAcct } from "./ss_acct.js";

const PW = "test-owner", env = { OWNER_HASH: createHash("sha256").update("ss-owner:" + PW).digest("hex") };
function fixture(at) {
  const rows = new Map(); let now = Math.floor(Date.parse(at) / 1000);
  const storage = {
    async get(k) { return structuredClone(rows.get(k)); }, async put(k, v) { rows.set(k, structuredClone(v)); }, async delete(k) { rows.delete(k); },
    async list({ prefix = "", limit = 1e9, startAfter = "" } = {}) { return new Map([...rows].filter(([k]) => k.startsWith(prefix) && k > startAfter).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(0, limit)); },
    transaction(fn) { return fn(storage); } };
  const post = async (action, data) => { const r = await ssAcct({ ctx: { storage }, env }, new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) }), {}, action, now); const j = await r.json(); j._s = r.status; return j; };
  return { rows, post, tick: s => { now += s; } };
}
const idea = n => ({ nm: "キャラ" + n, look: "丸い", ab: "得意：前", fid: "12345678" });

test("第1弾に2案送った人も、第2弾でまた2案まで送れて、一覧は回ごとに分かれる", async () => {
  const f = fixture("2027-01-03T12:00:00+09:00"), u = await f.post("new", {});
  f.rows.set("a:" + u.id, { ...f.rows.get("a:" + u.id), idn: 2, il: { nm: "むかし", t: 1 } });
  f.rows.set("idea:old1", { id: "old1", t: 1, nm: "むかし", look: "x", ab: "y", by: u.id, fid: "" }); f.rows.set("ideaN", 1); f.rows.set("ipicks", ["old1"]);
  const me = { id: u.id, sec: u.sec };
  assert.equal((await f.post("ileft", me)).left, 2);
  assert.equal((await f.post("idea", { ...me, ...idea(1) })).left, 1); f.tick(400);
  assert.equal((await f.post("idea", { ...me, ...idea(2) })).left, 0); f.tick(400);
  assert.equal((await f.post("idea", { ...me, ...idea(3) })).err, "max");
  const now2 = await f.post("ideas", { own: PW }), old = await f.post("ideas", { own: PW, r: 1 });
  assert.deepEqual(now2.list.map(x => x.nm).sort(), ["キャラ1", "キャラ2"]); assert.deepEqual(now2.picks, []);
  assert.deepEqual(old.list.map(x => x.nm), ["むかし"]); assert.deepEqual(old.picks, ["old1"]);
  assert.equal((await f.post("ipick", { own: PW, r: 1, ids: [] })).err, "old");
  const pk = await f.post("ipick", { own: PW, ids: [now2.list[0].id] }); assert.equal(pk.picks.length, 1);
  assert.deepEqual(f.rows.get("ipicks"), ["old1"]);
  await f.post("idel", { own: PW, id: now2.list[0].id }); assert.equal(f.rows.get("ideaN2"), 1); assert.equal(f.rows.get("ideaN"), 1);
});
test("締め切り（1月10日 23:59）を過ぎたら受け付けない。一覧は合言葉が無いと見られない", async () => {
  const f = fixture("2027-01-11T00:00:30+09:00"), u = await f.post("new", {});
  assert.equal((await f.post("idea", { id: u.id, sec: u.sec, ...idea(1) })).err, "closed");
  assert.equal((await f.post("ileft", { id: u.id, sec: u.sec })).closed, 1);
  assert.ok((await f.post("ideas", { own: "ちがう" })).err);
});
