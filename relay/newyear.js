import * as Xmas from "./xmas.js";

// お正月イベント「おみくじ」：2027/1/1 0:00 〜 1/15 0:00（日本時間、終わりは含まない）。時刻はすべてサーバーの秒。
export const START = Date.parse("2027-01-01T00:00:00+09:00") / 1000;
export const DAYS = 14, END = START + DAYS * 86400;
// 大大吉（ソーセージ）と大吉（ほかのキャラ）で出る晴れ着：衣装の名前 → キャラ。ふつうの衣装ガチャ（SS_COS）には入れない
export const COS = { sausage_montsuki: "sausage", chorizo_shishimai: "chorizo", frank_daikoku: "frank", wiener_hitsuji: "wiener" };
export const BIG = "sausage_montsuki";   // 大大吉の晴れ着
export const COST = 40, TOP = 70, TOP2 = 120;   // 1回のジェム／大吉が出ないまま70回目は大吉／大大吉が出ないまま120回目は大大吉（大吉が出ても数え直さない）
// 運勢：[名前, 出る割合（%）, 種類, 個数]。割合は画面にそのまま出す
export const ODDS = [["dd", 0.5, "cos", 1], ["dai", 1.5, "cos", 1], ["chu", 8, "gem", 20], ["kichi", 20, "gtk", 1], ["sho", 30, "coin", 200], ["sue", 40, "coin", 100]];
export const FULL = ["gem", 120];   // その運勢の晴れ着を全部持っている人の大大吉・大吉
export const NEED = 10, WIN = 3, LOSE = 1, FUDA_DAY = 2;   // 試合の点が10たまるごとに札1枚。1日2枚まで
const STATS = "ny27:stats";
export const active = t => START <= t && t < END;
export const clock = Xmas.clock;
const dayOf = t => Math.floor((t - START) / 86400);
const state = a => a.ny27 ||= { p: 0, p2: 0, n: 0, fuda: 0, pts: 0, free: -1, d: -1, dn: 0 };

export function info(a, now, env) {
  const t = clock(a, now, env), on = active(t), x = a.ny27 || {};
  if (t >= END + 7 * 86400) return {};   // 終わって1週間たったら、もう送らない
  const d = dayOf(t);
  return { ny: { active: on, now: t, start: START, end: END, ...(on ? {
    free: x.free === d ? 0 : 1, fuda: x.fuda | 0, pts: x.pts | 0, need: NEED, left: x.d === d ? Math.max(0, FUDA_DAY - (x.dn | 0)) : FUDA_DAY, day: FUDA_DAY,
    p: x.p | 0, top: TOP, p2: x.p2 | 0, top2: TOP2, big: BIG, cost: COST, odds: ODDS, full: FULL, cos: Object.keys(COS), next: Math.min(END, START + (d + 1) * 86400) } : {}) } };
}
const inc = (m, k, n = 1) => { m[k] = (m[k] | 0) + n; };
export async function stats(st) { return await st.get(STATS) || { n: {}, pay: {}, gem: 0 }; }

// 抽選。認証・停止・送り直しの確認は呼ぶ側。支払いと景品を同じ保存で確定する。
// pay："free"＝1日1回の無料／"fuda"＝札／"gem"＝ジェム（1回か10連）
export async function draw(tx, a, b, now, env, { clamp, rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 }) {
  const t = clock(a, now, env); if (!active(t)) return { err: "ended", s: 410 };
  const x = state(a), n = b.n === 10 ? 10 : 1, pay = String(b.pay || "");
  if (pay === "free") { if (n !== 1) return { err: "bad", s: 400 }; if (x.free === dayOf(t)) return { err: "free", s: 409 }; x.free = dayOf(t); }
  else if (pay === "fuda") { if (n !== 1) return { err: "bad", s: 400 }; if ((x.fuda | 0) < 1) return { err: "fuda", s: 402 }; x.fuda--; }
  else if (pay === "gem") { const c = COST * n; if ((a.gem | 0) < c) return { err: "gem", need: c - (a.gem | 0), s: 402 }; a.gem -= c; clamp(a); }
  else return { err: "bad", s: 400 };
  const got = [], sum = {}, cos = a.cos ||= [];
  for (let i = 0; i < n; i++) {
    let v = rnd() * 100, o = ODDS[ODDS.length - 1];
    for (const y of ODDS) { if (v < y[1]) { o = y; break; } v -= y[1]; }
    x.p++; x.p2 = (x.p2 | 0) + 1; x.n++;
    if (x.p2 >= TOP2 && !cos.includes(BIG)) o = ODDS[0]; else if (x.p >= TOP && o !== ODDS[0]) o = ODDS[1];   // 両方が同時に来たら大大吉。大吉の確定は次の回に残る
    let [k, , kind, c] = o;
    if (k === "dd") { x.p2 = 0; if (cos.includes(BIG)) [kind, c] = FULL; else { c = BIG; cos.push(c); } }
    if (k === "dai") {
      x.p = 0;
      let rest = Object.keys(COS).filter(z => z !== BIG && !cos.includes(z));   // 大吉は、まだ持っていない晴れ着から選ぶ（かぶらない）
      const mine = rest.filter(z => (a.chars || []).includes(COS[z])); if (mine.length) rest = mine;   // 持っているキャラの分を先に出す
      if (rest.length) { c = rest[Math.floor(rnd() * rest.length)]; cos.push(c); } else [kind, c] = FULL;
    }
    if (kind !== "cos") inc(sum, kind, c);
    got.push([k, kind, c]);
  }
  for (const [kind, c] of Object.entries(sum)) await Xmas.grant(tx, a, now, kind, c, env);
  const s = await stats(tx); for (const g of got) inc(s.n, g[0]); inc(s.pay, pay, n); if (pay === "gem") s.gem += COST * n; await tx.put(STATS, s);
  return { got };
}

// 決着した試合で点をためる（同じ試合は1回だけ。端末の申告した数は使わない）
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
      any = true; if (x.dn >= FUDA_DAY) continue;
      x.pts += winners.includes(id) ? WIN : LOSE;
      if (x.pts >= NEED) { x.pts -= NEED; x.fuda++; x.dn++; if (x.dn >= FUDA_DAY) x.pts = 0; }
      await tx.put("a:" + id, a);
    }
    if (any) await tx.put(key, now);
  });
}
