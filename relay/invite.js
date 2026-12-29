// 友だち招待（2026-12-26）
// ・招いた人のコード（6けた）を、アカウントを作って7日以内の人が入れる
// ・招かれた人がランダム対戦を5試合（招いた人との試合は数えない）遊ぶと、受け取れる
// ・受け取る時は Google か Apple のひもづけが要る。一度使った Google・Apple は、データを消しても二度と使えない
// ・ごほうびは、招かれた人と招いた人の両方にギアガチャ10連券を1枚。招いた人がもらえるのは5人まで
// 中身はすべてサーバーで決める（端末から送られた数では渡さない）

export const NEED = 5, MAX = 5, DAYS = 7;
const CODE_A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const codeOk = c => typeof c === "string" && /^[A-HJ-NP-Z2-9]{6}$/.test(c);
const subKeys = a => [a.g && "ivs:g:" + a.g, a.ap && "ivs:ap:" + a.ap].filter(Boolean);

export const tenCount = a => Math.max(0, a.gtk10 | 0);
export function consumeTen(a) {
  const n = tenCount(a);
  if (!n) return false;
  a.gtk10 = n - 1;
  return true;
}

// 招待コードを入れられるか（アカウントを作って7日以内・まだ入れていない）
const canEnter = (a, now) => !a.iv && now - (a.t | 0) <= DAYS * 86400;

export function view(a, now) {
  const v = a.iv;
  return {
    code: a.ivc || "", cnt: a.ivk | 0, max: MAX, unseen: a.ivu | 0,
    can: canEnter(a, now) ? 1 : 0, by: v ? 1 : 0, n: v ? Math.min(NEED, v.n | 0) : 0, need: NEED, got: v && v.got ? 1 : 0
  };
}

// 自分の招待コード。初めて開いた時に作る
export async function myCode(tx, a) {
  if (a.ivc) return a.ivc;
  for (let i = 0; i < 20; i++) {
    const r = crypto.getRandomValues(new Uint32Array(6));
    const c = [...r].map(x => CODE_A[x % CODE_A.length]).join("");
    if (await tx.get("ivc:" + c)) continue;
    await tx.put("ivc:" + c, a.id);
    a.ivc = c;
    return c;
  }
  return "";
}

export async function enter(tx, a, code, now) {
  if (a.iv) return { err: "done" };
  if (!canEnter(a, now)) return { err: "old" };
  code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!codeOk(code)) return { err: "code" };
  const by = await tx.get("ivc:" + code);
  if (!by) return { err: "code" };
  if (by === a.id) return { err: "self" };
  const o = await tx.get("a:" + by);
  if (!o || o.ban) return { err: "code" };
  if (o.iv && o.iv.by === a.id) return { err: "self" };   // おたがいに招き合うのは数えない
  a.iv = { by, t: now, n: 0, m: [] };
  return { ok: 1 };
}

// ランダム対戦の結果が決まった時。ids＝その試合の全員。招いた人がいる試合は数えない
export async function rated(st, m, ids, now) {
  if (!m || !Array.isArray(ids) || ids.length < 2) return;
  const take = async tx => {
    for (const id of ids) {
      const a = await tx.get("a:" + id), v = a && a.iv;
      if (!v || v.got || (v.n | 0) >= NEED || ids.includes(v.by)) continue;
      v.m = Array.isArray(v.m) ? v.m : [];
      if (v.m.includes(m)) continue;
      v.n = (v.n | 0) + 1; v.m = [...v.m, m].slice(-NEED * 2); v.lt = now;
      await tx.put("a:" + id, a);
    }
  };
  if (st.transaction) await st.transaction(take); else await take(st);
}

// 招かれた人が受け取る。招いた人の分も同じトランザクションで渡す
export async function claim(tx, a, now) {
  const v = a.iv;
  if (!v) return { err: "none" };
  if (v.got) return { err: "done" };
  if ((v.n | 0) < NEED) return { err: "wait" };
  const keys = subKeys(a);
  if (!keys.length) return { err: "login" };
  for (const k of keys) if (await tx.get(k)) return { err: "used" };
  for (const k of keys) await tx.put(k, { id: a.id, t: now });
  v.got = now;
  a.gtk10 = tenCount(a) + 1;
  let to = 0;
  const o = await tx.get("a:" + v.by);
  const healed = o ? await heal(tx, o) : 0;   // 上限を見る前に、控えにあって上書きで消えた分を戻す（戻さないと古い数で5人をこえて渡す。Codex の指摘 12/29）
  if (o && !o.ban && (o.ivk | 0) < MAX) {
    credit(o, a.id);
    await tx.put("a:" + v.by, o);
    // 招いた側に渡した友だちの控え（12/29）。アカウントの外に置くので、アカウントがほかの処理の古い中身で上書きされても残り、heal で戻せる
    const pk = "ivp:" + v.by, p = (await tx.get(pk)) || { ids: [] };
    if (!p.ids.includes(a.id)) { p.ids = [...p.ids, a.id]; await tx.put(pk, p); }
    to = 1;
  } else if (healed) await tx.put("a:" + v.by, o);
  const log = (await tx.get("ivlog")) || [];
  log.push({ t: now, a: a.id, by: v.by, to, ...(o ? {} : { why: "none" }), ...(o && o.ban ? { why: "ban" } : {}), ...(o && !o.ban && !to ? { why: "max" } : {}) });
  await tx.put("ivlog", log.slice(-2000));
  return { ok: 1, to };
}

// 招いた側に1人分を渡す（券1枚・数・まだ見ていない印）。ivr＝渡した友だちの番号（控え ivp: と照らす）
export function credit(o, from) {
  o.ivk = (o.ivk | 0) + 1; o.ivu = (o.ivu | 0) + 1; o.gtk10 = tenCount(o) + 1;
  o.ivr = [...(Array.isArray(o.ivr) ? o.ivr : []), from];   // 切り詰めない（heal の重複の判定に使う。渡すのは5人までなので大きくならない）
}

// 控え ivp: にあるのにアカウントの ivr に無い友だちの分を戻す（受け取りの後に、招いた側のアカウントが古い中身で上書きされた時。12/29 S.H.G さんの件）
// 渡した数だけ返す。0 なら何も変えていない
export async function heal(tx, a) {
  const p = await tx.get("ivp:" + a.id);
  if (!p || !Array.isArray(p.ids) || !p.ids.length) return 0;
  const have = new Set(Array.isArray(a.ivr) ? a.ivr : []);
  let n = 0;
  for (const id of p.ids) if (!have.has(id)) { credit(a, id); have.add(id); n++; }
  return n;
}
