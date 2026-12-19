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
