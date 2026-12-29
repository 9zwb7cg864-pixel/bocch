// 大会は1件1行。公開用の一覧と次の締切だけを別に持つ。時刻は秒。
const active = t => t.st === "open" || t.st === "live";
const between = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const clean = s => typeof s === "string" ? s.replace(/[<>&"'\x00-\x1f]/g, "").trim() : "";
const keyTime = n => String(n).padStart(12, "0");
const timer = t => "tnDue:" + keyTime(t.due) + ":" + t.id;
const ok = { ok: 1 };
const error = err => ({ err });
const count = t => t.sg ? t.players.length : t.pair ? t.players.filter(p => p.partner).length / 2 : Math.floor(t.players.length / 2);
const player = (t, uid) => t.players.find(p => p.uid === uid);
const player2 = (t, k) => t.players.find(p => p.k === k);
const sides = m => [m.a, m.b].filter(i => i != null);
const members = (t, m) => sides(m).flatMap(i => t.teams[i]);
const loser = m => sides(m).find(i => i !== m.win);
const round = t => t.matches.filter(m => m.round === t.round);
const seat = (t, m) => [t.teams[m.a][0], t.teams[m.b][0], t.teams[m.a][1], t.teams[m.b][1]];
// 準備の合図は10秒以内なら「今いる」とみなす。
const HERE = 10;
const next = (t, k) => t.st === "live" ? round(t).find(m => m.win == null && members(t, m).includes(k)) : null;

// 受付は31日先まで、1つの回戦は7日まで。
const OPEN_DAYS = 31, ROUND_DAYS = 7;
// 開けるのはレベル5から。優勝の称号は、8人以上が実際に試合をした大会だけ。
const OPEN_LV = 5, CUP_MIN = 8;
// 同じ試合のやり直しは3回まで。その後は主催者が決め、決めなければ期限で組み合わせの上の人。
const RETRY = 3;

// ===== 賞品つきの大会（開いた人が開催料をジェムで払い、運営が衣装ガチャの1回券を配る） =====
// 参加は無料。装備は必ず全員同じにする（課金した物で勝敗が変わらないように）。開いた人は賞品を受け取れない。
// 券は 100ジェムごとに1.5枚（値打ちは開催料の6割まで）。1人25枚まで。分け方は、実際に打った人数で決める。
export const FEE_MAX = 5000, PRIZE_CAP = 25, PRIZE_LV = 5, FEE_LV = 10, FEE_AGE = 3 * 86400;
export const feeNeed = fee => fee <= 2000 ? 8 : fee <= 3500 ? 12 : 24;
const SHARE = [[24, [40, 24, 10, 10, 4, 4, 4, 4]], [12, [50, 30, 10, 10]], [8, [65, 35]]];
export function prizePlan(fee, n) {   // n＝打った人数。順位ごとの枚数（1位から）。人数が足りなければ空
  const row = SHARE.find(([min]) => n >= min);
  if (!fee || !row || n < CUP_MIN) return [];
  const total = Math.floor(fee * 15 / 1000), out = row[1].map(p => Math.floor(total * p / 100));
  for (let i = 0, rest = total - out.reduce((a, x) => a + x, 0); rest > 0; rest--, i ^= 1) out[i]++;
  // 1人の上限をこえた分は、次の順位へ回す
  for (let i = 0; i < out.length; i++) if (out[i] > PRIZE_CAP) { if (i + 1 < out.length) out[i+1] += out[i] - PRIZE_CAP; out[i] = PRIZE_CAP; }
  return out;
}
// 全員が使う装備。空なら最初の装備。番号の中身はゲームが持っていて、知らない番号は最初の物として扱う。
const KIT = ["rk", "sh", "gt", "it"];
function kitOf(v, chars) {
  if (v == null || v === 0) return null;
  if (typeof v !== "object" || Array.isArray(v)) return false;
  const k = { ch:v.ch ?? "sausage", so:v.so ?? "" };
  if (!chars.includes(k.ch) || typeof k.so !== "string" || !/^[a-z0-9]{0,12}$/.test(k.so)) return false;
  for (const x of KIT) { if (!between(v[x] ?? 0, 0, 999)) return false; k[x] = v[x] ?? 0; }
  return k;
}

function settings(b, now, bad, chars = ["sausage"]) {
  const { cap, min = 2, t0, wait = 5, watch = 0, rtMin = 0, rtMax = 0, deadlines = [], bo = [] } = b;
  const n = clean(b.n), ds = clean(b.ds ?? ""), pw = b.pw ?? "";
  if (!n || [...n].length > 20 || [...ds].length > 200 || bad(n) || bad(ds)) return error("name");
  if (typeof pw !== "string" || (pw && !between([...pw].length, 4, 12))) return error("pw");
  if (!between(cap, 4, 32) || !between(min, 2, cap) ||
      !between(rtMin, 0, 1e9) || !between(rtMax, 0, 1e9) || (rtMax && rtMin >= rtMax)) return error("cap");
  const rounds = Math.ceil(Math.log2(cap));
  if (!between(t0, now + 1, now + OPEN_DAYS * 86400) || !between(wait, 1, 10) || !between(watch, 0, rounds) ||
      !Array.isArray(deadlines) || (deadlines.length && deadlines.length !== rounds) ||
      deadlines.some((d, i) => !between(d, (deadlines[i-1] ?? t0) + 1, (deadlines[i-1] ?? t0) + ROUND_DAYS * 86400))) return error("time");
  if (!Array.isArray(bo) || bo.length > rounds || bo.some(x => x !== 1 && x !== 2)) return error("bo");
  const flags = {};
  for (const k of ["sg","pair","seed","third","fixed","play","off"]) {
    const v = b[k] ?? (k === "sg" ? 1 : 0);
    if (![0,1,true,false].includes(v)) return error(k);
    flags[k] = Number(v);
  }
  const th = between(b.th, 0, 7) ? b.th : 0;
  const kit = flags.fixed ? kitOf(b.kit, chars) : null;
  if (kit === false) return error("kit");
  const fee = b.fee ?? 0;
  if (fee !== 0) {
    if (!between(fee, 100, FEE_MAX) || fee % 100) return error("fee");
    // 賞品つきは、シングルス・全員同じ装備・日時一斉だけ。公式の大会は開催料を取らない。
    if (!flags.sg || !flags.fixed || flags.off || deadlines.length) return error("feeset");
    if (cap < feeNeed(fee) || min < feeNeed(fee)) return error("feemin");
  }
  return { ...(fee && { fee }), ...(kit && { kit }), n, ds, th, ...flags, cap, min, t0, wait, watch, rtMin, rtMax, deadlines, bo, pw: pw ? 1 : 0 };
}

function enter(t, a, mate, deps, now) {
  if (!t.play && t.owner === a.id) return error("host");
  if (player(t, a.id)) return error("joined");
  const copy = { ...a };
  deps.season(copy, now);
  const rt = (t.sg ? copy.rt : copy.drt) || deps.base;
  if (t.rtMin && rt < t.rtMin) return error("low");
  if (t.rtMax && rt > t.rtMax) return error("rate");
  const profile = deps.profile(a.p) || {};
  const ch = deps.profileChar(profile.ch?.eq);
  const key = profile.cos?.eq?.[ch];
  const cs = typeof key === "string" && key.startsWith(ch + "_") && deps.cosOf(a, now).includes(key) ? key : "";
  const p = { k: ++t.seq, uid: a.id, ch, cs, nm: clean(deps.safe(a.nm || profile.name || "")).slice(0, 12) || "NONAME", rt, fid:/^\d{8}$/.test(String(profile.fid || "")) ? String(profile.fid) : "" };
  if (count(t) >= t.cap) return error("full");
  if (!t.sg && t.pair) {
    if (!mate || mate === a.id || (!t.play && mate === t.owner)) return error("mate");
    const other = player(t, mate);
    if (other && other.mate !== a.id) return error("mate");
    // 申込中の人だけで全枠が埋まり、相方が参加できなくなるのを防ぐ。
    if (!other && t.players.filter(x => !x.partner).length >= t.cap) return error("full");
    p.mate = mate;
    if (other) { p.partner = other.k; other.partner = p.k; }
  }
  t.players.push(p);
  return ok;
}

function shuffle(xs) {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

function draw(t) {
  const ps = shuffle(t.players.slice());
  if (t.sg) t.teams = ps.map(p => [p.k]);
  else if (t.pair) t.teams = ps.filter(p => p.k < p.partner).map(p => [p.k, p.partner]);
  else for (let i = 1; i < ps.length; i += 2) t.teams.push([ps[i-1].k, ps[i].k]);
  const ratings = new Map(ps.map(p => [p.k, p.rt]));
  const strength = team => team.reduce((s, k) => s + ratings.get(k), 0);
  if (t.seed) t.teams.sort((a, b) => strength(b) - strength(a));
  // 1対8、4対5、2対7、3対6。空いた枠は上位から不戦勝。
  let order = [0, 1];
  while (order.length < t.teams.length) order = order.flatMap(i => [i, order.length * 2 - 1 - i]);
  t.offset = Math.ceil(Math.log2(t.cap)) - Math.log2(order.length);
  t.st = "live";
  makeRound(t, order.map(i => t.teams[i] ? i : null), []);
}

function makeRound(t, teams, losers) {
  t.round++;
  const add = (a, b, third) => {
    const m = { id: ++t.serial, round: t.round, a, b, third, need: t.bo[t.round + t.offset - 1] || 1,
      games: [], ready: {}, win: b == null ? a : null };
    t.matches.push(m);
  };
  if (teams.length === 2 && t.third && losers.length === 2) add(...losers, 1);
  for (let i = 0; i < teams.length; i += 2) add(teams[i], teams[i+1], 0);
}

function standings(t) {
  const final = round(t).find(m => !m.third), bronze = round(t).find(m => m.third);
  const ranks = [[final.win], [loser(final)]];
  if (bronze) ranks.push([bronze.win], [loser(bronze)]);
  for (let r = t.round - (bronze ? 2 : 1); r > 0; r--) {
    const out = t.matches.filter(m => m.round === r).map(loser).filter(i => i != null);
    if (out.length) ranks.push(out);
  }
  return ranks;
}

async function log(tx, t, now, event) {
  const item = { id: t.id, t: now, ...event };
  const suffix = keyTime(now) + ":" + t.id + ":" + keyTime(++t.events);
  await tx.put("tnLog:" + suffix, item);
  await tx.put("tnHistory:" + t.id + ":" + suffix, item);
}

// 大会の称号（初陣・表彰台・覇者・主催者と、シーズンごとの優勝）。大会の確定と同じ取引で、選手ごとに1回だけ数える。
// 打っていない人（不戦勝だけ・不戦敗だけ）は数えない。開いた人の分は、出場した人数で数える。
async function honor(tx, t, now, deps) {
  const entrants = t.teams.flat().length, host = t.owner, seen = new Set();
  // 本人の合図か結果が届いた人だけを「打った」と数える（ダブルスで相方だけが打った時に、来ていない人を入れない）。
  // t.on は大会を通した名簿。やり直しになったゲームで打った人も入る。
  const on = new Set(t.on || []);
  // t.cup＝この大会で付いた優勝の称号のシーズン。付かなければ 0
  t.cup = on.size >= CUP_MIN && !t.bent && t.teams[t.ranks[0][0]].some(k => on.has(k)) ? deps.sea(now) : 0;
  const write = async (uid, info) => {
    const a = await tx.get("a:" + uid);
    if (!a) return;
    deps.titles(a, { done:1 }, info);
    await tx.put("a:" + uid, a);
  };
  for (const [i, team] of t.teams.entries()) {
    const place = t.ranks.findIndex(r => r.includes(i)) + 1;
    for (const k of team) {
      const uid = player2(t, k).uid;
      seen.add(uid);
      const played = on.has(k);
      if (played || uid === host) await write(uid, { played, official:!!t.off, place, host:uid === host, entrants,
        cup:played && place === 1 ? t.cup : 0 });
    }
  }
  if (!seen.has(host)) await write(host, { played:false, official:!!t.off, place:0, host:true, entrants, cup:0 });
}

const badResult = b => typeof b.win !== "boolean" || !Array.isArray(b.pts) || b.pts.length !== 2 || b.pts.some(v => !between(v,0,99));

// 決着のあとに届いた結果：勝ち負けは変えず、打った人の名簿にだけ足す（ダブルスは両チームの1人ずつで決着するため）。
// 大会が終わったあとなら、その人の「初めて出た」と、人数が足りて付くようになった優勝の称号を渡す。
// 部屋は全員がコートに来た時だけ作るので、来ていない人の分は入らない。形・勝ち負け・時間も、ふつうの結果と同じように確かめる。
async function lateResult(tx, t, p, b, now, deps) {
  if (badResult(b)) return false;
  const m = p && t.matches.find(m => members(t, m).includes(p.k) && [...m.games, ...(m.redo || [])].some(g => g.gi === b.gi));
  if (!m) return false;
  const g = m.games.find(g => g.gi === b.gi), r = g || m.redo.find(g => g.gi === b.gi);
  if (now - r.t > 1800 || g && t.teams[g.win].includes(p.k) !== b.win) return false;
  if ((t.on || []).includes(p.k)) return false;   // もう数えた人の送り直しは、今までどおり断る
  (t.on ||= []).push(p.k);
  if (t.st === "done") for (const row of t.award || []) if (row.k === p.k && row.why === "away") await give(tx, t, row, now, deps);
  if (t.st !== "done" || !deps.titles) return true;
  const winners = t.teams[t.ranks[0][0]], had = t.cup;
  if (!had && t.on.length >= CUP_MIN && !t.bent && winners.some(k => t.on.includes(k))) t.cup = deps.sea(t.end);
  for (const k of new Set([p.k, ...(t.cup && !had ? winners : [])])) {
    if (!t.on.includes(k)) continue;
    const key = "a:" + player2(t, k).uid, a = await tx.get(key);
    if (!a) continue;
    const i = t.teams.findIndex(x => x.includes(k));
    // 公式大会の表彰台・覇者は、本人の分をまだ数えていない時（今届いた人）だけ
    deps.titles(a, { done:1 }, { played:true, official:!!t.off && k === p.k, place:t.ranks.findIndex(r => r.includes(i)) + 1,
      host:false, entrants:0, cup:winners.includes(k) ? t.cup : 0 });
    await tx.put(key, a);
  }
  return true;
}

// 開催料を返す。払った時に減った有償・無償の内訳のまま戻す。返すのは1回だけ。
async function refund(tx, t, now, why) {
  if (!t.paid || t.paid.back || t.award) return;
  t.paid.back = now;
  const a = await tx.get("a:" + t.owner), { gem, gp, gy } = t.paid;
  if (a) {
    a.gem = (a.gem | 0) + gem; a.gp = (a.gp | 0) + gp; a.gy = (+a.gy || 0) + gy;
    await tx.put("a:" + a.id, a);
  }
  await log(tx, t, now, { kind:"refund", uid:t.owner, gem, why, ...(!a && { lost:1 }) });
}
// 1人分の券を渡す。渡せない時は理由を残し、ほかの人へは回さない。
async function give(tx, t, row, now, deps) {
  const p = player2(t, row.k);
  row.why = "";
  if (p.uid === t.owner) row.why = "host";
  else if (!(t.on || []).includes(row.k)) row.why = "away";
  else {
    const a = await tx.get("a:" + p.uid);
    if (!a || a.ban) row.why = "auth";
    else if ((deps.profile(a.p)?.lv | 0) < PRIZE_LV) row.why = "lv";
    else { a.ctk1 = (a.ctk1 | 0) + row.n; row.ok = 1; await tx.put("a:" + a.id, a); }
  }
  await log(tx, t, now, { kind:"prize", uid:p.uid, n:row.n, place:row.place, ok:row.ok || 0, why:row.why });
}
async function pay(tx, t, now, deps) {
  if (!t.fee || t.award || t.paid?.back) return;
  const plan = prizePlan(t.fee, (t.on || []).length);
  if (!plan.length) return refund(tx, t, now, "few");   // 打った人が8人に届かなければ、賞品なしで全額返す
  const award = [];
  let at = 0;
  for (const group of t.ranks) {
    for (const i of group) { const n = plan[at] || 0; if (n) award.push({ k:t.teams[i][0], place:at + 1, n }); at++; }
  }
  t.award = award;
  for (const row of award) await give(tx, t, row, now, deps);
}

async function finish(tx, t, now, st, deps) {
  if (!active(t)) return;
  t.st = st;
  t.end = now;
  if (st === "done") {
    t.ranks = standings(t);
    if (deps.titles) await honor(tx, t, now, deps);
    await pay(tx, t, now, deps);
  } else await refund(tx, t, now, st);
  await log(tx, t, now, { kind:"end", uid:t.owner, st, by:t.by || "", cnt:count(t) });
}

function endGame(m, winner, reason, now) {
  const { gi, reports } = m.room;
  if (winner != null) {
    m.games.push({ gi, win: winner, reason, reports, t: now });
    if (m.games.filter(g => g.win === winner).length >= m.need) m.win = winner;
  } else {
    m.retry = gi;
    // やり直しの記録。負けた側がわざと食い違わせ続けても、大会が止まらないようにする。
    (m.redo ||= []).push({ gi, reports, t: now });
    if (m.redo.length >= RETRY) m.hold = 1;
  }
  delete m.room;
  m.ready = {};
  delete m.called;
  delete m.until;
}

const over = ([a, b]) => Math.max(a, b) >= 11 && Math.abs(a - b) >= 2 || Math.max(a, b) >= 15;

// sq/rate と同じく自分から見た勝敗。複は両チームから最低1件ずつ。
// 片方だけなら20秒待つ。勝ちの自己申告は相手の認証済みの合図が裏付けた場合だけ。
async function judge(tx, t, m, now, deps) {
  const r = m.room;
  const teams = sides(m).map(i => t.teams[i]);
  const votes = teams.map(team => team.map(k => r.reports[k]).filter(Boolean));
  const both = votes.every(v => v.length);
  if (!both && now < r.until) return;
  // 片方だけが結果を送り、相手はまだ打っている（合図が続いている）時は待つ。
  // 途中でリードしている人が「勝った」とだけ送って終わらせるのを防ぐ。
  if (!both && r.first && now < r.first + 600) {
    const quiet = votes[0].length ? 1 : 0, saved0 = await tx.get("hs:" + r.code);
    const live = teams[quiet].some(k => {
      const uid = player2(t, k).uid, x = deps.beats.get(r.code)?.[uid], y = saved0?.[uid];
      if (x) return x.s && !x.fin && now - x.t <= 12 && !over(x.s);
      return y?.s && !y.fin && now - y.t <= 30 && !over(y.s);   // サーバーが入れ替わった直後は、保存した控えで見る
    });
    if (live) { r.until = now + 10; return; }
  }
  const decide = (i, why) => endGame(m, sides(m)[i], why, now);
  const retry = () => endGame(m, null, "retry", now);
  // この部屋は以後再利用しない。通常試合と同じく合図の控えを片付ける。
  const saved = await tx.get("hs:" + r.code);
  if (saved) await tx.delete("hs:" + r.code);
  const on = teams.flat().filter(k => {
    const uid = player2(t, k).uid;
    return r.reports[k] || deps.beats.get(r.code)?.[uid]?.s || saved?.[uid]?.s;
  });
  t.on = [...new Set([...(t.on || []), ...on])];
  if (!r.first || votes.some(v => v.some(x => x.win !== v[0].win))) return retry();
  if (both && votes[0][0].win !== votes[1][0].win) return decide(votes[0][0].win ? 0 : 1, "result");
  if (both && !t.sg) return retry();
  const hb = teams.map(team => team.map(k => {
    const uid = t.players.find(p => p.k === k).uid;
    return deps.beats.get(r.code)?.[uid] || saved?.[uid];
  }));
  if (both) {
    const away = hb.map(([x]) => x?.aw && now - x.aw.t <= 120 ? 1 : 0);
    if (away[0] !== away[1]) return decide(away[0], "away");
    const behind = hb.map(([x], i) => {
      const s = x?.s || votes[i][0].pts;
      return s[0] < s[1];
    });
    if (behind[0] !== behind[1]) return decide(behind[0] ? 1 : 0, "score");
    return retry();
  }
  const i = votes[0].length ? 0 : 1, foe = hb[1-i].filter(x => x?.s);
  if (!votes[i][0].win && (t.sg || foe.length)) return decide(1-i, "loss");
  if (foe.length && foe.every(x => x.t >= r.first - 60 && x.s[1] >= 3 && x.s[1] >= x.s[0]))
    return decide(i, "disconnect");
  retry();
}

// 主催者が決めるのを待つ期限：3分。各自方式は回戦の期限まで（最低3分）。
const holdUntil = (t, now) => Math.max(now + 180, t.deadlines[t.round-1] || 0);
async function advance(tx, t, now, deps) {
  if (t.st === "open") {
    if (now < t.t0) return;
    if (count(t) < t.min) return finish(tx, t, now, "cancel", deps);
    draw(t);
  }
  // サーバーが止まっていて処理が遅れた分は、呼び出しの期限を延ばす（止まっていた間に来られなかった人を不戦敗にしない）。
  const late = t.st === "live" && t.due && now - t.due > 60 ? now - t.due : 0;
  if (late) for (const m of round(t)) if (m.win == null && m.called) {
    m.until += late + 60;
    if (m.room) m.room.until += late + 60;
  }
  let callTime = now;
  while (t.st === "live") {
    const serial = t.watch && t.round + t.offset >= t.watch;
    const deadline = t.deadlines[t.round-1];
    let due = Infinity;
    for (const m of round(t)) {
      if (m.win != null) continue;
      if (m.room && now >= m.room.until) {
        // 結果がまだで、だれかの合図が続いていれば、長い試合とみて延ばす（部屋を出してから40分まで）。
        const seen = m.room.first ? [] : Object.values(deps.beats.get(m.room.code) || {});
        // メモリの合図が無くても、保存した控えがあれば試合は始まっている（サーバーが入れ替わった直後）。合図がまた届くのを待つ。
        const kept = !m.room.first && !seen.length ? await tx.get("hs:" + m.room.code) : null;
        if (kept && Object.values(kept).some(x => now - x?.t <= 90) && now < m.room.at + 2400) m.room.until = now + 30;
        else if (!m.room.first && !seen.length && !kept) {
          // 部屋を渡したのに試合が始まらなかった（片方が閉じた・つながらなかった）。部屋を捨て、もう一度待つ。3回続いたら主催者に任せる。
          delete m.room;
          m.miss = (m.miss || 0) + 1;
          if (m.miss >= RETRY) m.hold = 1;
          m.until = m.hold ? holdUntil(t, now) : Math.max(m.until, now + 30);
          for (const k of Object.keys(m.ready)) if (now - m.ready[k].t > HERE + 5) delete m.ready[k];
        } else if (seen.some(x => now - x.t <= 30) && now < m.room.at + 2400) m.room.until = now + 120;
        else await judge(tx, t, m, now, deps);
      }
      if (m.win != null) continue;
      if (!m.called) {
        m.called = callTime;
        // 主催者が決める試合は3分（各自方式は回戦の期限まで）。処理が遅れて回戦が始まった時も、30分は打てるようにする。
        m.until = m.hold ? holdUntil(t, now) : deadline ? Math.max(deadline, now + Math.min(1800, deadline - (t.deadlines[t.round-2] ?? t.t0))) : callTime + t.wait * 60;
      }
      if (!m.room && now >= m.until) {
        // 今いる方、次に「待っていた時間が長い方」、どちらも同じなら組み合わせで上の方。
        const [a,b] = sides(m).map(i => t.teams[i].map(k => [now - (m.ready[k]?.t ?? 0) <= HERE + 5 ? 1 : 0, m.ready[k] ? 1 : 0, m.came?.[k] || 0])
          .reduce((x, y) => x.map((v, i) => Math.min(v, y[i]))));
        m.win = (b[0] - a[0] || b[1] - a[1] || b[2] - a[2]) > 0 ? m.b : m.a;
        m.walkover = 1;
        callTime = now;
        continue;
      }
      due = Math.min(due, m.room?.until ?? m.until);
      if (serial) break;
    }
    if (due < Infinity) { t.due = due; return; }
    const main = round(t).filter(m => !m.third);
    if (main.length === 1) return finish(tx, t, now, "done", deps);
    makeRound(t, main.map(m => m.win), main.map(loser).filter(i => i != null));
    callTime = now;
  }
}

function fix(t, b, now) {
  if (t.fee) return error("fee");   // 賞品つきの大会では、開いた人は勝ち負けを決められない
  const m = t.matches.find(x => x.id === b.match);
  if (!m || m.b == null || !sides(m).includes(b.win) || m.win === b.win) return error("match");
  const host = player(t, t.owner)?.k;
  if (members(t, m).includes(host)) return error("self");
  const from = m.win;
  if (from == null) {
    // やり直しても決まらない試合だけ、主催者が決められる。
    if (!m.hold) return error("match");
  } else {
    const agreed = !m.walkover && m.games.every(g => g.reason === "result");
    // 次の試合が始まっていたら、出場者や既に確定した結果を巻き戻さない。
    const affected = t.matches.filter(x => x.round === m.round + 1 && sides(x).some(i => sides(m).includes(i)));
    if (affected.some(x => x.room || x.games.length || x.win != null || x.retry)) return error("started");
    // 2人の結果が合っていたのに変えた大会では、優勝の称号を付けない（友達に称号を渡せないように）。
    if (agreed) t.bent = 1;
    for (const x of affected) {
      const side = sides(m).includes(x.a) ? "a" : "b";
      x[side] = x.third ? from : b.win;
      x.ready = {};
      delete x.came;
      delete x.at;
      if (x.called) { x.called = now; x.until = Math.max(t.deadlines[x.round-1] || 0, now + t.wait * 60); }
    }
  }
  const change = { match: m.id, from, win: b.win, t: now };
  // 通知は直近分。全履歴は別行の運営記録に残す。
  t.changes.push(change);
  if (t.changes.length > 64) t.changes.shift();
  m.win = b.win;
  m.fixed = 1;
  delete m.hold;
  return ok;
}

async function act(tx, t, action, b, a, owner, now, deps) {
  if (action === "tnget") return;
  if (action === "tnres" && Number.isInteger(b.gi) && (t.st === "live" || t.st === "done") &&
      await lateResult(tx, t, player(t, a.id), b, now, deps)) return ok;
  if (!active(t)) return error("closed");
  if (action === "tnstop") {
    if (!owner && a.id !== t.owner) return error("host");
    if (t.fee && !owner && t.st !== "open") return error("fee");   // 賞品つきは、始まったら開いた人は止められない
    t.by = owner ? "ops" : "host";
    await finish(tx, t, now, "stop", deps);
    return ok;
  }
  const p = player(t, a.id);
  if (action === "tnjoin" || action === "tnleave") {
    if (t.st !== "open") return error("closed");
    if (action === "tnjoin") {
      if (t.pw && t.digest !== deps.digest) return error("pw");
      return enter(t, a, deps.mate, deps, now);
    }
    if (!p) return error("player");
    t.players = t.players.filter(x => x !== p && x.k !== p.partner);
    return ok;
  }
  if (t.st !== "live") return error("early");
  if (action === "tnfix") {
    if (a.id !== t.owner) return error("host");
    const result = fix(t, b, now);
    if (result.ok) await log(tx, t, now, { kind: "fix", ...t.changes.at(-1) });
    return result;
  }
  const m = next(t, p?.k);
  if (!m?.called) return error("match");
  if (action === "tnwish") {
    // 好きな時間に対戦する大会で、打てる時刻を相手に伝える。両チームが同じ時刻なら約束になる。
    if (!t.deadlines.length || !between(b.t, 0, m.until)) return error("time");
    const side = t.teams[m.a].includes(p.k) ? 0 : 1;
    (m.at ||= [0, 0])[side] = b.t > now ? b.t : 0;
    return ok;
  }
  if (action === "tnready") {
    const { bv } = deps;
    const keys = members(t, m);
    const fresh = k => now - m.ready[k]?.t <= 10;
    const roomBv = m.room?.bv ?? t.bv; // 変更前に発行済みの部屋だけ旧記録を参照
    if (m.room && bv < roomBv) return error("ver");
    if (keys.some(k => k !== p.k && fresh(k) && m.ready[k].bv > bv)) return error("ver");
    if (!m.room || bv !== roomBv) {
      // 結果が届いたゲームは決着を待つ。全員が更新した場合だけ新しい番号で組み直す。
      if (m.room?.first) return { w: 1 };
      for (const k of keys) if (fresh(k) && m.ready[k].bv < bv) delete m.ready[k];
      // 待っていた秒数。続けて届いた分だけ足す（来なかった方を負けにする時に使う）。
      const last = m.ready[p.k]?.t;
      (m.came ||= {})[p.k] = (m.came[p.k] || 0) + Math.max(1, last && now - last <= HERE ? now - last : 1);
      m.ready[p.k] = { t:now, bv };
      if (m.hold) return { w: 1, hold: 1 };
      if (!keys.every(k => fresh(k) && m.ready[k].bv === bv)) return { w: 1 };
      if (m.room) await tx.delete("hs:" + m.room.code);
      m.room = { code: "tn" + deps.random(9), gi: ++t.gi, bv, reports: {}, at: now, until: now + 90 };
    }
    const { code, gi } = m.room;
    return { m: { code, gi, host: Number(seat(t,m)[0] === p.k) } };
  }
  if (action === "tnres") {
    const r = m.room;
    if (!r || r.gi !== b.gi) return error("game");
    if (badResult(b)) return error("result");
    if (!r.reports[p.k]) {
      r.reports[p.k] = { win: b.win, pts: b.pts };
      if (!r.first) { r.first = now; r.until = now + 20; }
      await judge(tx, t, m, now, deps);
    }
    return ok;
  }
  return error("action");
}

function summary(t) {
  const {id,n,sg,cap,st,t0,pw,rtMax,off,host} = t;
  const per = t.deadlines?.length ? Math.max(1, Math.round((t.deadlines[0] - t0) / 86400)) : 0;
  return {...(t.fee && { fee:t.fee }), id,n,th:t.th ?? 0,sg,cap,cnt:count(t),st,t0,per,pw,rtMin:t.rtMin ?? 0,rtMax,off,host};
}

// 一覧の内容が変わる時だけ書く。準備の再送や片方だけの結果報告では書き直さない。
const playing = t => t.matches.filter(m => m.room && m.win == null).slice(0, 16);
const listState = t => ({ id:t.id, due:t.due, st:t.st, cnt:count(t), round:t.round,
  games:playing(t).map(m => m.id).join(",") });

function listing(t) {
  const row = summary(t);
  if (t.st !== "live") return row;
  const players = new Map(t.players.map(p => [p.k, p]));
  const team = i => t.teams[i].map(k => players.get(k));
  const name = ps => ps.map(p => p.nm).join("・");
  const pl = playing(t).map(m => {
    const a = team(m.a), b = team(m.b);
    return { id:m.id, a:name(a), b:name(b), ca:a[0].ch ?? "sausage", cb:b[0].ch ?? "sausage", w:a[0].fid || "" };
  });
  return { ...row, round:t.round, rounds:Math.ceil(Math.log2(t.teams.length)), pl };
}

function view(t, uid, now) {
  const me = player(t,uid)?.k ?? null;
  const { ds,pair,min,seed,bo,third,fixed,deadlines,wait,watch,play,teams,ranks,changes } = t;
  const players = t.players.map(({k,nm,rt,partner,ch="sausage",cs=""}) => ({k,nm,rt,partner,ch,cs}));
  const matches = t.matches.map(({room,ready,came,redo,miss,...m}) => ({
    ...m, games:m.games.map(({gi,win,reason,reports}) => {
      const [k, x] = Object.entries(reports || {})[0] || [];
      const pts = x && (t.teams[m.a].includes(Number(k)) ? x.pts : x.pts.slice().reverse());
      return { gi, win, reason, pts };
    }), here:members(t, m).filter(k => t.st === "live" && m.win == null && now - (ready[k]?.t ?? 0) <= HERE), ready:Object.keys(ready).map(Number), playing:room ? 1 : 0, ...(room && t.sg && { w:player2(t, t.teams[m.a][0]).fid || "" })
  }));
  const mine = next(t, me);
  return { ...summary(t), kit:t.kit || null, ...(t.fee && { award:t.award || null, back:t.paid?.back ? 1 : 0, plan:prizePlan(t.fee, active(t) ? count(t) : (t.on || []).length) }), ds,pair,min,seed,bo,third,fixed,deadlines,wait,watch,play,teams,ranks,changes,
    me, by:t.by || "", cup:t.cup || 0, isHost:Number(uid === t.owner), players, matches, next:matches.find(m => m.id === mine?.id) || null };
}

async function remember(tx, uid, id, exp, now, made) {
  const key = "tnMine:" + uid, ids = (await tx.get(key)) || [];
  const rest = ids.filter(x => x.id !== id);
  made ||= ids.find(x => x.id === id)?.o;   // 主催者が出直しても、開いた日の印は残す
  // 数が増えたら、もう終わった大会を実際の状態で見分ける（予定より早く終わった・止まったもの）。
  if (rest.length >= 20) for (const x of rest) if (x.x > now && !active((await tx.get("tn:" + x.id)) || {})) x.x = 0;
  const live = rest.filter(x => x.x > now), last = ids.reduce((d, x) => x.o > d ? x.o : d, "");   // 最後に開いた日の印は、件数に関係なく残す（1日1回のため）
  // 終わっていない大会は残し、終わったものは新しい順に20件まで。
  await tx.put(key, [{ id, x:exp, ...(made && { o:made }) }, ...live, ...rest.filter(x => x.x <= now).filter((x, i) => i < 20 || (x.o && x.o === last))]);
}
// 念のための上限（予定の終わりから30日）。終わったかどうかは、ふだんは実際の状態で見分ける。
const expiry = t => (t.deadlines.at(-1) ?? t.t0) + 30 * 86400;

async function save(tx, t, old) {
  await tx.put("tn:" + t.id, t);
  const state = listState(t);
  const changed = !active(t) || !old || old.st !== t.st || old.cnt !== state.cnt ||
    old.round !== state.round || old.games !== state.games;
  if (changed) {
    if (active(t)) await tx.put("tnList:" + t.id, listing(t));
    else await tx.delete("tnList:" + t.id);
  }
  if (old && (!active(t) || old.due !== t.due)) await tx.delete(timer(old));
  if (active(t) && old?.due !== t.due) {
    await tx.put(timer(t), t.id);
    const alarm = await tx.getAlarm();
    if (!alarm || alarm > t.due * 1000) await tx.setAlarm(t.due * 1000);
  }
  return changed;
}

// 一覧はメモリに持ち、変わった1件だけを入れ替える（大会が多くても、参加のたびに全部を読み直さない）。
const listCache = new WeakMap();
const order = rows => rows.sort((a,b) => b.off - a.off || a.t0 - b.t0);
async function update(st, now, fn) {
  let done = null, changed = false;
  const result = await st.transaction(tx => { done = null; changed = false; return fn(tx, async (t, old) => {
    changed = await save(tx, t, old);
    done = t;
  }); });
  if (done) {
    const cached = listCache.get(st);
    if (changed && cached?.list) {
      cached.list = cached.list.filter(x => x.id !== done.id);
      if (active(done)) order(cached.list = [...cached.list, listing(done)]);
    } else if (changed) listCache.delete(st);
  }
  return result;
}

async function readList(st) {
  const cached = listCache.get(st);
  if (cached) return cached.list || cached.rows;
  const entry = {};
  entry.rows = loadList(st).then(list => { if (listCache.get(st) === entry) entry.list = list; return list; });
  listCache.set(st, entry);
  try { return await entry.rows; }
  catch (e) {
    if (listCache.get(st) === entry) listCache.delete(st);
    throw e;
  }
}

async function loadList(st) {
  const list = [...(await st.list({prefix:"tnList:"})).values()];
  // 旧一覧には期限や部屋の情報がない。初回だけ本体から補い、1回の負荷を制限する。
  const legacy = list.filter(x => x.per == null || (x.st === "live" && !x.pl)).slice(0, 8);
  if (legacy.length) {
    const restored = await st.transaction(async tx => {
      const rows = [];
      for (const x of legacy) {
        const t = await tx.get("tn:" + x.id);
        if (!t || !active(t)) continue;
        const row = listing(t);
        await tx.put("tnList:" + x.id, row);
        rows.push(row);
      }
      return rows;
    });
    const byId = new Map(restored.map(x => [x.id, x]));
    for (const x of legacy) Object.assign(x, byId.get(x.id));
  }
  for (const x of list) {
    x.th ??= 0;
    x.rtMin ??= 0;
    x.per ??= 0;
    if (x.st === "live") {
      x.round ??= 1;
      x.rounds ??= Math.ceil(Math.log2(Math.max(2, x.cnt)));
      x.pl ??= [];
    }
  }
  return order(list);
}

// 開け閉めは一覧のたびに読むので、メモリに持つ
const pzCache = new WeakMap();
async function prizeMode(st) {
  if (!pzCache.has(st)) pzCache.set(st, (await st.get("tnPrize")) ?? 0);
  return pzCache.get(st);
}

// 1件ずつ取引を閉じ、同時刻に多数の大会があっても他の要求を通す。
export async function tournamentAlarm(st, now, deps) {
  for (let i = 0; i < 32; i++) {
    const more = await update(st, now, async (tx, persist) => {
      const [entry] = await tx.list({ prefix:"tnDue:", limit:1 });
      if (!entry) return false;
      const [key, id] = entry, due = Number(key.split(":")[1]);
      if (due > now) { await tx.setAlarm(due * 1000); return false; }
      const t = await tx.get("tn:" + id);
      if (!t || !active(t) || timer(t) !== key) await tx.delete(key);
      else {
        const old = listState(t);
        await advance(tx, t, now, deps);
        await persist(t, old);
      }
      return true;
    });
    if (!more) return;
  }
  await st.setAlarm((now + 1) * 1000);
}

export async function tournament(st, action, b, account, owner, now, deps) {
  const id = b.tn ?? b.id, mode = ["tnls","tnmine","tnmk","tnjoin","otnsw"].includes(action) ? (await st.get("tnMode")) ?? 0 : 0;
  // 賞品つきの大会の開け閉め：0＝開けない（最初）／1＝日本から開ける。閉じても、始まっている大会は最後まで進む。
  const pz = ["tnls","tnmk","otnsw"].includes(action) ? await prizeMode(st) : 0, feeOk = pz === 1 && deps.cc === "JP";
  if (action === "otnlog") {
    if (!owner) return error("auth");
    if (id && (typeof id !== "string" || !/^[a-z0-9]{12}$/.test(id))) return error("id");
    const prefix = id ? "tnHistory:" + id + ":" : "tnLog:";
    const rows = [...(await st.list({ prefix, reverse:true, limit:200 })).values()];
    return { list:rows };
  }
  if (action === "otnsw") {
    // 大会の開け閉め：0＝閉じる／1＝公式だけ開ける／2＝だれでも開ける。止めても、始まっている大会は最後まで進む。
    if (!owner) return error("auth");
    if (b.pz !== undefined) {
      if (!between(b.pz, 0, 1)) return error("pz");
      await st.put("tnPrize", b.pz);
      pzCache.set(st, b.pz);
      return { mode, pz:b.pz };
    }
    if (b.mode === undefined) return { mode, pz };
    if (!between(b.mode, 0, 2)) return error("mode");
    await st.put("tnMode", b.mode);
    return { mode:b.mode };
  }
  if (action === "tnls") {
    const q = clean(b.q).toLowerCase();
    const rows = await readList(st);
    const found = q ? rows.filter(x => x.n.toLowerCase().includes(q)) : rows;
    // 開催中と始まりが近いものから。公式はいつも上。
    return { mode, fee:feeOk ? 1 : 0, list:[...found.filter(x => x.st === "open").slice(0, 120), ...found.filter(x => x.st === "live").slice(0, 60)] };
  }
  if (action === "tnmine") {
    // 自分が出る・開いた大会（新しい順に20件）。ホームの呼び出しにも使う。
    // live:1 は、終わっていないものだけ（ホームが何度も読むので軽くする）。
    const all = (await st.get("tnMine:" + account.id)) || [], ids = all.filter(x => !b.live || x.x > now), list = [];
    const found = await Promise.all(ids.map(x => st.get("tn:" + x.id)));
    // 終わっていたものは印を付け、次からは読まない。
    if (ids.some((x, i) => x.x > now && !active(found[i] || {}))) {
      const ended = new Set(ids.filter((x, i) => !active(found[i] || {})).map(x => x.id));
      await st.transaction(async tx => {
        const key = "tnMine:" + account.id, cur = (await tx.get(key)) || [];
        await tx.put(key, cur.map(x => ended.has(x.id) ? { ...x, x:0 } : x));
      });
    }
    for (const t of found) {
      if (b.live && !active(t || {})) continue;
      if (!t) continue;
      const me = player(t, account.id)?.k, m = active(t) ? next(t, me) : null;
      if (me == null && t.owner !== account.id) continue;
      const side = m && (t.teams[m.a].includes(me) ? m.b : m.a);
      const call = m?.called ? { id:m.id, until:m.until, hold:m.hold ? 1 : 0, at:m.at || null, mine:t.teams[m.a].includes(me) ? 0 : 1,
        foe:t.teams[side].map(k => player2(t, k).nm).join("・"), foeHere:t.teams[side].every(k => now - (m.ready[k]?.t ?? 0) <= HERE) ? 1 : 0 } : null;
      list.push({ ...listing(t), joined:me != null ? 1 : 0, isHost:Number(t.owner === account.id), call, end:t.end || 0 });
    }
    return { mode, list };
  }
  const create = action === "tnmk";
  if (!create && (typeof id !== "string" || !/^[a-z0-9]{12}$/.test(id))) return error("id");
  if (action === "tnget") {
    // 通常のポーリングは本人確認後、この大会1件の読み取りだけ。期限到来時だけ取引へ。
    const t = await st.get("tn:" + id);
    if (!t) return error("id");
    if (!active(t) || now < t.due) return view(t, account.id, now);
  }
  const opts = create && settings(b, now, deps.bad, deps.chars);
  if (opts?.err) return opts;
  if (opts.off && !owner) return error("auth");
  if (opts.fee && !feeOk) return error("feeoff");
  if ((create && mode < (opts.off ? 1 : 2)) || (action === "tnjoin" && !mode)) return error("off");
  const bv = b.bv ?? 0;
  if ((opts.play || action === "tnjoin" || action === "tnready") &&
      (!Number.isSafeInteger(bv) || bv < deps.minBv)) return error("ver");
  const tid = create ? deps.random(12) : id;
  const digest = b.pw && typeof b.pw === "string" ? await deps.hash(tid + ":" + b.pw) : undefined;
  return update(st, now, async (tx, persist) => {
    const a = account && await tx.get("a:" + account.id);
    if (account && (!deps.valid(a) || a.ban)) return error("auth");
    let mateId;
    if ((create || action === "tnjoin") && /^\d{8}$/.test(String(b.mate))) {
      const uid = await tx.get("fx:" + b.mate);
      const mate = uid && await tx.get("a:" + uid);
      if (mate && !mate.ban && String(deps.profile(mate.p)?.fid) === String(b.mate)) mateId = uid;
    }
    if (create) {
      const day = deps.day(now);
      if (a.tnDay === day || ((await tx.get("tnMine:" + a.id)) || []).some(x => x.o === day)) return error("daily");
      if (!opts.off && (deps.profile(a.p)?.lv | 0) < OPEN_LV) return error("hostlv");
      // 前に開いた大会が終わるまでは、次を開けない（一覧があふれないように）。
      if (!opts.off) for (const x of (await tx.get("tnMine:" + a.id)) || []) {
        if (x.x <= now) continue;
        const old = await tx.get("tn:" + x.id);
        if (old && old.owner === a.id && !old.off && active(old)) return error("open");
      }
      if (opts.fee) {
        if ((deps.profile(a.p)?.lv | 0) < FEE_LV || now - (a.t || now) < FEE_AGE) return error("feelv");
        if ((a.gem | 0) < opts.fee) return error("gem");
      }
      if (await tx.get("tn:" + tid)) return error("id");
      const t = { ...opts, id:tid, st:"open", owner:a.id, host:clean(deps.safe(a.nm || deps.profile(a.p)?.name || "")).slice(0,12) || "NONAME",
        digest, due:opts.t0, players:[], teams:[], matches:[], changes:[], ranks:[],
        gi:0, seq:0, serial:0, round:0, events:0 };
      // ペアで申し込む大会は、相方を決めてから主催者も申し込む。
      if (t.play && (t.sg || !t.pair || b.mate)) {
        const joined = enter(t,a,mateId,deps,now);
        if (joined.err) return joined;
      }
      if (!t.off) a.tnDay = day;
      if (t.fee) {
        deps.paidInit(a);
        const { gp, gy } = a;
        a.gem -= t.fee;
        deps.paidClamp(a);
        t.paid = { gem:t.fee, gp:gp - a.gp, gy:gy - a.gy };
      }
      await tx.put("a:" + a.id, a);
      await log(tx, t, now, { kind:"open", uid:a.id, ...(t.fee && { fee:t.fee }) });
      await remember(tx, a.id, tid, expiry(t), now, t.off ? "" : day);
      await persist(t);
      return { id:tid };
    }
    const t = await tx.get("tn:" + id);
    if (!t) return error("id");
    const old = listState(t);
    const due = active(t) && now >= t.due;
    if (due) await advance(tx,t,now,deps);
    const result = await act(tx,t,action,b,a,owner,now,{ ...deps, digest, mate:mateId, bv });
    if (action === "tnjoin" && result.ok) await remember(tx, a.id, t.id, expiry(t), now);
    if (due || (result && !result.err)) {
      if (t.st === "live") await advance(tx,t,now,deps);
      await persist(t,old);
    }
    return result ?? view(t, a.id, now);
  });
}
