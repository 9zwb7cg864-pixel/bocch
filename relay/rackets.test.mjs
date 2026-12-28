// node --test rackets.test.mjs。称号「ラケット収集家」：端末にだけ記録されたラケット（コインのガチャ・お店・パス）を数える（12/28）
import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./ranking-fixture.mjs";
import { RK_FREE } from "./rackets.js";

const own = (from, to) => Object.fromEntries([[0, 1], ...Array.from({ length: to - from + 1 }, (_, i) => [from + i, 1])]);
const prof = (o, coin, games = 50) => ({ "ss-prof": JSON.stringify({ lv: 5, coin, games, rk: { own: o, eq: 0 } }) });
const entry = (r, k) => r.list.find(x => x.key === k);
// 今の版の端末と同じ保存（土台 bs と番号を送る）
let seq = 0;
// 端末の中身は、サーバーにそろえた中身（土台）にコインとラケットを書いたもの（サーバーが足した xmCoin なども持っている）
const save = (a, p) => {
  const bs = a.read().p, n = JSON.parse(p["ss-prof"]), L = { ...JSON.parse(bs["ss-prof"]), coin: n.coin, rk: n.rk };
  seq += 1; return a.api("save", { p: { "ss-prof": JSON.stringify(L) }, bs, bq: seq, nq: seq + 1, dv: "dev1" });
};

test("今の保存にある35本（コインのガチャ・お店の分）は、そのまま数えて称号が取れる", async t => {
  const f = fixture(t), a = await f.user();
  delete a.read().rkv; Object.assign(a.read(), { p: prof(own(1, 35), 1000), gear: { rk: ["40"] } });
  const r = await a.api("ttl");
  assert.equal(entry(r, "racket30").n, 30);
  assert.ok(r.titles.includes("racket30"));
  assert.equal(entry(r, "allRackets").n, 36);   // 35＋ジェムで買った1本
});

test("控えを作った後に、コインを使わずラケットだけ書き足しても、数は RK_FREE 本しか増えない", async t => {
  const f = fixture(t), a = await f.user();
  delete a.read().rkv; Object.assign(a.read(), { p: prof(own(1, 5), 3000) });
  assert.equal(entry(await a.api("ttl"), "racket30").n, 5);
  await save(a, prof(own(1, 60), 3000));
  const r = await a.api("ttl");
  assert.equal(entry(r, "racket30").n, 5 + RK_FREE);
  assert.ok(!r.titles.includes("racket30"));
  // あとでほかの物にコインを使っても、端末に残っているラケットはその分ずつ認める
  await save(a, prof(own(1, 60), 3000 - 200 * 3));
  assert.equal(entry(await a.api("ttl"), "racket30").n, 5 + RK_FREE + 3);
});

test("コインのガチャで25本引いた分（コインが減った）は数に入り、30本で称号が取れる", async t => {
  const f = fixture(t), a = await f.user();
  delete a.read().rkv; Object.assign(a.read(), { p: prof(own(1, 5), 12000) });
  await a.api("ttl");
  let coin = 12000;
  for (let n = 6; n <= 30; n += 5) { coin -= 350 * 5; await save(a, prof(own(1, n + 4), coin)); }
  const r = await a.api("ttl");
  assert.equal(entry(r, "racket30").n, 30);
  assert.ok(r.titles.includes("racket30"));
});

test("停止・警告した人は、今の保存の分を数えない", async t => {
  const f = fixture(t), a = await f.user();
  delete a.read().rkv; Object.assign(a.read(), { p: prof(own(1, 40), 1000), warnT: 1 });
  const r = await a.api("ttl");
  assert.equal(entry(r, "racket30").n, 0);
});
