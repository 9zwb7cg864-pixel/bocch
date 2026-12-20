import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, costumeTenCount, consumeCostumeTen } from "./ss_acct.js";
import { digest } from "./security.js";
import { START, END, SALE } from "./xmas.js";

const day = 86400, cutoff = Date.parse("2027-02-01T00:00:00+09:00") / 1000;
const prof = a => JSON.parse(a.p["ss-prof"]);
const snap = p => ({ "ss-prof": JSON.stringify(p) });

// リクエストの度に保存から読み直す。書き込みはトランザクションごとに一括反映。
async function fixture() {
  let rows = new Map(), tail = Promise.resolve();
  const store = map => ({
    async get(k) { return structuredClone(Array.isArray(k) ? new Map(k.filter(i => map.has(i)).map(i => [i, map.get(i)])) : map.get(k)); },
    async put(k, v) { map.set(k, structuredClone(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix }) { return structuredClone(new Map([...map].filter(([k]) => k.startsWith(prefix)))); }
  });
  const st = {
    get: k => store(rows).get(k), put: (k, v) => store(rows).put(k, v), delete: k => store(rows).delete(k), list: o => store(rows).list(o),
    transaction(fn) {
      const result = tail.then(async () => {
        const draft = structuredClone(rows), out = await fn(store(draft));
        rows = draft;
        return out;
      });
      tail = result.catch(() => {});
      return result;
    }
  };
  const code = crypto.randomUUID(), env = { OWNER_HASH: await digest("ss-owner:" + code) };
  const obj = { env, ctx: { storage: st }, passStatus: async req => req.headers.get("X-Pass") === code ? 200 : 401 };
  async function post(action, data, t = START, status = 200, headers = {}) {
    const req = new Request("https://local.invalid/", { method: "POST", headers, body: JSON.stringify(data) });
    const res = await ssAcct(obj, req, {}, action, t);
    const j = await res.json();
    assert.ok([].concat(status).includes(res.status), action + " " + res.status + " " + (j.err || ""));
    return j;
  }
  async function user(t = START - 60) {
    const { id, sec } = await post("new", {}, t);
    const read = () => st.get("a:" + id);
    const update = async fields => st.put("a:" + id, { ...await read(), ...fields });
    const api = (action, data, ...args) => post(action, { id, sec, ...data }, ...args);
    return { id, read, update, api };
  }
  return { user, st, post, code, env, stats: () => post("xstats", {}, START, 200, { "X-Pass": code }) };
}

test("JST 8日間。日付偽装・同時アクセス・飛び日・期間外", async () => {
  const f = await fixture(), u = await f.user();
  assert.equal(START, Date.parse("2026-12-18T15:00:00Z") / 1000);
  assert.equal(END, Date.parse("2026-12-26T15:00:00Z") / 1000);
  assert.equal((await u.api("me", { tnow: START }, START - 1)).xmas.active, false);
  const gifts = [[300,0,0,0],[300,1,0,0],[800,1,0,0],[800,2,0,0],[1600,2,0,0],[1600,2,40,0],[1600,2,40,1],[2600,2,40,1]];
  for (let i = 0; i < gifts.length; i++) {
    const t = START + day * i;
    await Promise.all([u.api("me", {}, t), u.api("me", { tnow: t + day }, t)]);
    const a = await u.api("me", {}, t + day - 1);
    assert.equal(a.xmas.days.length, i + 1);
    assert.deepEqual([prof(a).coin, a.gtk, a.gem - 60, a.ctk10], gifts[i]);
  }
  assert.equal((await u.api("me", {}, END)).xmas.active, false);
  const v = await f.user(START + 2 * day);
  assert.equal(prof(await v.read()).coin, 500);
  assert.deepEqual((await v.api("me", { day: 20 }, START + 6 * day)).xmas.days, ["2026-12-21", "2026-12-25"]);
  assert.deepEqual(Object.values((await f.stats()).days), [1,1,2,1,1,1,2,1]);
  await f.post("xstats", {}, START, 401);
});

test("旧アプリの起動・保存・2台の土台。付与分の再加算と古い上書きを防ぐ", async () => {
  const f = await fixture(), u = await f.user();
  const headers = { Origin: "capacitor://localhost" }, p = { coin: 80, games: 2, lv: 1, xp: 2 };
  await u.api("save", { p: snap(p), dv: "one" }, START - 5);
  assert.equal((await u.api("me", {}, START, 200, headers)).xmas.days.length, 0);
  const j = await u.api("me", { nm: "テスト" }, START, 200, headers);
  assert.equal(j.bn[0].id, "xm26d19");
  assert.equal(prof(j).coin, 380);
  assert.equal(j.xc, undefined);
  await u.api("save", { p: snap({ ...p, coin: 100 }), bs: snap(p), dv: "one", bq: 1, nq: 2 });
  assert.equal(prof(await u.read()).coin, 400);
  await u.api("save", { p: snap({ ...prof(j), coin: 390 }), bs: snap(p), dv: "two", bq: 1, nq: 2 });
  assert.equal(prof(await u.read()).coin, 410);
  await u.api("save", { p: snap(p), dv: "one", force: 1 });
  assert.equal(prof(await u.read()).coin, 410);
  await u.api("save", { dv: "one", p: snap({ ...p, ctk10: 999, titles: ["holyNight"], xm26: { flakes: 100 } }) });
  const saved = await u.api("me", {});
  assert.deepEqual([saved.title, saved.ctk10, saved.xmas.flakes], ["", 0, 0]);
});

test("試験時計は環境・本人・持ち主を確認。ほかのアカウントや通常の時刻は動かさない", async () => {
  const { user, env, code } = await fixture(), a = await user(), b = await user(), t = START - 600;
  const opt = { code, at: START + 6 * day };
  await a.api("oxmas", opt, t, 403);
  env.SS_TEST_NOW = "1";
  await a.api("oxmas", { ...opt, sec: "wrong" }, t, 401);
  await a.api("oxmas", { ...opt, code: "wrong" }, t, 403);
  assert.equal((await a.api("me", { tnow: START }, t)).xmas.active, false);
  await a.api("oxmas", opt, t);
  const v = await a.api("me", {}, t);
  assert.deepEqual([v.xmas.day, v.ctk10], [25, 1]);
  assert.equal((await b.api("me", {}, t)).xmas.active, false);
  assert.equal((await a.api("me", {}, t + 7200)).xmas.day, 19);
  await a.api("oxmas", { code, at: null }, t);
  assert.equal((await a.api("me", {}, t)).xmas.active, false);
});

test("衣装10連券は1枚ずつ消費。失敗時はロールバック", async () => {
  const { user, st } = await fixture(), a = await user(START + 6 * day);
  const use = fail => st.transaction(async tx => {
    const row = await tx.get("a:" + a.id);
    if (!consumeCostumeTen(row)) return false;
    await tx.put("a:" + a.id, row);
    if (fail) throw Error("rollback");
    return true;
  });
  await assert.rejects(use(true));
  assert.equal(costumeTenCount(await a.read()), 1);
  assert.deepEqual(await Promise.all([use(false), use(false)]), [true, false]);
  assert.equal((await a.api("me", {}, END)).ctk10, 0);
});

test("8品だけ384。価格偽装・重複・残高不足・旧版・期限", async () => {
  const f = await fixture(), u = await f.user();
  const opt = { kind: "sh", k: "18", xmas: 1, price: 1, cost: -100, gem: 9000 };
  await u.api("buy", opt, START - 1, 410);
  await u.api("buy", opt, START, 402);
  await u.update({ gem: 10000 });
  await u.api("buy", { ...opt, k: "17" }, START, 400);
  await u.api("buy", { ...opt, kind: "rk", k: "90" }, START, 400);
  for (const [kind, list] of Object.entries(SALE)) for (const k of list) {
    const before = await u.read();
    const j = await u.api("buy", { kind, k, price: 1 }, END - 1);
    assert.equal(j.gem, before.gem - 384);
    await u.api("buy", { kind, k, xmas: 1 }, END - 1, 409);
  }
  assert.deepEqual(Object.values((await f.stats()).sales), Array(8).fill(1));
  const v = await f.user();
  await v.update({ gem: 2000 });
  await v.api("buy", opt, END, 410);
  assert.equal((await v.api("buy", { kind: "sh", k: 18, price: 384 }, END)).gem, 1520);
  assert.equal((await v.api("buy", { kind: "gt", k: 14 }, cutoff - 1)).gem, 1040);
  await v.api("buy", { kind: "gt", k: 13 }, cutoff, 410);
  assert.deepEqual(Object.values((await f.stats()).sales), Array(8).fill(1));
});

async function room(users, t = START) {
  const size = users.length, host = await users[0].api("xmstart", { size, seat: 0 }, t);
  const send = (seat, action, args = {}, dt = 1, status = 200) => users[seat].api(action, { m: host.m, size, seat, ...args }, t + dt, status);
  for (let i = 1; i < size; i++) await send(i, "xmstart");
  const play = i => send(i, "xmplay", { score: i % 2 ? [0,2] : [2,0] }, 5);
  const end = (i, args, status = 200) => send(i, "xmfinish", { win: !(i % 2), score: i % 2 ? [9,11] : [11,9], ...args }, 60, status);
  return { send, play, end, m: host.m };
}

test("フレンド戦。本人・途中得点・最終得点を確認。自己対戦と片側報告、矛盾、CPU席を除外", async () => {
  const f = await fixture(), u = await f.user(), v = await f.user();
  const { m } = await u.api("xmstart", { size: 2, seat: 0 });
  await u.api("xmstart", { m, size: 2, seat: 1 }, START, 409);
  await u.api("xmfinish", { m, size: 2, seat: 0, score: [11,0], win: true }, START + 15, 409);
  const r = await room([u,v]);
  await r.end(0, {}, 409);
  await r.play(0); await r.play(1);
  await r.end(0, { score: [11,10] }, 409);
  assert.ok((await r.end(0)).wait);
  await r.end(1, { score: [7,11] }, 409);
  await r.end(1, {}, 409);
  assert.equal((await u.read()).xm26, undefined);
  const d = await room([u, v, await f.user(), await f.user()]);
  for (const i of [0,1,2]) await d.play(i);
  for (const i of [0,1,2]) assert.ok((await d.end(i)).wait);
  assert.equal((await u.read()).xm26, undefined);
  await v.api("xmstart", { size: 2, seat: 0 }, END, 409);
});

test("4人全員一致、再送、再戦、各段階と称号。ランキング3種・公開プロフィールに反映", async () => {
  const f = await fixture(), users = await Promise.all(Array.from({length:4}, () => f.user()));
  for (const [i, u] of users.entries()) await u.update({ xm26: { days: [], coins: 0, flakes: [9,29,59,99][i] } });
  const r = await room(users);
  for (const i of [0,1,2,3]) await r.play(i);
  for (const i of [2,0,3,1,1,3,0]) await r.end(i);
  let scores = await Promise.all(users.map(u => u.read()));
  assert.deepEqual(scores.map(a => a.xm26.flakes), [12,30,62,100]);
  assert.deepEqual([prof(scores[0]).coin, scores[1].gtk, scores[2].gem, scores[3].title], [300,1,100,"holyNight"]);
  assert.deepEqual((await f.stats()).steps, { 10:1, 30:1, 60:1, 100:1 });
  const [a,b,,d] = users;
  const second = await room([a,b], START+120);
  for (const i of [0,1]) await second.play(i);
  for (const i of [0,1]) await second.end(i, { score: [2,2], broken: true });
  assert.equal((await a.read()).xm26.flakes, 15);
  assert.equal(prof(await a.read()).coin, 300);
  const profile = await a.api("prof", { pk: scores[3].titleKey }, END);
  assert.equal(profile.prof.title, "holyNight");
  for (const [key,k] of [["lb:", ""], ["lbd:", "d"], ["lbp:", "p"]]) {
    await f.st.put(key+"1", { [k==="p"?d.id+"+"+a.id:d.id]: [1000,"test","",0,0,0,0] });
    assert.equal((await a.api("lb", { k }, END)).top[0].title, "holyNight");
  }
});

test("ランダムのシングルス。両者の開始と決着の一致が必須。短期記録失効後の再送も無効", async () => {
  const f = await fixture(), u = await f.user(), v = await f.user();
  const m = crypto.randomUUID().slice(0,8);
  const pair = async (id,t,starts) => {
    const a = { m:id, op:v.id }, b = { m:id, op:u.id };
    if (starts) { await u.api("rstart", a,t); await v.api("rstart",b,t); }
    const first = u.api("rate",{...a,win:true}, t+35);
    await new Promise(resolve=>setTimeout(resolve,20));
    await v.api("rate",{...b,win:false},t+36);
    await first;
  };
  await u.api("rate", { m:m+"solo", win:true, solo:1 });
  await pair(m+"none", START, false);
  assert.equal((await u.read()).xm26, undefined);
  await pair(m, START, true);
  await pair(m, START + 1800, true);
  assert.equal((await u.read()).xm26.flakes, 3);
  assert.equal((await v.read()).xm26.flakes, 1);
});

test("ランダムのダブルスは4人の報告がそろった時に1回。途中抜け・単独決着は除外", async () => {
  const f = await fixture(), u = await Promise.all(Array.from({length:4}, () => f.user()));
  const match = { A:[u[0].id,u[2].id], B:[u[1].id,u[3].id], t:START, rp:{} };
  const code = "q"+crypto.randomUUID().slice(0,8);
  await f.st.put("dqx:"+code,match);
  const send = i => u[i].api("rate2",{code,win:!(i%2)},START+50);
  await send(0); await send(1); await send(2);
  assert.equal((await u[0].read()).xm26,undefined);
  await send(3); await send(0);
  for (const flag of ["lv","bad","one"]) {
    await f.st.put("dqx:"+code+flag,{...match,done:1,[flag]:1,xmAt:START});
    for (const [i,a] of u.entries()) await a.api("rate2",{code:code+flag,win:!(i%2)},START+50);
  }
  const all = await Promise.all(u.map(a=>a.read()));
  assert.deepEqual(all.map(a=>a.xm26.flakes),[3,1,3,1]);
});

test("新規アカウントの初回保存。旧版の進行とコインを一緒に残す", async () => {
  const f = await fixture();
  for (const updated of [false,true]) {
    const u = await f.user(START);
    const base = { name: "テスト", games: 75, lv: 8, xp: 10, coin: 80 };
    const p = snap(updated ? { ...base, coin: 380, xmCoin: 300 } : base);
    const j = await u.api("save", { p, dv: "one", bpt: 0 }, START+2);
    assert.equal(j.ok, 1);
    assert.equal(j.mg, updated ? 0 : 1);
    const v = await u.api("me", { fid: "12345678" }, START+3);
    assert.deepEqual(prof(v), { ...base, coin: 380, xmCoin: 300 });
  }
});

test("開封とプレゼントが別タブで重なっても、両方の残高と印を残す", async () => {
  const f = await fixture(), u = await f.user(), initial = { coin: 80, lv: 2, xp: 10, games: 1 };
  await u.api("save", { dv: "one", p: snap(initial) }, START - 1);
  await u.api("me", {});
  await f.st.put("lunch:" + u.id, { earned: 1, opened: 0, rev: 1 });
  const j = await u.api("lunchOpen", { no: 1 });
  const reward = j.gift.kind === "coin" ? j.gift.amount : 0;
  assert.equal(j.prof.coin, 380 + reward);
  assert.equal(j.prof.xmCoin, 300);
  const server = { ...prof(await u.read()), lxNo: 2, coin: j.prof.coin + 100 };
  await u.update({ p: snap(server) });
  for (const [l,b] of [[server, initial],[initial,server]]) {
    await u.api("save", { dv: "tab" + l.coin, bs: snap(b), p: snap(l), bq: 1, nq: 2 });
    assert.deepEqual(prof(await u.read()), server);
  }
  const replay = await u.api("lunchOpen", { no: 1 });
  assert.deepEqual(replay.gift, j.gift);
  assert.equal(replay.prof.coin, server.coin);
  assert.equal((await f.stats()).days["2026-12-19"], 1);
});

test("同じ品を2端末で同時購入しても決済と販売数は1件", async () => {
  const f = await fixture(), u = await f.user();
  await u.update({ gem: 1000 });
  const buy = () => u.api("buy", { kind: "gt", k: "14", xmas: 1 }, START, [200, 409]);
  const responses = await Promise.all([buy(), buy()]);
  assert.deepEqual(responses.map(x => x.err || "ok").sort(), ["have", "ok"]);
  const a = await u.read();
  assert.deepEqual(a.gear.gt, ["14"]);
  assert.equal(a.gem, 616);
  assert.deepEqual((await f.stats()).sales, { gt14: 1 });
});

// 先に届いた申告を保存し、二人目の受け口で決着させる。
async function pendingSingles() {
  const f = await fixture(), w = await f.user(), l = await f.user();
  const m = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  await w.api("rstart", { m, op: l.id }, START);
  await l.api("rstart", { m, op: w.id }, START);
  await f.st.put("rm:" + m, { id: w.id, op: l.id, win: true, reported: true, t: START + 30 });
  const finish = () => l.api("rate", { m, op: w.id, nm: "player", win: false }, START + 31);
  return { ...f, w, l, m, finish };
}

test("決着と雪と箱は一取引、両者の保存は各一回。再送で再加点しない", async () => {
  const { st, w, l, m, finish, post, code } = await pendingSingles();
  await w.update({ xm26: { days: [], flakes: 7, coins: 0 }, p: snap({ coin: 5 }) });
  const transaction = st.transaction, writes = [];
  let count = 0;
  st.transaction = fn => transaction(tx => {
    count++;
    return fn({ ...tx, put(k, v) { writes.push(k); return tx.put(k, v); } });
  });
  assert.equal((await finish()).d, -16);
  assert.equal((await finish()).d, -16);
  assert.equal(count, 1);
  assert.deepEqual(writes.filter(k => k.startsWith("a:")).sort(), ["a:" + w.id, "a:" + l.id].sort());
  const a = await w.read(), b = await l.read();
  assert.deepEqual([a.rt, a.rw, b.rt, b.rl, b.nm], [1016, 1, 984, 1, "player"]);
  assert.deepEqual([a.xm26.flakes, b.xm26.flakes, prof(a).coin], [10, 1, 305]);
  assert.equal((await st.get("lunch:" + w.id)).points, 2);
  assert.equal((await st.get("lunch:" + l.id)).points, 1);
  assert.equal((await st.get("rd:" + m)).w, w.id);
  const { phases } = await post("orl", { code });
  for (const name of ["rate.tx", "rate.sample", "rate.xmas", "rate.lunch", "rate.accounts.put"]) {
    assert.equal(phases.totals[name].n, 1);
    assert.equal(phases.totals[name].active, 0);
  }
  assert.ok(phases.totals["rate.io.put"].n >= 2);
  for (const value of [w.id, l.id, m, code]) assert.ok(!JSON.stringify(phases).includes(value));
});

test("決着の保存が失敗しても確定や報酬を残さず、同じ試合を再試行できる", async () => {
  const { st, w, l, m, finish } = await pendingSingles();
  const transaction = st.transaction;
  st.transaction = fn => transaction(async tx => { await fn(tx); throw Error("rollback"); });
  await assert.rejects(finish(), /rollback/);
  for (const k of ["rd:" + m, "xm26:done:" + m, "lunch:" + w.id, "lunchMatch:" + m]) assert.equal(await st.get(k), undefined);
  assert.ok(await st.get("rf:" + m));
  assert.ok(await st.get("rm:" + m));
  st.transaction = transaction;
  assert.equal((await finish()).d, -16);
  assert.equal((await w.read()).rw, 1);
  assert.equal((await l.read()).rl, 1);
});

test("箱の途中で例外が起きても片方だけの加点を残さず、雪と勝敗は一回", async () => {
  const { st, w, l, finish } = await pendingSingles();
  const transaction = st.transaction;
  st.transaction = fn => transaction(tx => fn({ ...tx, async put(k, v) {
    if (k === "lunch:" + l.id) throw Error("box");
    await tx.put(k, v);
  }}));
  assert.equal((await finish()).d, -16);
  assert.equal((await w.read()).xm26.flakes, 3);
  assert.equal((await l.read()).rl, 1);
  assert.equal(await st.get("lunch:" + w.id), undefined);
});

test("持ち主の検索は小分けにしても従来と同じ件数・続き位置を返す", async () => {
  const { st, post, code } = await fixture();
  for (const [action, prefix, size, total] of [["ofind", "a:", 25, 2000], ["omt", "rf:", 100, 5000]]) {
    let n = 0;
    st.list = async opts => {
      assert.equal(opts.limit, size);
      assert.equal(opts.prefix, prefix);
      assert.equal(opts.startAfter, n ? prefix + n : undefined);
      const rows = new Map();
      for (let i = 0; i < size && n <= total; i++) {
        const id = ++n === total ? "target" : "other";
        rows.set(prefix + n, { id, nm: id, t: 50 });
      }
      return rows;
    };
    const args = { code, q: "target", scan: "rf", id: "target" };
    const first = await post(action, args);
    assert.equal(first.n, total);
    assert.equal(first.next, prefix + total);
    assert.equal(first.hit.length, 1);
    const second = await post(action, { ...args, start: first.next });
    assert.equal(second.n, 1);
    assert.equal(second.next, "");
  }
});

test("二重到着でも一度だけ。順位表は更新時のみ並べ直す", async () => {
  const { w, l, finish, post, code } = await pendingSingles();
  const board = () => w.api("lb", {}, START + 32);
  assert.equal((await board()).n, 0);
  assert.equal((await board()).n, 0);
  const replies = await Promise.all([finish(), finish()]);
  assert.deepEqual(replies.map(r => r.d), [-16, -16]);
  assert.equal((await w.read()).rw, 1);
  assert.equal((await l.read()).rl, 1);
  assert.deepEqual((await board()).top.map(x => x.rt), [1016, 984]);
  assert.equal((await board()).my, 1);
  assert.equal((await post("orl", { code })).phases.totals["lb.sort.js"].n, 2);
});
