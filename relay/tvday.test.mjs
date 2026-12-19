// 12/19 の直しのテスト
// ・tvc：「広告を見てコイン」の回数をサーバーの日付（日本時間）で数える。同じ合い札（k）は数え直さない
// ・サーバーが数えた分（広告・ログインボーナス）と、受け取りの印で確かめられる分（パスの段・毎日のミッション・今週のミッション）は、
//   増えすぎ止めの使える分が空でも通す。印のない増え方は今までどおり止め、save の返事に cut を付ける
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";

const T0 = Date.parse("2027-01-10T12:00:00+09:00") / 1000;   // シーズン1の中・イベントの外
function fixture() {
  const M = new Map(), clone = v => v === undefined ? undefined : structuredClone(v);
  const st = {
    get: async k => Array.isArray(k) ? new Map(k.filter(i => M.has(i)).map(i => [i, clone(M.get(i))])) : clone(M.get(k)),
    put: async (k, v) => { if (k && typeof k === "object") for (const [i, x] of Object.entries(k)) M.set(i, clone(x)); else M.set(k, clone(v)); },
    delete: async k => M.delete(k),
    list: async ({ prefix = "", startAfter, start, end, limit = 1000 } = {}) => new Map([...M.keys()].filter(k => k.startsWith(prefix) && (!startAfter || k > startAfter) && (!start || k >= start) && (!end || k < end)).sort().slice(0, limit).map(k => [k, clone(M.get(k))])),
    transaction: async f => f(st),
  };
  const obj = { ctx: { storage: st }, env: {} }, F = { M, now: T0 };
  F.raw = async (action, b) => { const r = await ssAcct(obj, new Request("https://relay/ss-v1-acct/" + action, { method: "POST", body: JSON.stringify(b || {}), headers: { "X-CC": "JP" } }), {}, action, F.now); let j = {}; try { j = await r.json(); } catch (e) {} j._s = r.status; return j; };
  F.tick = s => { F.now += s; };
  F.acct = id => M.get("a:" + id);
  F.prof = id => JSON.parse(M.get("a:" + id).p["ss-prof"]);
  F.patch = (id, f) => { const a = M.get("a:" + id); f(a); M.set("a:" + id, a); };
  // 端末のまね：最後にサーバーとそろった中身（土台）を覚えて、保存のたびに一緒に送る
  F.dev = (acc, dv) => { const L = { q: 0, base: null, pt: 0 }; return {
    async save(pr, more) { const p = Object.assign({ "ss-prof": JSON.stringify(pr) }, more || {}), q = ++L.q, b = L.base; const j = await F.raw("save", Object.assign({ id: acc.id, sec: acc.sec, p, dv, bpt: L.pt }, b ? { bs: b.p, bq: b.q, nq: q, fm: 2 } : {})); if (j.ok) { L.base = { p, q }; L.pt = j.pt; } return j; },
    adopt() { L.base = { p: F.acct(acc.id).p, q: ++L.q }; } }; };
  // 新しいアカウントを作って、最初の保存まで済ませる
  F.start = async (edit) => { const acc = await F.raw("new", {}), d = F.dev(acc, "devA"), pr = base(); if (edit) edit(pr); await d.save(pr); return { acc, d, pr, key: { id: acc.id, sec: acc.sec } }; };
  // コインの使える分を空にする：大きく増やした保存を送って止めさせ、サーバーの中身を読み込み直す
  F.drain = async (acc, d, pr) => { const j = await d.save(Object.assign({}, pr, { coin: pr.coin + 90000 })); d.adopt(); return { j, s: F.prof(acc.id) }; };
  return F;
}
const base = () => ({ name: "t", games: 5, wins: 2, lv: 3, xp: 10, coin: 1000, lp: 50, bp: { s: 1, p: 0, cf: {}, cp: {}, dn: { d: "", n: 0, a: 0 } } });
const copy = v => JSON.parse(JSON.stringify(v));
const xpTot = (lv, xp) => { const n = Math.max(0, Math.min(500, (lv | 0) - 1)); return 100 * n + 20 * n * (n + 1) + Math.max(0, xp | 0); };
const WK = ["rwin", "win10", "mt15", "r20", "js30", "pf60", "smp20", "fr1", "pts80", "rmt10"];

test("tvc：1日3回まで・サーバーの日付で数える・聞くだけ（q）は数えない", async () => {
  const F = fixture(), { acc, key } = await F.start();
  const q0 = await F.raw("tvc", { ...key, q: 1 });
  assert.deepEqual([q0._s, q0.ok, q0.n, q0.max], [200, 1, 0, 3]);
  const r = []; for (let i = 0; i < 4; i++) r.push(await F.raw("tvc", key));
  assert.deepEqual(r.slice(0, 3).map(x => [x.ok, x.n, x.coin]), [[1, 1, 100], [1, 2, 100], [1, 3, 100]]);
  assert.deepEqual([r[3]._s, r[3].err, r[3].n], [409, "done", 3]);
  const m = await F.raw("me", key);
  assert.deepEqual(m.tv, { n: 3, max: 3 });
  assert.equal(m.tnow, F.now);   // ゲームが時計を合わせるための時刻
  assert.equal((await F.raw("tvc", { ...key, q: 1 })).n, 3);
  assert.deepEqual([F.acct(acc.id).tv.n, F.acct(acc.id).tv.tot], [3, 3]);
  assert.equal(F.M.get("lg:" + acc.id).e.filter(e => e.a === "tvc" && e.tv).length, 3);   // 持ち主の記録に、数えた回が残る
  assert.equal((await F.raw("tvc", { id: acc.id, sec: "x" + acc.sec }))._s, 401);
  F.tick(86400);
  assert.equal((await F.raw("tvc", { ...key, q: 1 })).n, 0);
  assert.equal((await F.raw("me", key)).tv.n, 0);
  const n1 = await F.raw("tvc", key); assert.deepEqual([n1.ok, n1.n], [1, 1]);
  F.patch(acc.id, a => { a.ban = { t: 1 }; });
  const b = await F.raw("tvc", key); assert.deepEqual([b._s, b.err], [403, "ban"]);
});

test("tvc：同じ合い札（k）は数え直さない", async () => {
  const F = fixture(), { acc, key } = await F.start();
  const a1 = await F.raw("tvc", { ...key, k: "tvabc123xyz" }), a2 = await F.raw("tvc", { ...key, k: "tvabc123xyz" });
  assert.deepEqual([a1.ok, a1.n, a1.dup], [1, 1, undefined]);
  assert.deepEqual([a2.ok, a2.n, a2.dup, a2.coin], [1, 1, 1, 100]);
  assert.deepEqual([F.acct(acc.id).tv.n, F.acct(acc.id).tv.tot, F.acct(acc.id).gd.gc], [1, 1, 100]);   // 使える分への足しも1回だけ
  const b1 = await F.raw("tvc", { ...key, k: "tvother00001" }), b2 = await F.raw("tvc", { ...key, k: "tvother00002" }), b3 = await F.raw("tvc", { ...key, k: "tvother00003" });
  assert.deepEqual([b1.n, b2.n, b3.err, b3._s], [2, 3, "done", 409]);
  const a3 = await F.raw("tvc", { ...key, k: "tvabc123xyz" });   // 上限の後でも、数えずみの合い札には同じ返事
  assert.deepEqual([a3.ok, a3.dup, a3.n], [1, 1, 3]);
  F.tick(86400);
  const a4 = await F.raw("tvc", { ...key, k: "tvother00002" });   // 前の日の合い札を聞き直しても、今日の分は使わない
  assert.deepEqual([a4.ok, a4.dup, a4.n], [1, 1, 0]);
  const a5 = await F.raw("tvc", { ...key, k: "bad key!" });   // 形のちがう合い札は、合い札なしとして数える
  assert.deepEqual([a5.ok, a5.n], [1, 1]);
  assert.ok(!F.acct(acc.id).tv.ks.includes("bad key!"));
});

test("使える分が空でも、サーバーが数えた分（広告・ログインボーナス）は通る。数えていない分は止まり、返事に cut が付く", async () => {
  const F = fixture(), { acc, d, pr: p0, key } = await F.start();
  const dr = await F.drain(acc, d, p0); let pr = dr.s;
  assert.ok(dr.j.ok === 1 && dr.j.mg === 1 && dr.j.cut.c[0] === 90000 && dr.j.cut.c[1] < 16000, JSON.stringify(dr.j));
  F.tick(20); let c0 = pr.coin, j = await d.save(Object.assign({}, pr, { coin: c0 + 100 }));
  assert.ok(F.prof(acc.id).coin - c0 <= 1 && j.cut.c[0] === 100, "数えていない +100 は止まる"); d.adopt(); pr = F.prof(acc.id);
  F.tick(20); await F.raw("tvc", key); c0 = pr.coin; j = await d.save(Object.assign({}, pr, { coin: c0 + 100 }));
  assert.ok(F.prof(acc.id).coin - c0 === 100 && !j.cut && !j.mg, "tvc で数えた +100 は通る"); pr = F.prof(acc.id);
  F.tick(20); c0 = pr.coin; j = await d.save(Object.assign({}, pr, { coin: c0 + 100 }));
  assert.ok(F.prof(acc.id).coin - c0 <= 2 && j.cut, "数えた分は1回だけ"); d.adopt(); pr = F.prof(acc.id);
  F.tick(20); for (let i = 0; i < 2; i++) await F.raw("tvc", key); c0 = pr.coin; j = await d.save(Object.assign({}, pr, { coin: c0 + 200 }));
  assert.ok(F.prof(acc.id).coin - c0 === 200 && !j.cut, "2回数えてまとめて +200"); pr = F.prof(acc.id);
  F.tick(20); const dj = await F.raw("daily", key); c0 = pr.coin; j = await d.save(Object.assign({}, pr, { coin: c0 + 50 }));
  assert.ok(dj.streak === 1 && F.prof(acc.id).coin - c0 === 50 && !j.cut, "ログインボーナス1日目の +50");
});

test("パスの段：この保存で新しく付いた印の分は、使える分が空でも通る（届いている段・今のシーズン・有料の列はアップグレードした人だけ）", async () => {
  const F = fixture(), { acc, d, pr: p0 } = await F.start(p => { p.bp.p = 1100; });   // 7段（1050）まで届いている
  let pr = (await F.drain(acc, d, p0)).s, c0, n, j;
  F.tick(20); c0 = pr.coin; n = copy(pr); for (let t = 1; t <= 7; t++) n.bp.cf[t] = 1; n.coin += 100 * 6 + 300; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 900 && !j.cut && !j.mg, "無料の列 1〜7段（+900）"); pr = F.prof(acc.id);
  F.tick(20); c0 = pr.coin; n = copy(pr); n.coin += 900; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 <= 2 && j.cut.c[0] === 900, "同じ印のまま、もう一度 +900 は止まる"); d.adopt(); pr = F.prof(acc.id);
  F.tick(20); c0 = pr.coin; n = copy(pr); n.bp.cf[8] = 1; n.bp.cf[10] = 1; n.coin += 400; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 <= 3 && j.cut, "まだ届いていない段の印は止まる"); d.adopt(); pr = F.prof(acc.id);
  assert.deepEqual([pr.bp.cf[8], pr.bp.cf[10]], [1, 1]);   // 印そのものは取り消さない
  F.tick(20); c0 = pr.coin; n = copy(pr); n.bp.cp[1] = 1; n.bp.cp[5] = 1; n.coin += 350; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 <= 3 && j.cut, "有料の列（アップグレードなし）は止まる"); d.adopt(); pr = F.prof(acc.id);
  F.patch(acc.id, a => { a.bpu = 1; });
  F.tick(20); c0 = pr.coin; n = copy(pr); n.bp.cp[7] = 1; n.bp.cp[3] = 1; n.bp.cp[6] = 1; n.coin += 200; const x0 = n.xp; n.xp += 100; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 200 && F.prof(acc.id).xp === x0 + 100 && !j.cut, "有料の列（アップグレードあり）7段 +200・6段は経験値"); pr = F.prof(acc.id);
  // 経験値の使える分も空にしてから：有料の2・4段の経験値（+100 ずつ）は通り、印のない経験値は止まる
  F.tick(20); const big = copy(pr); big.lv = 400; const jx = await d.save(big); d.adopt(); pr = F.prof(acc.id);
  F.tick(20); const xp0 = pr.xp, lv0 = pr.lv; n = copy(pr); n.bp.cp[2] = 1; n.bp.cp[4] = 1; n.xp += 200; j = await d.save(n); const s2 = F.prof(acc.id);
  assert.ok(jx.cut.x && xpTot(s2.lv, s2.xp) === xpTot(lv0, xp0) + 200 && !(j.cut && j.cut.x), "有料の2・4段の経験値 +200");
  F.tick(20); n = copy(F.prof(acc.id)); n.xp += 500; j = await d.save(n);
  assert.ok(j.cut.x[0] === 500 && j.cut.x[1] < 60, "印なしの経験値 +500 は止まる"); d.adopt(); pr = F.prof(acc.id);
  F.tick(20); c0 = pr.coin; n = copy(pr); n.bp = { s: 2, p: 1100, cf: { 1: 1, 2: 1, 3: 1 }, cp: {}, dn: { d: "", n: 0, a: 0 } }; n.coin += 300; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 <= 10 && j.cut.c, "サーバーのシーズンとちがう印は止まる");
});

test("パスの段：印を 0 に書きかえて付け直しても、同じ段は二度と通さない（この仕組みの前に受け取った段も）", async () => {
  const F = fixture(), { acc, d, pr: p0 } = await F.start(p => { p.bp.p = 1100; p.bp.cf = { 1: 1, 2: 1 }; });   // 1・2段は、前の版のサーバーの時に受け取りずみ（覚えが無い）
  let pr = (await F.drain(acc, d, p0)).s, c0, n, j;
  const claim = async () => { F.tick(20); c0 = F.prof(acc.id).coin; n = copy(F.prof(acc.id)); for (let t = 1; t <= 7; t++) n.bp.cf[t] = 1; n.coin += 900; j = await d.save(n); d.adopt(); return F.prof(acc.id).coin - c0; };
  const clear = async () => { F.tick(20); n = copy(F.prof(acc.id)); for (let t = 1; t <= 7; t++) n.bp.cf[t] = 0; await d.save(n); d.adopt(); };
  const first = await claim();
  assert.ok(first >= 700 && first <= 703 && j.cut && j.cut.c[0] === 900, "はじめは 3〜7段の分（700）だけ。1・2段は前に受け取りずみ：" + first);
  assert.deepEqual(F.acct(acc.id).gd.pr, { s: 1, f: [1, 2, 3, 4, 5, 6, 7], p: [] });
  for (let i = 0; i < 4; i++) { await clear(); assert.equal(F.prof(acc.id).bp.cf[1], 0, "印は端末が 0 に書きかえられる"); const again = await claim(); assert.ok(again <= 3 && j.cut && j.cut.c[0] === 900, "付け直しでは通さない：" + again); }
  assert.deepEqual(F.acct(acc.id).gd.pr.f, [1, 2, 3, 4, 5, 6, 7]);
  // パスの入れ物ごと消して作り直しても同じ
  F.tick(20); n = copy(F.prof(acc.id)); delete n.bp; await d.save(n); d.adopt();
  F.tick(20); c0 = F.prof(acc.id).coin; n = copy(F.prof(acc.id)); n.bp = { s: 1, p: 1100, cf: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1 }, cp: {}, dn: { d: "", n: 0, a: 0 } }; n.coin += 900; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 <= 3 && j.cut, "入れ物を作り直しても通さない");
  // 次のシーズンになったら、覚えは新しくなる（その時の段はまた通る）
  F.now = Date.parse("2027-02-03T12:00:00+09:00") / 1000; d.adopt();
  c0 = F.prof(acc.id).coin; n = copy(F.prof(acc.id)); n.bp = { s: 2, p: 0, cf: {}, cp: {}, dn: { d: "", n: 0, a: 0 } }; await d.save(n); d.adopt();
  F.patch(acc.id, a => { const f = JSON.parse(a.p["ss-prof"]); f.bp.p = 300; a.p = Object.assign({}, a.p, { "ss-prof": JSON.stringify(f) }); a.gd = Object.assign({}, a.gd, { c: 0, gc: 0 }); }); d.adopt();
  F.tick(20); c0 = F.prof(acc.id).coin; n = copy(F.prof(acc.id)); n.bp.cf[1] = 1; n.bp.cf[2] = 1; n.coin += 200; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 200 && !j.cut, "次のシーズンの 1・2段（+200）は通る");
  assert.deepEqual(F.acct(acc.id).gd.pr, { s: 2, f: [1, 2], p: [] });
});

test("パスのポイントも一緒に書きかえた時は、止めた後のポイントで届く段まで", async () => {
  const F = fixture(), { acc, d, pr: p0 } = await F.start();
  const pr = (await F.drain(acc, d, p0)).s;
  F.tick(20); const c0 = pr.coin, n = copy(pr); n.bp.p = 7500; for (let t = 1; t <= 50; t++) n.bp.cf[t] = 1; n.coin += 7000; const j = await d.save(n);
  const s = F.prof(acc.id), tier = Math.floor(s.bp.p / 150); let want = 0; for (let t = 1; t <= tier; t++) want += t % 5 === 0 ? 300 : 100;
  assert.ok(s.bp.p <= 2000 && s.coin - c0 >= want && s.coin - c0 <= want + 3 && j.cut.b && j.cut.c, JSON.stringify({ p: s.bp.p, add: s.coin - c0, want }));
});

test("毎日のミッションは1日 480 コインまで・今週のミッションは週10個まで（端末の日付や週を変えても増えない）", async () => {
  const F = fixture();
  let { acc, d, pr: p0 } = await F.start(p => { p.ms = { d: "D1", list: [{ id: "win", p: 0, c: 0 }, { id: "mt", p: 0, c: 0 }, { id: "pts", p: 0, c: 0 }] }; p.wk = { w: "W1", list: WK.map(id => ({ id, p: 0, c: 0 })) }; });
  let pr = (await F.drain(acc, d, p0)).s, c0, n, j;
  F.tick(20); c0 = pr.coin; n = copy(pr); n.ms.list[0] = { id: "win", p: 1, c: 1 }; n.ms.list[1] = { id: "mt", p: 2, c: 1 }; n.coin += 120; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 120 && !j.cut, "毎日のミッション2つ（80＋40）"); pr = F.prof(acc.id);
  F.tick(20); c0 = pr.coin; n = copy(pr); n.coin += 120; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 <= 2 && j.cut, "同じ印でもう一度 +120 は止まる"); d.adopt();
  let got = 0; for (let k = 2; k <= 8; k++) { F.tick(20); c0 = F.prof(acc.id).coin; n = copy(F.prof(acc.id)); n.ms = { d: "D" + k, list: [{ id: "win", p: 1, c: 1 }, { id: "perf", p: 10, c: 1 }, { id: "smp", p: 3, c: 1 }] }; n.coin += 200; await d.save(n); got += F.prof(acc.id).coin - c0; d.adopt(); }
  assert.ok(got >= 360 && got <= 370, "端末の日付を変えて一覧を作り直しても、同じ日は残り 360 まで：" + got);
  F.tick(86400); c0 = F.prof(acc.id).coin; n = copy(F.prof(acc.id)); n.ms = { d: "D20", list: [{ id: "win", p: 1, c: 1 }, { id: "perf", p: 0, c: 0 }, { id: "smp", p: 0, c: 0 }] }; n.coin += 80; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 80 && !j.cut, "サーバーの日付が変わると、また通る");

  ({ acc, d, pr: p0 } = await F.start(p => { p.wk = { w: "W1", list: WK.map(id => ({ id, p: 0, c: 0 })) }; }));
  pr = (await F.drain(acc, d, p0)).s;
  F.tick(20); c0 = pr.coin; n = copy(pr); for (let i = 0; i < 5; i++) n.wk.list[i].c = 1; n.coin += 1000; n.bp.p += 300; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 1000 && !j.cut, "今週のミッション5つ（+1000）"); pr = F.prof(acc.id);
  F.tick(20); c0 = pr.coin; n = copy(pr); for (let i = 5; i < 10; i++) n.wk.list[i].c = 1; n.coin += 1000; n.bp.p += 300; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 1000 && !j.cut, "残り5つ（+1000）"); pr = F.prof(acc.id);
  F.tick(20); c0 = pr.coin; n = copy(pr); n.wk = { w: "W2", list: n.wk.list.map(x => ({ id: x.id, p: 9, c: 1 })) }; n.coin += 2000; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 <= 3 && j.cut, "端末の週を変えて10個（+2000）は、同じ週はもう通らない"); d.adopt();
  F.tick(7 * 86400); c0 = F.prof(acc.id).coin; n = copy(F.prof(acc.id)); n.wk = { w: "W3", list: n.wk.list.map((x, i) => ({ id: x.id, p: 9, c: i < 3 ? 1 : 0 })) }; n.coin += 600; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 600 && !j.cut, "サーバーの週が変わると、また通る");
});

test("ふつうの人：パス50段をまとめて受け取っても使える分は減らない。土台を送らない保存でも cut が返る", async () => {
  const F = fixture(); let { acc, d } = await F.start();
  F.patch(acc.id, a => { const f = JSON.parse(a.p["ss-prof"]); f.bp.p = 7500; a.p = Object.assign({}, a.p, { "ss-prof": JSON.stringify(f) }); a.bpu = 1; }); d.adopt();   // 50段まで進んでいて、アップグレードずみ
  F.tick(20); let c0 = F.prof(acc.id).coin, n = copy(F.prof(acc.id)); for (let t = 1; t <= 50; t++) { n.bp.cf[t] = 1; n.bp.cp[t] = 1; } n.coin += 10600; let j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 10600 && !j.cut && F.acct(acc.id).gd.c >= 15000, "無料 7000＋有料 3600");
  F.tick(20); c0 = F.prof(acc.id).coin; n = copy(F.prof(acc.id)); n.coin += 15000; j = await d.save(n);
  assert.ok(F.prof(acc.id).coin - c0 === 15000 && !j.cut, "そのあとでも、使える分 15000 は残っている");
  acc = await F.raw("new", {}); const pr = base();
  await F.raw("save", { id: acc.id, sec: acc.sec, p: { "ss-prof": JSON.stringify(pr) }, dv: "oldA" });
  j = await F.raw("save", { id: acc.id, sec: acc.sec, p: { "ss-prof": JSON.stringify(Object.assign({}, pr, { coin: pr.coin + 90000 })) }, dv: "oldA", bpt: F.acct(acc.id).pt });
  assert.ok(j.ok === 1 && j.cut.c[0] >= 89000, JSON.stringify(j));
});

// ---- 形のおかしいプロフィールで、確かめを止めて素通りする手（12/19。レビューの指摘）----
const W = { toString: 0, valueOf: 0 };   // 数や文字に直そうとすると止まる（例外になる）値
const deep = n => { let v = 1; for (let i = 0; i < n; i++) v = [v]; return v; };
const rawSave = (F, acc, prof, more) => F.raw("save", Object.assign({ id: acc.id, sec: acc.sec, p: { "ss-prof": typeof prof === "string" ? prof : JSON.stringify(prof), "ss-lang": "ja" }, dv: "devA", bpt: F.acct(acc.id).pt }, more || {}));   // 土台を送らない保存（前の版の端末）

test("ミッションの id に物を入れても確かめは止まらず、増えすぎ止めは効く", async () => {
  const F = fixture(), { acc, d, pr: p0 } = await F.start(); await F.drain(acc, d, p0);
  for (let i = 0; i < 2; i++) {   // 同じ時刻に2回
    const c0 = F.prof(acc.id).coin, n = copy(F.prof(acc.id));
    n.ms = { d: "D1", list: [{ id: { toString: 0 }, p: 0, c: 1 }] }; n.wk = { w: "W1", list: [{ id: { toString: 0 }, p: 0, c: 1 }] }; n.coin += 90000;
    const j = await d.save(n);
    assert.ok(j.ok === 1 && j.cut && j.cut.c[0] === 90000, JSON.stringify(j));
    assert.ok(F.prof(acc.id).coin - c0 <= 2, "コインは増えない：" + (F.prof(acc.id).coin - c0)); d.adopt();
  }
  const c0 = F.prof(acc.id).coin, n = copy(F.prof(acc.id)); n.ms = { d: "D1", list: [{ id: { toString: 0 }, p: 0, c: 1 }] }; n.coin += 90000;
  const j = await rawSave(F, acc, n);
  assert.ok(j.ok === 1 && j.cut && F.prof(acc.id).coin - c0 <= 2, "土台を送らない保存でも同じ：" + JSON.stringify(j));
});

test("数の項目に配列・オブジェクトを入れた保存は断る（前は確かめが止まり、増やした分がそのまま保存された）", async () => {
  const EDIT = { games: p => { p.games = W; }, wins: p => { p.wins = W; }, msN: p => { p.msN = W; }, lv: p => { p.lv = W; }, xp: p => { p.xp = W; }, lp: p => { p.lp = W; }, coin: p => { p.coin = W; },
    xmCoin: p => { p.xmCoin = W; }, fid: p => { p.fid = W; }, lxNo: p => { p.lxNo = W; }, "bp.p": p => { p.bp.p = W; }, "bp.s": p => { p.bp.s = W; }, "bp が配列": p => { p.bp = [1]; },
    "toString だけ": p => { p.games = { toString: 0 }; }, "配列の中": p => { p.wins = [{ toString: 0 }]; }, "深い配列": p => { p.games = deep(3000); } };
  for (const style of ["土台あり", "土台なし"]) for (const [name, edit] of Object.entries(EDIT)) {
    const F = fixture(), { acc, d, pr: p0 } = await F.start(); await F.drain(acc, d, p0); d.adopt();
    const before = F.acct(acc.id), n = copy(F.prof(acc.id)); n.coin += 90000; edit(n);
    const j = style === "土台あり" ? await d.save(n) : await rawSave(F, acc, n);
    assert.deepEqual([j._s, j.err], [400, "bad"], style + "・" + name + "：" + JSON.stringify(j));
    assert.deepEqual([F.acct(acc.id).p["ss-prof"], F.acct(acc.id).pt], [before.p["ss-prof"], before.pt], style + "・" + name + "：サーバーの中身は変わらない");
  }
  // 土台（bs）の方に入れても同じ
  const F = fixture(), { acc, d, pr: p0 } = await F.start(); await F.drain(acc, d, p0);
  const before = F.acct(acc.id), n = copy(F.prof(acc.id)); n.coin += 90000;
  const j = await F.raw("save", { id: acc.id, sec: acc.sec, p: { "ss-prof": JSON.stringify(n) }, bs: { "ss-prof": JSON.stringify(Object.assign(copy(F.prof(acc.id)), { games: W })) }, bq: 5, nq: 6, fm: 2, dv: "devA", bpt: before.pt });
  assert.deepEqual([j._s, j.err], [400, "bad"]);
  assert.equal(F.acct(acc.id).p["ss-prof"], before.p["ss-prof"]);
});

test("配列や数だけのプロフィールは断る。読めない・空のプロフィールは、今までどおりサーバーの中身を残す", async () => {
  const F = fixture(), { acc, d, pr: p0 } = await F.start(); await F.drain(acc, d, p0);
  const keep = F.acct(acc.id).p["ss-prof"];
  for (const v of ["[]", "[1,2]", "5", "\"x\"", "true"]) {
    const j = await rawSave(F, acc, v); assert.deepEqual([j._s, j.err], [400, "bad"], v);
    const j2 = await F.raw("save", { id: acc.id, sec: acc.sec, p: { "ss-prof": v }, bs: F.acct(acc.id).p, bq: 9, nq: 10, fm: 2, dv: "devA", bpt: F.acct(acc.id).pt }); assert.deepEqual([j2._s, j2.err], [400, "bad"], "土台あり " + v);
    assert.equal(F.acct(acc.id).p["ss-prof"], keep, v);
  }
  for (const v of ["null", "{oops", ""]) { const j = await rawSave(F, acc, v); assert.equal(j.ok, 1, v + JSON.stringify(j)); assert.equal(F.acct(acc.id).p["ss-prof"], keep, v); }
});

test("作ったばかりのアカウントで、プロフィールを数だけにして『最初の保存』の受け取り分をくり返し使う手は通らない", async () => {
  // 前は、レベルの無いプロフィールで始める → コインを使い切る → プロフィールに "5" を保存 → もう一度保存、で毎回 50000 まで受け取れた
  const F = fixture(), acc = await F.raw("new", {}), fresh = c => ({ name: "t", coin: c });
  let j = await rawSave(F, acc, fresh(50000)); assert.equal(j.ok, 1);
  assert.equal(F.prof(acc.id).coin, 50000, "最初の保存は、前から手元で遊んでいた分として 50000 まで受け取る");
  for (let i = 0; i < 3; i++) {
    F.tick(5); j = await rawSave(F, acc, fresh(0)); assert.equal(F.prof(acc.id).coin, 0);
    j = await rawSave(F, acc, "5"); assert.deepEqual([j._s, j.err], [400, "bad"]);
    F.tick(5); j = await rawSave(F, acc, fresh(50000));
    assert.ok(j.ok === 1 && j.cut && F.prof(acc.id).coin < 100, "2回目からは最初の保存として扱わない：" + F.prof(acc.id).coin);
  }
});

test("サーバーにもう残っている形のおかしいプロフィールは、直してから確かめる", async () => {
  let F = fixture(), { acc, d, pr: p0 } = await F.start(); await F.drain(acc, d, p0);
  const good = copy(F.prof(acc.id));
  F.patch(acc.id, a => { const f = JSON.parse(a.p["ss-prof"]); f.games = W; f.lp = [W]; f.bp.p = W; a.p = Object.assign({}, a.p, { "ss-prof": JSON.stringify(f) }); });
  let n = copy(good); n.coin += 90000; let j = await rawSave(F, acc, n);
  assert.ok(j.ok === 1 && j.cut, JSON.stringify(j));
  let s = F.prof(acc.id);
  // 直した項目は 0 から数え直すので、試合数5の分（1試合 30 コイン）だけは通る。+90000 は止まる
  assert.ok(s.coin - good.coin <= 5 * 30 + 2 && s.games === 5 && typeof s.lp === "number" && typeof s.bp.p === "number", JSON.stringify([s.coin - good.coin, s.games, s.lp, s.bp]));
  // 数だけのプロフィールが残っているアカウント：空のプロフィールに直す（「最初の保存」としては扱わない）
  ({ acc, d, pr: p0 } = await F.start()); await F.drain(acc, d, p0);
  F.patch(acc.id, a => { a.p = Object.assign({}, a.p, { "ss-prof": "5" }); });
  n = copy(good); n.coin = 90000; j = await rawSave(F, acc, n);
  assert.ok(j.ok === 1 && j.cut && F.prof(acc.id).coin < 1000, JSON.stringify([j, F.prof(acc.id).coin]));
});

test("確かめの途中で止まった時は、保存を受け取らない（何も書かず、数だけ残す）", async () => {
  for (const style of ["土台あり", "土台なし"]) {
    const F = fixture(), { acc, d } = await F.start();
    F.patch(acc.id, a => { a.gd = Object.assign({}, a.gd, { c: W }); });   // サーバー側の覚えがこわれている時のまね（確かめの計算が途中で止まる）
    const before = F.acct(acc.id), n = copy(F.prof(acc.id)); n.coin += 90000;
    const j = style === "土台あり" ? await d.save(n) : await rawSave(F, acc, n);
    assert.deepEqual([j._s, j.err], [400, "bad"], style + JSON.stringify(j));
    assert.deepEqual([F.acct(acc.id).p["ss-prof"], F.acct(acc.id).pt], [before.p["ss-prof"], before.pt], style + "：サーバーの中身は変わらない");
    const mk = [...F.M.keys()].find(k => k.startsWith("mgs:")), G = F.M.get("gdlog") || [];
    assert.equal(F.M.get(mk).gerr, 1, style + "：日ごとの数");
    assert.deepEqual(G[G.length - 1].w, { err: [1, 0] }, style + "：止めた記録");
  }
});
