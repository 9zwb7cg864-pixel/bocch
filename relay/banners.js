// ホームの帯（お知らせ・リンク・投票）を、保存するデータで足したり下げたりする（2026-12-27）。
// サーバーのプログラムを入れ替えないので、混んでいる時でも試合に響かずに変えられる。
// 保存の形："bns" に [{ id, t0, t1, c, t, s, h, b, u, ul, p, tr:{ 言語:[帯の大きい文字, 小さい文字, 見出し, 本文の行, ボタン] } }, …]
//   off:1 … 最初からある帯（ss_acct.js の BNS）を下げた印。
const KEY = "bns", MAX = 12, WAIT = 60;
export const LANGS = ["en", "id", "ko", "th", "vi", "zh-TW"];
const C = { st: null, t: 0, v: [] };   // 読んだ分の控え

export async function load(st, now) {
  if (C.st === st && Math.abs(now - C.t) <= WAIT) return;
  let v; try { v = await st.get(KEY); } catch (e) { if (C.st === st) return; }   // 読めない時は前の控えのまま（帯のせいでほかの処理を止めない）
  C.st = st; C.t = now; C.v = Array.isArray(v) ? v : [];
}
const save = async (st, v, now) => { await st.put(KEY, v); C.st = st; C.t = now; C.v = v; };
// 出す順：保存した帯（新しい順）→ 最初からある帯。同じ id は保存した方を使う
export const merge = base => C.v.length ? [...C.v.filter(x => !x.off), ...base.filter(x => !C.v.some(y => y.id === x.id))] : base;
export const trOf = (id, lang) => { const x = C.v.find(y => y.id === id && !y.off); return (x && x.tr && x.tr[lang]) || null; };
export const table = (base, now) => [
  ...C.v.map(x => ({ ...x, src: "data", on: !x.off && now >= x.t0 && now < x.t1 ? 1 : 0 })),
  ...base.filter(x => !C.v.some(y => y.id === x.id)).map(x => ({ ...x, src: "code", on: now >= x.t0 && now < x.t1 ? 1 : 0 }))];

const cl = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
const lines = v => (Array.isArray(v) ? v : []).map(x => cl(x, 300)).filter(Boolean).slice(0, 10);
const keysOf = x => x && x.p ? JSON.stringify(x.p.o.map(o => String(o[0]))) : "";

export function clean(v, now) {
  if (!v || typeof v !== "object") return { err: "bad" };
  const id = String(v.id || ""); if (!/^[a-z0-9]{3,20}$/i.test(id)) return { err: "id" };
  const t0 = v.t0 == null ? now : Math.floor(+v.t0), t1 = Math.floor(+v.t1);
  if (!(t0 > 0) || !(t1 > now) || !(t1 > t0) || t1 - now > 400 * 86400) return { err: "time" };   // 秒で送る（ミリ秒はここで断る）
  const x = { id, t0, t1, t: cl(v.t, 40), s: cl(v.s, 40), h: cl(v.h, 80), b: lines(v.b) };
  if (!x.t || !x.h || !x.b.length) return { err: "text" };
  if (v.c != null) { if (!(Array.isArray(v.c) && v.c.length === 2 && v.c.every(c => /^#[0-9a-f]{6}$/i.test(c)))) return { err: "color" }; x.c = v.c.map(String); }
  if (v.u) { let u = null; try { u = new URL(String(v.u)); } catch (e) {} if (!u || u.protocol !== "https:" || u.href.length > 300) return { err: "url" }; x.u = u.href; x.ul = cl(v.ul, 40) || "ひらく"; }
  if (v.p) {
    const o = (Array.isArray(v.p.o) ? v.p.o : []).map(q => Array.isArray(q) ? [String(q[0] ?? ""), cl(q[1], 60), cl(q[2], 200)] : ["", "", ""]);
    if (o.length < 2 || o.length > 12 || o.some(q => !/^[a-z0-9]{1,20}$/i.test(q[0]) || !q[1]) || new Set(o.map(q => q[0])).size !== o.length) return { err: "poll" };
    x.p = { max: Math.max(1, Math.min(o.length, v.p.max | 0)), show: v.p.show ? 1 : 0, o };
  }
  const tr = {}, miss = [];
  for (const l of LANGS) {
    const q = v.tr && v.tr[l], w = Array.isArray(q) ? [cl(q[0], 60), cl(q[1], 60), cl(q[2], 100), lines(q[3])] : [];
    if (!w[0] || !w[2] || !(w[3] || []).length || (x.s && !w[1]) || (x.u && !cl(q[4], 60))) { miss.push(l); continue; }
    if (x.u) w.push(cl(q[4], 60)); tr[l] = w;
  }
  if (miss.length && !v.notr) return { err: "tr", miss };   // 6言語そろっていなければ断る（急ぎで日本語だけ出す時は notr:1）
  if (Object.keys(tr).length) x.tr = tr;
  return { x };
}

export async function set(st, v, base, now) {
  const r = clean(v, now); if (r.err) return r;
  const all = (await st.get(KEY)) || [], old = all.find(y => y.id === r.x.id && !y.off) || base.find(y => y.id === r.x.id);
  if (old && keysOf(old) !== keysOf(r.x)) return { err: "votes" };   // 投票の選択肢は途中で変えない（入った票が合わなくなる）
  const L = all.filter(y => y.id !== r.x.id && (y.off ? base.some(q => q.id === y.id) : y.t1 > now - 7 * 86400));   // 終わって1週間たった帯は片づける
  if (L.filter(y => !y.off).length >= MAX) return { err: "full" };
  await save(st, [r.x, ...L], now);
  return { ok: 1, id: r.x.id };
}
export async function del(st, id, base, now) {
  id = String(id || ""); const all = (await st.get(KEY)) || [], inBase = base.some(y => y.id === id);
  if (!inBase && !all.some(y => y.id === id)) return { err: "none" };
  const L = all.filter(y => y.id !== id); if (inBase) L.push({ id, off: 1 });
  await save(st, L, now);
  return { ok: 1, id };
}
