// 更新（サーバーの入れ替え）で結果が届かなかった試合を探して、レートを補う道具。
// 使い方（bocch のリポジトリで。合言葉は環境変数 SS_OWNER_CODE に、持ち主が自分で入れておく。ここには書かない・表示しない）
//   node tools/hoten/hoten.mjs scan --from 2026-12-18T09:55+09:00 --to 2026-12-18T10:40+09:00
//      → 候補を tools/hoten/out/candidates.json に書く（見るだけ）
//   node tools/hoten/hoten.mjs plan [--loser]
//      → 候補と今のレートから、足す量の計画を out/plan.json と out/plan.txt に書く（見るだけ）。--loser を付けると負けた側も引く
//   node tools/hoten/hoten.mjs apply --yes
//      → plan.json のとおりに補う。済んだ試合は out/applied.json に記録し、二度は補わない
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.SS_BASE || "https://bocch.9zwb7cg864.workers.dev/ss-v1-acct/";   // SS_BASE は手元で試す時だけ
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "out");
const RK = 32, RT0 = 1000, WIN = 11, CAP = 15;
const code = process.env.SS_OWNER_CODE || "";
const args = process.argv.slice(2), cmd = args[0], opt = k => { const i = args.indexOf("--" + k); return i < 0 ? null : (args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const die = m => { console.error("止めました：" + m); process.exit(1); };
const rd = f => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
const wr = (f, v) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, f), typeof v === "string" ? v : JSON.stringify(v, null, 1)); };

async function call(action, body) {
  if (!code) die("環境変数 SS_OWNER_CODE（持ち主の合言葉）が入っていません");
  for (let i = 0; i < 4; i++) {
    let r, j;
    try { r = await fetch(BASE + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, ...body }) }); j = await r.json(); }
    catch (e) { await sleep(2000 * (i + 1)); continue; }
    if (r.status === 401 || r.status === 403 || j.err === "auth") die("合言葉が合いません（" + r.status + "）");
    if (r.status >= 500) { await sleep(2000 * (i + 1)); continue; }
    await sleep(400);   // サーバーを混ませないよう、1回ごとに少し待つ
    return j;
  }
  die(action + " が4回続けて失敗しました");
}

// omt は「アカウントの番号」で絞る作りなので、時刻（秒）の先頭6けた以上を番号の代わりに渡して、その時間の記録だけを拾う
function prefixes(t0, t1) {
  const out = new Set();
  for (let t = t0 - (t0 % 10000); t <= t1; t += 10000) out.add(String(t).slice(0, 6));
  return [...out];
}
async function scanAll(scan, t0, t1, useTime) {
  const hit = new Map();
  for (const p of prefixes(t0, t1)) {
    let start = "";
    for (let g = 0; g < 200; g++) {
      const j = await call("omt", { id: p, scan, start, ...(useTime ? { t0, t1 } : {}) });
      for (const { k, v } of j.hit || []) hit.set(k, v);
      if ((j.c | 0) > 300) console.warn("注意：" + scan + " の1回の結果が300件を超え、切れている可能性があります。時間の幅を狭めてください");
      if (!j.next) break; start = j.next;
    }
  }
  return hit;
}

// 点数の控え（hs）から勝った人を決める。s は [自分, 相手]。ゲームと同じ決まり：11点先取・2点差・15点で終わり
function byScore(hs, a, b) {
  const done = (me, op) => me >= WIN && (me - op >= 2 || me >= CAP);
  for (const [id, op] of [[a, b], [b, a]]) {
    const x = hs && hs[id]; if (!x || !Array.isArray(x.s)) continue;
    const [me, them] = x.s;
    if (done(me, them)) return { w: id, l: op, how: "点数の控え " + me + "-" + them };
    if (done(them, me)) return { w: op, l: id, how: "点数の控え " + me + "-" + them + "（" + id + " から見て）" };
  }
  return null;
}

if (cmd === "scan") {
  const t0 = Math.floor(Date.parse(opt("from")) / 1000), t1 = Math.floor(Date.parse(opt("to")) / 1000);
  if (!t0 || !t1 || t1 <= t0 || t1 - t0 > 3 * 3600) die("--from と --to を、3時間以内の幅で付けてください（例 2026-12-18T09:55+09:00）");
  console.log("始まった試合（rf）を探しています…");
  const rf = await scanAll("rf", t0, t1, true);
  console.log("決まった試合（rd）を探しています…");
  const rdx = await scanAll("rd", t0, t1 + 1800, true);
  console.log("片方だけ届いた結果（rm）と点数の控え（hs）を探しています…");
  const rm = await scanAll("rm", t0, t1 + 1800, true), hs = await scanAll("hs", t0, t1 + 1800, false);
  const out = [];
  for (const [k, v] of rf) {
    if (!v || !v.b || v.w) continue;   // 相手がそろっていない・途中抜けで決まった試合は除く
    const m = k.slice(3); if (rdx.has("rd:" + m)) continue;
    const r = rm.get("rm:" + m) || null, h = hs.get("hs:" + m) || null;
    let dec = null;
    if (r && typeof r.win === "boolean" && r.reported) dec = { w: r.win ? r.id : r.op, l: r.win ? r.op : r.id, how: "片方の申告（" + r.id + " が" + (r.win ? "勝ち" : "負け") + "と送った）" };
    const sc = byScore(h, v.a, v.b);
    if (dec && sc && sc.w !== dec.w) dec = { ...dec, how: dec.how + "／点数と食い違い", clash: 1 };
    if (!dec && sc) dec = sc;
    out.push({ m, t: v.t, a: v.a, b: v.b, rm: r, hs: h, dec });
  }
  out.sort((x, y) => x.t - y.t);
  wr("candidates.json", { from: t0, to: t1, made: Date.now(), list: out });
  const n = out.filter(x => x.dec && !x.dec.clash).length;
  console.log("候補 " + out.length + " 試合（勝敗が決められた " + n + "・決められない／食い違い " + (out.length - n) + "）→ out/candidates.json");
  process.exit(0);
}

if (cmd === "plan") {
  const C = rd("candidates.json"), done = fs.existsSync(path.join(DIR, "applied.json")) ? rd("applied.json") : {};
  const ok = C.list.filter(x => x.dec && !x.dec.clash && !done[x.m]);
  const ids = [...new Set(ok.flatMap(x => [x.dec.w, x.dec.l]))];
  const cur = {}; for (let i = 0; i < ids.length; i += 300) Object.assign(cur, (await call("ort", { ids: ids.slice(i, i + 300) })).a || {});
  const loser = !!opt("loser"), plan = [], lines = [];
  for (const x of ok) {
    const W = cur[x.dec.w], L = cur[x.dec.l]; if (!W || !L) { lines.push("× " + x.m + " アカウントが見つからない"); continue; }
    const rw = W[0] || RT0, rl = L[0] || RT0, d = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (rl - rw) / 400)))));
    plan.push({ m: x.m, w: x.dec.w, l: x.dec.l, d, loser, how: x.dec.how });
    lines.push("○ " + new Date(x.t * 1000).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) + "  " + (W[3] || x.dec.w) + " +" + d + "・勝ち+1" + (loser ? "  ／  " + (L[3] || x.dec.l) + " -" + d + "・負け+1" : "") + "  （" + x.dec.how + "）");
  }
  for (const x of C.list.filter(x => !x.dec || x.dec.clash)) lines.push("？ " + x.m + " 勝敗を決められない（" + (x.dec ? x.dec.how : "点数の控えも申告もない") + "）  " + x.a + " 対 " + x.b + "  点数 " + JSON.stringify(x.hs));
  wr("plan.json", plan); wr("plan.txt", lines.join("\n") + "\n");
  console.log(lines.join("\n")); console.log("\n補う試合 " + plan.length + "（out/plan.json）。決められないものは補いません");
  process.exit(0);
}

if (cmd === "apply") {
  if (opt("yes") !== true) die("--yes を付けた時だけ補います（持ち主が plan.txt を見て「はい」と言ってから）");
  const plan = rd("plan.json"), done = fs.existsSync(path.join(DIR, "applied.json")) ? rd("applied.json") : {};
  let n = 0;
  for (const p of plan) {
    if (done[p.m]) continue;
    const why = "更新で届かなかった試合の補填 " + p.m.slice(0, 12);
    const a = await call("oadj", { id: p.w, rt: p.d, rw: 1, why });
    let b = null; if (p.loser) b = await call("oadj", { id: p.l, rt: -p.d, rl: 1, why });
    done[p.m] = { t: Date.now(), w: a && a.after, l: b && b.after }; wr("applied.json", done); n++;
    console.log("補いました " + p.m + "  " + (a.nm || p.w) + " " + a.before.rt + "→" + a.after.rt);
  }
  console.log("済み " + n + " 試合（out/applied.json）");
  process.exit(0);
}
die("scan / plan / apply のどれかを付けてください");
