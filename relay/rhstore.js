// バトル履歴（rh:）の置き場を、アカウントの入れ物 ss-v1-acct の外に出す（12/28）。
// 12/25 と 12/28 に、ss-v1-acct が入れ物1つの上限（10GiB）に届いて全員が落ちた。バトル履歴は1人最大125万字（gzip して base64）で、
// 自動の片づけの外（30日残す）にあり、量も測れていなかった。新しい入れ物 ss-v1-rh:0〜15 にアカウント番号で分けて置く。
// 入れ物は同じクラス（Topic）の別の名前なので、Cloudflare の設定の変更は要らない。外からは届かない（worker.js の入口で断る）。
// 前の置き場（ss-v1-acct の rh:）にある分は、その人が次に預けた時に消す。受け取りは新しい置き場→なければ前の置き場の順に読む。
export const RH_N = 16, RH_DAYS = 30;
export function rhShard(id) { let h = 0; for (const c of String(id || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % RH_N; }
const stubOf = (env, id) => env.TOPIC.get(env.TOPIC.idFromName("ss-v1-rh:" + rhShard(id)));
async function rhCall(env, id, act, body) {
  const r = await stubOf(env, id).fetch(new Request("https://relay/ss-v1-rh/" + act, { method: "POST", body: JSON.stringify({ ...body, id }) }));
  if (!r.ok) throw new Error("rh " + act + " " + r.status);
  return r.json();
}
export const rhStorePut = (env, id, row) => rhCall(env, id, "put", { row });
// 受け取り：中身が大きい時はアカウントの入れ物で解かずに、そのまま流して返す（メモリを使わない）。小さい答え（none など）だけ解いて返す
export async function rhStoreGet(env, id) {
  const r = await stubOf(env, id).fetch(new Request("https://relay/ss-v1-rh/get", { method: "POST", body: JSON.stringify({ id }) }));
  if (!r.ok) throw new Error("rh get " + r.status);
  if (r.headers.get("X-Rh-None") === "1") { try { await r.body?.cancel(); } catch (e) {} return { none: 1 }; }
  return { res: r };
}
export const rhStoreDel = (env, id) => rhCall(env, id, "del", {});
export const rhStoreSize = async env => { const out = []; for (let i = 0; i < RH_N; i++) { try { const r = await env.TOPIC.get(env.TOPIC.idFromName("ss-v1-rh:" + i)).fetch(new Request("https://relay/ss-v1-rh/sz", { method: "POST", body: "{}" })); out.push(r.ok ? (await r.json()).size : -1); } catch (e) { out.push(-1); } } return out; };

// 入れ物 ss-v1-rh:N の中の処理。st は ctx.storage。預けるたびに、古い（30日より前の）分を少しずつ消す（時刻だけを別のキー rt: に持ち、中身は読まない）
export async function rhStoreFetch(st, req, action, now) {
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
  let b = {}; try { b = JSON.parse((await req.text()) || "{}") || {}; } catch (e) { return J({ err: "bad" }, 400); }
  const id = String(b.id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
  if (action === "sz") { let size = null; try { size = st.sql ? st.sql.databaseSize : null; } catch (e) {} return J({ size }); }
  if (!id) return J({ err: "bad" }, 400);
  if (action === "put") {
    const w = b.row || {}, d = String(w.d || "");
    if (!d || d.length > 1250000) return J({ err: "bad" }, 400);
    await st.put("rh:" + id, { t: +w.t || now, d, n: w.n | 0, dv: String(w.dv || "").slice(0, 16) });
    await st.put("rt:" + id, +w.t || now);
    try {   // 古い分の片づけ：rt: を最大20件見て、30日より前の物を消す（続きは次に預けた時）
      const cur = (await st.get("rtc")) || "", m = await st.list({ prefix: "rt:", ...(cur && { start: cur }), limit: 21 }), gone = [];
      let last = "";
      for (const [k, t] of m) { if (k === cur) continue; last = k; if (+t > 0 && +t < now - RH_DAYS * 86400) gone.push(k); }
      for (const k of gone) { const u = k.slice(3); await st.delete(["rh:" + u, k]); }
      await st.put("rtc", m.size >= 21 ? last : "");
    } catch (e) {}
    return J({ ok: 1 });
  }
  if (action === "get") {
    const none = () => new Response('{"none":1}', { headers: { "Content-Type": "application/json", "X-Rh-None": "1" } });
    const r = await st.get("rh:" + id); if (!r) return none();
    if (now - r.t > RH_DAYS * 86400) { await st.delete(["rh:" + id, "rt:" + id]); return none(); }
    return J({ t: r.t, d: r.d, n: r.n, dv: r.dv });
  }
  if (action === "del") { await st.delete(["rh:" + id, "rt:" + id]); return J({ ok: 1 }); }
  return J({ err: "bad" }, 400);
}
