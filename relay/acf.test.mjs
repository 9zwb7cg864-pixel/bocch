import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import { digest } from "./security.js";

test("はっきりした改造の印が続いた人だけを自動の候補に記録する（うその申告・1人だけ・試合の無い申告・停止中の人の申告では入らない）", async t => {
  const rows = new Map(), code = crypto.randomUUID();
  const storage = { get: async k => structuredClone(rows.get(k)), put: async (k, v) => { if (k && typeof k === "object") { for (const [kk, vv] of Object.entries(k)) rows.set(kk, structuredClone(vv)); } else rows.set(k, structuredClone(v)); }, delete: async k => rows.delete(k), transaction: fn => fn(storage),
    list: async ({ prefix = "", limit = 1000 } = {}) => new Map([...rows].filter(([k]) => k.startsWith(prefix)).slice(0, limit)) };
  const obj = { ctx: { storage }, env: { OWNER_HASH: await digest("ss-owner:" + code) }, passStatus: async () => 401 };
  t.after(() => clearInterval(obj.ssMon?.tkI));
  let now = 1798700000;
  const post = async (a, b) => { now += 60; const r = await ssAcct(obj, new Request("https://local.invalid/" + a, { method: "POST", body: JSON.stringify(b) }), {}, a, now); return { s: r.status, j: await r.json() }; };
  const mk = async () => { const j = (await post("new", {})).j; return { id: j.id, sec: j.sec }; };
  const O = { n: 30, pf: 0.4, mvn: 30, mvm: 0.3 };
  let mn = 0;
  const game = (w, l, real = true) => { const m = "m" + (++mn).toString(36).padStart(8, "0"); if (real) rows.set("rd:" + m, { t: now, both: 1, w: w.id, l: l.id, d: 10 }); return m; };
  const rep = async (by, op, x, m) => (await post("mst", { ...by, op: op.id, m, o: O, s: O, x: { v: "ob2", ...x } })).j;
  const list = async () => (await post("oacf", { code })).j;

  const cheat = await mk(), fair = await mk(), R = [await mk(), await mk(), await mk(), await mk()];
  // 1人が3試合申告しても入らない（ちがう相手が3人いる）
  for (let i = 0; i < 3; i++) assert.equal((await rep(R[0], cheat, { rjs: 12 }, game(cheat, R[0]))).ok, 1);
  assert.equal((await list()).n, 0);
  // 試合の記録の無い申告（うその申告）は数えない
  await rep(R[1], fair, { rjs: 12 }, game(fair, R[1], false)); await rep(R[2], fair, { rjs: 12 }, game(fair, R[2], false)); await rep(R[3], fair, { rjs: 12 }, game(fair, R[3], false));
  assert.equal((await list()).n, 0);
  // 別の2人の試合の番号を使った申告も数えない
  const other = game(R[0], R[1]); await rep(R[2], fair, { rjs: 12 }, other);
  assert.equal((await list()).n, 0);
  // 小さな数（ゆらぎ）や rzn・rpath だけは数えない
  await rep(R[1], fair, { rjs: 1, rzn: 30, rpath: 9 }, game(R[1], fair));
  assert.equal((await list()).n, 0);
  // ちがう相手3人・本当の試合・3試合で入る
  await rep(R[1], cheat, { rjs: 12 }, game(cheat, R[1]));
  assert.equal((await list()).n, 0);
  await rep(R[2], cheat, { rjs: 12 }, game(R[2], cheat));
  const L = await list(); assert.equal(L.n, 1); assert.equal(L.list[0].id, cheat.id); assert.equal(L.list[0].by, 3); assert.equal(L.list[0].n, 5); assert.equal(L.rule.mode, "log");
  // 記録だけ：候補になっても遊べる（me が通る・停止されない）
  const me = await post("me", cheat); assert.equal(me.s, 200); assert.ok(!rows.get("a:" + cheat.id).ban);
  // 停止中の人の申告は数えない
  const x2 = await mk(); const b = [await mk(), await mk(), await mk()];
  const ab = rows.get("a:" + b[2].id); ab.ban = { t: now, r: "test" }; rows.set("a:" + b[2].id, ab);
  await rep(b[0], x2, { rjs: 12 }, game(x2, b[0])); await rep(b[1], x2, { rjs: 12 }, game(x2, b[1]));
  rows.set("rd:zz", { w: x2.id, l: b[2].id }); await post("mst", { ...b[2], op: x2.id, m: "zz", o: O, s: O, x: { rjs: 12 } });
  assert.equal((await list()).list.some(e => e.id === x2.id), false);
  // 持ち主が外せる・合言葉がちがうと見られない
  assert.equal((await post("oacf", { code: "x" })).s, 401);
  assert.equal((await post("oacf", { code, del: cheat.id })).j.n, 0);
});
