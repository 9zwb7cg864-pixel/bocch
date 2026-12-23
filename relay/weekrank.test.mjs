import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct, refSettle } from "./ss_acct.js";
import { grade, lines, score } from "./weekrank.js";

const code = () => crypto.randomUUID().replaceAll("-", "").slice(0, 10);
function fixture(t, enabled = true) {
  let now = Date.parse("2026-12-21T12:00:00+09:00") / 1000, tail = Promise.resolve();
  const rows = new Map(), env = enabled ? { SS_RANK: "1" } : {};
  const storage = {
    get: async k => structuredClone(Array.isArray(k) ? new Map(k.filter(i => rows.has(i)).map(i => [i, rows.get(i)])) : rows.get(k)),
    put: async (k, v) => rows.set(k, structuredClone(v)),
    delete: async k => rows.delete(k),
    transaction(fn) {
      const task = tail.then(async () => {
        const before = new Map(rows);
        try { return await fn(storage); }
        catch (err) { rows.clear(); for (const [k, v] of before) rows.set(k, v); throw err; }
      });
      tail = task.catch(() => {});
      return task;
    }
  };
  const obj = { ctx: { storage }, env };
  t.after(() => clearInterval(obj.ssMon?.tkI));
  async function post(action, data) {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    return (await ssAcct(obj, req, {}, action, now)).json();
  }
  async function user(rt = 1000) {
    const { id, sec } = await post("new", {});
    const api = (action, data) => post(action, { id, sec, ...data });
    const read = () => rows.get("a:" + id);
    Object.assign(read(), { rt, drt: 1100, p: { "ss-prof": JSON.stringify({ lv: 5, gr: { hd: { eq: 2 } } }) } });
    await api("me");
    return { id, api, read, rk: (k = "s") => api("rk", { k }) };
  }
  const ref = (a, b, m = code(), s = [11, 3]) => {
    if (!rows.has("refMatch:" + m)) {
      rows.set("refRoom:" + m, { teams: [[a.id], [b.id]], t: now - 30 });
      rows.set("refMatch:" + m, { t: now - 30 });
    }
    return refSettle(storage, m, s, {}, env, now);
  };
  const doubles = async (cs = false) => {
    const users = await Promise.all(Array.from({ length: 4 }, () => user()));
    const m = code();
    rows.set("dqx:" + m, { t: now, cs, A: users.slice(0, 2).map(u => u.id), B: users.slice(2).map(u => u.id), rp: {} });
    return { users, m };
  };
  return { user, doubles, ref, rows, storage, env, tick: s => now += s, now: () => now };
}

test("同時報告と再送、保護負け、初戦で線を越える。歩みには公開鍵だけを使う", async t => {
  const f = fixture(t), a = await f.user(1079), b = await f.user(), m = code();
  b.read().t -= 86400;
  f.env.SS_TEST_NOW = "1";
  f.env.SS_TEST_PROTECT_FROM = f.now() - 60;
  assert.equal((await a.rk()).in, 0);
  f.rows.set("rf:" + m, { a: a.id, b: b.id, op: b.id, t: f.now() - 20 });
  const report = (u, op) => u.api("rate", { m, op: op.id, win: u === a });
  const [x, y] = await Promise.all([report(a, b), report(b, a)]);
  assert.deepEqual(x.rkd, { add: 3, p: 3, day: 1, go: 4, goNew: 1 });
  assert.equal(y.rkd.add, 1);
  assert.equal(b.read().rt, 1000);
  assert.deepEqual((await report(a, b)).rkd, x.rkd);
  const r = await a.rk();
  assert.equal(r.lv, 5);
  assert.equal(r.ps[0].p, 3);
  assert.equal(JSON.stringify(r).includes(a.id), false);
  const history = await b.api("rkw", { pk: r.ps[0].pk, k: "s" });
  assert.deepEqual(history.h, [[r.wk, a.read().rt]]);
  assert.equal(history.games, 1);
  const lb = await a.api("lb", { k: "s" });
  assert.equal(lb.myGr, "S");
  assert.equal(lb.top[0].hd, "2");
  assert.equal(lb.top[0].gr, "S");
  assert.equal((await a.rk("d")).in, 0);
});

test("切断は残った勝者だけ。別経路で聞き直しても一度", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user(), m = code();
  f.rows.set("rf:" + m, { a: a.id, b: b.id, op: b.id, t: f.now() });
  await b.api("rhb", { m, s: [2, 3] });
  f.tick(20);
  await a.api("rhb", { m, s: [3, 2] });
  for (let i = 0; i < 2; i++) assert.equal((await a.api("rff", { m })).rkd.p, 3);
  assert.equal((await b.api("rate", { m, op: a.id, win: false })).rkd.day, 0);
  const { users, m: d } = await f.doubles();
  await users[0].api("rhb", { m: d, s: [2, 3] });
  f.tick(20);
  await users[2].api("rhb", { m: d, s: [3, 2] });
  for (const u of users.slice(2)) assert.equal((await u.api("dqff", { code: d })).rkd.p, 3);
  assert.equal((await users[0].api("rate2", { code: d, win: false })).rkd.day, 0);
  assert.equal((await users[1].rk("d")).in, 0);
});

test("ダブルスの再戦は相手の順に依存せず3回まで。種目別の組とペアの表示", async t => {
  const f = fixture(t), { users, m } = await f.doubles();
  const [a, b, c] = users;
  await f.ref(a, b);
  for (let n = 0; n < 4; n++) {
    const match = structuredClone(f.rows.get("dqx:" + m));
    if (n) f.rows.set("dqx:" + m + "r" + n, { A: match.A, B: match.B.reverse(), t: f.now(), rp: {} });
    const send = u => u.api("rate2", { code: m, win: u === a, n });
    await Promise.all([send(a), send(c)]);
    assert.equal((await send(a)).rkd.add, n < 3 ? 3 : 0);
    assert.equal((await send(c)).rkd.day, Math.min(n + 1, 3));
  }
  assert.equal((await a.rk("d")).ps[0].p, 9);
  assert.equal((await a.rk()).ps[0].p, 3);
  f.rows.set("lbp:" + a.read().rs, { [a.id + "+" + b.id]: [1100] });
  const pair = await a.api("lb", { k: "p" });
  assert.equal(pair.top[0].hd2, "2");
  assert.ok(!("gr" in pair.top[0]) && !("myGr" in pair));
});

test("審判、11試合目はレートだけ、日本時間0時、無効試合", async t => {
  const f = fixture(t), a = await f.user();
  for (let i = 1; i <= 11; i++) {
    const b = await f.user(), m = code(), before = a.read().rt;
    const [x, y] = await Promise.all([f.ref(a, b, m), f.ref(a, b, m)]);
    assert.deepEqual(x, y);
    assert.equal(x[a.id].rkd.add, i <= 10 ? 3 : 0);
    assert.ok(a.read().rt > before);
  }
  f.tick(43200);
  assert.equal((await a.rk()).day, 0);
  const b = await f.user();
  await f.ref(a, b, code(), [0, 0]);
  assert.equal((await b.rk()).in, 0);
  assert.equal((await f.ref(a, b))[a.id].rkd.day, 1);
});

test("カジュアル・対戦登録のない試合・機能停止中は加点も保存もなし", async t => {
  for (const on of [true, false]) {
    const f = fixture(t, on), { users, m } = await f.doubles(on);
    for (const [i, u] of users.entries()) {
      const res = await u.api("rate2", { code: m, win: i < 2 });
      assert.ok(!("rkd" in res));
      assert.equal(u.read().weekRank, undefined);
    }
    for (const mode of ["friend", "tournament"]) {
      const r = await users[0].api("rate", { m: code(), op: users[1].id, mode, win: true });
      assert.equal(r.err, "match");
    }
    assert.equal([...f.rows.keys()].some(k => k.startsWith("week:")), false);
    assert.equal(f.rows.get("dqx:" + m).week, undefined);
    if (!on) assert.ok(!("myGr" in await users[0].api("lb", { k: "d" })));
  }
});

// 順位の境界条件は、指定したレートで決着を再現する。
async function enter(f, u, win = true, rt = u.read().rt, finish = true) {
  const { wk } = await u.rk();
  return f.storage.transaction(async tx => {
    const a = await tx.get("a:" + u.id), before = a.rt;
    a.rt = rt;
    const result = await score(tx, a, "s", before, [code()], win, finish, {
      sea: a.rs, wk, today: new Date((f.now() + 32400) * 1000).toISOString().slice(0, 10)
    });
    await tx.put("a:" + a.id, a);
    return result;
  });
}

test("20人目と21人目、同点、5人昇格、飛び級の維持、遅れて確定しても同じ順位", async t => {
  const f = fixture(t), us = [];
  for (let i = 0; i < 21; i++) us.push(await f.user());
  for (const u of us.slice(0, 19)) await enter(f, u);
  await Promise.all(us.slice(19).map(u => enter(f, u)));
  const a = us[0], r = await a.rk();
  assert.equal(r.ps.length, 20);
  assert.equal(r.up, 5);
  assert.equal(r.ps[0].me, 1);
  const lone = (await us[20].rk()).no === r.no ? us[19] : us[20];
  assert.equal((await lone.rk()).up, 0);
  assert.equal((await enter(f, a, true, 1290)).goNew, 1);
  assert.equal((await enter(f, a, false, 1010)).go, 2);
  assert.equal((await a.rk()).lv, 6);
  assert.equal((await a.rk()).cnt[6], 21);
  f.tick(6.5 * 86400);
  const sixth = await us[5].rk();
  assert.equal(sixth.lv, 6);
  assert.equal(sixth.last.pos, 6);
  assert.equal((await us[4].rk()).lv, 5);
  const next = await a.rk();
  assert.deepEqual(next.last, { wk: r.wk, pos: 1, n: 20, lv: 6, to: 2, why: "rate" });
  assert.deepEqual(await a.rk(), next);
  await a.api("rkseen", { k: "s", wk: r.wk });
  assert.ok(!("last" in await a.rk()));
  f.tick(14 * 86400);
  assert.equal((await us[1].rk()).last.pos, 2);
  assert.equal((await us[1].rk()).lv, 5);
});

test("少人数、停止・削除、0点、1部の上限と日付変更時の順位差", async t => {
  const f = fixture(t), us = [];
  for (let i = 0; i < 6; i++) {
    const u = await f.user();
    us.push(u);
    await enter(f, u, false, 1000, false);
  }
  us[0].read().ban = 1;
  f.rows.delete("a:" + us[1].id);
  const r = await us[2].rk();
  assert.equal(r.ps.length, 4);
  assert.equal(r.up, 1);
  assert.equal((await us[3].api("rkw", { pk: r.ps[0].pk, k: "s" })).games, 0);
  const top = await f.user(1500);
  await enter(f, top);
  assert.equal((await top.rk()).up, 0);
  f.tick(7 * 86400);
  assert.equal((await us[2].rk()).lv, 6);
  assert.equal((await top.rk()).lv, 1);
  await enter(f, us[2]);
  await enter(f, us[3]);
  f.tick(86400);
  await enter(f, us[3]);
  assert.deepEqual((await us[2].rk()).ps.map(p => p.d), [1, -1]);
});

test("シーズンをまたぐ週は途中で閉じ、半分に戻した後に置き直す。歩みは12週", async t => {
  const f = fixture(t), a = await f.user(), b = await f.user();
  for (let i = 0; i < 13; i++) {
    await f.ref(a, b);
    if (i < 12) f.tick(7 * 86400);
  }
  const r = await a.rk();
  assert.equal((await a.api("rkw", { pk: r.ps.find(p => p.me).pk, k: "s" })).h.length, 12);
  f.tick(16.5 * 86400); // 4月1日 0:00
  const before = await a.rk();
  assert.equal(before.in, 0);
  assert.equal(before.wk, r.wk + 14);
  assert.equal(before.lv, [1,2,3,4,5,6,7].find(i => before.rt >= before.line[i]) ?? 8);
});

test("組の保存が失敗した時はレート・決着も戻し、再送時に一度だけ付ける", async t => {
  const f = fixture(t), { users, m } = await f.doubles();
  await users[0].api("rate2", { code: m, win: true });
  const put = f.storage.put;
  f.storage.put = async (k, v) => {
    if (k === "matchCounts") throw Error("保存失敗");
    return put(k, v);
  };
  const send = () => users[2].api("rate2", { code: m, win: false });
  await assert.rejects(send, /保存失敗/);
  assert.equal(users[0].read().drt, 1100);
  assert.equal(users[0].read().weekRank, undefined);
  f.storage.put = put;
  assert.equal((await send()).rkd.p, 1);
  assert.equal((await send()).rkd.p, 1);
});

test("級の境界", () => {
  assert.deepEqual([0,1,20,21,60,61,150,151,300,301,600,601,1000,1001].map(grade),
    ["","S","S","A","A","B","B","C","C","D","D","E","E",""]);
});

test("8つの部の線は種目別。負けていても下の部に置き、部の人数は先週と今週の多い方", async t => {
  const f = fixture(t);
  for (const [rt, lv] of [[939,8],[940,7],[979,7],[980,6],[1020,5],[1080,4],[1160,3],[1280,2],[1499,2],[1500,1]]) {
    const r = await (await f.user(rt)).rk();
    assert.equal(r.lv, lv, String(rt));
    assert.equal(Object.keys(r.cnt).length, 8);
  }
  assert.notDeepEqual(lines("s", 1), lines("d", 1));
  assert.deepEqual(lines("s", 99), lines("s", 1));
  const us = [];
  for (let i = 0; i < 23; i++) { us.push(await f.user()); await enter(f, us[i]); }
  assert.equal((await us[0].rk()).cnt[6], 23);
  assert.equal((await us[0].rk()).cnt[1], 0);
  f.tick(7 * 86400);
  await enter(f, us[22]);
  assert.equal((await us[22].rk()).cnt[6], 23);
  f.tick(7 * 86400);
  assert.equal((await us[22].rk()).cnt[6], 1);
});

test("月曜をまたぐ試合は決着した週、木曜のシーズン替わりでは昇格を取り消す", async t => {
  const f = fixture(t);
  f.tick(6.5 * 86400 - 1);
  const a = await f.user(), b = await f.user(), m = code();
  const prev = await a.rk();
  f.rows.set("refRoom:" + m, { teams: [[a.id], [b.id]], t: f.now() });
  f.rows.set("refMatch:" + m, { t: f.now() });
  f.tick(1);
  await f.ref(a, b, m);
  assert.equal((await a.rk()).wk, prev.wk + 7);
  delete f.env.SS_RANK;
  assert.ok(!("rkd" in (await f.ref(a, b, m))[a.id]));
  f.env.SS_RANK = "1";
  f.tick((13 * 7 + 2) * 86400);
  await enter(f, a, true, 1500);
  const old = await a.rk();
  assert.equal(old.go, 1);
  a.read().rw = 1;
  f.tick(86400);
  const current = await a.rk();
  assert.equal(current.wk, old.wk);
  assert.equal(current.in, 0);
  assert.equal(current.rt, 1250);
  assert.equal(current.lv, 3);
  assert.equal(current.go, 0);
  assert.equal(current.last.why, undefined);
});

test("同じ部の空き組は平均が近い方を選び、空き組が5つなら離れていても入れる", async t => {
  const f = fixture(t);
  for (const rt of [1500,1650,1800,1950,2100,2400,1655]) {
    const a = await f.user(rt);
    await enter(f, a);
    const { no } = await a.rk();
    assert.equal(no, rt === 2400 ? 5 : rt === 1655 ? 2 : 1 + (rt - 1500) / 150);
  }
});

test("降格は下位5人のうち線に届いていない人だけ。昇格決定・不参加・8部は下がらない", async t => {
  const f = fixture(t), us = [];
  // 4部（1080〜）の20人。後から入った人ほど下位
  for (let i = 0; i < 20; i++) { us.push(await f.user(1100)); await enter(f, us[i], i < 12, 1100); }
  const idle = await f.user(1100);
  await idle.rk();
  await enter(f, us[19], false, 1079, false);
  await enter(f, us[18], false, 1080, false);
  await enter(f, us[17], false, 1160, false);
  await enter(f, us[17], false, 1060, false);
  await enter(f, us[5], false, 1050, false);
  const before = await us[19].rk();
  assert.equal(before.lv, 4);
  assert.equal(before.down, 5);
  f.tick(7 * 86400);
  const last = await Promise.all(us.map(u => u.rk()));
  assert.deepEqual([last[19].lv, last[19].last.why, last[19].last.to], [5, "low", 5]);
  assert.equal(last[18].lv, 4);
  assert.deepEqual([last[17].lv, last[17].last.why], [3, "rate"]);
  assert.equal(last[5].lv, 4);
  assert.equal((await idle.rk()).lv, 4);
  const low = [];
  for (let i = 0; i < 4; i++) { low.push(await f.user(900)); await enter(f, low[i], false, 880); }
  assert.equal((await low[3].rk()).down, 0);
  f.tick(7 * 86400);
  assert.equal((await low[3].rk()).lv, 8);
});
