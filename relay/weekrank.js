// ［仮］実測後に種目別に調整する。
export const lines = {
  s: { 4: 1050, 3: 1120, 2: 1200, 1: 1280 },
  d: { 4: 1050, 3: 1120, 2: 1200, 1: 1280 }
};
const SIZE = 20, GAP = 150, OPEN = 5, DAILY = 10, SAME = 3, HISTORY = 12;
const WIN = 3, LOSS = 1, LEFT = 0, TOP = 5, PER = 4;
const division = (k, rt) => [1, 2, 3, 4].find(l => rt >= lines[k][l]) ?? 5;
const up = (lv, n) => lv === 1 ? 0 : Math.min(TOP, Math.floor(n / PER));
const rate = (a, k) => a[k === "s" ? "rt" : "drt"] ?? 1000;
export const grade = pos => pos > 0 ? ["S","A","B","C","D","E"][[20,60,150,300,600,1000].findIndex(n => pos <= n)] || "" : "";
const pool = (k, r) => ["week", k, r.sea, r.wk, r.lv].join(":");
const key = (k, r) => pool(k, r) + ":" + r.no;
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
  const why = sea !== r.sea ? undefined : r.go ? "rate" : top ? "top" : undefined;
  const to = sea !== r.sea ? initial : r.go || (top ? r.lv - 1 : r.lv);
  return { wk: r.wk, lv: r.lv, pos, n, to, ...(why && { why }) };
}

async function state(tx, a, k, before, { sea, wk, today }) {
  const states = a.weekRank ||= {};
  let r = states[k];
  if (!r || r.sea !== sea || r.wk !== wk) {
    const initial = division(k, before);
    const last = r?.no ? await close(tx, k, r, a.id, sea, initial) : r?.last;
    const lv = r?.sea === sea ? (last && r.no ? last.to : r.lv) : initial;
    r = states[k] = { wk, sea, lv, no: 0, go: 0, h: r?.h || [], last };
  }
  if (r.date !== today) Object.assign(r, { date: today, day: 0, foes: {} });
  return r;
}

async function join(tx, k, r, id, rt, today) {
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
  return g;
}

// レート変更前の値で初期所属を決め、変更後の値で昇格を判定する。
export async function score(tx, a, k, before, foes, win, finished, clock) {
  if (!a || a.ban) return;
  const { wk, today } = clock, rt = rate(a, k);
  const r = await state(tx, a, k, before, clock);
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
  const goNew = division(k, rt) < (r.go || r.lv) ? 1 : 0;
  if (goNew) r.go = division(k, rt);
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
    hd: outfit(a, api), title: a.title || "" };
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
    return { ...player(a, api), rt: rate(a, k), games: w + (a[k === "s" ? "rl" : "drl"] | 0), w, h: a.weekRank?.[k]?.h || [] };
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
      rt, line: lines[k], up: up(lv, ps.length), ps, ...(last && { last }) };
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
    for (const [key, a] of page) out.set(key.slice(2), outfit(a, api));
  }
  return id => out.get(id) || "0";
}

// 管理用の読み取り専用集計。公開 API には接続しない。日別の勝者→敗者の回数は
// シングルスのみ。ダブルスの開始日時を決着日時の代用にはしない。
const TARGET = [45, 70, 85, 95];
function summary(ratings) {
  const by50 = {}, line = {}, n = ratings.length;
  ratings.sort((a, b) => a - b);
  for (const rt of ratings) {
    const low = Math.floor(rt / 50) * 50;
    by50[low] = (by50[low] || 0) + 1;
  }
  // 同じレートは分けず、各境界の累積人数が目標に最も近くなる線を選ぶ。
  if (n) for (const [i, pct] of TARGET.entries()) {
    let best = 0;
    for (let j = 1; j < n; j++) {
      if (ratings[j] !== ratings[j - 1] && Math.abs(100*j - pct*n) < Math.abs(100*best - pct*n)) best = j;
    }
    line[4 - i] = ratings[best];
  }
  return { n, by50, line, seven: null };
}

export async function survey(list, quiet, sea, days) {
  const singles = new Map(), doubles = [], counts = new Map();
  async function scan(prefix, visit) {
    let startAfter;
    for (;;) {
      if (!await quiet()) throw Error("集計を中断");
      const rows = await list({ prefix, startAfter, limit: 25 });
      for (const [key, value] of rows) {
        startAfter = key;
        visit(key, value);
      }
      if (rows.size < 25) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
  await scan("a:", (key, a) => {
    if (a.rs !== sea) return;
    if ((a.rw | 0) + (a.rl | 0)) singles.set(key.slice(2), rate(a, "s"));
    if ((a.drw | 0) + (a.drl | 0)) doubles.push(rate(a, "d"));
  });
  for (const day of days) {
    const prefix = "rw:" + day + ":";
    await scan(prefix, (key, n) => {
      for (const id of key.slice(prefix.length).split(">"))
        if (singles.has(id)) counts.set(id, (counts.get(id) || 0) + n);
    });
  }
  const s = summary([...singles.values()]), bins = [0, 0, 0, 0, 0, 0];
  for (const id of singles.keys()) {
    const n = counts.get(id) || 0;
    bins[[0, 4, 9, 29, 69, Infinity].findIndex(max => n <= max)]++;
  }
  s.seven = { active: s.n - bins[0], bins };
  return { s, d: summary(doubles) };
}
