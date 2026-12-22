// 実際のアカウントや外部通信を使わずに、保存と認証の境界を確認する。
import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import { checkPass, digest, reportImage } from "./security.js";

const NOW = Date.parse("2026-12-20T12:00:00+09:00") / 1000;   // 期間限定の配布で結果が変わらないよう、時刻を固定する

function fixture() {
  const rows = new Map();
  const st = {
    async get(k) { return structuredClone(rows.get(k)); },
    async put(k, v) { rows.set(k, structuredClone(v)); },
    async delete(k) { return rows.delete(k); },
    async list({ prefix, startAfter = "", limit = Infinity }) {
      const keys = [...rows.keys()].sort().filter(k => k.startsWith(prefix) && k > startAfter);
      return new Map(keys.slice(0, limit).map(k => [k, structuredClone(rows.get(k))]));
    },
    transaction(fn) { return fn(st); }
  };
  const code = crypto.randomUUID();
  const post = async (action, data, status = 200) => {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    const env = { OWNER_HASH: await digest("ss-owner:" + code) };
    const res = await ssAcct({ ctx: { storage: st }, env }, req, {}, action, NOW);
    assert.equal(res.status, status, action);
    return res.json();
  };
  return { rows, st, post, code };
}

test("旧版の保存・土台・控え・読み込みで許可外の項目を引き継がない", async () => {
  const { post, st, rows } = fixture();
  const { id, sec } = await post("new", {});
  const pr = { lv: 4, games: 10, coin: 32, bp: { s: 1, p: 150 }, rk: { eq: 1 } };
  const valid = { "ss-prof": JSON.stringify(pr), "ss-vol": "0.3", "ss-lang": "ja", "ssMode": "2" };
  const p = { ...valid, "ss-stats-pw": "除外", "ss-unknown": "除外", "ss-cam": 4 };
  const user = { id, sec, dv: "first" };
  await post("save", { ...user, p });
  assert.deepEqual((await post("me", user)).p, valid);
  await post("save", { ...user, p: { "ss-owner-pw": "除外" } });
  assert.deepEqual((await post("me", user)).p, valid);
  await post("bk", { ...user, p });
  assert.deepEqual((await st.get("bk:" + id)).p, valid);
  const a = await st.get("a:" + id);
  a.p["ss-owner-pw"] = "除外";
  await st.put("a:" + id, a);
  assert.deepEqual((await post("me", user)).p, valid);
  const saved = await post("save", { ...user, p, bs: p, bq: 1, nq: 2 });
  assert.equal(saved.m3, 1);
  const result = JSON.parse((await post("me", user)).p["ss-prof"]);
  assert.equal(result.coin, pr.coin);
  assert.equal(result.bp.p, pr.bp.p);
  assert.equal(result.rk.eq, 1);
  for (const row of rows.values()) assert.ok(!JSON.stringify(row).includes("除外"));
});

test("点検と削除は持ち主だけが実行でき、件数以外の保存内容を返さない", async () => {
  const { post, st, code, rows } = fixture();
  const p = { "ss-prof": "{}", "ss-owner-pw": "除外", "ss-stats-pw": "除外", "ss-unknown": "残す" };
  for (let i = 0; i < 26; i++) await st.put("a:" + i, { p });
  for (const k of ["pv:", "bk:", "hd:", "pw:"]) await st.put(k + "1", { p });
  await st.put("dl:1", { p, top: { "ss-owner2": "除外" } });
  await post("oclean", { mode: "check" }, 401);
  await post("oclean", { mode: "erase", code }, 400);
  await post("oclean", { mode: "check", code, next: "invalid" }, 400);
  async function run(mode) {
    let next = "", r;
    do {
      r = await post("oclean", { mode, next, code, confirm: mode === "erase" });
      assert.deepEqual(Object.keys(r).sort(), ["checked", "found", "next", "ok", "removed"]);
      assert.ok(!JSON.stringify(r).includes("除外"));
      next = r.next;
    } while (next);
    assert.equal(r.checked, 31);
    return [r.found, r.removed];
  }
  assert.deepEqual(await run("check"), [31, 0]);
  assert.deepEqual(await run("erase"), [31, 31]);
  assert.deepEqual(await run("check"), [0, 0]);
  for (const row of rows.values()) {
    assert.deepEqual(row.p, { "ss-prof": "{}", "ss-unknown": "残す" });
    assert.ok(!JSON.stringify(row).includes("除外"));
  }
});

test("プロフィールは一覧にある番号だけを返す", async () => {
  const { post } = fixture();
  const { id, sec } = await post("new", {}), viewer = await post("new", {});
  const fid = "12345678";
  async function read(ch, rk, sh, tech) {
    const pr = { fid, ch: { eq: ch }, rk: { eq: rk }, gr: { sh: { eq: sh } }, tech: [tech] };
    await post("save", { id, sec, p: { "ss-prof": JSON.stringify(pr) } });
    const { prof: p } = await post("prof", { id: viewer.id, sec: viewer.sec, fid });
    return [p.ch, p.rk, p.sh, p.tech];
  }
  assert.deepEqual(await read("frank", 100, "1", "hayai"), ["frank", "100", "1", "hayai"]);
  assert.deepEqual(await read("<b>", 9999, "constructor", "x"), ["sausage", "0", "0", ""]);
});

test("偽の画像や過去の不正な画像を返さず、報告本文は残す", async () => {
  const { post, st, code } = fixture();
  const { id, sec } = await post("new", {});
  const img = "data:image/jpeg;base64," + btoa("x".repeat(60));
  assert.equal(reportImage(img), "");
  assert.equal(reportImage("data:image/svg+xml;base64,AAAA"), "");
  await post("rpt", { id, sec, txt: "確認中", img });
  const [report] = (await post("rpl", { code })).list;
  assert.equal(report.txt, "確認中");
  assert.equal(report.img, 0);
  await st.put("bugi:" + report.id, img);
  assert.equal((await post("rpimg", { code, rid: report.id })).img, "");
});

test("連続失敗の停止中は正しい入力でも通らず、成功時と期限後は再開できる", async () => {
  const { st, rows } = fixture();
  const req = new Request("https://local.invalid/");
  const key = crypto.randomUUID(), expected = await digest(key);
  const check = value => checkPass(st, req, "owner", value, expected);
  assert.equal(await check(""), 401);
  assert.equal(await check(key), 200);
  assert.equal(rows.size, 0);
  for (let i = 0; i < 7; i++) assert.equal(await check(""), 401);
  assert.equal(await check(""), 429);
  assert.equal(await check(key), 429);
  const [entry] = rows.values();
  entry.until = Math.floor(Date.now() / 1000) - 1;
  assert.equal(await check(key), 200);
  assert.equal(rows.size, 0);
});
