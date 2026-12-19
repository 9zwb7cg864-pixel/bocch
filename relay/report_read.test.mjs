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
