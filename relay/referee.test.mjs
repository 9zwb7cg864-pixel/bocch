import test from "node:test";
import assert from "node:assert/strict";

import { ssAcct, refJoin, refSettle } from "./ss_acct.js";

let seq = 0;
async function fixture() {
  const rows = new Map(), env = { SS_REF: "1" };   // 審判を動かした時の決め方を調べる（本番はまだ止めている）
  let tail = Promise.resolve(), now = Math.floor(Date.parse("2026-12-19T20:00:00+09:00") / 1000) + (seq++) * 7200;
  const storage = {
    async get(k) { return structuredClone(rows.get(k)); },
    async put(k, v) { rows.set(k, structuredClone(v)); },
    async delete(k) { rows.delete(k); },
    async list() { return new Map(); },
    transaction(fn) {
      const p = tail.then(async () => {
        const before = new Map(rows);
        try { return await fn(storage); }
        catch (e) { rows.clear(); for (const [k, v] of before) rows.set(k, v); throw e; }
      });
      tail = p.catch(() => {});
      return p;
    }
  };
  // 1.0.6 のサーバー（12/21）：ランダム対戦は新しい調整の版（bv:1）だけ・ランク戦はレベル5から・試合の登録は組まれた2人（sqLast）だけ。
  // 本物の端末と同じ形にそろえる（このテストは組み合わせの手順ではなく、試合の後の決め方を調べる）
  const pairSeed = (id, op, m) => {
    const p = rows.get("sqLast:" + id), q = rows.get("sqLast:" + op);
    if (p && q && p.op === op && q.op === id && p.code === q.code) return;
    const code = "t" + String(m || "x").slice(0, 10), t = now;
    rows.set("sqLast:" + id, { code, cs: false, t, op }); rows.set("sqLast:" + op, { code, cs: false, t, op: id });
  };
  const adapt = (action, data) => {
    if ((action === "sq" || action === "dq") && data && data.bv === undefined && !data.x && !data.q) data = { ...data, bv: 1 };
    if ((action === "rstart" || (action === "rate" && !data?.solo)) && data?.id && data?.op && !rows.get("rf:" + data.m) && !rows.get("rm:" + data.m)) pairSeed(data.id, data.op, data.m);
    return data;
  };
  const post = async (action, data) => {
    data = adapt(action, data);
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const res = await ssAcct({ ctx: { storage }, env }, req, {}, action, now);
    const j = await res.json(); j._s = res.status; return j;
  };
  const user = async () => {
    const { id, sec } = await post("new", {});
    { const ac = rows.get("a:" + id); if (ac) { const pr = (() => { try { return JSON.parse(ac.p?.["ss-prof"] || "{}"); } catch { return {}; } })(); ac.p = { ...(ac.p || {}), "ss-prof": JSON.stringify({ ...pr, lv: Math.max(5, pr.lv | 0) }) }; } }
    const api = (action, data) => post(action, { id, sec, ...data });
    return { id, sec, api, hb: (m, s, extra = {}) => post("rhb", { m, id, sec, s, sv: 1, q: 1, ...extra }), rt: async () => (await api("me", {})).rt };
  };
  return { storage, env, user, rows, post, tick: s => { now += s; }, now: () => now };
}

import { start, point, timeout, alarm, receive, leave, fallback } from "./referee.js";

async function game(size = 2, versions = Array(size).fill(1)) {
  const f = await fixture(), users = [], queue = size === 4 ? "dq" : "sq";
  let match;
  for (const ref of versions) {
    const u = await f.user();
    users.push(u);
    match = (await u.api(queue, { v: 2, ref })).m;
  }
  assert.ok(match);
  const m = match.code;
  for (const u of users.slice(0, -1)) {
    const { m: got } = await u.api(queue, { v: 2, ref: versions[users.indexOf(u)] });
    assert.equal(got?.code, m);
    assert.equal(got.ref, match.ref);
  }
  const join = (u, key = m) => refJoin(f.storage, key, u.id, u.sec, f.now());
  const settle = (r, v = r.verdict) => refSettle(f.storage, r.m, r.s, v, {}, f.now());
  const teams = f.rows.get("refRoom:" + m)?.teams;
  const rate = id => f.rows.get("a:" + id)[size === 4 ? "drt" : "rt"] ?? 1000;
  if (!versions.every(Boolean)) {
    assert.ok(!match.ref && !teams);
    return { ...f, m, users, join, rate };
  }
  assert.equal(match.ref, 1);
  for (const u of users) assert.deepEqual(await join(u), teams);
  const r = start(m, teams, 0), ids = teams.flat();
  for (const id of ids) r.live[id] = { until: 60000 };
  async function check(expected, state = r) {
    const result = await settle(state);
    for (const id of ids) assert.equal(result[id].m, state.m);
    assert.deepEqual(ids.map(id => result[id].d), expected);
    assert.deepEqual(await settle(state, { win: 1 - state.verdict.win }), result);
    assert.deepEqual(ids.map(id => rate(id) - 1000), expected);
    for (const id of ids) assert.equal(f.rows.has("refActive:" + id), false);
  }
  return { ...f, m, users, r, teams, ids, check, join, settle, rate };
}

function vote(r, id, a, b, n = a + b) {
  const left = r.teams[0].includes(id);
  point(r, id, { n, s: left ? [a, b] : [b, a], sv: +left });
}
function score(r, a, b) {
  for (const id of r.teams.flat()) vote(r, id, a, b);
}
function play(r, path) {
  let [a, b] = r.s;
  for (const ch of path) { if (ch === "A") a++; else b++; score(r, a, b); }
}

for (const [name, path, win] of [
  ["通常", "A".repeat(11), 0], ["逆側の勝ち", "B".repeat(11), 1],
  ["デュース12対10", "AB".repeat(10) + "AA", 0],
  ["上限14対15", "AB".repeat(14) + "B", 1]
]) test(name + "・再送", async () => {
  const { r, check } = await game();
  play(r, path);
  assert.equal(r.n, path.length);
  assert.equal(r.verdict.win, win);
  await check(win ? [-16, 16] : [16, -16]);
});

for (const i of [0, 1]) test("最後の点の直後に" + (i ? "敗者" : "勝者") + "が抜ける", async () => {
  const { r, ids, check } = await game();
  play(r, "A".repeat(11));
  r.live[ids[i]].until = 15000;
  timeout(r, 30000);
  await check([16, -16]);
});

for (const seconds of [5, 14, 30]) test("片方が" + seconds + "秒切断", async () => {
  const { r, ids, check } = await game();
  play(r, "AA");
  r.live[ids[1]].until = 15000;
  timeout(r, seconds * 1000);
  assert.equal(!!r.verdict, seconds >= 15);
  if (!r.verdict) { r.live[ids[1]].until = 60000; play(r, "A".repeat(9)); }
  await check([16, -16]);
});

test("リード側が30秒切断しても減点しない", async () => {
  const { r, ids, check } = await game();
  play(r, "AA"); r.live[ids[0]].until = 15000;
  timeout(r, 30000);
  await check([0, 16]);
});

for (const n of [0, 1, 2]) test("同時切断・本日の保護済み" + n + "回", async () => {
  const { r, ids, check, rows, now } = await game();
  const d = new Date((now() + 32400) * 1000).toISOString().slice(0, 10);
  rows.get("a:" + ids[1]).dcp = { d, n };
  play(r, "ABA"); timeout(r, 60000);
  await check([16, n === 2 ? -16 : 0]);
});

test("同点で両方切断なら直前の得点側がサーブ権で勝ち", async () => {
  const { r, check } = await game();
  play(r, "AB"); timeout(r, 60000);
  await check([0, 16]);
});

test("虚偽・飛び番・古い点・異なる報告は確定しない", async () => {
  const { r, ids, check } = await game();
  vote(r, ids[0], 11, 0); vote(r, ids[1], 1, 0, 2);
  vote(r, ids[0], 1, 0); vote(r, ids[1], 0, 1);
  vote(r, "stranger", 1, 0);
  assert.equal(r.n, 0);
  vote(r, ids[1], 1, 0); vote(r, ids[1], 0, 1);
  assert.deepEqual(r.s, [1, 0]);
  play(r, "A".repeat(10)); await check([16, -16]);
});

test("2点目が先着し休眠復帰後に1点目が届く", async () => {
  const { r, check } = await game();
  score(r, 2, 0); assert.equal(r.n, 0);
  const back = structuredClone(r);
  score(back, 1, 0); assert.equal(back.n, 2);
  play(back, "A".repeat(9)); await check([16, -16], back);
});

test("認証・別の部屋・重複入室・再戦・古い結果", async () => {
  const { r, users, user, join, m, rows, teams, settle, check, rate, ids } = await game();
  assert.equal(await join(await user()), null);
  assert.equal(await join({ ...users[0], sec: "invalid" }), null);
  assert.equal(await join(users[0], m + "r1"), null);
  rows.set("refRoom:s123456789", rows.get("refRoom:" + m));
  assert.equal(await join(users[0], "s123456789"), null);
  assert.equal((await users[0].api("sq", { v: 2, ref: 1 })).w, 0);
  for (const action of ["rstart", "rate", "rff"]) assert.equal((await users[0].api(action, { m, op: users[1].id, win: true })).err, "ref");
  play(r, "A".repeat(11)); await check([16, -16]);
  assert.deepEqual(await join(users[0], m + "r1"), teams);
  const again = start(m + "r1", teams, 0);
  play(again, "B".repeat(11)); await settle(again);
  const rates = ids.map(rate); assert.ok(rates[0] < 1016 && rates[1] > 984);
  await settle(r); assert.deepEqual(ids.map(rate), rates);
});

for (const versions of [[1,0], [0,1], [0,0]]) test("旧版を含む組み合わせ " + versions, async () => {
  const { users: [a,b], m, join, rows, now, rate } = await game(2, versions);
  assert.equal(await join(a), null);
  rows.set("hs:" + m, { [b.id]: { s: [8,11], verified:true } });
  rows.set("rm:" + m, { id: b.id, op: a.id, win: true, t: now() });
  for (let i=0;i<2;i++) { const jj = await a.api("rate", { m, op:b.id, win:false }); assert.equal(jj.d, 0, JSON.stringify(jj).slice(0,200)); }
  assert.deepEqual([rate(a.id),rate(b.id)], [1000,1016]);
  assert.equal(rows.get("a:" + b.id).rw, 1);
});

for (const [name, gone, expected] of [
  ["通常", [], [16,16,-16,-16]],
  ["1人", [2], [16,16,-16,-16]],
  ["同じ側の2人", [2,3], [16,16,-16,-16]],
  ["両側の2人", [1,2], [16,16,0,0]],
  ["ホスト", [0], [-16,0,16,16]],
  ["リード中のホスト", [0], [0,0,16,16]]
]) test("ダブルス・" + name, async () => {
  const { r, ids, check, users, m } = await game(4);
  for (const action of ["rate2","dqff"]) assert.equal((await users[0].api(action, { code:m, win:true })).err,"ref");
  play(r, name === "ホスト" ? "BB" : "AA");
  for (const i of gone) r.live[ids[i]].until = 15000;
  if (gone.length) timeout(r, 30000); else play(r, "A".repeat(9));
  await check(expected);
});

// 実際の WebSocket ハンドラを通す。再起動時に引き継ぐのは storage と添付情報だけ。
async function sockets(count=2) {
  const g = await game(), { m, join, users, settle, ids } = g;
  let state, next;
  const storage = {
    async get() { return structuredClone(state); },
    async put(k, v) { assert.equal(k, "ref"); state = structuredClone(v); },
    async setAlarm(t) { next = t; },
    async getAlarm() { return next; },
    async deleteAlarm() { next = null; }
  };
  const connections = [];
  const rpc = {
    refJoin: (key, id, sec) => join({id,sec}, key),
    refSettle: (m,s,verdict) => settle({m,s,verdict})
  };
  const wake = () => ({
    ctx: { storage, getWebSockets: () => connections },
    env: { TOPIC: { idFromName: x => x, get: x => { assert.equal(x,"ss-v1-acct"); return rpc; } } }
  });
  const send = (ws, b) => receive(wake(), ws, JSON.stringify({ m, ...b }));
  const connect = async u => {
    let a = { ref:m, key:crypto.randomUUID() };
    const ws = {
      readyState:1, out:[],
      deserializeAttachment: () => structuredClone(a),
      serializeAttachment: v => { a = structuredClone(v); },
      send(t) { this.out.push(JSON.parse(t)); },
      close() { this.readyState = 3; }
    };
    connections.push(ws);
    await send(ws, { id:u.id, sec:u.sec });
    return ws;
  };
  for (const id of ids.slice(0,count)) await connect(users.find(u => u.id === id));
  g.env.TOPIC = { idFromName: x=>x, get: key=>{
    assert.equal(key, "ss-v1-ref:" + m);
    return {refFallback: (key,teams)=>fallback(wake().ctx,key,teams)};
  } };
  const finish = async () => {
    for (let n=1;n<=11;n++) {
      await send(connections[0], {n,s:[n,0],sv:1});
      await send(connections[1], {n,s:[0,n],sv:0});
    }
    assert.ok(state.verdict.finish && next);
  };
  return { ...g, wake, rpc, connections, send, connect, finish, next:()=>next, state:()=>state };
}

for (const mode of ["10秒停止","保存前エラー","保存後に応答消失"]) test("アカウント側の" + mode + "・復帰と再送", async t => {
  t.mock.timers.enable({ apis:["Date"], now: Date.now() });
  const g = await sockets();
  await g.finish();
  const settle = g.rpc.refSettle;
  let release;
  g.rpc.refSettle = async (...args) => {
    if (mode === "10秒停止") {
      await new Promise(resolve => { release = resolve; });
      return settle(...args);
    }
    if (mode === "保存後に応答消失") await settle(...args);
    throw Error("unavailable");
  };
  const attempt = alarm(g.wake());
  if (mode === "10秒停止") {
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(10000);
    assert.deepEqual(g.ids.map(g.rate), [1000,1000]);
    await leave(g.wake().ctx, g.connections[0].deserializeAttachment());
    release();
  }
  await attempt;
  if (mode !== "10秒停止") {
    assert.ok(g.next() > Date.now());
    assert.equal(g.state().result, undefined);
    t.mock.timers.tick(3000);
  }
  g.rpc.refSettle = settle;
  await alarm(g.wake());
  await alarm(g.wake());
  assert.equal(g.next(), null);
  assert.deepEqual(g.connections.map(ws=>ws.out.at(-1).d), [16,-16]);
  assert.deepEqual(g.ids.map(g.rate), [1016,984]);
});

test("休眠後の再接続・古いソケットの切断・別番号の送信", async t => {
  t.mock.timers.enable({apis:["Date"],now:Date.now()});
  const g = await sockets(), [a,b] = g.connections;
  await g.send(a, {m:g.m+"r1",n:1,s:[1,0],sv:1});
  await g.send(b, {n:1,s:[0,1],sv:0});
  assert.equal(g.state().n,0);
  await leave(g.wake().ctx,a.deserializeAttachment());
  t.mock.timers.tick(14000);
  const again = await g.connect(g.users.find(u=>u.id===g.ids[0]));
  await leave(g.wake().ctx,a.deserializeAttachment());
  await g.send(a,{n:1,s:[1,0],sv:1});
  assert.equal(g.state().n,0);
  await g.send(again,{n:1,s:[1,0],sv:1});
  assert.equal(g.state().n,1);
  await leave(g.wake().ctx,b.deserializeAttachment());
  t.mock.timers.tick(15000);
  await alarm(g.wake());
  assert.deepEqual(g.ids.map(g.rate),[1016,984]);
});

test("4人のうち1人の点が違うと全員一致した所まで", async () => {
  const { r,ids,check } = await game(4);
  play(r,"AB");
  for (const id of ids.slice(0,3)) vote(r,id,2,1);
  vote(r,ids[3],1,2);
  assert.deepEqual(r.s,[1,1]);
  timeout(r,60000);
  await check([0,0,0,0]);
});

test("旧版ダブルスのホストがリード中に切断", async () => {
  const { users, m, rate, tick } = await game(4,[1,1,1,0]);
  await users[0].hb(m,[5,2]); tick(14);
  await users[2].hb(m,[2,5]);
  for (let i=0;i<2;i++) await users[2].api("dqff",{code:m});
  assert.deepEqual(users.map(u=>rate(u.id)),[1000,1000,1016,1016]);
});

test("旧版の保護でも勝ち側の勝ち数と加点を残す", async () => {
  const { users:[a,b], m, rows, rate, now } = await game(2,[0,0]);
  await a.hb(m,[11,8]); await b.hb(m,[8,11]);
  rows.set("rm:" + m,{ id:b.id, op:a.id, win:true, t:now() });
  for (let i=0;i<2;i++) assert.equal((await a.api("rate",{m,op:b.id,win:false})).d,0);
  assert.deepEqual([rate(a.id),rate(b.id)],[1000,1016]);
  assert.equal(rows.get("a:"+b.id).rw,1);
});

test("審判の入室がそろわない時は減点せず予約を解放", async () => {
  const { r, ids, settle, rows, m, rate } = await game();
  delete r.live[ids[0]];
  timeout(r,60000);
  const result = await settle(r);
  assert.ok(result[ids[0]].legacy && rows.get("refMatch:" + m).legacy);
  assert.deepEqual(ids.map(rate),[1000,1000]);
  for (const id of ids) assert.equal(rows.has("refActive:" + id),false);
});

test("4人が一致した勝ち点は逆の切断判定でも保護", async () => {
  const { r, check } = await game(4);
  play(r,"A".repeat(11));
  r.verdict = { win:1, host:true };
  await check([16,16,-16,-16]);
});

test("両方の切断通知にずれがあっても最初の通知だけで決めない", async () => {
  const { r, ids, check } = await game();
  play(r,"AA");
  r.live[ids[0]] = { closed:true, until:15000 };
  r.live[ids[1]] = { closed:true, until:15100 };
  timeout(r,15000);
  assert.equal(r.verdict,undefined);
  timeout(r,15100);
  await check([16,0]);
});

test("単独申告ではレートを動かさない（12/21、1.0.6：二重に数えないため）", async () => {
  const { users:[a], m, rate } = await game(2,[0,1]);
  await a.hb(m,[10,0]);
  assert.equal((await a.api("rate",{m,solo:1,win:false})).d,0);
  assert.equal(rate(a.id),1000);
});

function bothEnd(r) {
  for (const id of r.teams.flat()) r.ended[id] = 1000;
  timeout(r,15999);
  assert.equal(r.verdict,undefined);
  timeout(r,16000);
}

for (const who of [0,1]) test((who ? "負け側" : "リード側") + "が5対3から止めて相手が11点、両方終了", async () => {
  const { r, ids, check, rows, m } = await game();
  play(r,"AAAAABBB");
  if (!who) for (let b=4;b<=11;b++) vote(r,ids[1],5,b);
  else for (let a=6;a<=11;a++) vote(r,ids[0],a,3);
  bothEnd(r);
  assert.deepEqual(r.s,[5,3]);
  await check([0,0]);
  const x = rows.get("refMatch:" + m);
  assert.deepEqual(x.dispute.missing,[ids[who]]);
  assert.equal(x.finish,false);
  for (const id of ids) {
    assert.equal(x.result[id].win,false);
    assert.equal(x.result[id].prot,true);
    const a=rows.get("a:"+id);
    assert.equal((a.rw|0)+(a.rl|0),0);
  }
  assert.equal([...rows].find(([k])=>k.startsWith("ffs:"))[1].ref_stopped,1);
});

test("一度食い違ったまま終了しても凍結したリードで勝ちを付けない", async () => {
  const { r, ids, check, rows, m } = await game();
  play(r,"AAB");
  vote(r,ids[0],3,1); vote(r,ids[1],2,2);
  bothEnd(r);
  await check([0,0]);
  assert.deepEqual(rows.get("refMatch:"+m).dispute.conflict,ids);
  for (const id of ids) {
    const a = rows.get("a:"+id);
    assert.equal((a.rw|0)+(a.rl|0),0);
  }
  assert.equal([...rows].find(([k])=>k.startsWith("ffs:"))[1].ref_conflict,1);
});

for (const path of ["","BA","AB".repeat(10)]) test("同点の両方終了でサーブ権を採用 "+path.length+"点",async()=>{
  const { r,check } = await game();
  play(r,path); bothEnd(r);
  await check(path.endsWith("B")?[0,16]:[16,0]);
});

for (const count of [0,1]) test("入室"+count+"人、10秒後に同じ番号で旧方式に戻り1回決着", async () => {
  const g = await sockets(count), { users:[a,b], m, rate, tick, rows } = g;
  if (count) assert.equal(g.connections[0].out.at(-1).waiting,true);
  assert.equal((await a.api("refFallback",{m})).wait,1);
  tick(10);
  for (const u of [a,b]) assert.equal((await u.api("refFallback",{m})).legacy,true);
  assert.equal(await g.join(a),null);
  await alarm(g.wake());
  if (count) assert.equal(g.connections[0].out.at(-1).legacy,true);
  assert.equal((await a.api("rstart",{m,op:b.id})).ok,1);
  assert.equal((await b.api("rstart",{m,op:a.id})).ok,1);
  await a.hb(m,[11,3]); await b.hb(m,[3,11]);
  const pending = a.api("rate",{m,op:b.id,win:true});
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal((await b.api("rate",{m,op:a.id,win:false})).d,-16);
  assert.equal((await pending).d,16);
  assert.equal((await a.api("rate",{m,op:b.id,win:true})).d,16);
  assert.deepEqual([rate(a.id),rate(b.id)],[1016,984]);
  assert.equal(rows.get("a:"+a.id).rw,1);
  assert.equal(rows.get("a:"+b.id).rl,1);
  assert.ok(await g.join(a,m+"r1"));
});

test("全員入室後に旧方式へ戻せない",async()=>{
  const g = await sockets();
  g.tick(10);
  const [a,b]=g.users, m=g.m;
  assert.ok(g.connections.every(ws=>ws.out.at(-1).ready));
  assert.equal((await a.api("refFallback",{m})).legacy,false);
  assert.equal((await b.api("rate",{m,op:a.id,win:true})).err,"ref");
  await g.finish(); await alarm(g.wake());
  assert.deepEqual(g.ids.map(g.rate),[1016,984]);
});

test("旧方式に切替後の途中抜け、関係者以外と二重申告は拒否",async()=>{
  const g=await sockets(1), {users:[a,b],m,tick,rate}=g;
  const outsider=await g.user();
  tick(10);
  assert.equal((await outsider.api("refFallback",{m}))._s,403);
  assert.equal((await a.api("refFallback",{m})).legacy,true);
  assert.equal((await outsider.hb(m,[10,0])).err,"ref");
  assert.equal((await a.api("rstart",{m,op:outsider.id})).err,"ref");
  assert.equal((await a.api("rate",{m,solo:1,win:true})).err,"ref");
  await a.api("rstart",{m,op:b.id});
  await b.api("rstart",{m,op:a.id});
  await a.hb(m,[4,1]); await b.hb(m,[1,4]);
  for(let i=0;i<3;i++){tick(5);await a.hb(m,[4,1]);}
  assert.equal((await a.api("rff",{m,sc:[4,1]})).d,16);
  assert.equal((await b.api("rate",{m,op:a.id,win:true})).d,-16);
  assert.deepEqual([rate(a.id),rate(b.id)],[1016,984]);
});

test("ダブルスの未入室は同じ番号のrate2だけを許可",async()=>{
  const {users,ids,r,settle,m,rate}=await game(4);
  delete r.live[ids[2]];
  timeout(r,60000);
  await settle(r);
  assert.equal((await users[0].api("rate2",{code:m,n:1,win:true})).err,"ref");
  assert.equal((await users[0].api("rate2",{code:m,win:true})).wait,1);
  assert.equal((await users[2].api("rate2",{code:m,win:false})).d,-16);
  await settle(r);
  assert.deepEqual(ids.map(rate),[1016,1016,984,984]);
});

test("送信した側だけが切れても未送信側が接続中なら両者に勝ちを付けない",async()=>{
  const {r,ids,check}=await game();
  play(r,"AA");
  vote(r,ids[1],2,1);
  r.live[ids[1]].until=15000;
  timeout(r,30000);
  await check([0,0]);
});

for (const closeFirst of [false, true]) test(closeFirst
  ? "9対10で敗者が即座に閉じ、切断通知の後に勝者の11点目が到着"
  : "9対10で敗者が最後の点を送らず、勝者の11点目の後に閉じる", async t => {
  t.mock.timers.enable({apis:["Date"],now:Date.now()});
  const g = await sockets(), [loser,winner] = g.connections;
  let a=0,b=0;
  for (const side of "AB".repeat(9)+"B") {
    if (side==="A") a++; else b++;
    await g.send(loser,{n:a+b,s:[a,b],sv:+(side==="A")});
    await g.send(winner,{n:a+b,s:[b,a],sv:+(side==="B")});
  }
  const close = () => leave(g.wake().ctx,loser.deserializeAttachment());
  if (closeFirst) await close();
  await g.send(winner,{n:20,s:[11,9],sv:1});
  if (!closeFirst) await close();
  await g.send(winner,{end:1});
  assert.equal(g.state().verdict,undefined);
  t.mock.timers.tick(15000);
  await alarm(g.wake());
  await alarm(g.wake());
  const x=g.rows.get("refMatch:"+g.m);
  assert.deepEqual(x.s,[9,10]);
  assert.equal(x.finish,false);
  assert.deepEqual(x.dispute.missing,[g.ids[0]]);
  assert.deepEqual(g.ids.map(g.rate),[984,1016]);
  assert.equal(g.rows.get("a:"+g.ids[0]).rl,1);
  assert.equal(g.rows.get("a:"+g.ids[1]).rw,1);
  assert.equal(winner.out.at(-1).d,16);
});

test("未送信と得点の不一致が両方残れば不一致を優先",async()=>{
  const {r,ids,check}=await game();
  play(r,"AAB");
  vote(r,ids[0],3,1);
  vote(r,ids[1],2,2);
  vote(r,ids[0],4,1);
  bothEnd(r);
  await check([0,0]);
});

test("飛び番の11点目だけでは未送信勝ちにならない",async()=>{
  const {r,ids,check}=await game();
  play(r,"AB");
  vote(r,ids[0],11,1);
  bothEnd(r);
  await check([0,0]);
});

test("同点で次の1点を送らず途絶えた側は通常の負け。保護回数は消費しない",async()=>{
  const {r,ids,check,rows}=await game();
  play(r,"AB".repeat(10));
  vote(r,ids[0],11,10);
  r.live[ids[1]].until=15000;
  timeout(r,30000);
  await check([16,-16]);
  assert.equal(rows.get("a:"+ids[1]).dcp,undefined);
});

test("ダブルスの最終点を送らず途絶えたチームは負け",async()=>{
  const {r,teams,check}=await game(4);
  play(r,"AB".repeat(9)+"A");
  for(const id of teams[0]) vote(r,id,11,9);
  for(const id of teams[1]) r.live[id].until=15000;
  timeout(r,30000);
  await check([16,16,-16,-16]);
});

const dayOf = g => new Date((g.now()+32400)*1000).toISOString().slice(0,10);

test("終了直前の単独票で逆転できない。終了通知済みなら後で切れても勝ちなし",async()=>{
  const g=await game(), {r,ids,check}=g;
  play(r,"AB".repeat(9)+"A");
  vote(r,ids[1],10,10);
  r.ended[ids[0]]=1000;
  r.ended[ids[1]]=2000;
  r.live[ids[0]]={until:16000,closed:true};
  timeout(r,17000);
  assert.equal(r.verdict.ambiguous,undefined);
  await check([0,0]);
});

test("未送信のリード側が終了通知なしで切断。相手は加点し、日別の不一致に数えない",async()=>{
  const g=await game(), {r,ids,rows,check}=g;
  play(r,"AA");
  vote(r,ids[1],2,1);
  r.live[ids[0]]={until:15000,closed:true};
  timeout(r,30000);
  await check([0,16]);
  assert.equal(rows.get("a:"+ids[1]).rw,1);
  for(const id of ids) assert.ok(!rows.has("refDispute:"+dayOf(g)+":"+id));
});

test("相手を変えて片側票と不一致を日別に合算。3回目以降は負け、再送は一度、翌日はリセット",async()=>{
  const g=await game(), {rows,ids:[id],settle}=g;
  for(let i=1;i<=5;i++) {
    if(i===5) g.tick(86400);
    const day=dayOf(g), other=(await g.user()).id, m="s12345678"+i;
    const teams=[[id],[other]], r=start(m,teams,0);
    rows.set("refRoom:"+m,{teams,t:g.now()});
    rows.set("refMatch:"+m,{t:g.now()});
    for(const k of [id,other]) r.live[k]={until:60000};
    play(r,"AAB");
    vote(r,id,3,1);
    if(i%2) vote(r,other,2,2);
    bothEnd(r);
    const [out,again]=await Promise.all([settle(r),settle(r)]);
    assert.deepEqual(out,again);
    const count=i===5?1:i;
    assert.equal(rows.get("refDispute:"+day+":"+id),count);
    assert.equal(rows.get("refDispute:"+day+":"+other),1);
    const f=rows.get("ffs:"+day);
    assert.equal(f.ref_dispute,count);
    assert.equal(f.ref_dispute_loss|0,Math.max(0,count-2));
    if(count>=3) {
      assert.ok(out[id].d<0 && out[other].d>0);
      assert.equal(rows.get("a:"+other).rw,1);
      assert.equal(rows.get("a:"+id).rl,count-2);
    } else assert.deepEqual([out[id].d,out[other].d],[0,0]);
  }
});

for(const both of [false,true]) test("ダブルスで"+(both?"両側が3回目なら双方勝ちなし":"片側の1人が3回目ならチーム負け"),async()=>{
  const g=await game(4), {r,ids,rows,check}=g;
  const prefix="refDispute:"+dayOf(g)+":";
  for(const i of both?[0,3]:[3]) rows.set(prefix+ids[i],2);
  for(const id of r.teams[0]) vote(r,id,1,0);
  bothEnd(r);
  await check(both?[0,0,0,0]:[16,16,-16,-16]);
  assert.deepEqual(ids.map(id=>rows.get(prefix+id)),[both?3:1,1,1,3]);
});

async function endGame(t) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const g = await sockets(), [a, b] = g.connections;
  for (let n = 1; n <= 19; n++) {
    const x = Math.ceil(n / 2), y = Math.floor(n / 2);
    await g.send(a, { n, s: [x, y], sv: n % 2 });
    await g.send(b, { n, s: [y, x], sv: 1 - n % 2 });
  }
  assert.deepEqual(g.state().s, [10, 9]);
  return g;
}

async function checkEnd(g, t, finish) {
  t.mock.timers.tick(15000);
  await alarm(g.wake());
  await alarm(g.wake());
  const record = g.rows.get("refMatch:" + g.m);
  assert.equal(record.finish, finish);
  assert.deepEqual(record.s, finish ? [11, 9] : [10, 9]);
  assert.deepEqual(g.ids.map(g.rate), [1016, 984]);
  const [winner, loser] = g.ids.map(id => g.rows.get("a:" + id));
  assert.equal(winner.rw, 1);
  assert.equal(loser.rl, 1);
  assert.equal(loser.dcp, undefined);
  assert.equal(record.result[loser.id].prot, false);
}

for (const lastN of [19, 29, undefined]) test("両方終了後の架空の次の点で勝ちも保護も取れない・終了番号 " + (lastN ?? "なし"), async t => {
  const g = await endGame(t), [a, b] = g.connections;
  await g.send(a, { end: 1, lastN: 19 });
  await g.send(b, { end: 1, lastN });
  t.mock.timers.tick(1000);
  await g.send(b, { n: 20, s: [10, 10], sv: 1 });
  assert.deepEqual(g.state().pending, {});
  await checkEnd(g, t, false);
});

test("再接続・終了の再送で最初の終了番号を増やせない", async t => {
  const g = await endGame(t), [a, b] = g.connections;
  await g.send(a, { end: 1, lastN: 19 });
  await g.send(b, { end: 1, lastN: 19 });
  const again = await g.connect(g.users.find(u => u.id === g.ids[1]));
  await g.send(again, { end: 1, lastN: 20 });
  await g.send(again, { n: 20, s: [10, 10], sv: 1 });
  assert.equal(g.state().endN[g.ids[1]], 19);
  assert.equal(g.state().late, undefined);
  await checkEnd(g, t, false);
});

for (const bothLate of [false, true]) test("終了前の正しい11点目が終了通知の後に届く・" + (bothLate ? "両方遅着" : "勝者だけ遅着"), async t => {
  const g = await endGame(t), [a, b] = g.connections;
  const last = { n: 20, s: [9, 11], sv: 0 };
  if (!bothLate) await g.send(b, last);
  await g.send(a, { end: 1, lastN: 20 });
  await g.send(b, { end: 1, lastN: 20 });
  t.mock.timers.tick(14000);
  await g.send(a, { n: 20, s: [11, 9], sv: 1 });
  if (bothLate) await g.send(b, last);
  assert.equal(g.state().verdict.finish, true);
  await checkEnd(g, t, true);
});

test("終了後の偽の点で終了前の相手の11点目を食い違いにできない", async t => {
  const g = await endGame(t), [a, b] = g.connections;
  await g.send(a, { n: 20, s: [11, 9], sv: 1 });
  await g.send(a, { end: 1, lastN: 20 });
  await g.send(b, { end: 1, lastN: 20 });
  await g.send(b, { n: 20, s: [10, 10], sv: 1 });
  await checkEnd(g, t, false);
});

// 12/21：本番は審判を止めている（Worker に SS_REF がない）。審判に対応したアプリ同士でも、審判の部屋は作らず、ふつうの決め方で組む
for (const size of [2, 4]) test("審判を止めている時は審判を通さない " + size + "人", async () => {
  const f = await fixture(), q = size === 4 ? "dq" : "sq", users = [];
  delete f.env.SS_REF;
  let match;
  for (let i = 0; i < size; i++) { const u = await f.user(); users.push(u); match = (await u.api(q, { v: 2, ref: 1 })).m; }
  assert.ok(match, "組まれる");
  const code = match.code ?? match.match?.code;
  assert.ok(code);
  assert.equal(match.ref ?? match.match?.ref, undefined);
  assert.equal(f.rows.get("refRoom:" + code), undefined);
  for (const u of users.slice(0, -1)) { const { m } = await u.api(q, { v: 2, ref: 1 }); assert.equal(m?.ref ?? m?.match?.ref, undefined); }
});

// 12/21：審判の試合にも、調整の後の5試合のランク保護をかける（ふつうの決め方と同じ：試合の始まりが調整より後なら、勝った側も負けた側も1試合ずつ数える）
for (const size of [2, 4]) test("審判の試合のランク保護（5試合まで）" + size + "人", async () => {
  const g = await game(size), { r, ids, rows, storage, teams } = g;
  const env = { SS_TEST_NOW: "1", SS_TEST_PROTECT_FROM: String(r.t ?? g.now() - 600) };
  const x0 = rows.get("refMatch:" + r.m); env.SS_TEST_PROTECT_FROM = String(x0.t - 1);
  play(r, "A".repeat(11));
  const res = await refSettle(storage, r.m, r.s, r.verdict, env, g.now());
  const W = teams[0], L = teams[1], rt = size === 4 ? "drt" : "rt", kind = size === 4 ? "d" : "s";
  for (const id of W) { assert.ok(res[id].d > 0); assert.equal(rows.get("a:" + id).rateGuard[kind], 1); }
  const rl = size === 4 ? "drl" : "rl";
  for (const id of L) { assert.equal(res[id].d, 0); assert.equal(res[id].pg, 1); assert.equal(rows.get("a:" + id)[rt] ?? 1000, 1000); assert.equal(rows.get("a:" + id).rateGuard[kind], 1); assert.equal(rows.get("a:" + id)[rl], 1); }   // 守った負けも負けの数に入る（ふつうの決め方と同じ）
  assert.equal(rows.get("matchCounts").ranked, 1);
  // 再送しても数え直さない
  const again = await refSettle(storage, r.m, r.s, r.verdict, env, g.now());
  assert.deepEqual(again, res);
  for (const id of L) assert.equal(rows.get("a:" + id).rateGuard[kind], 1);
  assert.equal(rows.get("matchCounts").ranked, 1);
});

test("審判の試合のランク保護は5試合を使い切ったら効かない", async () => {
  const g = await game(), { r, teams, rows, storage } = g, L = teams[1][0];
  const x0 = rows.get("refMatch:" + r.m), from = x0.t - 1;
  const a = rows.get("a:" + L); a.rateGuard = { from, s: 5, d: 0 }; rows.set("a:" + L, a);
  play(r, "A".repeat(11));
  const res = await refSettle(storage, r.m, r.s, r.verdict, { SS_TEST_NOW: "1", SS_TEST_PROTECT_FROM: String(from) }, g.now());
  assert.ok(res[L].d < 0); assert.equal(res[L].pg, undefined);
});

test("調整より前に始まった審判の試合はランク保護の対象にしない", async () => {
  const g = await game(), { r, teams, rows, storage } = g, L = teams[1][0];
  const x0 = rows.get("refMatch:" + r.m);
  play(r, "A".repeat(11));
  const res = await refSettle(storage, r.m, r.s, r.verdict, { SS_TEST_NOW: "1", SS_TEST_PROTECT_FROM: String(x0.t + 10) }, g.now());
  assert.ok(res[L].d < 0); assert.equal(rows.get("a:" + L).rateGuard, undefined);
});

test("審判のあいまいな負け：ランク保護の枠と日2回の免除を両方使う（ふつうの決め方 rff と同じ）", async () => {
  const g = await game(), { r, teams, rows, storage } = g, L = teams[1][0];
  const x0 = rows.get("refMatch:" + r.m), from = x0.t - 1;
  play(r, "AAAAA");
  const verdict = { win: 0, ambiguous: true };
  const res = await refSettle(storage, r.m, r.s, verdict, { SS_TEST_NOW: "1", SS_TEST_PROTECT_FROM: String(from) }, g.now());
  const a = rows.get("a:" + L);
  assert.equal(res[L].d, 0);
  assert.equal(a.rateGuard.s, 1);
  assert.equal(a.dcp.n, 1);
  assert.equal(a.rl | 0, 0);   // 免除で守った負けは負けの数に入れない
});
