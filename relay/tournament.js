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

// 受付は31日先まで、1つの回戦は7日まで（ジェムをいつまでも預からない）。賞金つきは4人（組）から。
const OPEN_DAYS = 31, ROUND_DAYS = 7, PRIZE_MIN = 4;
// 賞金を出せる主催者：レベル10以上で、作ってから3日たった口座（はじめのジェムを集めて渡す道をふさぐ）。
const HOST_LV = 10, HOST_AGE = 3 * 86400, WIN_LV = 5;
// 同じ試合のやり直しは3回まで。その後は主催者が決め、決めなければ期限で組み合わせの上の人。
const RETRY = 3;

function settings(b, now, bad) {
  const { cap, min = 2, t0, wait = 5, watch = 0, pz = 0, rtMin = 0, rtMax = 0, deadlines = [], bo = [] } = b;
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
  const split = b.split ?? [100, 0, 0];
  if (!between(pz, 0, 500) || !Array.isArray(split) || !between(split.length, 1, 3) ||
      split.some(x => !between(x, 0, 100)) || split.reduce((a, v) => a + v, 0) !== 100 ||
      (!b.third && split[2]) || (pz && min < PRIZE_MIN)) return error("prize");
  const flags = {};
  for (const k of ["sg","pair","seed","third","fixed","play","off"]) {
    const v = b[k] ?? (k === "sg" ? 1 : 0);
    if (![0,1,true,false].includes(v)) return error(k);
    flags[k] = Number(v);
  }
  const th = between(b.th, 0, 7) ? b.th : 0;
  return { n, ds, th, ...flags, cap, min, t0, wait, watch, pz, rtMin, rtMax, deadlines, bo, split, pw: pw ? 1 : 0 };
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

// ジェムの出入りは台帳 tnG:<口座> が正。口座の行には「どこまで反映したか」（tng）と残高を一緒に書く。
// ほかの処理が古い口座の行で上書きしても、残高と tng が一緒に戻るので、次に読んだ時に足りない分だけ反映し直せる。
const touched = new WeakMap();   // 台帳が最近動いた口座。この間の読み込みでは必ず照合する
const TOUCH = 300, KEEP = 60, MOVED = Symbol();   // MOVED＝この取引で残高が動いた口座（保存されない）
function apply(a, L, deps) {
  let n = 0;
  for (const e of L.e) {
    if (e.s <= (a.tng || 0)) continue;
    deps.paidInit(a);
    a.gem = (a.gem || 0) + e.d;
    a.gp = Math.max(0, a.gp + e.gp);
    a.gy = Math.max(0, a.gy + e.gy);
    deps.paidClamp(a);
    if (e.h) deps.titles?.(a, { done:1 }, e.h);
    a.tng = e.s;
    n++;
  }
  return n;
}
// 台帳の未反映分を反映する。控え（最近60件）より古い所が抜けていたら、口座に未解決の印を付け、運営の記録に残す。
async function catchUp(tx, a, L, now, deps) {
  const from = a.tng || 0, first = L.e.find(e => e.s > from), n = apply(a, L, deps), lost = first ? first.s - from - 1 : 0;
  if (lost) {
    a.tngap = (a.tngap || 0) + lost;
    await tx.put("tnLog:" + String(now).padStart(12, "0") + ":gap:" + a.id, { kind:"gap", uid:a.id, t:now, missing:lost, from });
  }
  return n;
}
async function move(tx, a, t, now, kind, d, gp, gy, deps) {
  const key = "tnG:" + a.id, L = (await tx.get(key)) || { n:0, e:[] };
  await catchUp(tx, a, L, now, deps);
  (t[MOVED] ||= []).push(a.id);
  L.e.push({ s:++L.n, d, gp, gy, id:t.id, kind, t:now });
  if (L.e.length > KEEP) L.e = L.e.slice(-KEEP);
  apply(a, L, deps);
  await tx.put(key, L);
  await tx.put("a:" + a.id, a);
  await log(tx, t, now, { kind, uid:a.id, from:t.owner, amount:d, gp, gy });
}
// すでに取引の中にいる時（退会など）に使う。口座は書かないので、呼んだ側で使うか書く。
export async function tournamentCatch(tx, a, now, deps) {
  const L = await tx.get("tnG:" + a.id);
  return L ? catchUp(tx, a, L, now, deps) : 0;
}
// 認証で口座を読んだ直後に呼ぶ。食い違いがあれば直した口座を返す。
export async function tournamentSettle(st, id, always, now, depsOf) {
  const at = touched.get(st)?.get(id);
  if (!always && !(at && now - at < TOUCH)) return null;
  const seen = await st.get("tnG:" + id);
  if (!seen) return null;
  const a0 = await st.get("a:" + id);
  if (!a0 || (a0.tng || 0) >= seen.n) return a0 || null;   // 待っている間に変わっていることがあるので、読み直した方を使う
  const deps = depsOf();
  return st.transaction(async tx => {
    const L = await tx.get("tnG:" + id), a = await tx.get("a:" + id);
    if (!a) return null;
    if (!await catchUp(tx, a, L, now, deps)) return a;
    await tx.put("a:" + id, a);
    return a;
  });
}
// ジェムを使う操作の書き込み。読んでから書くまでの間に大会のジェムが動いていたら、書かずに false（残高が足りるかを見直すため）。
export const tournamentStale = async (tx, a) => { const L = await tx.get("tnG:" + a.id); return !!L && L.n !== (a.tng || 0); };
export const tournamentSpend = (st, a) => st.transaction(async tx => {
  if (await tournamentStale(tx, a)) return false;
  await tx.put("a:" + a.id, a);
  return true;
});
const mark = (st, t, now) => {
  const m = touched.get(st) || new Map();
  touched.set(st, m);
  for (const [k, v] of m) if (now - v >= TOUCH) m.delete(k);
  for (const uid of t[MOVED] || []) m.set(uid, now);
};

// 大会の称号（初陣・表彰台・覇者・主催者）。大会の確定と同じ取引で、選手ごとに1回だけ数える（12/23）。
// ジェムと同じ台帳に書くので、口座が古い写しで上書きされても、次に読んだ時に一緒に反映し直せる。
// 打っていない人（不戦勝だけ・不戦敗だけ）は数えない。主催者は出場した人数で数える。
async function honor(tx, t, now, deps) {
  const entrants = t.teams.flat().length, host = t.owner, seen = new Set();
  const write = async (uid, h) => {
    const a = await tx.get("a:" + uid);
    if (!a) return;
    const key = "tnG:" + uid, L = (await tx.get(key)) || { n:0, e:[] };
    await catchUp(tx, a, L, now, deps);
    (t[MOVED] ||= []).push(uid);
    L.e.push({ s:++L.n, d:0, gp:0, gy:0, id:t.id, kind:"title", t:now, h });
    if (L.e.length > KEEP) L.e = L.e.slice(-KEEP);
    apply(a, L, deps);
    await tx.put(key, L);
    await tx.put("a:" + uid, a);
  };
  for (const [i, team] of t.teams.entries()) {
    const played = t.matches.some(m => sides(m).includes(i) && m.games.some(g => Object.keys(g.reports || {}).length));
    const place = t.ranks.findIndex(r => r.includes(i)) + 1;
    for (const k of team) {
      const uid = player2(t, k).uid;
      seen.add(uid);
      if (played || uid === host) await write(uid, { played, official:!!t.off, place, host:uid === host, entrants });
    }
  }
  if (!seen.has(host)) await write(host, { played:false, official:!!t.off, place:0, host:true, entrants });
}

// 同じ取引の中で残高・台帳・未精算額・大会の状態をまとめて確定する。
async function finish(tx, t, now, st, deps) {
  if (!active(t)) return;
  t.st = st;
  t.end = now;
  if (st === "done") {
    t.ranks = standings(t);
    if (deps.titles) await honor(tx, t, now, deps);
  }
  if (!t.held) return;
  const pays = [];   // [選手, ジェム]
  t.unpaid = [];     // 渡さなかった分と理由（主催者に返す）
  if (st === "done") {
    const prizes = t.split.map(x => Math.floor(t.pz * x / 100));
    let rem = t.pz - prizes.reduce((a,b) => a+b, 0);
    for (let i = 0; rem; i++) if (t.pz * t.split[i] % 100) { prizes[i]++; rem--; }
    for (const [i, prize] of prizes.entries()) {
      if (!prize || (i === 2 && !round(t).some(m => m.third))) continue;
      const side = t.ranks[i][0], team = t.teams[side];
      // 1試合もコートに立たずに（不戦勝だけで）入賞した時は渡さない。
      const played = t.matches.some(m => m.games.length && sides(m).includes(side));
      for (const [j, k] of team.entries()) {
        const amount = Math.floor(prize / team.length) + Number(j < prize % team.length);
        if (!amount) continue;
        const a = await tx.get("a:" + player2(t, k).uid);
        const why = !a ? "gone" : a.ban ? "ban" : (deps.profile(a.p)?.lv | 0) < WIN_LV ? "lv" : !played ? "walkover" : "";
        if (why) t.unpaid.push({ k, n:amount, why });
        else pays.push([k, amount]);
      }
    }
  }
  // 預かった有償分は、ほかの人へ渡す分に無償から先に充て、残りを主催者に有償のまま戻す（自分の大会で入賞した分も同じ）。
  const own = k => player2(t, k).uid === t.owner;
  const others = pays.filter(([k]) => !own(k)).reduce((n, [, x]) => n + x, 0);
  let gp = Math.max(0, (t.gp || 0) - Math.max(0, others - (t.held - (t.gp || 0)))), gy = t.gp ? Math.round(t.gy * gp / t.gp) : 0;
  const back = n => {
    const p = Math.min(n, gp), y = gp ? Math.round(gy * p / gp) : 0;
    gp -= p; gy -= y;
    return [p, y];
  };
  t.paid = [];
  for (const [k, n] of pays) {
    const a = await tx.get("a:" + player2(t, k).uid);
    await move(tx, a, t, now, "prize", n, ...(own(k) ? back(n) : [0, 0]), deps);
    t.held -= n;
    t.paid.push({ k, n });
  }
  if (t.held) {
    const host = await tx.get("a:" + t.owner);
    // 退会済みの口座は復活させない。未受領分を運営の記録に残す。
    if (!host) return log(tx, t, now, { kind:"pending", uid:t.owner, amount:t.held });
    const n = t.held;
    await move(tx, host, t, now, "refund", n, ...back(n), deps);
    t.held = 0;
    t.back = n;
  }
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
  const m = t.matches.find(x => x.id === b.match);
  if (!m || m.b == null || !sides(m).includes(b.win) || m.win === b.win) return error("match");
  const host = player(t, t.owner)?.k;
  if (members(t, m).includes(host)) return error("self");
  const from = m.win;
  if (from == null) {
    // やり直しても決まらない試合だけ、主催者が決められる。
    if (!m.hold) return error("match");
  } else {
    // 賞金つきの大会では、両方の端末の結果が合った試合は変えられない。
    if (t.pz && !m.walkover && m.games.every(g => g.reason === "result")) return error("agreed");
    // 次の試合が始まっていたら、出場者や既に確定した結果を巻き戻さない。
    const affected = t.matches.filter(x => x.round === m.round + 1 && sides(x).some(i => sides(m).includes(i)));
    if (affected.some(x => x.room || x.games.length || x.win != null || x.retry)) return error("started");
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
  if (!active(t)) return error("closed");
  if (action === "tnstop") {
    if (!owner && a.id !== t.owner) return error("host");
    // 賞金つきの大会は、始まったら主催者には止められない（負けそうになってから賞金を取り戻せないように）。運営は止められる。
    if (!owner && t.pz && t.st === "live") return error("prize");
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
    if (typeof b.win !== "boolean" || !Array.isArray(b.pts) || b.pts.length !== 2 ||
        b.pts.some(v => !between(v,0,99))) return error("result");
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
  const {id,n,sg,cap,st,t0,pw,rtMax,pz,off,host} = t;
  const per = t.deadlines?.length ? Math.max(1, Math.round((t.deadlines[0] - t0) / 86400)) : 0;
  return {id,n,th:t.th ?? 0,sg,cap,cnt:count(t),st,t0,per,pw,rtMin:t.rtMin ?? 0,rtMax,pz,off,host};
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
  const { ds,pair,min,seed,bo,third,fixed,deadlines,wait,watch,split,play,teams,ranks,changes } = t;
  const players = t.players.map(({k,nm,rt,partner,ch="sausage",cs=""}) => ({k,nm,rt,partner,ch,cs}));
  const matches = t.matches.map(({room,ready,came,redo,miss,...m}) => ({
    ...m, games:m.games.map(({gi,win,reason,reports}) => {
      const [k, x] = Object.entries(reports || {})[0] || [];
      const pts = x && (t.teams[m.a].includes(Number(k)) ? x.pts : x.pts.slice().reverse());
      return { gi, win, reason, pts };
    }), here:members(t, m).filter(k => t.st === "live" && m.win == null && now - (ready[k]?.t ?? 0) <= HERE), ready:Object.keys(ready).map(Number), playing:room ? 1 : 0, ...(room && t.sg && { w:player2(t, t.teams[m.a][0]).fid || "" })
  }));
  const mine = next(t, me);
  const got = (t.paid || []).find(x => x.k === me)?.n || 0, lost = (t.unpaid || []).find(x => x.k === me)?.why || "";
  return { ...summary(t), ds,pair,min,seed,bo,third,fixed,deadlines,wait,watch,split,play,teams,ranks,changes,
    me, got, lost, by:t.by || "", ...(uid === t.owner && { back:t.back || 0 }), isHost:Number(uid === t.owner), players, matches, next:matches.find(m => m.id === mine?.id) || null };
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
    mark(st, done, now);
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
  if (action === "otnlog") {
    if (!owner) return error("auth");
    if (id && (typeof id !== "string" || !/^[a-z0-9]{12}$/.test(id))) return error("id");
    const prefix = id ? "tnHistory:" + id + ":" : "tnLog:";
    const rows = [...(await st.list({ prefix, reverse:true, limit:b.sum ? 1000 : 200 })).values()];
    if (!b.sum) return { list:rows };
    // 同じ主催者から同じ人へ賞金が続いていないかを見るための集計（多い順）。
    const pairs = new Map(), total = { hold:0, prize:0, refund:0, pending:0 };
    for (const x of rows) {
      if (x.kind in total) total[x.kind] += Math.abs(x.amount);
      if (x.kind !== "prize" || x.from === x.uid) continue;
      const key = x.from + ">" + x.uid, p = pairs.get(key) || { from:x.from, to:x.uid, times:0, gem:0 };
      p.times++; p.gem += x.amount; pairs.set(key, p);
    }
    return { total, pairs:[...pairs.values()].filter(p => p.times > 1).sort((a,b) => b.gem - a.gem).slice(0, 50) };
  }
  if (action === "otnsw") {
    // 大会の開け閉め：0＝閉じる／1＝公式だけ開ける／2＝だれでも開ける。止めても、始まっている大会は最後まで進む。
    if (!owner) return error("auth");
    if (b.mode === undefined) return { mode };
    if (!between(b.mode, 0, 2)) return error("mode");
    await st.put("tnMode", b.mode);
    return { mode:b.mode };
  }
  if (action === "tnls") {
    const q = clean(b.q).toLowerCase();
    const rows = await readList(st);
    const found = q ? rows.filter(x => x.n.toLowerCase().includes(q)) : rows;
    // 開催中と始まりが近いものから。公式はいつも上。
    return { mode, list:[...found.filter(x => x.st === "open").slice(0, 120), ...found.filter(x => x.st === "live").slice(0, 60)] };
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
      list.push({ ...listing(t), joined:me != null ? 1 : 0, isHost:Number(t.owner === account.id), call,
        got:(t.paid || []).find(x => x.k === me)?.n || 0, back:t.owner === account.id ? t.back || 0 : 0, end:t.end || 0 });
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
  const opts = create && settings(b, now, deps.bad);
  if (opts?.err) return opts;
  if (opts.off && !owner) return error("auth");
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
      if (opts.pz && !opts.off && ((deps.profile(a.p)?.lv | 0) < HOST_LV || now - (a.t || 0) < HOST_AGE)) return error("hostlv");
      // 前に開いた大会が終わるまでは、次を開けない（一覧があふれないように）。
      if (!opts.off) for (const x of (await tx.get("tnMine:" + a.id)) || []) {
        if (x.x <= now) continue;
        const old = await tx.get("tn:" + x.id);
        if (old && old.owner === a.id && !old.off && active(old)) return error("open");
      }
      const ledger = await tx.get("tnG:" + a.id);
      // 照合の結果は、このあと大会を開けなくても残す。
      if (ledger && await catchUp(tx, a, ledger, now, deps)) await tx.put("a:" + a.id, a);
      if ((a.gem || 0) < opts.pz) return error("gem");
      if (await tx.get("tn:" + tid)) return error("id");
      const t = { ...opts, id:tid, st:"open", owner:a.id, host:clean(deps.safe(a.nm || deps.profile(a.p)?.name || "")).slice(0,12) || "NONAME",
        digest, due:opts.t0, held:opts.pz, players:[], teams:[], matches:[], changes:[], ranks:[],
        gi:0, seq:0, serial:0, round:0, events:0 };
      // ペアで申し込む大会は、相方を決めてから主催者も申し込む。
      if (t.play && (t.sg || !t.pair || b.mate)) {
        const joined = enter(t,a,mateId,deps,now);
        if (joined.err) return joined;
      }
      if (!t.off) a.tnDay = day;
      if (t.held) {
        deps.paidInit(a);
        // 無償から先に預かる。有償にかかった分だけ、個数と円換算額を大会に控える。
        t.gp = Math.max(0, t.held - (a.gem - a.gp));
        t.gy = t.gp ? a.gy - Math.round(a.gy * (a.gp - t.gp) / a.gp) : 0;
        await move(tx, a, t, now, "hold", -t.held, -t.gp, -t.gy, deps);
      } else await tx.put("a:" + a.id, a);
      await remember(tx, a.id, tid, expiry(t), now, t.off ? "" : day);
      await persist(t);
      return { id:tid, gem:a.gem };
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
