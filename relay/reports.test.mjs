import test from "node:test";
import assert from "node:assert/strict";
import { ssAcct } from "./ss_acct.js";
import { digest } from "./security.js";

const now = 1797900000;
function report(i) {
  // 同じ秒の報告が100件ごとの区切りをまたぐようにする。
  const t = now - Math.floor(i / 3);
  const id = t.toString(36) + (9999 - i);
  return { id, t, acc: "test", nm: "テスト", fid: "00000001", txt: "報告-" + i,
    inf: JSON.stringify({ lang: "ja", pc: false, ver: "test" }), img: i % 2,
    s: i % 2 ? "done" : "new", memo: "メモ" };
}

async function fixture(t, count) {
  const reports = Array.from({ length: count }, (_, i) => report(i));
  const rows = new Map(reports.map(r => ["bug:" + r.id, r]));
  const storage = {
    get: async key => rows.get(key),
    transaction: fn => fn(storage),
    put: () => assert.fail("読み取り中の書き込み"),
    delete: () => assert.fail("読み取り中の削除"),
    async list({ prefix = "", start = "", startAfter, end, reverse, limit }) {
      const keys = [...rows.keys()].filter(k => k.startsWith(prefix) && k >= start &&
        (startAfter === undefined || k > startAfter) && (end === undefined || k < end)).sort();
      if (reverse) keys.reverse();
      return new Map(keys.slice(0, limit).map(k => [k, rows.get(k)]));
    }
  };
  const code = crypto.randomUUID();
  const env = { OWNER_HASH: await digest("ss-owner:" + code), RPREAD_HASH: await digest("ss-rpread:" + code) };
  const obj = { ctx: { storage }, env };
  t.after(() => clearInterval(obj.ssMon?.tkI));
  async function read(action) {
    const req = action === "rpl"
      ? new Request("https://local.invalid/rpl", { method: "POST", body: JSON.stringify({ code }) })
      : new Request("https://local.invalid/rpread?k=" + code + "&h=1");
    const res = await ssAcct(obj, req, {}, action, now);
    assert.equal(res.status, 200);
    return action === "rpl" ? res.json() : res.text();
  }
  return { rows, reports, read };
}

test("rpl は650件から最新300件を重複・欠落なく報告ページ用の形で返し、状態を変えない", async t => {
  const { rows, reports, read } = await fixture(t, 650);
  const before = structuredClone(rows);
  const result = await read("rpl");
  assert.equal(result.list.length, 300);
  assert.equal(new Set(result.list.map(r => r.id)).size, 300);
  assert.deepEqual(result.list.map(r => r.id), reports.slice(0, 300).map(r => r.id));
  assert.deepEqual(result, { list: Array.from({ length: 300 }, (_, i) => report(i)) });
  assert.deepEqual(rows, before);
});

test("rpread は直近の500件を新しい順で読み、既読やメモを変更しない", async t => {
  const { rows, read } = await fixture(t, 650);
  const before = structuredClone(rows);
  const text = await read("rpread");
  assert.match(text, /新しい報告：500件／まだ対応していない報告：250件/);
  const ids = [...text.matchAll(/報告-(\d+)/g)].map(m => Number(m[1]));
  assert.deepEqual(ids, Array.from({ length: 500 }, (_, i) => i));
  assert.deepEqual(rows, before);
});

test("rpl は旧形式の報告も時刻順に混ぜ、レート記録と添付画像を除く", async t => {
  const { rows, reports, read } = await fixture(t, 2);
  const old = report(6);
  rows.set("rp:" + old.id, old);
  rows.set("rp:20261222:1", { txt: "レート記録" });
  rows.set("bugi:" + old.id, "画像");
  assert.deepEqual(await read("rpl"), { list: [...reports, old] });
});
