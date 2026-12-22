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
const sides = m => [m.a, m.b].filter(i => i != null);
const members = (t, m) => sides(m).flatMap(i => t.teams[i]);
const loser = m => sides(m).find(i => i !== m.win);
const round = t => t.matches.filter(m => m.round === t.round);
const seat = (t, m) => [t.teams[m.a][0], t.teams[m.b][0], t.teams[m.a][1], t.teams[m.b][1]];
const next = (t, k) => t.st === "live" ? round(t).find(m => m.win == null && members(t, m).includes(k)) : null;

function settings(b, now, bad) {
  const { cap, min = 2, t0, wait = 5, watch = 0, pz = 0, rtMin = 0, rtMax = 0, deadlines = [], bo = [] } = b;
  const n = clean(b.n), ds = clean(b.ds ?? ""), pw = b.pw ?? "";
  if (!n || [...n].length > 20 || [...ds].length > 200 || bad(n) || bad(ds)) return error("name");
  if (typeof pw !== "string" || (pw && !between([...pw].length, 4, 12))) return error("pw");
  if (!between(cap, 4, 32) || !between(min, 2, cap) ||
      !between(rtMin, 0, 1e9) || !between(rtMax, 0, 1e9) || (rtMax && rtMin >= rtMax)) return error("cap");
  const rounds = Math.ceil(Math.log2(cap));
  if (!between(t0, now + 1, 253402300799) || !between(wait, 1, 10) || !between(watch, 0, rounds) ||
      !Array.isArray(deadlines) || (deadlines.length && deadlines.length !== rounds) ||
      deadlines.some((d, i) => !between(d, (deadlines[i-1] ?? t0) + 1, 253402300799))) return error("time");
  if (!Array.isArray(bo) || bo.length > rounds || bo.some(x => x !== 1 && x !== 2)) return error("bo");
  const split = b.split ?? [100, 0, 0];
  if (!between(pz, 0, 500) || !Array.isArray(split) || !between(split.length, 1, 3) ||
      split.some(x => !between(x, 0, 100)) || split.reduce((a, v) => a + v, 0) !== 100 ||
      (!b.third && split[2])) return error("prize");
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
  const p = { k: ++t.seq, uid: a.id, ch, cs, nm: clean(a.nm || profile.name).slice(0, 12) || "NONAME", rt };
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

// 同じ取引の中で残高・記録・未精算額・大会の状態をまとめて確定する。
async function finish(tx, t, now, st, deps) {
  if (!active(t)) return;
  t.st = st;
  t.end = now;
  if (st === "done") t.ranks = standings(t);
  if (!t.held) return;
  const credit = async (a, amount, kind) => {
    // 配布には無償から充てる。返す有償の円換算額は預かった時の比率で戻す。
    const gp = kind === "refund" ? Math.min(amount, t.gp || 0) : 0;
    const gy = gp ? Math.round(t.gy * gp / t.gp) : 0;
    // 旧口座の有償分は加算前に確定。gdCredit は端末で足すコイン専用。
    deps.paidInit(a);
    a.gem = (a.gem || 0) + amount;
    if (gp) deps.paidAdd(a, gp, gy);
    await tx.put("a:" + a.id, a);
    await log(tx, t, now, { kind, uid: a.id, amount, gp, gy });
    t.held -= amount;
  };
  if (st === "done") {
    const prizes = t.split.map(x => Math.floor(t.pz * x / 100));
    let rem = t.pz - prizes.reduce((a,b) => a+b, 0);
    for (let i = 0; rem; i++) if (t.pz * t.split[i] % 100) { prizes[i]++; rem--; }
    for (const [i, prize] of prizes.entries()) {
      if (!prize || (i === 2 && !round(t).some(m => m.third))) continue;
      const team = t.teams[t.ranks[i][0]];
      for (const [j, k] of team.entries()) {
        const amount = Math.floor(prize / team.length) + Number(j < prize % team.length);
        const a = await tx.get("a:" + t.players.find(p => p.k === k).uid);
        if (amount && a && !a.ban && (deps.profile(a.p)?.lv | 0) >= 5) await credit(a, amount, "prize");
      }
    }
  }
  if (t.held) {
    const host = await tx.get("a:" + t.owner);
    if (host) await credit(host, t.held, "refund");
    else {
      // 退会済みの口座を復活させない。未受領分を運営の記録に残す。
      await log(tx, t, now, { kind: "pending", uid: t.owner, amount: t.held });
    }
  }
}

function endGame(m, winner, reason, now) {
  const { gi, reports } = m.room;
  if (winner != null) {
    m.games.push({ gi, win: winner, reason, reports, t: now });
    if (m.games.filter(g => g.win === winner).length >= m.need) m.win = winner;
  } else m.retry = gi;
  delete m.room;
  m.ready = {};
  delete m.called;
  delete m.until;
}

// sq/rate と同じく自分から見た勝敗。複は両チームから最低1件ずつ。
// 片方だけなら20秒待つ。勝ちの自己申告は相手の認証済みの合図が裏付けた場合だけ。
async function judge(tx, t, m, now, deps) {
  const r = m.room;
  const teams = sides(m).map(i => t.teams[i]);
  const votes = teams.map(team => team.map(k => r.reports[k]).filter(Boolean));
  const both = votes.every(v => v.length);
  if (!both && now < r.until) return;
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
  if (foe.length && foe.every(x => x.t >= r.first - (t.sg ? 15 : 30) && x.s[1] >= 3 && x.s[1] >= x.s[0]))
    return decide(i, "disconnect");
  retry();
}

async function advance(tx, t, now, deps) {
  if (t.st === "open") {
    if (now < t.t0) return;
    if (count(t) < t.min) return finish(tx, t, now, "cancel", deps);
    draw(t);
  }
  let callTime = t.round === 1 && !t.gi ? t.t0 : now;
  while (t.st === "live") {
    const serial = t.watch && t.round + t.offset >= t.watch;
    const deadline = t.deadlines[t.round-1];
    let due = Infinity;
    for (const m of round(t)) {
      if (m.win != null) continue;
      if (m.room && now >= m.room.until) await judge(tx, t, m, now, deps);
      if (m.win != null) continue;
      if (!m.called) {
        m.called = callTime;
        m.until = deadline || callTime + t.wait * 60;
      }
      if (!m.room && now >= m.until) {
        const [a,b] = sides(m).map(i => t.teams[i].every(k => m.ready[k]));
        m.win = b && !a ? m.b : m.a;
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
  if (!m || m.win == null || m.b == null || !sides(m).includes(b.win) || m.win === b.win) return error("match");
  const host = player(t, t.owner)?.k;
  if (members(t, m).includes(host)) return error("self");
  // 次の試合が始まっていたら、出場者や既に確定した結果を巻き戻さない。
  const affected = t.matches.filter(x => x.round === m.round + 1 && sides(x).some(i => sides(m).includes(i)));
  if (affected.some(x => x.room || x.games.length || x.win != null || x.retry)) return error("started");
  for (const x of affected) {
    const side = sides(m).includes(x.a) ? "a" : "b";
    x[side] = x.third ? m.win : b.win;
    x.ready = {};
    if (x.called) { x.called = now; x.until = t.deadlines[x.round-1] || now + t.wait * 60; }
  }
  const change = { match: m.id, from: m.win, win: b.win, t: now };
  // 通知は直近分。全履歴は別行の運営記録に残す。
  t.changes.push(change);
  if (t.changes.length > 64) t.changes.shift();
  m.win = b.win;
  m.fixed = 1;
  return ok;
}

async function act(tx, t, action, b, a, owner, now, deps) {
  if (action === "tnget") return;
  if (!active(t)) return error("closed");
  if (action === "tnstop") {
    if (!owner && a.id !== t.owner) return error("host");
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
      m.ready[p.k] = { t:now, bv };
      if (!keys.every(k => fresh(k) && m.ready[k].bv === bv)) return { w: 1 };
      if (m.room) await tx.delete("hs:" + m.room.code);
      m.room = { code: "tn" + deps.random(9), gi: ++t.gi, bv, reports: {}, until: now + 900 };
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
    return { id:m.id, a:name(a), b:name(b), ca:a[0].ch ?? "sausage", cb:b[0].ch ?? "sausage" };
  });
  return { ...row, round:t.round, rounds:Math.ceil(Math.log2(t.teams.length)), pl };
}

function view(t, uid) {
  const me = player(t,uid)?.k ?? null;
  const { ds,pair,min,seed,bo,third,fixed,deadlines,wait,watch,split,play,teams,ranks,changes } = t;
  const players = t.players.map(({k,nm,rt,partner,ch="sausage",cs=""}) => ({k,nm,rt,partner,ch,cs}));
  const matches = t.matches.map(({room,ready,...m}) => ({
    ...m, ready:Object.keys(ready).map(Number), playing:room ? 1 : 0
  }));
  const mine = next(t, me);
  return { ...summary(t), ds,pair,min,seed,bo,third,fixed,deadlines,wait,watch,split,play,teams,ranks,changes,
    me, isHost:Number(uid === t.owner), players, matches, next:matches.find(m => m.id === mine?.id) || null };
}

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

// 検索語にかかわらず一覧を共有し、一覧の変更が確定した時点で破棄する。
const listCache = new WeakMap();
async function update(st, fn) {
  let changed = false;
  const result = await st.transaction(tx => fn(tx, async (t, old) => {
    changed = await save(tx, t, old);
  }));
  if (changed) listCache.delete(st);
  return result;
}

async function readList(st, now) {
  const cached = listCache.get(st);
  if (cached?.rows && now >= cached.at && now - cached.at < 3) return cached.rows;
  const entry = { at:now, rows:loadList(st) };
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
  return list.sort((a,b) => b.off - a.off || a.t0 - b.t0);
}

// 1件ずつ取引を閉じ、同時刻に多数の大会があっても他の要求を通す。
export async function tournamentAlarm(st, now, deps) {
  for (let i = 0; i < 32; i++) {
    const more = await update(st, async (tx, persist) => {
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
  const id = b.tn ?? b.id;
  if (action === "otnlog") {
    if (!owner) return error("auth");
    if (id && (typeof id !== "string" || !/^[a-z0-9]{12}$/.test(id))) return error("id");
    const prefix = id ? "tnHistory:" + id + ":" : "tnLog:";
    const rows = await st.list({ prefix, reverse:true, limit:200 });
    return { list:[...rows.values()] };
  }
  if (action === "tnls") {
    const q = clean(b.q).toLowerCase();
    const rows = await readList(st, now);
    return { list:q ? rows.filter(x => x.n.toLowerCase().includes(q)) : rows };
  }
  const create = action === "tnmk";
  if (!create && (typeof id !== "string" || !/^[a-z0-9]{12}$/.test(id))) return error("id");
  if (action === "tnget") {
    // 通常のポーリングは本人確認後、この大会1件の読み取りだけ。期限到来時だけ取引へ。
    const t = await st.get("tn:" + id);
    if (!t) return error("id");
    if (!active(t) || now < t.due) return view(t, account.id);
  }
  const opts = create && settings(b, now, deps.bad);
  if (opts?.err) return opts;
  if (opts.off && !owner) return error("auth");
  const bv = b.bv ?? 0;
  if ((opts.play || action === "tnjoin" || action === "tnready") &&
      (!Number.isSafeInteger(bv) || bv < deps.minBv)) return error("ver");
  const tid = create ? deps.random(12) : id;
  const digest = b.pw && typeof b.pw === "string" ? await deps.hash(tid + ":" + b.pw) : undefined;
  return update(st, async (tx, persist) => {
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
      if (a.tnDay === day) return error("daily");
      if ((a.gem || 0) < opts.pz) return error("gem");
      if (await tx.get("tn:" + tid)) return error("id");
      const t = { ...opts, id:tid, st:"open", owner:a.id, host:clean(a.nm || deps.profile(a.p)?.name).slice(0,12) || "NONAME",
        digest, due:opts.t0, held:opts.pz, players:[], teams:[], matches:[], changes:[], ranks:[],
        gi:0, seq:0, serial:0, round:0, events:0 };
      if (t.play) {
        const joined = enter(t,a,mateId,deps,now);
        if (joined.err) return joined;
      }
      a.tnDay = day;
      if (t.held) {
        deps.paidInit(a);
        const { gp, gy } = a;
        a.gem -= t.held;
        deps.paidClamp(a);
        t.gp = gp - a.gp;
        t.gy = gy - a.gy;
      }
      await tx.put("a:" + a.id, a);
      if (t.held) await log(tx,t,now,{ kind:"hold", uid:a.id, amount:-t.held, gp:-t.gp, gy:-t.gy });
      await persist(t);
      return { id:tid };
    }
    const t = await tx.get("tn:" + id);
    if (!t) return error("id");
    const old = listState(t);
    const due = active(t) && now >= t.due;
    if (due) await advance(tx,t,now,deps);
    const result = await act(tx,t,action,b,a,owner,now,{ ...deps, digest, mate:mateId, bv });
    if (due || (result && !result.err)) {
      if (t.st === "live") await advance(tx,t,now,deps);
      await persist(t,old);
    }
    return result ?? view(t, a.id);
  });
}
