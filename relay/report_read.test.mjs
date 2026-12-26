import test from "node:test";
import assert from "node:assert/strict";
import { reportReadKey } from "./report_read.mjs";

const read = (auth, query = "?k=legacy") => reportReadKey(new Request("https://example.invalid/rpread" + query,
  { headers: auth == null ? {} : { Authorization: auth } }));

test("専用鍵をURLに含めず取得する", () => {
  assert.equal(read("Bearer demo-1_2", "?h=1"), "demo-1_2");
  assert.equal(read("bearer demo"), "demo");
});
test("移行中の旧形式はヘッダーなしの時のみ", () => {
  assert.equal(read(null), "legacy");
  assert.equal(read(null, ""), "");
  assert.equal(read("Bearer current"), "current");
});
test("形式不正なら旧形式に戻さない", () => {
  for (const value of ["Basic demo", "Bearer", "Bearer a b", "", "Bearer a, Bearer b"]) {
    assert.equal(read(value), "");
  }
});

import { recentReports } from "./report_read.mjs";
test("時間範囲だけを読み、個人情報や本文を既定で返さない", async () => {
  const now = 1797650000;
  const st = { list: async opt => {
    assert.deepEqual(opt, { start: "bug:" + (now-360).toString(36), end: "bug:" + (now+1).toString(36), limit: 101 });
    return new Map([["a", { id: "abc", t: now, txt: "example", nm: "hidden", acc: "hidden" }]]);
  }};
  assert.deepEqual((await recentReports(st, now, 0.1, false)).reports, [{id:"abc",t:now}]);
  assert.deepEqual((await recentReports(st, now, 0.1, true)).reports, [{id:"abc",t:now,text:"example"}]);
});
test("取り切れない件数と新着なしを区別する", async () => {
  const now = 1797650000;
  const list = async () => new Map(Array.from({length:101},(_,i)=>[i,{id:String(i),t:now}]));
  assert.equal((await recentReports({list}, now, 1, false)).incomplete, true);
  assert.deepEqual(await recentReports({list:async()=>new Map()}, now, 1, false), {incomplete:false,checkedAt:now,reports:[]});
});

// ---- 監視専用の鍵（env.RP_MONITOR_HASH）：実際の受け口 rpread を、にせの保存場所で通す ----
import { createHash, randomUUID } from "node:crypto";
import { monitorKey } from "./report_read.mjs";
import { ssAcct, __PR } from "./ss_acct.js";

// 自動の片づけ（ほかの処理の合間に置き場を読んで古い控えを消す）は、下で数えている読み書きの数に混ざるので、この試験の間は止める
__PR().off = 1;

const sha = s => createHash("sha256").update(s, "utf8").digest("hex");
const bearer = (key, query = "?view=recent") => new Request("https://example.invalid/ss-v1-acct/rpread" + query, { headers: key == null ? {} : { Authorization: "Bearer " + key } });

test("監視専用の鍵は、ハッシュが入っている時に Bearer でだけ合う", async () => {
  const key = "mon-" + randomUUID(), hash = sha("ss-monitor:" + key);
  assert.equal(await monitorKey(bearer(key), hash), key);
  assert.equal(await monitorKey(bearer(key), " " + hash.toUpperCase() + "\n"), key);
  for (const off of [undefined, null, "", "0", hash.slice(1), hash + "0", sha("ss-rpread:" + key), sha(key), { toString: () => hash }]) {
    assert.equal(await monitorKey(bearer(key), off), "");
  }
  assert.equal(await monitorKey(bearer(null, "?view=recent&k=" + key), hash), "");
  assert.equal(await monitorKey(bearer(key + "x"), hash), "");
  assert.equal(await monitorKey(new Request("https://example.invalid/rpread", { headers: { Authorization: "Basic " + key } }), hash), "");
});

function fixture() {
  const rows = new Map(), ops = { get: 0, put: 0, delete: 0, list: [], tx: 0 }, now = 1797650000;
  const st = {
    async get(k) { ops.get++; return structuredClone(rows.get(k)); },
    async put(k, v) { ops.put++; rows.set(k, structuredClone(v)); },
    async delete(k) { ops.delete++; return rows.delete(k); },
    async list(o = {}) {
      ops.list.push({ ...o });
      const keys = [...rows.keys()].sort().filter(k => (!o.prefix || k.startsWith(o.prefix)) && (!o.start || k >= o.start) && (!o.end || k < o.end) && (!o.startAfter || k > o.startAfter));
      return new Map(keys.slice(0, o.limit ?? Infinity).map(k => [k, structuredClone(rows.get(k))]));
    },
    transaction(fn) { ops.tx++; return fn(st); }
  };
  const add = (ago, tail, txt) => { const t = now - ago, id = t.toString(36) + tail; rows.set("bug:" + id, { id, t, acc: "acc-hidden", nm: "name-hidden", fid: "12345678", txt, inf: '{"pc":1,"lang":"ja"}', img: 0, s: "new" }); return { id, t }; };
  const old = add(7200, "aaaa", "text-old"), a = add(300, "bbbb", "text-a"), b = add(20, "cccc", "text-b");
  rows.set("rp:legacy1", { id: "legacy1", t: now - 100, txt: "text-legacy", nm: "name-hidden" });
  const monitor = "mon-" + randomUUID(), reader = "read-" + randomUUID();
  const envOff = { RPREAD_HASH: sha("ss-rpread:" + reader) }, env = { ...envOff, RP_MONITOR_HASH: sha("ss-monitor:" + monitor) };
  const call = (e, query, key) => ssAcct({ ctx: { storage: st }, env: e }, bearer(key, query), {}, "rpread", now);
  const reset = () => { ops.get = ops.put = ops.delete = ops.tx = 0; ops.list = []; };
  return { rows, ops, now, old, a, b, monitor, reader, env, envOff, call, reset };
}

test("監視専用の鍵：ハッシュを入れていない間は無効", async () => {
  const f = fixture();
  const res = await f.call(f.envOff, "?view=recent&h=0.2", f.monitor);
  assert.equal(res.status, 401);
  assert.equal(await res.text(), "auth\n");
  assert.deepEqual(f.ops.list, []);
  for (const bad of ["", "   ", "x", "0".repeat(63)]) assert.equal((await f.call({ ...f.envOff, RP_MONITOR_HASH: bad }, "?view=recent", f.monitor)).status, 401);
});

test("監視専用の鍵：view=recent で番号と時刻だけ。本文・名前は返さず、読むのは時間の範囲の1回だけ", async () => {
  const f = fixture();
  for (const query of ["?view=recent&h=0.2", "?view=recent&h=0.2&text=1"]) {
    f.reset();
    const res = await f.call(f.env, query, f.monitor), body = await res.text();
    assert.equal(res.status, 200);
    assert.ok(res.headers.get("Content-Type").startsWith("application/json"));
    assert.deepEqual(JSON.parse(body), { incomplete: false, checkedAt: f.now, reports: [f.a, f.b] });
    assert.ok(!/text-|hidden|12345678|legacy/.test(body));
    // 入れ物への負荷：確かめの1回（読むのは締め出しの印1つ）と、時間で区切った一覧1回（101件まで）。書き込みなし
    assert.deepEqual({ ...f.ops, list: f.ops.list.length }, { get: 1, put: 0, delete: 0, tx: 1, list: 1 });
    assert.deepEqual(f.ops.list[0], { start: "bug:" + (f.now - 720).toString(36), end: "bug:" + (f.now + 1).toString(36), limit: 101 });
  }
});

test("監視専用の鍵：view=recent 以外（全件の一覧）へは進めない。URL の ?k= でも受けない", async () => {
  const f = fixture();
  for (const query of ["", "?h=72", "?view=all", "?view=recent2", "?view=RECENT", "?text=1"]) {
    f.reset();
    const res = await f.call(f.env, query, f.monitor);
    assert.equal(res.status, 403, query);
    assert.equal(await res.text(), "view\n");
    assert.deepEqual(f.ops.list, []);
    assert.equal(f.ops.put, 0);
  }
  const byUrl = await f.call(f.env, "?view=recent&k=" + f.monitor, null);
  assert.equal(byUrl.status, 401);
  assert.equal(await byUrl.text(), "auth\n");
});

test("見回り用の鍵は今までどおり（?k= の一覧、Bearer の view=recent と本文）", async () => {
  const f = fixture();
  for (const e of [f.envOff, f.env]) {
    const legacy = await f.call(e, "?h=1&k=" + f.reader, null), txt = await legacy.text();
    assert.equal(legacy.status, 200);
    assert.ok(txt.includes("text-a") && txt.includes("text-b") && txt.includes("text-legacy") && !txt.includes("text-old"));
    const recent = await (await f.call(e, "?view=recent&h=0.2&text=1", f.reader)).json();
    assert.deepEqual(recent.reports, [{ ...f.a, text: "text-a" }, { ...f.b, text: "text-b" }]);
    assert.deepEqual((await (await f.call(e, "?view=recent&h=0.2", f.reader)).json()).reports, [f.a, f.b]);
  }
});

test("まちがった鍵は1回につき1つだけ数え、8回で締め出す。締め出しの間は正しい監視専用の鍵も通さない", async () => {
  const f = fixture(), fails = () => [...f.rows].filter(([k]) => k.startsWith("auth-fail:"));
  assert.equal((await f.call(f.env, "?view=recent", "wrong")).status, 401);
  assert.equal(fails().length, 1);
  assert.equal(fails()[0][1].n, 1);
  assert.equal((await f.call(f.env, "?view=recent", f.monitor)).status, 200);   // 正しい鍵で通ると、数えは消える
  assert.equal(fails().length, 0);
  for (let i = 0; i < 7; i++) assert.equal((await f.call(f.env, "?view=recent", "wrong" + i)).status, 401);
  assert.equal((await f.call(f.env, "?view=recent", "wrong7")).status, 429);
  f.reset();
  assert.equal((await f.call(f.env, "?view=recent", f.monitor)).status, 429);
  assert.equal((await f.call(f.env, "?h=1&k=" + f.reader, null)).status, 429);
  assert.deepEqual(f.ops.list, []);
});
