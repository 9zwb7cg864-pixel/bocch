import { grantTitle } from "./titles.js";

// 時刻はすべてサーバーの秒。終了は 12/27 0:00 JST を含まない。
export const START = Date.parse("2026-12-19T00:00:00+09:00") / 1000;
export const END = START + 8 * 86400;
export const SALE = { sh: ["18", "19", "20", "21"], gt: ["11", "12", "13", "14"] };
export const PRICE = 384;
const GIFTS = [["coin", 300], ["gtk", 1], ["coin", 500], ["gtk", 1], ["coin", 800], ["gem", 40], ["ctk10", 1], ["coin", 1000]];
const STEPS = [[10, "coin", 300], [30, "gtk", 1], [60, "gem", 40], [100, "title", "holyNight"]];
const STATS = "xm26:stats";
export const active = t => START <= t && t < END;
export const clock = (a, now, env) => env.SS_TEST_NOW === "1" && a.xmClock?.until > now ? now + a.xmClock.offset : now;
export const saleItem = (kind, id) => Object.hasOwn(SALE, kind) && SALE[kind].includes(id);
const state = a => a.xm26 ||= { days: [], flakes: 0, coins: 0 };
export const ticketCount = a => Math.max(0, a.ctk10 | 0);
// 認証・重複確認を済ませた抽選トランザクションの中で、景品の保存と一緒に使う。
export function consumeCostumeTen(a) {
  const n = ticketCount(a);
  if (!n) return false;
  a.ctk10 = n - 1;
  return true;
}

export function info(a, now, env, directEnd) {
  const t = clock(a, now, env), x = a.xm26, day = Math.floor((t - START) / 86400);
  const next = t < START ? START : active(t) ? START + (day + 1) * 86400 : directEnd;
  return {
    titles: a.titles || [], title: a.title || "", titleKey: a.titleKey || "", ctk10: ticketCount(a),
    xmas: { active: active(t), day: active(t) ? 19 + day : 0, now: t, start: START, end: END, directEnd,
      next: t !== now ? Math.min(next, t + a.xmClock.until - now) : next,
      days: x?.days || [], flakes: x?.flakes || 0, coins: x?.coins || 0,
      ...(active(t) ? { price: PRICE, sale: SALE, gifts: GIFTS, steps: STEPS } : {}) }
  };
}
// 配布済みアプリが表示できる既存のお知らせ。報酬を付けるのは daily だけ。
export function notice(v) {
  const x = v.xmas;
  if (!x.active || !x.days.includes("2026-12-" + x.day)) return;
  const [kind, n] = GIFTS[x.day - 19];
  const name = { coin: "コイン", gem: "ジェム", gtk: "ギアガチャ券", ctk10: "衣装ガチャ10連券" }[kind];
  v.bn.unshift({ id: "xm26d" + x.day, e: x.next, c: ["#dc3644", "#99183a"], t: "クリスマスイベント",
    s: "本日分を受け取りました", h: "12/" + x.day + " のプレゼント",
    b: [name + " × " + n + " を受け取りました。", "雪の結晶 " + x.flakes + "個　衣装ガチャ10連券 " + v.ctk10 + "枚",
      "12/26 まで毎日プレゼント！ 確認できたランダム対戦の結果も自動で反映します。",
      "対象のシューズ・ガットは表示が480ジェムでも期間中は384ジェムです。"] });
}
export async function stats(st) {
  return await st.get(STATS) || { days: {}, steps: {}, sales: {} };
}
const inc = (map, k) => { map[k] = (map[k] | 0) + 1; };
export async function sold(tx, kind, id) {
  const s = await stats(tx);
  inc(s.sales, kind + id);
  await tx.put(STATS, s);
}

function profile(p) {
  try { const o = JSON.parse(p?.["ss-prof"]); if (o && typeof o === "object" && !Array.isArray(o)) return o; } catch {}
  return null;
}
export function initialCoins(a) {
  if (!a.xm26?.coins || a.pd) return false;
  const p = profile(a.p);
  return p && Object.keys(p).every(k => k === "coin" || k === "xmCoin");
}
// 付与済みコインを端末での稼ぎと区別する。土台が古い・同じ端末の別タブが戻った場合も
// 付与済みの差額は加算しない。土台なしで古い保存が届いた場合はサーバーの残高を守る。
export function reconcileCoins(a, out, local, base) {
  const total = a.xm26?.coins || 0;
  if (!total) return;
  const s = profile(a.p), l = profile(local), b = profile(base), p = profile(out);
  if (!p || !s) return;
  const mark = v => Math.min(total, Math.max(0, v?.xmCoin | 0));
  // 開封番号が違うときは prof3 で既にサーバー残高に戻したので、差額をもう一度引かない。
  if (!l || (s.lxNo && l.lxNo !== b?.lxNo) || mark(l) < mark(b)) p.coin = s.coin;
  else if (b) p.coin = Math.max(0, (p.coin | 0) - (mark(l) - mark(b)));
  else if (mark(l) !== total) {
    p.coin = initialCoins(a) ? Math.max(0, l.coin | 0) + total - mark(l) : s.coin;
  }
  p.xmCoin = total;
  out["ss-prof"] = JSON.stringify(p);
}
async function grant(tx, a, now, kind, n) {
  if (kind === "coin") {
    const x = state(a), p = profile(a.p) || {};
    p.coin = Math.max(0, p.coin | 0) + n;
    x.coins += n;
    p.xmCoin = x.coins;
    (a.p ||= {})["ss-prof"] = JSON.stringify(p);
    // 初回保存前のアカウントには端末の印を付けない。旧アプリも土台なしで最初の保存ができる。
    if (!initialCoins(a)) {
      a.pt = Math.max((a.pt | 0) + 1, now);
      a.pd = "xm26";
    }
  } else if (kind === "title") {
    await grantTitle(tx, a, n);
  } else a[kind] = (a[kind] | 0) + n;
}
export async function daily(tx, a, now, env) {
  const t = clock(a, now, env);
  if (a.ban || !active(t)) return false;
  const i = Math.floor((t - START) / 86400), day = "2026-12-" + (19 + i);
  const x = state(a);
  if (x.days.includes(day)) return false;
  await grant(tx, a, now, ...GIFTS[i]);
  x.days.push(day);
  const s = await stats(tx);
  inc(s.days, day);
  await tx.put(STATS, s);
  return true;
}

// 参加者全員の報告を突き合わせた決着だけ。レートの短期キャッシュが消えても再付与しない。
// 試合番号・全員の報酬・到達人数を一度に確定。端末の申告した個数や報酬は使わない。
// シングルスは同じ取引で読み直した両者を渡し、呼び出し元で最後に一度だけ保存する。
export async function finish(tx, m, winners, losers, now, env, accounts) {
  const key = "xm26:done:" + m, ids = [...winners, ...losers];
  if (new Set(ids).size !== ids.length || await tx.get(key)) return;
  let counts;
  for (const id of ids) {
    const a = accounts ? accounts.get(id) : await tx.get("a:" + id);
    if (!a || a.ban || !active(clock(a, now, env))) continue;
    const x = state(a), before = x.flakes;
    x.flakes += winners.includes(id) ? 3 : 1;
    for (const [step, kind, n] of STEPS) {
      if (before >= step || x.flakes < step) continue;
      await grant(tx, a, now, kind, n);
      counts ||= await stats(tx);
      inc(counts.steps, step);
    }
    if (!accounts) await tx.put("a:" + id, a);
  }
  if (counts) await tx.put(STATS, counts);
  await tx.put(key, now);
}
export async function rated(st, m, winners, losers, now, env) {
  if (!active(now) && env.SS_TEST_NOW !== "1") return;
  await st.transaction(tx => finish(tx, m, winners, losers, now, env));
}

// フレンド対戦はレートとは独立。サーバーが番号を発行し、各席を別の認証済みアカウントに固定。
// CPU を含む部屋は全席の登録と同じ最終スコアがそろわない。再戦には新しい番号を使う。
export async function friend(tx, a, b, action, now, env) {
  const start = action === "xmstart";
  if (!active(clock(a, now, env))) return { err: "ended" };
  const { seat, size } = b;
  if (![2, 4].includes(size) || !Number.isInteger(seat) || seat < 0 || seat >= size) return { err: "bad" };
  const host = start && seat === 0;
  const m = host ? crypto.randomUUID().replaceAll("-", "") : b.m;
  if (typeof m !== "string" || !/^[a-f0-9]{32}$/.test(m)) return { err: "bad" };
  const key = "xm26:room:" + m, slot = "xm26:seat:" + a.id;
  const r = host ? { seats: Array(size).fill(""), t: now, mid: {}, results: {} } : await tx.get(key);
  if (!r) return !start && await tx.get("xm26:done:" + m) ? { ok: 1 } : { err: "room" };
  if (size !== r.seats.length || now - r.t > 10800) return { err: "room" };
  if (start) {
    if (r.end || now - r.t > 45 || r.seats[seat] || r.seats.includes(a.id)) return { err: "seat" };
    // 1人1試合。前の部屋が未決着なら、その試合は無効にして片付ける。
    const previous = await tx.get(slot);
    if (previous && previous !== m) await tx.delete("xm26:room:" + previous);
    r.seats[seat] = a.id;
    if (r.seats.every(Boolean)) r.ready = now;
    await tx.put(slot, m);
    await tx.put(key, r);
    return { m };
  }
  if (r.seats[seat] !== a.id) return { err: "seat" };
  if (r.bad) return { err: "mismatch" };
  if (!r.ready && now - r.t <= 45) return { err: "waiting" };
  if (!r.ready || await tx.get(slot) !== m) return { err: "seat" };
  if (!Array.isArray(b.score) || b.score.length !== 2 || !b.score.every(Number.isInteger)) return { err: "score" };
  const [hi, lo] = [...b.score].sort((x, y) => y - x);
  const live = lo >= 0 && hi < 15 && (hi < 11 || hi - lo < 2);
  if (action === "xmplay") {
    if (r.end || !live || hi + lo < 2 || now - r.ready < 2) return { err: "score" };
    if (!r.mid[seat]) {
      r.mid[seat] = { score: b.score, t: now };
      await tx.put(key, r);
    }
    return { ok: 1 };
  }
  const mid = r.mid[seat];
  const normal = lo >= 0 && hi === Math.min(15, Math.max(11, lo + 2)) && hi > lo;
  if (!mid || now <= mid.t || now - r.ready < 10 || b.score.some((v, i) => v < mid.score[i]) ||
      typeof b.win !== "boolean" || (b.broken === true ? !live : !normal || b.win !== (b.score[0] > b.score[1]))) return { err: "score" };
  const side = seat % 2, winner = b.win ? side : 1 - side;
  const end = [b.score[side], b.score[1 - side], winner, Number(b.broken === true)].join("/");
  if (r.end && end !== r.end) {
    r.bad = true;
    await tx.put(key, r);
    return { err: "mismatch" };
  }
  r.end = end;
  r.results[seat] = true;
  if (Object.keys(r.results).length === size) {
    for (const id of r.seats) if (await tx.get("xm26:seat:" + id) !== m) return { err: "seat" };
    const team = side => r.seats.filter((_, i) => i % 2 === side);
    await finish(tx, m, team(winner), team(1 - winner), now, env);
    // 消し込み後は参加者の一覧・得点を残さない。
    await tx.delete(key);
    return { ok: 1 };
  }
  await tx.put(key, r);
  return { wait: 1 };
}
