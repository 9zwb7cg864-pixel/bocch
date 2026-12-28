// 称号「ラケット収集家」「全ラケット」の数え方（12/28）。
// コインのガチャ・コインのお店・パスのラケットは、端末の保存（ss-prof の rk.own）にしか記録がない。
// 端末の値をそのまま数えると、保存を書きかえるだけで称号が取れてしまうので、
// サーバーが「認めたラケット」の控え a.rkv を持つ。
// ・控えを作る時（初めて）は、その時サーバーにある保存の分を入れる。停止・警告した人は空から。
// ・それからは、保存で新しく出てきたラケットを、コインが減った分（a.rkc にためる）で1本 RK_COST ずつ認める。
//   コインの増え方はサーバーの増えすぎ止め（gdCheck）で抑えているので、ラケットだけを書き足しても数に入らない。
// ・パスの段のラケット（シーズンに2本）など、コインを使わない分は RK_FREE 本まで認める。
// ・認められなかったラケットは、端末に残っている間、次の保存でまた確かめる。
export const RK_COST = 200;      // いちばん安いコインの買い方（お店のノーマル 250 の2割引）
export const RK_FREE = 4;
const RK_CMAX = 50000;           // ためておけるコインの分の上限
const RK_LIM = "100";            // パスの50段目の限定ラケット（サーバーが a.rkLim で記録）
const idOk = k => /^([1-9]\d?|100)$/.test(k);
const prof = p => { try { const x = JSON.parse((p || {})["ss-prof"] || "null"); return x && typeof x === "object" && !Array.isArray(x) ? x : null; } catch (e) { return null; } };
export const localIds = f => { const o = f && f.rk && f.rk.own; return o && typeof o === "object" && !Array.isArray(o) ? Object.keys(o).filter(k => idOk(k) && o[k]) : []; };
// 控えが無ければ作る。S＝控えを作る時に使う保存（無ければ a.p）
export function rkInit(a, S) {
  if (Array.isArray(a.rkv)) return false;
  const gear = new Set((a.gear?.rk || []).map(String));
  a.rkv = a.ban || a.warnT ? [] : localIds(S === undefined ? prof(a.p) : S).filter(k => !gear.has(k)).slice(0, 100);
  return true;
}
// 保存の時に呼ぶ。S＝サーバーの今の保存、N＝これから保存する中身（増えすぎ止めの後）
export function rkSave(a, S, N) {
  rkInit(a, S);
  const drop = Math.max(0, (+(S && S.coin) || 0) - (+(N && N.coin) || 0));
  a.rkc = Math.min(RK_CMAX, Math.max(0, +a.rkc || 0) + (Number.isFinite(drop) ? drop : 0));
  const have = new Set([...a.rkv, ...(a.gear?.rk || []).map(String)]);
  for (const k of localIds(N).filter(k => !have.has(k)).sort((x, y) => x - y)) {
    if (a.rkc >= RK_COST) a.rkc -= RK_COST;
    else if ((a.rkf | 0) < RK_FREE) a.rkf = (a.rkf | 0) + 1;
    else continue;
    a.rkv.push(k); have.add(k);
  }
  a.rkc = Math.round(a.rkc);
}
// 称号で数えるラケットの種類
export function rkCount(a) {
  rkInit(a);
  const s = new Set([...(a.gear?.rk || []).map(String), ...a.rkv]);
  if (a.rkLim) s.add(RK_LIM);
  return [...s].filter(idOk).length;
}
