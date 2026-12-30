import { rkCount } from "./rackets.js";
// キーは表示順や言語から独立。種類は画面の GP と共通、数は達成に必要な値。
export const catalog = {};
function group(g, entries) {
  for (const [key, [metric, target]] of Object.entries(entries)) catalog[key] = { g, metric, target };
}
group(0, {
  jump1k: ["jump",1000], jump10k: ["jump",10000], perfect3k: ["perfect",3000], perfect20: ["bestPerfect",20],
  smash500: ["smash",500], counter100: ["counter",100], counter1k: ["counter",1000],
  net300: ["net",300], drop300: ["drop",300], zone100: ["zone",100]
});
group(1, { rally30: ["won30",1], rally50: ["won50",1], return1k: ["returns",1000], slide300: ["slide",300] });
group(2, {
  comeback: ["comeback",1], shutout: ["shutout",1], close30: ["close",30],
  streak10: ["best",10], streak20: ["best",20], crusher: ["breakWin",1], spare: ["spareWin",1],
  upset: ["upset",1], revenge: ["revenge",1]
});
group(3, {
  firstWin: ["wins",1], win100: ["wins",100], win1k: ["wins",1000], win10k: ["wins",10000],
  daily30: ["bestDays",30], days365: ["days",365], mission300: ["missions",300], morning: ["morning",1]
});
group(4, {
  sausage300: ["sausage",300], chorizo300: ["chorizo",300], frank300: ["frank",300],
  wiener300: ["wiener",300], allChars: ["characters",5]
});
group(5, {
  racket30: ["rackets",30], allRackets: ["rackets",100], outfit20: ["outfits",20],
  allOutfits: ["outfits",60], lunch100: ["boxes",100]
});
group(6, {
  partner50: ["partner",50], partner200: ["partner",200], random100: ["random",100],
  friends30: ["friends",30], watch50: ["watch",50], clan10: ["wars",10], clanAce: ["warBest",10], clanTop: ["clanTop",1]
});
group(7, {
  division5: ["lv5",1], division3: ["lv3",1], division1: ["lv1",1], returnUp: ["returnUp",1],
  groupFirst: ["groups",1], groupFive: ["groups",5], bothFirst: ["both",2],
  season20: ["top20",1], seasonFirst: ["first",1], pairFirst: ["pairFirst",1]
});
group(8, { debut: ["debut",1], podium: ["podium",1], champion: ["cups",1], host32: ["host",32] });
group(9, { holyNight: ["flakes",100], newYear: ["newYear",1], loss100: ["losses",100], serve100: ["serve",100], inventor: ["inventor",1], hatsumode: ["hatsumode",1] });   // hatsumode＝お正月のお店で買う（数えて付けることはない）

const characters = ["sausage","chorizo","frank","wiener","bologna","hotdog"];
const number = v => Number.isSafeInteger(v) && v > 0 ? Math.min(v, 999999999) : 0;
const inc = (p, key, n = 1) => { p[key] = number((p[key] || 0) + n); };
const best = (p, key, n) => { p[key] = Math.max(p[key] || 0, number(n)); };
// 大会の優勝の称号は、シーズンごとに cup1・cup2… と増える。そのシーズンの間だけもらえ、もらったらずっと使える
const isCup = key => /^cup[1-9]\d{0,2}$/.test(key);
const known = key => typeof key === "string" && (Object.hasOwn(catalog, key) || isCup(key));
const own = (a, key) => known(key) && !!a.titles?.includes(key);
const add = (a, key, news = true) => {
  if (own(a, key)) return;
  (a.titles ||= []).push(key);
  if (news) (a.titleNew ||= []).push(key);
};
async function equip(tx, a, key) {
  a.title = key;
  if (!key) return tx.delete("title:" + a.id);
  if (!a.titleKey) {
    a.titleKey = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
    await tx.put("px:" + a.titleKey, a.id);
  }
  await tx.put("title:" + a.id, key);
}
// news＝新着の知らせを残すか。新しい称号を止めている間は、保存の中身を今までと同じにする
export async function grantTitle(tx, a, key, news = true) {
  if (!known(key)) throw Error("unknown title");
  if (own(a, key)) return;
  add(a, key, news);
  if (key === "holyNight" || key === "hatsumode") await equip(tx, a, key);
}

// 初回はレートを更新する前に呼ぶ。端末の games・wins はCPU戦も含むので使わない。
function previous(a, kind, field) {
  const r = a[kind + "rrew"];
  return number(a[kind + "r" + field]) + (r && r.s !== a.rs ? number(r[field]) : 0);
}
export function init(a) {
  return a.tt ||= { wins: previous(a,"","w") + previous(a,"d","w"),
    losses: previous(a,"","l") + previous(a,"d","l"), random: previous(a,"d","w") };
}
const entries = Object.entries(catalog);
function award(a) {
  for (const [key, { metric, target }] of entries) {
    if (key !== "holyNight" && a.tt[metric] >= target) add(a, key);
  }
}
export function boxes(a, n) {
  best(init(a), "boxes", n);
  award(a);
}
export function war(a) {
  const p = init(a), c = a.cww;
  if (!c?.wk || !c.n) return;
  if (c.wk !== p.war) { inc(p,"wars"); p.war = c.wk; }
  best(p, "warBest", c.n);
  award(a);
}

// 端末固有の記録は既知の整数だけ。得点の内訳は重複させず、合計15点まで。
const limits = { jump: 150, perfect: 300, counter: 100, returns: 200, slide: 150, zone: 30,
  rally: 200, wonRally: 200, spare: 1, broken: 2 };
export function stats(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const out = {};
  for (const [k, cap] of Object.entries(limits)) if (number(input[k])) out[k] = Math.min(input[k], cap);
  let left = 15;
  for (const k of ["smash","net","drop","serve"]) {
    if (left && number(input[k])) { out[k] = Math.min(left, input[k]); left -= out[k]; }
  }
  return out;
}
export function techniques(a, report, win, late = 0) {
  if (!report || a.ban) return;
  const p = init(a), s = stats(report);
  if (late) missions(p,new Date((late+32400)*1000),false,s,true);
  for (const k of ["jump","perfect","counter","returns","slide","zone","smash","net","drop","serve","broken"])
    if (s[k]) inc(p, k, s[k]);
  best(p,"bestPerfect",s.perfect);
  best(p,"rally",Math.max(s.rally || 0, s.wonRally || 0));
  if (s.wonRally >= 30) p.won30 = 1;
  if (s.wonRally >= 50) p.won50 = 1;
  if (win && s.spare) p.spareWin = 1;
  award(a);
}

// 日替わりの3件をゲームと同じ順で選ぶ。端末の通算欄や受取印は使わない。
function missions(p, d, win, report, late = false) {
  const day = d.getUTCFullYear()+"-"+(d.getUTCMonth()+1)+"-"+d.getUTCDate();
  if (late && p.daily?.day !== day) return;
  if (p.daily?.day !== day) {
    const pool = ["perf","smp","mt","win","r10","js","pts"], goals = {};
    let h = 0;
    for (const c of day) h = (h*31+c.charCodeAt(0)) >>> 0;
    for (let i=0; i<3; i++) {
      h = (h*1103515245+12345) >>> 0;
      goals[pool.splice(h%pool.length,1)[0]] = 0;
    }
    p.daily = { day, goals };
  }
  const s = stats(report) || {}, goals = p.daily.goals;
  const points = ["smash","net","drop","serve"].reduce((n,k) => n+(s[k] || 0),0);
  const values = { perf:s.perfect, smp:s.smash, mt:late ? 0 : 1, win:+win, r10:+(s.rally >= 10 || s.wonRally >= 10), js:s.jump, pts:points };
  const targets = { perf:10, smp:3, mt:2, win:1, r10:1, js:5, pts:15 };
  for (const k of Object.keys(goals)) {
    if (goals[k] >= targets[k]) continue;
    goals[k] += values[k] || 0;
    if (goals[k] >= targets[k]) inc(p,"missions");
  }
}

function partner(p, id) {
  const pairs = p.pairs ||= [];
  let row = pairs.find(x => x[0] === id);
  if (!row) {
    if (pairs.length === 32) pairs.sort((a,b) => a[1] - b[1]).shift();
    pairs.push(row = [id,0]);
  }
  row[1] = Math.min(200, row[1] + 1);
  best(p,"partner",row[1]);
}

// 連勝（ランク戦）の数。match() は負けた側の連勝を 0 にするので、呼び出し側は match() の前にこれで控えておき、
// レートが減らなかった負け（ランク保護・リードしていた側の守り・どちらが切ったか分からない時の守り）と決まったら keepStreak() で戻す（2026-12-28）。
// 前は守った負けでも連勝が 0 に戻り、「レートは減っていないのに連勝が途切れた」になっていた
export function streak(a) { return a?.tt?.run; }
export function keepStreak(a, run) { if (!a?.tt) return; if (run === undefined) delete a.tt.run; else a.tt.run = run; }

// 呼び出し側で試合の決着と同じ取引に入れる。未確定の報告では呼ばない。
export function match(accounts, W, L, now, { ranked = false, friend = false, reports = {}, gap, profile }) {
  const sides = [...W, ...L];
  if (!W.length || !L.length || new Set(sides).size !== sides.length || sides.some(id => !accounts[id] || accounts[id].ban)) return;
  const d = new Date((now + 32400) * 1000);
  for (const id of sides) {
    const a = accounts[id], p = init(a), win = W.includes(id);
    inc(p, win ? "wins" : "losses");
    if (ranked) {
      p.run = win ? number((p.run || 0) + 1) : 0;
      best(p,"best",p.run);
      if (win && gap >= 200) p.upset = 1;
    }
    if (win) {
      const ch = profile(a.p)?.ch?.eq || "sausage";
      if (characters.includes(ch) && (ch === "sausage" || a.chars?.includes(ch))) inc(p,ch);
      if (W.length === 2) {
        partner(p,W.find(x => x !== id));
        if (!friend) inc(p,"random");
      }
      if (d.getUTCHours() >= 5 && d.getUTCHours() < 7) p.morning = 1;
      if (!d.getUTCMonth() && d.getUTCDate() === 1) p.newYear = 1;
      if (p.lostTo === L.slice().sort().join("+")) p.revenge = 1;
    }
    p.lostTo = win ? "" : W.slice().sort().join("+");
    missions(p,d,win,reports[id]);
    techniques(a, reports[id], win);
    award(a);
  }
  return true;
}

// 全員一致の終了点または審判の記録。途中スコアは相手のマッチポイントを確認するため。
export function result(a, high, low, broken, mid) {
  const p = init(a);
  if (broken) p.breakWin = 1;
  else {
    if (low === 0) p.shutout = 1;
    if (high - low === 1) inc(p,"close");
  }
  if (mid === true || (Array.isArray(mid) && (mid[1] === 14 || (mid[1] >= 10 && mid[1] > mid[0])))) p.comeback = 1;   // true＝呼ぶ側で相手のマッチポイントを確かめた（合図・審判の点数）
  award(a);
}

export function division(a,k,lv,last) {
  const p = init(a), lost = "from" + k;
  if (last?.pos === 1) inc(p,"groups");
  if (last?.why === "low") p[lost] = last.lv;
  if (p[lost] && lv <= p[lost] && last && last.to < last.lv && last.why) p.returnUp = 1;
  for (const l of [5,3,1]) if (lv <= l) p["lv"+l] = 1;
  if (lv === 1) p["first"+k] = 1;
  p.both = (p.firsts || 0) + (p.firstd || 0);
  award(a);
}

// 大会の確定取引からのみ呼ぶ。大会側で保存する参加者別の確定行に消し込みを付ける。
export function tournament(a, entry, { official, place, entrants, host, played, cup }) {
  if (!entry.done || entry.titleCounted || entry.test || a.ban) return;
  entry.titleCounted = true;
  const p = init(a);
  if (played) p.debut = 1;
  if (played && official && number(place) && place <= 3) {
    p.podium = 1;
    if (place === 1) inc(p,"cups");
  }
  if (host) best(p,"host",entrants);
  if (cup) add(a,"cup" + cup);
  award(a);
}
// 順位表に載ってから取得した称号も反映。ページ内の軽い索引だけまとめて読む。
export async function titleIndex(st, ids) {
  const out = new Map(), keys = [...new Set(ids.map(i => "title:" + i))];
  while (keys.length) {
    const page = await st.get(keys.splice(0, 100));
    for (const [k, v] of page) out.set(k.slice(6), v);
  }
  return id => out.get(id) || "";
}

const top = (table,n) => Object.entries(table || {}).sort((a,b) => b[1][0] - a[1][0]).slice(0,n).map(x => x[0]);
// 確定済みの上位だけを入れ物ごとに共有。現シーズンの表は参照しない。
const finals = new WeakMap();
async function standings(st, sea) {
  if (finals.get(st)?.sea === sea) return finals.get(st);
  const s = top(await st.get("lb:" + sea),20), d = top(await st.get("lbd:" + sea),20);
  const pair = top(await st.get("lbp:" + sea),1)[0]?.split("+") || [];
  const data = { sea, s, d, pair };
  finals.set(st,data);
  return data;
}
function friends(a) {
  try {
    const list = JSON.parse(a.p?.["ss-friends"] || "[]");
    return [...new Set(list.slice(0,300).map(x => String(x.id)).filter(x => /^\d{8}$/.test(x)))];
  } catch { return []; }
}
// 端末の片側の名簿だけでは認めない。1回10人まで、同じ相手は一度だけ。
async function checkFriends(tx,a,p) {
  if (p.friends >= 30 || !a.fidx) return;
  const ids = friends(a);
  if (!ids.length || await tx.get("fx:" + a.fidx) !== a.id) return;
  const found = new Set(p.contacts || []);
  const from = (p.cursor || 0) % ids.length;
  const page = ids.slice(from,from+10);
  const index = await tx.get(page.map(f => "fx:"+f));
  const targets = [...new Set(index.values())].filter(id => id && id !== a.id && !found.has(id));
  const rows = targets.length ? await tx.get(targets.map(id => "a:"+id)) : new Map();
  for (const f of page) {
    const id = index.get("fx:"+f), other = rows.get("a:"+id);
    if (other && !other.ban && other.fidx === f && friends(other).includes(String(a.fidx))) found.add(id);
    if (found.size >= 30) break;
  }
  p.cursor = from+10 >= ids.length ? 0 : from+10;
  p.friends = found.size;
  p.contacts = [...found];
}
function collect(a, costumes) {
  const p = init(a);
  best(p,"characters",1 + characters.slice(1).filter(k => a.chars?.includes(k)).length);
  best(p,"rackets",rkCount(a));   // サーバーで買った分＋保存で認めた分（rackets.js）
  best(p,"outfits",new Set(costumes).size);
  best(p,"flakes",a.xm26?.flakes);
  war(a);
  award(a);
}
export const actions = ["ttl","tput","tshow","tseen"];
export async function manage(st, id, authenticate, action, b, ctx) {
  const { now, sea, costumes, roll } = ctx;
  const today = Math.floor((now+32400)/86400);
  const ended = sea > 1 ? await standings(st,sea-1) : null;
  return st.transaction(async tx => {
    const a = await tx.get("a:"+id);
    if (!authenticate(a) || a.ban) return { err:"auth" };
    const old = JSON.stringify([a.tt,a.title,a.titleNew,a.titleShow,a.weekRank,a.rkv]);
    const p = init(a);
    if (p.day !== today) {
      p.consecutive = p.day === today-1 ? p.consecutive+1 : 1;
      p.day = today;
      inc(p,"days");
      best(p,"bestDays",p.consecutive);
    }
    if (ended) {
      if (ended.s.includes(id) || ended.d.includes(id)) p.top20 = 1;
      if (ended.s[0] === id || ended.d[0] === id) p.first = 1;
      if (ended.pair.includes(id)) p.pairFirst = 1;
    }
    if (p.boxes == null) p.boxes = number((await tx.get("lunch:"+id))?.opened);
    if (action === "ttl" || action === "me") {
      if (p.checkDay !== today || action === "ttl") {
        await checkFriends(tx,a,p);
        if (a.cl && !p.clanTop) {
          const index = await tx.get("clidx") || {};
          const leader = Object.keys(index).sort((u,v) => index[v][4]-index[u][4] || index[v][1]-index[u][1])[0];
          if (leader === a.cl && (await tx.get("cl:"+a.cl))?.mem?.some(m => m.id === id)) p.clanTop = 1;
        }
        p.checkDay = today;
      }
    }
    if (a.weekRank) await roll(tx,a);
    collect(a,costumes(a,now));
    if (action === "tput") {
      if (b.key !== "" && !own(a,b.key)) return { err:"title" };
      if ((a.title || "") !== b.key) await equip(tx,a,b.key);
    }
    if (action === "tseen" || action === "tshow") {
      const keys = b.keys;
      if (!Array.isArray(keys) || keys.length > (action === "tshow" ? 3 : 200) ||
          new Set(keys).size !== keys.length || !keys.every(k => own(a,k))) return { err:"title" };
      if (action === "tseen") a.titleNew = (a.titleNew || []).filter(k => !keys.includes(k));
      else a.titleShow = keys;
    }
    if (old !== JSON.stringify([a.tt,a.title,a.titleNew,a.titleShow,a.weekRank,a.rkv])) await tx.put("a:"+id,a);
    const view = { titles:a.titles || [], title:a.title || "", titleKey:a.titleKey || "", show:a.titleShow || [], fresh:a.titleNew || [] };
    if (action === "ttl") {
      view.list = entries.map(([key,{g,metric,target}]) => ({
        key,g,target,n:own(a,key) ? target : Math.min(target,number(p[metric])),ok:own(a,key)
      }));
      // 優勝の称号は、今のシーズンの分と、もう持っている分だけ出す
      for (const key of new Set(["cup" + sea, ...(a.titles || []).filter(isCup)]))
        view.list.push({ key,g:8,target:1,n:+own(a,key),ok:own(a,key) });
    }
    return view;
  });
}

// 公開項目だけを組み立てる。相手・相方・フレンドの識別子は送らない。
export function profile(a,base,wk) {
  const p = init(a);
  const r = {};
  for (const k of ["s","d"]) {
    const w = a.weekRank?.[k], f = k === "s" ? "" : "d";
    r[k] = { rt:a[f+"rt"] ?? 1000, mx:base[f+"rtx"], w:number(a[f+"rw"]), l:number(a[f+"rl"]),
      lv:w?.sea === a.rs ? w?.lv || 0 : 0, no:w?.sea === a.rs && w?.wk === wk ? w.no : 0 };
  }
  return { ...base, show:(a.titleShow || []).filter(k => own(a,k)).slice(0,3), drw:r.d.w, drl:r.d.l, r,
    lg:[0,100,250,450,700,1000,1400,1900,2500,3200,4000].findLastIndex(n => n <= Math.max(0,base.lp)),
    rec:["jump","wins","perfect","best","counter","rally","broken","cups"].map(k => number(p[k])),
    topCh:characters.map(k => [k,number(p[k])]).filter(x => x[1]).sort((x,y) => y[1]-x[1]).slice(0,3),
    bd:[base.tech,base.rk,base.sh,base.gt,base.hd],
    walk:(a.weekRank?.s?.h || []).slice(-16).map(([week,rt]) => [week,rt]) };
}
