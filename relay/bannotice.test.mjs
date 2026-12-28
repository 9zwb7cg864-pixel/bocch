import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ssAcct } from "./ss_acct.js";
test("停止：本人には msg だけを見せ、運営の控え（why）は出さない。買う手続きも止め、解いたら消える", async () => {
  const map = new Map(), st = { async get(k) { return structuredClone(map.get(k)); }, async put(k, v) { map.set(k, structuredClone(v)); }, async delete(k) { map.delete(k); }, async list({ prefix = "" }) { return new Map([...map].filter(([k]) => k.startsWith(prefix))); }, async transaction(f) { return f(st); } };
  const code = "testcode", T = 1798500000, obj = { env: { OWNER_HASH: createHash("sha256").update("ss-owner:" + code).digest("hex") }, ctx: { storage: st }, passStatus: async () => 401 };
  const post = async (a, d) => { const r = await ssAcct(obj, new Request("https://l.invalid/", { method: "POST", body: JSON.stringify(d) }), {}, a, T); return { s: r.status, j: await r.json(), }; };
  const me = (await post("new", {})).j, key = { id: me.id, sec: me.sec };
  assert.equal("ban" in (await post("me", key)).j, false);
  await post("oban", { code, id: me.id, on: 1, why: "内部メモ", msg: "データの書きかえを<b>確認</b>" });
  const v = (await post("me", key)).j; assert.deepEqual(v.ban, { t: T, m: "データの書きかえをb確認/b" }); assert.equal(JSON.stringify(v).includes("内部メモ"), false);
  const l = await post("link", { ...key, pack: "g60" }); assert.deepEqual([l.s, l.j.err], [403, "ban"]);
  await post("oban", { code, id: me.id, on: 1, why: "メモだけ" }); assert.equal((await post("me", key)).j.ban.m, "");
  await post("oban", { code, id: me.id, on: 0 }); assert.equal("ban" in (await post("me", key)).j, false);
});
