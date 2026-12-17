import test from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { START } from "./xmas.js";

const m = "match1218", t = START + 100;
let generation = 0;

// 再起動のたびにモジュールを読み直す。中断時は確定前の書き込みをすべて捨てる。
async function boot(saved = new Map(), stop = 0) {
  const { ssAcct } = await import("./ss_acct.js?restart=" + ++generation);
  let rows = structuredClone(saved), reads = 0, writes = 0, tail = Promise.resolve();
  function checkpoint() {
    if (++writes === stop) throw new Error("保存中断");
  }
  const store = map => ({
    async get(k) { reads++; return structuredClone(map.get(k)); },
    async put(k, v) { map.set(k, structuredClone(v)); checkpoint(); },
    async delete(k) { map.delete(k); checkpoint(); }
  });
  const storage = {
    get: k => store(rows).get(k), put: (k,v) => store(rows).put(k,v), delete: k => store(rows).delete(k),
    transaction(fn) {
      const p = tail.then(async () => {
        const draft = structuredClone(rows), result = await fn(store(draft));
        rows = draft;
        return result;
      });
      tail = p.catch(() => {});
      return p;
    }
  };
  async function send(action, data, now = t) {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const res = await ssAcct({ env: {}, ctx: { storage } }, req, {}, action, now);
    assert.equal(res.status, 200, action);
    return res.json();
  }
  return { send, get reads() { return reads; }, get rows() { return rows; }, get writes() { return writes; } };
}

async function setup(doubles = false) {
  const db = await boot(), u = [];
  for (let i = 0; i < (doubles ? 4 : 2); i++) {
    const { id, sec } = await db.send("new", {});
    u.push({ id, sec, m, code: m });
  }
  if (doubles) {
    db.rows.set("dqx:" + m, { A: [u[0].id,u[2].id], B: [u[1].id,u[3].id], t, rp: {}, pt: [1,1] });
  } else {
    for (const [i, user] of u.entries()) {
      user.op = u[1-i].id;
      await db.send("rstart", user);
    }
  }
  return { db, u };
}

for (const action of ["rate","rate2","rff","dqff"]) {
  test(action + " 保存の各段階で中断・再起動・再送、確定後の応答消失", async ctx => {
    const doubles = action === "rate2" || action === "dqff";
    const { db, u } = await setup(doubles);
    const cut = action.endsWith("ff");
    let firstReport;
    if (cut) {
      await db.send("rhb", { ...u[0], q: 1, s: [1,2] });
      // 再起動しても保存間隔と切断の猶予を超えていることが確実なケース。
      for (let n = 0; n <= 60; n += 5) await db.send("rhb", { ...u[1], s: [2,1] }, t+n);
    } else if (doubles) {
      assert.equal((await db.send(action, { ...u[0], win: false }, t+14)).wait, 1);
    } else {
      const first = db.send(action, { ...u[0], win: false }, t+14);
      for (let i = 0; i < 1000 && !db.rows.has("rm:" + m); i++) await new Promise(resolve => setTimeout(resolve, 1));
      assert.ok(db.rows.has("rm:" + m));
      firstReport = db.rows;
      assert.equal((await db.send(action, { ...u[1], win: true }, t+15)).d, 16);
      assert.equal((await first).d, -16);
    }
    const before = firstReport ?? db.rows;
    const settle = server => server.send(action, { ...u[1], win: true }, t+(cut ? 60 : 15));
    const clean = await boot(before);
    assert.equal((await settle(clean)).d, 16);
    assert.ok(clean.writes >= 5);
    const deltas = doubles ? [-16,16,cut ? 0 : -16,16] : [-16,16];
    for (const [i, d] of deltas.entries()) {
      const a = clean.rows.get("a:" + u[i].id), p = doubles ? "d" : "";
      assert.equal(a[p+"rt"] ?? 1000, 1000+d);
      assert.equal(a[p+"rw"] | 0, +(d > 0));
      assert.equal(a[p+"rl"] | 0, +(d < 0));
      if (cut && !i) assert.equal(a.lq.filter(x => x.m === m).length, 1);
    }
    for (let n = 1; n <= clean.writes; n++) {
      const interrupted = await boot(before, n);
      await assert.rejects(settle(interrupted), /保存中断/);
      assert.ok(isDeepStrictEqual(interrupted.rows, before));
      const retry = await boot(interrupted.rows);
      assert.equal((await settle(retry)).d, 16);
      assert.ok(isDeepStrictEqual(retry.rows, clean.rows));
    }
    ctx.diagnostic(clean.writes + "か所で中断");
    const replay = await boot(clean.rows);
    const duplicate = await Promise.all([settle(replay), settle(replay)]);
    assert.deepEqual(duplicate.map(x => x.d), [16,16]);
    if (!doubles) {
      await replay.send("rstart", u[0], t+1000);
      for (const kind of ["rate","rff"]) assert.equal((await replay.send(kind,u[0],t+1000)).d,-16);
    }
    assert.ok(isDeepStrictEqual(replay.rows, clean.rows));
  });
}

test("旧形式の点数記録だけでは切断扱いしない。本人確認済みの合図は再起動後も保護", async () => {
  const { db, u } = await setup();
  db.rows.set("hs:" + m, { [u[0].id]: { t, s: [1,0] } });
  await db.send("rhb", { ...u[1], s: [0,1] }, t+20);
  const restarted = await boot(db.rows);
  await restarted.send("rhb", { m, id: u[1].id, aw: 10000 }, t+21);
  const beat = restarted.rows.get("hs:" + m)[u[1].id];
  assert.deepEqual(Object.keys(beat).sort(), ["g","s","sv","t","verified"]);
  assert.equal(beat.t, t+20);
  assert.equal((await restarted.send("rff", u[1], t+21)).wait, 1);
});

test("両者の合図が続く場合、再起動後も点数で決定し敗者の保護は1回", async () => {
  const { db, u } = await setup();
  const pulse = async (server, n) => {
    for (const [i,user] of u.entries()) await server.send("rhb", { ...user, s: i ? [1,2] : [2,1] }, t+n);
  };
  await pulse(db, 0);
  assert.equal((await db.send("rff", u[0])).wait, 1);
  const resumed = await boot(db.rows);
  for (const n of [5,10,15]) await pulse(resumed, n);
  assert.equal((await resumed.send("rff", u[0], t+16)).d, 16);
  const again = await boot(resumed.rows);
  const loser = await again.send("rff", u[1], t+17);
  assert.equal(loser.prot, 1);
  assert.equal(loser.d, 0);
  assert.equal(again.rows.get("a:" + u[1].id).dcp.n, 1);
  assert.ok(isDeepStrictEqual(again.rows, resumed.rows));
});

test("合図が途切れた本人が復帰後に申告、再起動を挟んでも相手の勝ち", async () => {
  const { db, u } = await setup();
  await db.send("rhb", u[0]);
  const resumed = await boot(db.rows);
  for (const n of [0,5,10,15]) await resumed.send("rhb", u[1], t+n);
  await resumed.send("rhb", u[0], t+15);
  const again = await boot(resumed.rows);
  const result = await again.send("rff", u[0], t+16);
  assert.equal(result.d,-16);
  assert.equal(result.why,"gap");
});

test("旧版の単独報告も同じ試合なら一度だけ反映", async () => {
  const { db, u } = await setup();
  const report = { ...u[0], m: m+"solo", solo: 1, win: true };
  assert.equal((await db.send("rate", report)).d, 8);
  const resumed = await boot(db.rows);
  assert.equal((await resumed.send("rate", report)).d, 8);
  assert.ok(isDeepStrictEqual(resumed.rows, db.rows));
});

test("変化なしはメモリのみ。30秒・得点・離席・途切れで保存", async () => {
  const { db, u } = await setup();
  const pulse = (n, score = 0, aw = 0) => db.send("rhb", { ...u[0], s: [score,0], aw }, t+n);
  await pulse(0);
  const { reads, writes } = db;
  for (let n = 5; n < 30; n += 5) await pulse(n);
  assert.equal(db.reads, reads);
  assert.equal(db.writes, writes);
  await pulse(30);
  await pulse(35,1);
  await pulse(40,1,9000);
  await pulse(45,1,9000);
  assert.equal(db.writes, writes+3);
  await pulse(57,1);
  assert.equal(db.writes, writes+4);
  assert.equal(db.rows.get("hs:"+m)[u[0].id].g, t+57);
});

for (const action of ["rff","dqff"]) {
  test(action + " 保存後25秒間の合図が消えても復帰直後に切断とみなさない", async () => {
    const { db, u } = await setup(action === "dqff");
    for (let n = 0; n <= 25; n += 5) {
      for (const user of u) await db.send("rhb", user, t+n);
    }
    const resumed = await boot(db.rows);
    assert.equal((await resumed.send(action,u[1],t+26)).wait, 1);
    for (const user of u) await resumed.send("rhb", user, t+27);
    assert.equal((await resumed.send(action,u[1],t+28)).wait, 1);
    for (const user of u) await resumed.send("rhb", { ...user, s: [1,0] }, t+30);
    for (const user of u) assert.equal(resumed.rows.get("hs:"+m)[user.id].g, 0);
    for (const n of [35,40,45]) await resumed.send("rhb", u[1], t+n);
    assert.equal((await resumed.send(action,u[1],t+45)).d, 16);
  });
}

test("得点保存に失敗したら次の同じ合図で再試行する", async () => {
  const { db, u } = await setup();
  const server = await boot(db.rows, 2);
  await server.send("rhb", { ...u[0], s: [0,0] });
  const point = { ...u[0], s: [1,0] };
  await assert.rejects(server.send("rhb", point, t+5), /保存中断/);
  await server.send("rhb", point, t+10);
  assert.deepEqual(server.rows.get("hs:"+m)[u[0].id].s, [1,0]);
});
