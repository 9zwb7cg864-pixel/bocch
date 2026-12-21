// node --test lunch.test.mjs。本人確認、試合、保存、開封はすべて実際の受け口を通す。
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";

const midnight = Date.parse("2026-12-18T00:00:00+09:00") / 1000;
const profile = (coin = 20, lv = 1, xp = 30, lxNo) => ({ "ss-prof": JSON.stringify({ coin, lv, xp, games: 2, lxNo }) });

async function fixture(count = 2) {
  const rows = new Map();
  let tail = Promise.resolve(), now = midnight - 7200;
  const storage = {
    async get(k) { return structuredClone(rows.get(k)); },
    async put(k, v) { rows.set(k, structuredClone(v)); },
    async delete(k) { rows.delete(k); },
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
  // 1.0.6 のサーバー（12/21）：シングルスの試合の登録（rstart・rate）は組まれた2人（sqLast）だけ。本物の端末と同じく、組まれた記録を先に置く
  const pairSeed = (id, op, m) => {
    const p = rows.get("sqLast:" + id), q = rows.get("sqLast:" + op);
    if (p && q && p.op === op && q.op === id && p.code === q.code) return;
    const code = "t" + String(m || "x").slice(0, 10);
    rows.set("sqLast:" + id, { code, cs: false, t: now, op }); rows.set("sqLast:" + op, { code, cs: false, t: now, op: id });
  };
  const post = async (action, data, status = 200) => {
    if ((action === "rstart" || (action === "rate" && !data?.solo)) && data?.id && data?.op && !rows.get("rf:" + data.m) && !rows.get("rm:" + data.m)) pairSeed(data.id, data.op, data.m);
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const res = await ssAcct({ ctx: { storage }, env: { SS_GO_EARLY: "1" } }, req, {}, action, now);
    const j = await res.json();
    assert.equal(res.status, status, action + " " + (j.err || ""));
    return j;
  };
  const users = [];
  for (let i = 0; i < count; i++) {
    const { id, sec } = await post("new", {});
    const api = (action, data, status) => post(action, { id, sec, ...data }, status);
    users.push({ id, api, state: async () => (await api("lunch")).lunch });
  }
  const start = async (mode = "friend", m = "", mask = (1 << count) - 1) => {
    for (const [seat, u] of users.entries()) {
      const j = await u.api("lunchStart", { mode, mask, m, seat });
      if (!m) m = j.m;
      assert.equal(j.m, m);
    }
    now += 8;
    for (const [seat, u] of users.entries()) await u.api("lunchPlay", { m, seat, sc: seat & 1 ? [0, 2] : [2, 0] });
    now += 40;
    return m;
  };
  const end = (m, seat, extra, status) => users[seat].api("lunchEnd", {
    m, seat, sc: seat & 1 ? [7, 11] : [11, 7], win: !(seat & 1), ...extra
  }, status);
  return { users, start, end, storage, setTime: t => { now = t; }, advance: s => { now += s; } };
}

test("フレンド戦は全員の一致で一度だけ。再送・日付変更で増えない", async () => {
  const { users: [a, b], start, end, setTime } = await fixture();
  const m = await start();
  assert.equal((await end(m, 0)).wait, 1);
  assert.equal((await a.state()).points, 0);
  await Promise.all([end(m, 1), end(m, 1), end(m, 0)]);
  assert.equal((await end(m, 0)).added, 2);
  setTime(midnight);
  assert.equal((await end(m, 1)).added, 1);
  assert.equal((await a.state()).points, 2);
  assert.equal((await b.state()).points, 1);
  await a.api("lunchStart", { mode: "friend", mask: 3, m, seat: 0 }, 409);
});

test("CPU、自己対戦、無認証、未開始、途中の点数なし、保存の書き換えは無効", async () => {
  const { users: [a, b], end, advance } = await fixture();
  await a.api("lunchStart", { mode: "cpu", seat: 0, mask: 3 }, 409);
  await a.api("lunchStart", { mode: "friend", seat: 0, mask: 5 }, 409);
  await a.api("lunchStart", { mode: "friend", seat: 0, mask: 3, id: b.id }, 401);
  await end("abcdefghijkm", 0, {}, 409);
  const { m } = await a.api("lunchStart", { mode: "friend", mask: 3, seat: 0 });
  await a.api("lunchStart", { mode: "friend", m, mask: 3, seat: 1 }, 409);
  await b.api("lunchPlay", { m, seat: 0, sc: [2, 0] }, 409);
  advance(60);
  await end(m, 0, {}, 409);
  await a.api("save", { p: { ...profile(), lunch: '{"count":99}', "ss-lunch": "100" }, lunch: { earned: 9 } });
  await a.api("lunchOpen", { no: 1, color: "rainbow" }, 409);
  assert.equal((await a.state()).count, 0);
});

test("不正な点数・食い違い・期限切れ・試合の重複を除外。延長と破損は確認して加点", async () => {
  const { users: [a], start, end, advance } = await fixture();
  const m = await start();
  for (const sc of [[10, 9], [11, 10], [14, 10], [16, 14], [-1, 11], [11, "7"]]) await end(m, 0, { sc }, 409);
  await end(m, 0);
  await end(m, 1, { sc: [8, 11] }, 409);
  await end(m, 1, {}, 409);
  const old = await start();
  advance(3601);
  await end(old, 1, {}, 409);
  const back = await start();
  await end(back, 0);
  const deuce = await start();
  await end(back, 1, {}, 409);
  await end(deuce, 0, { sc: [15, 14] });
  await end(deuce, 1, { sc: [14, 15] });
  const broken = await start();
  await end(broken, 0, { sc: [6, 8], broken: true });
  await end(broken, 1, { sc: [8, 6], broken: true });
  assert.equal((await a.state()).points, 6);   // back は相手の結果が間に合わなくても、a が次の試合を始めた時に a の分だけ数える（12/20）
});

test("10点ごとに1箱。端数と未開封分を保ち、5箱の獲得枠だけ日本時間0時に復活", async () => {
  const { users: [a, b], start, end, setTime } = await fixture();
  const game = async () => { const m = await start(); await end(m, 0); return end(m, 1); };
  for (let i = 0; i < 26; i++) await game();
  setTime(midnight - 1);
  assert.deepEqual(await a.state(), { day: "2026-12-17", points: 0, today: 5, count: 5, opened: 0, rev: 25 });
  assert.equal((await b.state()).points, 6);
  setTime(midnight);
  assert.equal((await a.state()).today, 0);
  assert.equal((await a.state()).count, 5);
  for (let i = 0; i < 5; i++) await game();
  assert.equal((await a.state()).today, 1);
  assert.equal((await a.state()).count, 6);
  assert.equal((await b.state()).points, 1);
});

async function rankedPair(a, b) {
  for (const u of [a, b]) {
    await u.api("save", { p: profile(20, 5) });
    await u.api("sq", { v: 2, bv: 1 });
  }
  assert.ok((await a.api("sq", { v: 2, bv: 1 })).m);
}

test("ランダムは両者の開始とレートの通常決着が必要。旧版の単独送信は従来通り", async () => {
  const { users: [a, b], start, end } = await fixture();
  const m = "matches12345";
  await rankedPair(a, b);
  await a.api("rstart", { m, op: b.id });
  await b.api("rstart", { m, op: a.id });
  await start("rand", m);
  await end(m, 0);
  assert.equal((await end(m, 1)).wait, 1);
  const first = a.api("rate", { m, op: b.id, win: true });
  await new Promise(resolve => setTimeout(resolve, 30));
  const second = await b.api("rate", { m, op: a.id, win: false });
  assert.equal((await first).d, -second.d);
  assert.equal((await a.state()).points, 2);   // 結果画面を閉じても、レート確定だけで両者に反映
  assert.equal((await b.state()).points, 1);
  assert.equal((await end(m, 0)).added, 2);
  assert.equal((await end(m, 1)).added, 1);
  const solo = await a.api("rate", { m: "oldsingle123", solo: 1, win: true });
  assert.equal(solo.d, 0);   // 12/21（1.0.6）：単独報告ではレートを動かさない
  assert.equal((await a.state()).points, 2);
});

test("ランダムは相手が旧版（箱の開始・終了を送らない）でも、両方の結果がそろえば一度だけ加点", async () => {
  const { users: [a, b] } = await fixture();
  const m = "oldopp123456";
  await rankedPair(a, b);
  await a.api("rstart", { m, op: b.id });
  await b.api("rstart", { m, op: a.id });
  const first = a.api("rate", { m, op: b.id, win: false });
  await new Promise(resolve => setTimeout(resolve, 30));
  await b.api("rate", { m, op: a.id, win: true });
  await first;
  assert.equal((await b.state()).points, 2);
  assert.equal((await a.state()).points, 1);
  await b.api("rate", { m, op: a.id, win: true }, 409).catch(() => {});
  assert.equal((await b.state()).points, 2);   // 送り直しで増えない
  const solo = await a.api("rate", { m: "oldsingle999", solo: 1, win: true });
  assert.equal(solo.d, 0);   // 12/21（1.0.6）：単独報告ではレートを動かさない
  assert.equal((await a.state()).points, 1);   // 片方だけの報告では付かない
});

test("ダブルスは席と両チームの勝敗を照合。途中抜け・食い違いは無効、片方のチームの報告欠けは結果を送った人だけ数える", async () => {
  const { users, start, end, storage } = await fixture(4);
  const [a, b, c, d] = users.map(u => u.id);
  const code = "q23456789a";
  const x = { A: [a, c], B: [b, d], t: midnight - 7200, rp: {} };
  await storage.put("dqx:" + code, x);
  await start("dq", code);
  for (const [seat, u] of users.entries()) {
    await u.api("rate2", { code, win: !(seat & 1) });
    await end(code, seat);
  }
  for (const key of ["one", "lv", "bad"]) {
    const m = code + "r" + (["one", "lv", "bad"].indexOf(key) + 1);
    await start("dq", m);
    await storage.put("dqx:" + m, { ...x, done: 1, [key]: 1 });
    for (const i of [0, 1, 2]) await end(m, i);
    await end(m, 3, {}, 409);
  }
  // one（片方のチームのレート報告だけ）は、次の試合を始めた時に結果を送った人の分を数える。lv・bad は数えない
  assert.deepEqual(await Promise.all(users.map(async u => (await u.state()).points)), [4, 2, 4, 2]);
});

test("抽選の境界、全報酬の残高と開封統計。連打・再送でも同じ番号だけ消費", async t => {
  const { users: [a], storage } = await fixture();
  await a.api("save", { p: profile(), dv: "abc" });
  const before = await a.api("me");
  await storage.put("lunch:" + a.id, { today: 5, earned: 200, opened: 0, points: 0, rev: 1000, day: "2026-12-17" });
  let roll = 255;
  t.mock.method(crypto, "getRandomValues", arr => { arr[0] = roll; roll = (roll + 1) % 256; return arr; });
  await a.api("lunchOpen", { no: 2 }, 409);
  const first = await Promise.all([1, 1, 1].map(no => a.api("lunchOpen", { no, kind: "gem", amount: 800 })));
  assert.deepEqual(first[0].gift, first[2].gift);
  for (let no = 2; no <= 200; no++) await a.api("lunchOpen", { no });
  const result = await a.api("lunchOpen", { no: 1 });
  assert.deepEqual(result.gift, first[0].gift);
  assert.equal(result.prof.coin, 20 + 90 * 100 + 36 * 250);
  const { lv, xp } = result.prof;
  assert.equal(100 * (lv - 1) + 20 * (lv - 1) * lv + xp, 30 + 36 * 200);
  assert.equal(result.gem, before.gem + 10 * 20 + 2 * 50);
  assert.equal(result.gtk, 26);
  assert.equal(result.lunch.count, 0);
  const stats = await storage.get("lunchStats");
  assert.deepEqual(stats.all, { brown: 90, silver: 72, gold: 26, purple: 10, rainbow: 2 });
  assert.deepEqual(stats.today, stats.all);
});

test("途中の書き込み失敗は巻き戻し、別端末の保存と再送でもコインを一度だけ反映", async t => {
  const { users: [a], storage } = await fixture();
  const bs = profile();
  await a.api("save", { p: bs, dv: "dev" });
  await storage.put("lunch:" + a.id, { earned: 1, opened: 0, points: 0, rev: 5 });
  t.mock.method(crypto, "getRandomValues", arr => arr.fill(0));
  const put = storage.put;
  storage.put = async (k, v) => { if (k.startsWith("lunchGift:")) throw Error("failed"); await put(k, v); };
  await assert.rejects(a.api("lunchOpen", { no: 1 }), /failed/);
  assert.equal((await a.state()).count, 1);
  assert.equal(await storage.get("lunchStats"), undefined);
  storage.put = put;
  const j = await a.api("lunchOpen", { no: 1 });
  assert.equal(j.prof.coin, 120);
  await a.api("save", { p: profile(125, 1, 30, 1), bs: profile(120, 1, 30, 1), dv: "dev", bq: 3, nq: 4 });
  await a.api("save", { p: profile(27), bs, dv: "other", bq: 1, nq: 2 });
  assert.equal((await a.api("lunchOpen", { no: 1 })).prof.coin, 132);
});

test("短すぎる試合・片側の報告だけ・途中より点数が少ない結果は加点しない", async () => {
  const { users: [a, b], start, end, advance } = await fixture();
  const m = await start();
  advance(-40);
  await end(m, 0, {}, 409);
  advance(40);
  await end(m, 0, { win: false, sc: [1, 11] }, 409);
  assert.equal((await end(m, 1)).wait, 1);
  assert.equal((await end(m, 1)).wait, 1);
  assert.equal((await a.state()).points, 0);
  assert.equal((await b.state()).points, 0);
});

test("別タブで土台だけ・手元だけに報酬が入ってもコインと経験値を重ねない", async t => {
  const { users: [a], storage, setTime } = await fixture();
  const before = profile(), after = profile(120, 2, 90, 2);
  await a.api("save", { p: before, dv: "tab" });
  await storage.put("lunch:" + a.id, { earned: 2, opened: 0, points: 0, rev: 10 });
  let roll = 0;
  t.mock.method(crypto, "getRandomValues", arr => arr.fill(roll));
  await a.api("lunchOpen", { no: 1 });
  setTime(midnight);
  roll = 160;
  await a.api("lunchOpen", { no: 2 });
  assert.deepEqual(await storage.get("lunchStats"), {
    day: "2026-12-18", all: { brown: 1, silver: 1 }, today: { silver: 1 }
  });
  for (const [p, bs, bq] of [[before, after, 1], [after, before, 3]]) {
    await a.api("save", { p, bs, dv: "tab", bq, nq: bq + 1 });
    const { prof } = await a.api("lunchOpen", { no: 2 });
    assert.deepEqual(prof, { coin: 120, lv: 2, xp: 90, lxNo: 2 });
  }
});

test("紫は旧版だけ虹で表示。新旧どちらから開けても記録は紫でジェム20を一度だけ付与", async t => {
  const { users: [a], storage } = await fixture();
  await a.api("save", { p: profile(), dv: "dev" });
  const { gem } = await a.api("me");
  await storage.put("lunch:" + a.id, { earned: 2, opened: 0, points: 0, rev: 10 });
  t.mock.method(crypto, "getRandomValues", arr => arr.fill(188));
  for (const no of [1, 2]) {
    for (const colors of no === 1 ? [undefined, 5] : [5, undefined]) {
      const j = await a.api("lunchOpen", { no, colors, amount: 50, color: "rainbow" });
      assert.equal(j.gift.color, colors === 5 ? "purple" : "rainbow");
      assert.equal(j.gift.kind, "gem");
      assert.equal(j.gift.amount, 20);
      assert.equal(j.gem, gem + no * 20);
      assert.equal(j.lunch.count, 2 - no);
    }
    assert.equal((await storage.get("lunchGift:" + a.id + ":" + no)).color, "purple");
    assert.deepEqual((await storage.get("lunchStats")).all, { purple: no });
  }
});

test("12/20 相手の報告が欠けても、自分の結果を送って8秒たてば自分の分だけ数える。重ねて数えない", async () => {
  const { users: [a, b], start, end, advance } = await fixture();
  const m = await start();
  assert.equal((await end(m, 0)).wait, 1);
  advance(7);
  assert.equal((await end(m, 0)).wait, 1);
  advance(1);
  assert.equal((await end(m, 0)).added, 2);
  assert.equal((await end(m, 0)).added, 2);   // 再送で増えない
  assert.equal((await a.state()).points, 2);
  assert.equal((await b.state()).points, 0);
  assert.equal((await end(m, 1)).added, 1);   // あとから相手の結果が届いたら、相手の分だけ
  assert.equal((await a.state()).points, 2);
  assert.equal((await b.state()).points, 1);
  const n = await start();
  await end(n, 1);
  advance(8);
  assert.equal((await end(n, 1)).added, 1);
  await end(n, 0, { sc: [9, 11], win: false }, 409);   // 勝敗が食い違えば閉じる
  assert.equal((await a.state()).points, 2);
  assert.equal((await b.state()).points, 2);
});

test("12/20 相手が開始を登録していない・途中の点数がない試合は、待っても数えない", async () => {
  const { users: [a, b], end, advance } = await fixture();
  const { m } = await a.api("lunchStart", { mode: "friend", mask: 3, seat: 0 });
  advance(8);
  await a.api("lunchPlay", { m, seat: 0, sc: [2, 0] });
  advance(40);
  assert.equal((await end(m, 0)).wait, 1);
  advance(20);
  assert.equal((await end(m, 0)).wait, 1);
  const { m: n } = await a.api("lunchStart", { mode: "friend", mask: 3, seat: 0 });
  await b.api("lunchStart", { mode: "friend", mask: 3, m: n, seat: 1 });
  advance(48);
  await end(n, 0, {}, 409);
  advance(20);
  await end(n, 0, {}, 409);
  assert.equal((await a.state()).points, 0);
});

test("12/20 ランダム：途中抜けで決まった試合・レートと逆の勝敗は数えない。レートの相手の記録があれば相手の開始が欠けても数える", async () => {
  const { users: [a, b], start, end, advance, storage } = await fixture();
  const m = "lenient12345";
  await a.api("rstart", { m, op: b.id });
  await b.api("rstart", { m, op: a.id });
  await start("rand", m);
  await end(m, 0);
  await storage.put("rf:" + m, { ...(await storage.get("rf:" + m)), w: a.id, d: 10 });
  advance(10);
  assert.equal((await end(m, 0)).wait, 1);
  assert.equal((await a.state()).points, 0);
  const n = "lenient67890";
  await a.api("rstart", { m: n, op: b.id });
  await b.api("rstart", { m: n, op: a.id });
  await start("rand", n);
  await storage.put("rd:" + n, { t: 1e12, both: false, w: b.id, l: a.id });
  await end(n, 0);
  advance(10);
  assert.equal((await end(n, 0)).wait, 1);
  assert.equal((await a.state()).points, 0);
  const o = "lenientabcde";
  await a.api("rstart", { m: o, op: b.id });
  await b.api("rstart", { m: o, op: a.id });
  advance(10);
  await a.api("lunchStart", { mode: "rand", mask: 3, m: o, seat: 0 });   // b の開始登録は落ちた
  advance(8);
  await a.api("lunchPlay", { m: o, seat: 0, sc: [2, 0] });
  advance(40);
  await end(o, 0);
  advance(8);
  assert.equal((await end(o, 0)).added, 2);
  assert.equal((await b.state()).points, 0);
  // あとでレートが両方そろっても a に重ねない
  const first = a.api("rate", { m: o, op: b.id, win: true });
  await new Promise(resolve => setTimeout(resolve, 30));
  await b.api("rate", { m: o, op: a.id, win: false });
  await first;
  assert.equal((await a.state()).points, 2);
  assert.equal((await b.state()).points, 1);
});

test("12/20 甘めに数えても1日5箱まで", async () => {
  const { users: [a], start, end, advance } = await fixture();
  for (let i = 0; i < 30; i++) { const m = await start(); await end(m, 0); advance(8); await end(m, 0); }
  const s = await a.state();
  assert.equal(s.today, 5);
  assert.equal(s.count, 5);
});
