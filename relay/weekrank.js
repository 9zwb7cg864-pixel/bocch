import { division as titleDivision, war } from "./titles.js";
// 部の線。人数を先に決め、今のレートの並びからその人数になる所に引く（2026-12-23 の集計：7日以内に遊んだ人）。
// シーズンの変わり目に数え直し、from（始めるシーズン）を付けて下に足す。途中のシーズンの線は動かさない。
const TABLE = [{
  from: 1,
  s: { 7: 940, 6: 980, 5: 1020, 4: 1080, 3: 1160, 2: 1280, 1: 1500 },
  d: { 7: 970, 6: 990, 5: 1010, 4: 1020, 3: 1040, 2: 1080, 1: 1200 }
}];
export const LOWEST = 8;
export const lines = (k, sea) => (TABLE.findLast(x => sea >= x.from) || TABLE[0])[k];
const SIZE = 20, GAP = 150, OPEN = 5, DAILY = 10, SAME = 3, HISTORY = 16;
const WIN = 3, LOSS = 1, LEFT = 0, TOP = 5, PER = 4;
const division = (k, rt, sea) => {
  const line = lines(k, sea);
  for (let l = 1; l < LOWEST; l++) if (rt >= line[l]) return l;
  return LOWEST;
};
const up = (lv, n) => lv === 1 ? 0 : Math.min(TOP, Math.floor(n / PER));
const down = (lv, n) => lv === LOWEST ? 0 : Math.min(TOP, Math.floor(n / PER));
const rate = (a, k) => a[k === "s" ? "rt" : "drt"] ?? 1000;
export const grade = pos => pos > 0 ? ["S","A","B","C","D","E"][[20,60,150,300,600,1000].findIndex(n => pos <= n)] || "" : "";
const pool = (k, r) => ["week", k, r.sea, r.wk, r.lv].join(":");
const key = (k, r) => pool(k, r) + ":" + r.no;
// その週にその人が入った組。口座の記録が古い写しに戻っても、もう一度別の行を作らないため
const seat = (k, r, id) => ["weekSeat", k, r.sea, r.wk, id].join(":");
const sort = rows => rows.slice().sort((a, b) => b.p - a.p || a.seq - b.seq);

async function active(tx, g) {
  const rows = [];
  for (const row of sort(g.rows)) {
    const a = await tx.get("a:" + row.id);
    if (a && !a.ban) rows.push({ row, a });
  }
  return rows;
}

// 最初の一人が確定した時点の順位を保存。後日の停止・削除で昇格が変わらない。
async function close(tx, k, r, id, sea, initial) {
  const name = key(k, r), g = await tx.get(name);
  if (!g) return;
  if (!g.final) {
    g.final = (await active(tx, g)).map(x => x.row.id);
    await tx.put(name, g);
  }
  const n = g.final.length, pos = g.final.indexOf(id) + 1;
  if (!pos) return;
  const top = pos <= up(r.lv, n) && g.rows.find(x => x.id === id).p > 0;
  // 下位に入り、その週の最後のレートも今の部の線に届いていない人だけ1つ下へ。
  const end = r.h.findLast(x => x[0] === r.wk)?.[1];
  const low = pos > n - down(r.lv, n) && end < lines(k, r.sea)[r.lv];
  const why = sea !== r.sea ? undefined : r.go ? "rate" : top ? "top" : low ? "low" : undefined;
  const to = sea !== r.sea ? initial : r.go || (top ? r.lv - 1 : low ? r.lv + 1 : r.lv);
  return { wk: r.wk, lv: r.lv, pos, n, to, ...(why && { why }) };
}

async function state(tx, a, k, before, { sea, wk, today, titles }) {
  const states = a.weekRank ||= {};
  let r = states[k];
  if (!r || r.sea !== sea || r.wk !== wk) {
    const initial = division(k, before, sea);
    const last = r?.no ? await close(tx, k, r, a.id, sea, initial) : r?.last;
    const lv = r?.sea === sea ? (last && r.no ? last.to : r.lv) : initial;
    if (titles) titleDivision(a,k,lv,r?.no ? last : null);
    if (r?.no) await tx.delete(seat(k, r, a.id));
    r = states[k] = { wk, sea, lv, no: 0, go: 0, h: r?.h || [], last };
  }
  if (r.date !== today) Object.assign(r, { date: today, day: 0, foes: {} });
  return r;
}

async function join(tx, k, r, id, rt, today) {
  const at = await tx.get(seat(k, r, id));
  if (at) {
    const g = await tx.get(key(k, { ...r, ...at }));
    if (g?.rows.some(x => x.id === id)) { r.lv = at.lv; r.no = at.no; return g; }
  }
  const name = pool(k, r), index = await tx.get(name) || { serial: 0, open: [] };
  const distance = x => Math.abs(rt - x.sum / x.n);
  let x = index.open.sort((a, b) => distance(a) - distance(b))[0];
  if (!x || (distance(x) >= GAP && index.open.length < OPEN)) {
    x = { no: ++index.serial, sum: 0, n: 0 };
    index.open.push(x);
  }
  r.no = x.no;
  const g = x.n ? await tx.get(key(k, r)) : { rows: [], serial: 0 };
  if (!g || g.final || g.rows.length >= SIZE) throw Error("week group closed");
  x.sum += rt;
  if (++x.n === SIZE) index.open.splice(index.open.indexOf(x), 1);
  await tx.put(name, index);
  g.rows.push({ id, p: 0, seq: ++g.serial, joined: today });
  await tx.put(seat(k, r, id), { lv: r.lv, no: r.no });
  return g;
}

// 部ごとの人数（組に入った人）。週の初めは少ないので、先週と今週の多い方を出す。
async function people(tx, k, r) {
  const levels = Array.from({ length: LOWEST }, (_, i) => i + 1);
  const name = (wk, lv) => pool(k, { sea: r.sea, wk, lv });
  const found = await tx.get(levels.flatMap(lv => [name(r.wk, lv), name(r.wk - 7, lv)]));
  const size = x => x ? (x.serial - x.open.length) * SIZE + x.open.reduce((n, g) => n + g.n, 0) : 0;
  return Object.fromEntries(levels.map(lv =>
    [lv, Math.max(size(found.get(name(r.wk, lv))), size(found.get(name(r.wk - 7, lv))))]));
}

// レート変更前の値で初期所属を決め、変更後の値で昇格を判定する。
export async function score(tx, a, k, before, foes, win, finished, clock) {
  if (!a || a.ban) return;
  const { wk, today } = clock, rt = rate(a, k);
  const r = await state(tx, a, k, before, clock);
  if (clock.titles && win && a.cww) war(a);
  const g = r.no ? await tx.get(key(k, r)) : await join(tx, k, r, a.id, before, today);
  if (g.date !== today) {
    g.date = today;
    g.start = sort(g.rows.filter(x => x.joined !== today)).map(x => x.id);
  }
  // 空きのある組だけ平均を更新。満員の組では索引に触れない。
  if (g.rows.length < SIZE && rt !== before) {
    const index = await tx.get(pool(k, r));
    const group = index.open.find(x => x.no === r.no);
    if (group) {
      group.sum += rt - before;
      await tx.put(pool(k, r), index);
    }
  }
  const row = g.rows.find(x => x.id === a.id);
  const pair = foes.slice().sort().join("+");
  const points = win ? WIN : finished ? LOSS : LEFT;
  const count = r.foes[pair] || 0;
  const add = r.day < DAILY && count < SAME ? points : 0;
  if (add) {
    r.day++;
    r.foes[pair] = count + 1;
    row.p += add;
    row.seq = ++g.serial;
  }
  await tx.put(key(k, r), g);
  const reached = division(k, rt, r.sea), goNew = reached < (r.go || r.lv) ? 1 : 0;
  if (goNew) r.go = reached;
  if (r.h.at(-1)?.[0] === wk) r.h.pop();
  r.h.push([wk, rt]);
  if (r.h.length > HISTORY) r.h.shift();
  return { add, p: row.p, day: r.day, go: r.go, goNew };
}

export async function match(tx, record, accounts, W, L, finished, clock) {
  if (record.cs || record.bad) return;
  const k = W.length === 2 ? "d" : "s";
  record.week = {};
  for (const a of Object.values(accounts)) {
    const old = await tx.get("a:" + a.id);
    if (!old) continue;
    clock.season(old, clock.now);
    const win = W.includes(a.id);
    record.week[a.id] = await score(tx, a, k, rate(old, k), win ? L : W, win, finished, clock);
  }
}

export function outfit(a, api) {
  const hd = api.profile(a.p)?.gr?.hd?.eq;
  return (Number.isInteger(hd) || typeof hd === "string") && Object.hasOwn(api.gear.hd, hd) ? String(hd) : "0";
}
function player(a, api) {
  const pr = api.profile(a.p);
  return { nm: api.safe(a.nm || pr?.name || ""), ch: api.char(pr?.ch?.eq || a.ch),
    hd: outfit(a, api), cs: api.costume?.(a) || "", title: a.title || "" };
}

export async function roll(tx,a,clock) {
  for (const k of ["s","d"]) if (a.weekRank?.[k]) await state(tx,a,k,rate(a,k),clock);
}

export async function read(st, action, b, id, clock, api) {
  const k = b.k;
  if (k !== "s" && k !== "d") return { err: "bad" };
  if (action === "rkw") {
    const target = typeof b.pk === "string" && /^[0-9a-f]{16}$/.test(b.pk) && await st.get("px:" + b.pk);
    const a = target && await st.get("a:" + target);
    if (!a || a.ban) return { err: "none" };
    clock.season(a, clock.now);
    const w = a[k === "s" ? "rw" : "drw"] | 0;
    return { ...player(a, api), rt: rate(a, k), games: w + (a[k === "s" ? "rl" : "drl"] | 0), w, h: a.weekRank?.[k]?.h?.slice(-12) || [] };
  }
  const result = await st.transaction(async tx => {
    const a = await tx.get("a:" + id);
    if (!a || a.ban) return { err: "none" };
    const rt = rate(a, k), prev = JSON.stringify(a.weekRank);
    const r = await state(tx, a, k, rt, clock);
    if (action === "rkseen" && r.last && r.last.wk === b.wk) delete r.last;
    if (prev !== JSON.stringify(a.weekRank)) await tx.put("a:" + id, a);
    if (action === "rkseen") return { ok: 1 };
    const { wk, lv, no, go, day, last } = r;
    const g = no && await tx.get(key(k, r));
    const rows = g ? await active(tx, g) : [];
    const ps = rows.map(({ row, a }, i) => {
      const start = g.date === clock.today ? g.start.indexOf(row.id) : i;
      return { id: row.id, me: +(row.id === id), ...player(a, api), p: row.p, d: start < 0 ? 0 : start - i };
    });
    return { k, wk, end: (wk + 7) * 86400 - 32400, in: +!!no, lv, no, go, day, dayMax: DAILY,
      rt, line: lines(k, r.sea), cnt: await people(tx, k, r), up: up(lv, ps.length), down: down(lv, ps.length), ps, ...(last && { last }) };
  });
  if (result.ps) result.ps = await Promise.all(result.ps.map(async ({ id, ...row }) => ({ ...row, pk: await api.pk(st, id) })));
  return result;
}

// 取引のやり直しごとに本人を読み直す。待ち合わせやメモリへの反映は確定後。
export async function settle(storage, enabled, reload, run) {
  let after = [];
  const exec = async tx => {
    after = [];
    if (enabled && !await reload(tx)) return null;
    return run(tx, async fn => enabled ? after.push(fn) : fn(storage));
  };
  const result = enabled ? await storage.transaction(exec) : await exec(storage);
  for (const fn of after) await fn(storage);
  return typeof result === "function" ? result(storage) : result;
}

// 全国表を開くたびに最大200人分の保存を読み直さない。衣装だけを短時間保持。
const outfitCache = new WeakMap();
export async function outfits(st, ids, api) {
  const now = Date.now();
  let cache = outfitCache.get(st);
  if (!cache || now >= cache.until || cache.items.size > 5000) {
    cache = { until: now + 30000, items: new Map() };
    outfitCache.set(st, cache);
  }
  const out = cache.items;
  const keys = [...new Set(ids)].filter(id => !out.has(id)).map(id => "a:" + id);
  while (keys.length) {
    const page = await st.get(keys.splice(0, 10));
    for (const [key, a] of page) out.set(key.slice(2), { hd: outfit(a, api), cs: api.costume?.(a) || "" });
  }
  return id => out.get(id) || { hd: "0", cs: "" };
}
