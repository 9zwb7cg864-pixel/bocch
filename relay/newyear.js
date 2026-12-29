import * as Xmas from "./xmas.js";
import { grantTitle } from "./titles.js";

// お正月イベント「おみくじ」：公開したらすぐ始まる（始まりの日は公開日より前にしてある）〜 2027/1/15 0:00（日本時間、終わりは含まない）。時刻はすべてサーバーの秒。
export const START = Date.parse("2026-12-26T00:00:00+09:00") / 1000;
export const DAYS = 20, END = START + DAYS * 86400;
// 大大吉（ソーセージ）と大吉（ほかのキャラ）で出る晴れ着：衣装の名前 → キャラ。ふつうの衣装ガチャ（SS_COS）には入れない
export const COS = { sausage_montsuki: "sausage", chorizo_shishimai: "chorizo", frank_daikoku: "frank", wiener_hitsuji: "wiener", hotdog_kadomatsu: "hotdog" };
// 今おみくじで出る晴れ着。まだ「近日公開」のキャラ（soon）の分は、そのキャラが使えるようになった時に自動で加わる
export const cosNow = (soon = []) => Object.keys(COS).filter(z => !soon.includes(COS[z]));
export const BIG = "sausage_montsuki";   // 大大吉の晴れ着
export const COST = 40, TOP = 70, TOP2 = 120;   // 1回のジェム／大吉が出ないまま70回目は大吉／大大吉が出ないまま120回目は大大吉（大吉が出ても数え直さない）
// 運勢：[名前, 出る割合（%）, 種類, 個数]。割合は画面にそのまま出す
export const ODDS = [["dd", 0.5, "cos", 1], ["dai", 1.5, "cos", 1], ["chu", 8, "cosR", 1], ["kichi", 10, "cosN", 1], ["kichi", 10, "gtk", 1], ["sho", 30, "coin", 200], ["sue", 40, "coin", 100]];
export const REST = { cosR: 300, cosN: 100 };   // 中吉（レア）・吉（ノーマル）の衣装：衣装ガチャのスーパーレア以外から、仲間にしているキャラのまだ持っていないもの。全部持っている人はコインの枚数
export const FULL = ["gem", 120];   // その運勢の晴れ着を全部持っている人の大大吉・大吉
export const WIN = 3, LOSE = 1, KOB_DAY = 40;   // 小判：ランダム対戦の勝ちで3枚・負けで1枚、1日40枚まで
export const TITLE = "hatsumode", RACKET = "101";   // お店だけの称号と、ガチャに出ないラケット「初日の出」
// 小判のお店：[品物, 値段, 1日に買える数（0＝1人1つだけ）, 個数]
export const SHOP = [["fuda", 10, 2, 1], ["coin", 10, 3, 300], ["gtk", 20, 1, 1], ["title", 50, 0, 1], ["rk", 200, 0, 1]];
const STATS = "ny27:stats";
export const active = t => START <= t && t < END;
export const clock = Xmas.clock;
const dayOf = t => Math.floor((t - START) / 86400);
const state = a => a.ny27 ||= { p: 0, p2: 0, n: 0, fuda: 0, kob: 0, free: -1, d: -1, dn: 0, sd: -1, sb: {} };   // kob＝小判、d・dn＝今日たまった数、sd・sb＝今日買った数
const once = (a, k) => k === "title" ? !!a.titles?.includes(TITLE) : k === "rk" ? !!a.gear?.rk?.map(String).includes(RACKET) : false;
const left = (a, x, d, [k, , day]) => day ? Math.max(0, day - (x.sd === d ? (x.sb?.[k] | 0) : 0)) : once(a, k) ? 0 : 1;

export function info(a, now, env, soon = []) {
  const t = clock(a, now, env), on = active(t), x = a.ny27 || {};
  if (t >= END + 7 * 86400) return {};   // 終わって1週間たったら、もう送らない
  const d = dayOf(t);
  return { ny: { active: on, now: t, start: START, end: END, ...(on ? {
    free: x.free === d ? 0 : 1, fuda: x.fuda | 0, kob: x.kob | 0, kn: x.d === d ? x.dn | 0 : 0, kd: KOB_DAY, win: WIN, lose: LOSE, shop: SHOP.map(y => [y[0], y[1], y[3], left(a, x, d, y), y[2]]), tt: a.title === TITLE ? 1 : 0, hn: a.titles?.includes("holyNight") ? 1 : 0,
    p: x.p | 0, top: TOP, p2: x.p2 | 0, top2: TOP2, big: BIG, cost: COST, odds: ODDS, full: FULL, rest: REST, cos: cosNow(soon), next: Math.min(END, START + (d + 1) * 86400) } : {}) } };
}
const inc = (m, k, n = 1) => { m[k] = (m[k] | 0) + n; };
export async function stats(st) { return await st.get(STATS) || { n: {}, pay: {}, gem: 0 }; }

// 抽選。認証・停止・送り直しの確認は呼ぶ側。支払いと景品を同じ保存で確定する。
// pay："free"＝1日1回の無料／"fuda"＝札／"gem"＝ジェム（1回か10連）
export async function draw(tx, a, b, now, env, { clamp, pool = {}, soon = [], rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 }) {
  const t = clock(a, now, env); if (!active(t)) return { err: "ended", s: 410 };
  const x = state(a), n = b.n === 10 ? 10 : 1, pay = String(b.pay || "");
  if (pay === "free") { if (n !== 1) return { err: "bad", s: 400 }; if (x.free === dayOf(t)) return { err: "free", s: 409 }; x.free = dayOf(t); }
  else if (pay === "fuda") { if (n !== 1) return { err: "bad", s: 400 }; if ((x.fuda | 0) < 1) return { err: "fuda", s: 402 }; x.fuda--; }
  else if (pay === "gem") { const c = COST * n; if ((a.gem | 0) < c) return { err: "gem", need: c - (a.gem | 0), s: 402 }; a.gem -= c; clamp(a); }
  else return { err: "bad", s: 400 };
  const got = [], sum = {}, cos = a.cos ||= [], mine = new Set(["sausage", ...(a.chars || [])]);
  const seen = new Set((Array.isArray(b.own) ? b.own : []).slice(0, 400).map(String));   // 端末だけが知っている衣装（コインで買った分）。かぶらないように外すだけで、持ち物には足さない
  for (let i = 0; i < n; i++) {
    let v = rnd() * 100, o = ODDS[ODDS.length - 1];
    for (const y of ODDS) { if (v < y[1]) { o = y; break; } v -= y[1]; }
    x.p++; x.p2 = (x.p2 | 0) + 1; x.n++;
    if (x.p2 >= TOP2 && !cos.includes(BIG)) o = ODDS[0]; else if (x.p >= TOP && o !== ODDS[0]) o = ODDS[1];   // 両方が同時に来たら大大吉。大吉の確定は次の回に残る
    let [k, , kind, c] = o;
    if (k === "dd") { x.p2 = 0; if (cos.includes(BIG)) [kind, c] = FULL; else { c = BIG; cos.push(c); } }
    if (k === "dai") {
      x.p = 0;
      let rest = cosNow(soon).filter(z => z !== BIG && !cos.includes(z));   // 大吉は、まだ持っていない晴れ着から選ぶ（かぶらない）
      const mine = rest.filter(z => (a.chars || []).includes(COS[z])); if (mine.length) rest = mine;   // 持っているキャラの分を先に出す
      if (rest.length) { c = rest[Math.floor(rnd() * rest.length)]; cos.push(c); } else [kind, c] = FULL;
    }
    if (REST[kind]) {
      const L = (pool[kind] || []).filter(([z, ch]) => mine.has(ch) && !cos.includes(z) && !seen.has(z));
      if (L.length) { c = L[Math.floor(rnd() * L.length)][0]; kind = "cos"; cos.push(c); } else { c = REST[kind]; kind = "coin"; }
    }
    if (kind !== "cos") inc(sum, kind, c);
    got.push([k, kind, c]);
  }
  for (const [kind, c] of Object.entries(sum)) await Xmas.grant(tx, a, now, kind, c, env);
  const s = await stats(tx); for (const g of got) inc(s.n, g[0]); inc(s.pay, pay, n); if (pay === "gem") s.gem += COST * n; await tx.put(STATS, s);
  return { got };
}

// 小判で買う。認証・停止・送り直しの確認は呼ぶ側
export async function buy(tx, a, k, now, env) {
  const t = clock(a, now, env); if (!active(t)) return { err: "ended", s: 410 };
  const x = state(a), d = dayOf(t), y = SHOP.find(z => z[0] === k); if (!y) return { err: "bad", s: 400 };
  if (!left(a, x, d, y)) return { err: y[2] ? "sold" : "have", s: 409 };
  if ((x.kob | 0) < y[1]) return { err: "kob", need: y[1] - (x.kob | 0), s: 402 };
  if (x.sd !== d) { x.sd = d; x.sb = {}; }
  x.kob -= y[1]; inc(x.sb, k);
  if (k === "fuda") x.fuda = (x.fuda | 0) + 1;
  else if (k === "title") { await grantTitle(tx, a, TITLE, false); }
  else if (k === "rk") { const g = a.gear ||= {}; (g.rk ||= []).push(RACKET); }
  else await Xmas.grant(tx, a, now, k, y[3], env);
  const s = await stats(tx); inc(s.shop ||= {}, k); await tx.put(STATS, s);
  return { ok: 1 };
}

// 決着した試合で小判をためる（同じ試合は1回だけ。端末の申告した数は使わない）
export async function rated(st, m, winners, losers, now, env) {
  if (!active(now) && env.SS_TEST_NOW !== "1") return;
  await st.transaction(async tx => {
    const key = "ny27:done:" + m, ids = [...winners, ...losers];
    if (new Set(ids).size !== ids.length || await tx.get(key)) return;
    let any = false;
    for (const id of ids) {
      const a = await tx.get("a:" + id); if (!a || a.ban) continue;
      const t = clock(a, now, env); if (!active(t)) continue;
      const x = state(a), d = dayOf(t); if (x.d !== d) { x.d = d; x.dn = 0; }
      any = true; const n = Math.min(winners.includes(id) ? WIN : LOSE, KOB_DAY - x.dn); if (n < 1) continue;
      x.kob = (x.kob | 0) + n; x.dn += n;
      await tx.put("a:" + id, a);
    }
    if (any) await tx.put(key, now);
  });
}
