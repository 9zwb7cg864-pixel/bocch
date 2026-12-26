// 12/20 の直しのテスト：同じアカウントを2台（iPhone・iPad）で使った時、片方で受け取ったミッションの報酬を、もう片方でまた受け取れた
// ・サーバーが受け取りずみのミッションを覚え、保存した一覧に「済」の印を付け直す
// ・もう受け取りずみのミッションを別の端末が受け取った時は、その報酬（コイン・経験値・パスのポイント）を足さない
// ・正しく1回だけ受け取った報酬は消さない
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";

const T0 = Date.parse("2027-01-10T12:00:00+09:00") / 1000;   // シーズン1の中・イベントの外（日曜）
const DAY = "2027-1-10", WEEK = "2027-1-4";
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
  F.acct = id => M.get("a:" + id);
  F.prof = id => JSON.parse(M.get("a:" + id).p["ss-prof"]);
  // 端末のまね：最後にサーバーとそろった中身（土台）を覚えて、保存のたびに一緒に送る。mg が来たらサーバーの中身を読み込み直す（ゲームと同じ）
  F.dev = (acc, dv) => { const L = { q: 0, base: null, pt: 0 }; return {
    async save(pr) { const p = { "ss-prof": JSON.stringify(pr) }, q = ++L.q, b = L.base; const j = await F.raw("save", Object.assign({ id: acc.id, sec: acc.sec, p, dv, bpt: L.pt }, b ? { bs: b.p, bq: b.q, nq: q, fm: 2 } : {})); if (j.ok) { L.base = { p, q }; L.pt = j.pt; } return j; },   // 読み込み直さない端末（返事を受け取れなかった時・古い版）でも二重にならないかを見る
    load() { const p = F.acct(acc.id).p; L.base = { p, q: ++L.q }; L.pt = F.acct(acc.id).pt; return JSON.parse(p["ss-prof"]); } }; };
  return F;
}
const copy = v => JSON.parse(JSON.stringify(v));
const xpTot = (lv, xp) => { const n = Math.max(0, Math.min(500, (lv | 0) - 1)); return 100 * n + 20 * n * (n + 1) + Math.max(0, xp | 0); };
const WKL = ["rwin", "win10", "mt15", "r20", "js30", "pf60", "smp20", "fr1", "pts80", "rmt10"];
const base = () => ({ name: "t", games: 5, wins: 2, lv: 3, xp: 10, coin: 1000, lp: 50, msN: 0,
  bp: { s: 1, p: 300, cf: {}, cp: {}, dn: { d: "", n: 0, a: 0 } },
  ms: { d: DAY, list: [{ id: "win", p: 1, c: 0 }, { id: "mt", p: 2, c: 0 }, { id: "pts", p: 3, c: 0 }] },
  wk: { w: WEEK, list: WKL.map((id, i) => ({ id, p: i === 0 ? 99 : 0, c: 0 })) } });
// ゲームの受け取り（毎日：コイン＝経験値＝r・msN+1／今週：コイン200・パス60）
const claimD = (pr, id, r) => { const m = pr.ms.list.find(x => x.id === id); m.c = 1; pr.msN = (pr.msN | 0) + 1; pr.coin += r; pr.xp += r; };
const claimW = (pr, id) => { const m = pr.wk.list.find(x => x.id === id); m.c = 1; pr.coin += 200; pr.bp.p += 60; };

async function twoDevices() {
  const F = fixture(), acc = await F.raw("new", {});
  const A = F.dev(acc, "iphone"), Bd = F.dev(acc, "ipad");
  await A.save(base());
  const pa = A.load(), pb = Bd.load();   // 2台とも同じ中身を読み込んだ
  return { F, acc, A, Bd, pa, pb };
}

test("毎日のミッション：iPhone で受け取った後、iPad の古い一覧でもう一度受け取っても報酬は1回だけ", async () => {
  const { F, acc, A, Bd, pa, pb } = await twoDevices();
  const c0 = F.prof(acc.id).coin, x0 = xpTot(F.prof(acc.id).lv, F.prof(acc.id).xp);
  claimD(pa, "win", 80); await A.save(pa);
  assert.equal(F.prof(acc.id).coin, c0 + 80);
  // iPad はまだ読み込み直していない：一覧の印なしのまま、試合の進み（別のミッション）が変わって保存 → 前はここで印が消えた
  pb.ms.list[1].p = 2; pb.games += 1; await Bd.save(pb);
  assert.equal(F.prof(acc.id).ms.list.find(m => m.id === "win").c, 1, "印はサーバーに残る");
  // iPad でも「受け取る」（手元の印は無いまま）
  claimD(pb, "win", 80); const j = await Bd.save(pb);
  const P = F.prof(acc.id);
  assert.equal(P.coin, c0 + 80, "コインは1回分だけ");
  assert.equal(xpTot(P.lv, P.xp), x0 + 80, "経験値も1回分だけ");
  assert.equal(P.msN, 1);
  assert.deepEqual(j.mdup, { d: ["win"], w: [] });
  // 読み込み直した iPad では「済」
  assert.equal(Bd.load().ms.list.find(m => m.id === "win").c, 1);
});

test("毎日のミッション：印を消して受け取り直しても増えない（同じ端末）", async () => {
  const { F, acc, A, pa } = await twoDevices();
  const c0 = F.prof(acc.id).coin;
  claimD(pa, "win", 80); await A.save(pa); const p2 = A.load();
  for (let i = 0; i < 3; i++) { p2.ms.list[0].c = 0; await A.save(p2); claimD(p2, "win", 80); await A.save(p2); }   // 手元の印を消して保存→受け取り直し
  assert.equal(F.prof(acc.id).coin, c0 + 80);
});

test("今週のミッション：2台で同じものを受け取ってもコインとパスのポイントは1回分", async () => {
  const { F, acc, A, Bd, pa, pb } = await twoDevices();
  const P0 = F.prof(acc.id);
  claimW(pa, "rwin"); await A.save(pa);
  pb.games += 1; pb.wk.list[1].p = 1; await Bd.save(pb);
  claimW(pb, "rwin"); const j = await Bd.save(pb);
  const P = F.prof(acc.id);
  assert.equal(P.coin, P0.coin + 200); assert.equal(P.bp.p, P0.bp.p + 60);
  assert.deepEqual(j.mdup, { d: [], w: ["rwin"] });
});

test("正しい受け取りは消さない：2台でちがうミッションを受け取ると両方の報酬が残る", async () => {
  const { F, acc, A, Bd, pa, pb } = await twoDevices();
  const c0 = F.prof(acc.id).coin;
  claimD(pa, "win", 80); await A.save(pa);
  claimD(pb, "mt", 40); const j = await Bd.save(pb);
  const P = F.prof(acc.id);
  assert.equal(P.coin, c0 + 120);
  assert.equal(P.msN, 2);
  assert.ok(!j.mdup);
  assert.equal(P.ms.list.find(m => m.id === "win").c, 1); assert.equal(P.ms.list.find(m => m.id === "mt").c, 1);
});

test("次の日は新しい一覧で、また受け取れる", async () => {
  const { F, acc, A, pa } = await twoDevices();
  claimD(pa, "win", 80); await A.save(pa);
  F.now += 86400; const p = A.load(); const c0 = p.coin;
  p.ms = { d: "2027-1-11", list: [{ id: "win", p: 1, c: 0 }, { id: "js", p: 0, c: 0 }, { id: "r10", p: 0, c: 0 }] };
  claimD(p, "win", 80); const j = await A.save(p);
  assert.equal(F.prof(acc.id).coin, c0 + 80); assert.ok(!j.mdup);
});

test("同じ保存でコインを使っていても、二度目の受け取りの分は引く（レビューの指摘）", async () => {
  const { F, acc, A, Bd, pa, pb } = await twoDevices();
  const c0 = F.prof(acc.id).coin;
  claimD(pa, "win", 80); await A.save(pa);
  claimD(pb, "win", 80); pb.coin -= 100; const j = await Bd.save(pb);   // iPad：同じミッションを受け取って、100コイン使った
  assert.equal(F.prof(acc.id).coin, c0 + 80 - 100);
  assert.deepEqual(j.mdup, { d: ["win"], w: [] });
});

test("サーバーの日付から外れた日の一覧では受け取れない（覚えた日を追い出す道をふさぐ・レビューの指摘）", async () => {
  const { F, acc, A, Bd, pa, pb } = await twoDevices();
  claimD(pa, "win", 80); await A.save(pa);
  let p = A.load();
  for (const d of ["2027-1-11", "2027-1-12", "2027-1-13", "2027-1-14"]) { p.ms = { d, list: [{ id: "win", p: 1, c: 0 }] }; claimD(p, "win", 80); await A.save(p); p = A.load(); }
  const c1 = F.prof(acc.id).coin;
  assert.equal(c1, pa.coin + 80, "次の日（1/11）までは受け付け、1/12 から先の一覧の受け取りは足されない");
  claimD(pb, "win", 80); const j = await Bd.save(pb);   // 1/10 の win をもう一度
  assert.equal(F.prof(acc.id).coin, c1);
  assert.deepEqual(j.mdup, { d: ["win"], w: [] });
});

test("日付の変わり目：前の日の一覧で受け取った保存が0時すぎに届いても足される", async () => {
  const { F, acc, A, pa } = await twoDevices();
  const c0 = F.prof(acc.id).coin;
  F.now = Date.parse("2027-01-11T00:00:30+09:00") / 1000;
  claimD(pa, "win", 80); const j = await A.save(pa);
  assert.equal(F.prof(acc.id).coin, c0 + 80); assert.ok(!j.mdup);
});

// 12/26 たかな漬けさん：iPhone で今週のミッションを進めて受け取った後、先週の中身のままの端末が今週の一覧を作り直して保存すると、
// 一覧がまるごと置きかわって進みが 0 に戻り「済なのに 0/5」、受け取る前のミッションの進みも消えていた
test("今週のミッション：古い端末が一覧を作り直して保存しても、サーバーの進みは減らない", async () => {
  const F = fixture(), acc = await F.raw("new", {});
  const A = F.dev(acc, "iphone"), Bd = F.dev(acc, "web");
  const old = base(); old.wk = { w: "2026-12-28", list: WKL.map(id => ({ id, p: 0, c: 0 })) };   // 先週の一覧
  await A.save(old); A.load(); const pb = Bd.load();
  const pa = A.load(); pa.wk = { w: WEEK, list: WKL.map(id => ({ id, p: 0, c: 0 })) }; await A.save(pa);
  for (const m of pa.wk.list) { if (m.id === "smp20") { m.p = 7; continue; } m.p = 30; } pa.games += 3;
  claimW(pa, "rwin"); claimW(pa, "win10"); await A.save(pa);
  pb.wk = { w: WEEK, list: WKL.map(id => ({ id, p: 0, c: 0 })) }; pb.games += 1; await Bd.save(pb);   // 先週のままの端末が今週の一覧を作り直した
  const L = F.prof(acc.id).wk.list, g = id => L.find(m => m.id === id);
  assert.equal(g("rwin").c, 1); assert.equal(g("rwin").p, 30, "受け取りずみの進みは残る（0/5 にならない）");
  assert.equal(g("smp20").p, 7, "受け取る前の進みも残る");
  assert.equal(g("pf60").c, 0, "受け取っていない物に印は付かない");
});
