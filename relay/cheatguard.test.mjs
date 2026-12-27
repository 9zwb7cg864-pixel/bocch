// 端末の申告だけでジェム・チケットが付かないこと（12/27）。レベルの申告（rank）とパスの段（bpc）は、サーバーに保存された数まで
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";

const NOW = Date.parse("2026-12-27T12:00:00+09:00") / 1000;
function fixture() {
  const rows = new Map();
  const st = { async get(k) { return structuredClone(rows.get(k)); }, async put(k, v) { rows.set(k, structuredClone(v)); }, async delete(k) { return rows.delete(k); },
    async list({ prefix = "", startAfter = "", limit = Infinity } = {}) { const ks = [...rows.keys()].sort().filter(k => k.startsWith(prefix) && k > startAfter); return new Map(ks.slice(0, limit).map(k => [k, structuredClone(rows.get(k))])); },
    transaction(fn) { return fn(st); } };
  const post = async (action, data) => { const r = await ssAcct({ ctx: { storage: st }, env: {} }, new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) }), {}, action, NOW); return { s: r.status, j: await r.json() }; };
  const setProf = async (id, pr) => { const a = rows.get("a:" + id); a.p = { "ss-prof": JSON.stringify(pr) }; rows.set("a:" + id, a); };
  return { rows, post, setProf };
}

test("rank：保存されたレベルより上の申告ではジェムが付かない", async () => {
  const f = fixture(); const { j: { id, sec } } = await f.post("new", {});
  await f.setProf(id, { lv: 5 });
  await f.post("rank", { id, sec, lv: 1 });
  for (let lv = 4; lv <= 200; lv += 3) await f.post("rank", { id, sec, lv });
  assert.equal(f.rows.get("a:" + id).gem, 60 + 40);   // Lv1→5 の4段ぶんだけ
  await f.setProf(id, { lv: 8 });
  await f.post("rank", { id, sec, lv: 8 });
  assert.equal(f.rows.get("a:" + id).gem, 60 + 70);
});

test("bpc：保存されたパスのポイントで届いた段（と1段先）だけ受け取れる", async () => {
  const f = fixture(); const { j: { id, sec } } = await f.post("new", {});
  await f.setProf(id, { lv: 1, bp: { s: 1, p: 0 } });
  for (const t of [10, 20, 50]) assert.equal((await f.post("bpc", { id, sec, row: "f", t })).j.err, "tier");
  assert.equal(f.rows.get("a:" + id).gem, 60);
  await f.setProf(id, { lv: 1, bp: { s: 1, p: 150 * 19 } });
  assert.equal((await f.post("bpc", { id, sec, row: "f", t: 10 })).s, 200);
  assert.equal((await f.post("bpc", { id, sec, row: "f", t: 20 })).s, 200);   // 保存が1段遅れて届く分
  assert.equal((await f.post("bpc", { id, sec, row: "f", t: 30 })).j.err, "tier");
  assert.equal((await f.post("bpc", { id, sec, row: "f", t: 10 })).j.err, "have");
  await f.setProf(id, { lv: 1, bp: { s: 0, p: 7500 } });   // 前のシーズンのポイントでは受け取れない
  assert.equal((await f.post("bpc", { id, sec, row: "f", t: 40 })).j.err, "tier");
});
