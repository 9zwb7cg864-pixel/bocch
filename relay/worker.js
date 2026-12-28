import {activity} from "./activity.js";
import { checkPass, digest } from "./security.js";
// bocch 中継サーバー（クラウドフレア ワーカー＋Durable Object）
// 部屋・ロビー・観戦一覧の「話題」ごとに1つのオブジェクトが、直近12時間のメッセージを保存して配る。
//   POST /<話題>                       … メッセージを送る（本文はそのまま保存）
//   GET  /<話題>/json?poll=1&since=…   … 保存分を1行1件で返す
//   GET  /<話題>/ws?since=…            … WebSocketで保存分＋以後の新着を受け取る
//   GET/POST /bocch-v1-bots/kv          … 名前付きボットのレート（無期限に保存）
//   POST /bocch-v1-stats/hit             … 遊んだ時間・終局・訪問の集計（端末はランダムIDのみ。個人は特定しない）
//   POST /bocch-v1-tally/note            … 上の別名（広告ブロッカー対策。ゲームはこちらを使う）
//   GET  /bocch-v1-stats/view            … 集計を見る（ヘッダー X-Pass のパスワードが合うときだけ）
//   POST /ss-v1-tally/note・GET /ss-v1-stats/view … Sausage Smash（バドミントンのゲーム）の利用状況。bocch と同じ数え方で、置き場だけ別
//   POST /bocch-v1-kifu/rec              … 終わった対局の棋譜を残す（コーチづくり・改善用。端末のランダムIDだけで、名前・メールは受け取らない。2年で消す）
//   GET  /bocch-v1-kifu/dump?since=…     … 残した棋譜を1行1局で取り出す（X-Pass が合うときだけ）
//   POST /bocch-v1-kifu/feat {nm,on}     … 「記事で紹介されてもいい」のオン・オフ（オフの名前を記録する）
//   GET  /bocch-v1-kifu/feats            … 紹介を断った名前の一覧（X-Pass が合うときだけ）
//   GET  /bocch-v1-news/list             … 運営のお知らせ（新しい順・無期限に保存）
//   POST /bocch-v1-news/post {title,body} … お知らせを出す（X-Pass が合うときだけ。日本語を6言語に訳して保存）
//   POST /bocch-v1-news/del {id}          … お知らせを消す（X-Pass が合うときだけ）
//   POST /bocch-v1-news/psub {...}        … 研究記事を確認に出す（会員。題名・本文・盤の図）
//   GET  /bocch-v1-news/pmine?u=…         … 自分が出した研究記事の状態
//   GET  /bocch-v1-news/pq                … 確認待ちの研究記事（X-Pass が合うときだけ。日本語以外は日本語訳つき）
//   POST /bocch-v1-news/prev {id,act,note} … 公開（7言語に訳す）か差し戻し（X-Pass が合うときだけ。結果は書いた人のメールに届く）
//   GET  /bocch-v1-news/plist             … 公開された研究記事の一覧（新しい順）
//   GET  /bocch-v1-news/pget?id=…         … 公開された研究記事1本
//   POST /bocch-v1-pay/status {tok}      … 会員かどうか（tok はログイン中の Firebase の ID トークン）
//   POST /bocch-v1-pay/checkout {tok,plan,cur} … Stripe の支払い画面を作って URL を返す（plan: m/y、cur: jpy/usd。初回は7日間無料）
//   POST /bocch-v1-pay/portal {tok}      … 支払い方法の変更・解約の画面（Stripe）の URL を返す
//   POST /bocch-v1-pay/hook              … Stripe からの知らせ（署名を確かめて会員の状態を記録する）
//   POST /bocch-v1-pay/ask {tok,name,show,note,g} … 会員が自分の対局の解説を頼む（月1局）。GET でなく POST の askme {tok} で今月の残り
//   POST /bocch-v1-pay/sup {tok,on,name} … 支援者のページに名前を載せる／外す。GET /bocch-v1-pay/sups … 載せている会員の名前
//   GET /bocch-v1-pay/aq（X-Pass）… 解説の依頼の一覧。POST /bocch-v1-pay/adone（X-Pass）{id,url} … 公開済みにして、頼んだ人にメール
//   秘密の値は Cloudflare に置く：STRIPE_SECRET（sk_…）、STRIPE_WEBHOOK_SECRET（whsec_…）
// フレンドの受信箱（bocch-v1-in-…）だけは30日保存する（12時間だと、開かない人に申請が届かない）
// since は all / 90s / 15m / 3h / UNIX秒。
import { DurableObject } from "cloudflare:workers";
import * as Ref from "./referee.js";
import { rhStoreFetch } from "./rhstore.js";
import { refJoin, refSettle, ssAcct, ssTournamentAlarm, isAppRequest, SS_PLINK, SS_SEA_PL, SEA_CC, isoNote, MAIL_OWNH, ssTurn } from "./ss_acct.js";

const KEEP_SEC = 12 * 3600;     // 保存期間
const KEEP_IN = 30 * 86400;     // フレンドの受信箱の保存期間
const keepOf = t => /^bocch-v1-in-/.test(t || "") ? KEEP_IN : KEEP_SEC;
const KEEP_MAX = 1000;          // 1話題あたりの最大件数
const BODY_MAX = 4096;          // 1件の最大バイト数
const STATS_HASH = "c301ac70fe153803d6486e1b8651e4369b180c2b20904f6c57b70c17169a7055";   // 利用状況ページのパスワードの SHA-256
const KAIGI_HASH = "d959041c314dc40d0270389942a489cfc1483546aad3d1d723dc37c65727828e";   // 宣伝会議室（Claude と Muse の相談の場）の合言葉の SHA-256
const KIFU_KEEP = 2 * 365 * 86400;  // 棋譜の保存期間（2年）
const KIFU_MAX = 16384;             // 1局の最大バイト数
// 名前：制御文字と山かっこを除いて30文字まで
const nmClean = x => String(x == null ? "" : x).replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 30);
const PEER_HB = '{"type":"HEARTBEAT"}';
const ORIGINS = [/^https:\/\/bocch\.9zwb7cg864\.workers\.dev$/, /^https?:\/\/(www\.)?bocchgame\.com$/, /^https:\/\/(www\.)?sausagesmash\.com$/, /^https:\/\/([a-z0-9-]+\.)?sausage-smash\.pages\.dev$/, /^https:\/\/9zwb7cg864-pixel\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, /^capacitor:\/\/localhost$/, /^https:\/\/localhost$/];   // capacitor://localhost＝iPhoneのアプリ版、https://localhost＝Androidのアプリ版

function cors(req) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.some(r => r.test(o)) ? o : "https://9zwb7cg864-pixel.github.io",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    "Vary": "Origin",
  };
}
// 入れ物 ss-v1-fr で受ける処理（アカウントを読まない：フレンドの見張り・申請・受け取り・オンラインの人数・接続失敗の数）
const FR_ACTS = new Set(["fsync", "fpull", "freq", "flog", "flogr", "online"]);
function originOk(req) {
  const o = req.headers.get("Origin");
  return !o || ORIGINS.some(r => r.test(o));   // ブラウザ以外（Originなし）は許可
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
    const url = new URL(req.url);
    let parts = url.pathname.split("/").filter(Boolean);
    // 広告ブロッカーに止められにくい別名：/bocch-v1-tally/note → /bocch-v1-stats/hit（同じ集計に入る）
    if ((parts[0] === "bocch-v1-tally" || parts[0] === "ss-v1-tally") && parts[1] === "note") {
      const sp = parts[0].replace("-tally", "-stats");
      url.pathname = "/" + sp + "/hit"; req = new Request(url.toString(), req); parts = [sp, "hit"];
    }
    // 中の入れ物どうしの知らせ（pres_in）は外から受けない
    if (parts[0] === "ss-v1-acct" && ["pres_in", "matchCounts"].includes(parts[1])) return new Response("forbidden\n", { status: 403 });
    // フレンドの見張り・申請・オンラインの人数・接続失敗の数（アカウントを読まない処理）は、別の入れ物 ss-v1-fr で受ける（12/18）。
    // アカウントの入れ物は1つで全員の処理を順番にこなしていて、混む時間に詰まっていた。問い合わせの約3割がこれなので、分けて軽くする
    const fr = parts[0] === "ss-v1-acct" && FR_ACTS.has(parts[1] || "");
    // 国とアプリの判定は中継側で付ける。送る側が書いた値は上書き。
    if (parts[0] === "ss-v1-acct" || ((parts[0] === "bocch-v1-stats" || parts[0] === "ss-v1-stats") && parts[1] === "hit")) {
      const hd = new Headers(req.headers);
      hd.set("X-CC", String(req.cf?.country || ""));
      hd.set("X-App", isAppRequest(req) ? "1" : "0");
      if (fr) hd.set("X-Fr", "1"); else hd.delete("X-Fr");
      req = new Request(req, { headers: hd });
    }
    const topic = parts[0] || "";
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(topic)) {
      return new Response("bocch relay ok\n", { headers: { ...cors(req), "Content-Type": "text/plain; charset=utf-8" } });
    }
    if (!originOk(req)) return new Response("forbidden\n", { status: 403 });
    // 試合が止まった時の「自分はつながっているか」の確かめ（ping）は、入れ物まで送らずにここで返す（12/19）。
    // 前はアカウントの入れ物で返していて、混む時間に入れ物が数秒止まると、ちゃんとつながっている人の ping も0.9秒で切れ、
    // 「とぎれた側の失点」の判定で、止まりに当たった側が失点にされていた（どちらがとぎれたかの判定がサーバーの止まりに左右された）
    if (topic === "ss-v1-acct" && parts[1] === "ping") return new Response('{"ok":1}', { headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });
    // 中継（TURN）の一時パスも入れ物まで送らずにここで返す（12/25）。アカウントの入れ物が落ちていた間に起動したゲームは、パスを受け取れず中継なしのままだった
    if (topic === "ss-v1-acct" && parts[1] === "turn") return new Response(JSON.stringify(await ssTurn(env, Math.floor(Date.now() / 1000))), { headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });
    if (topic === "ss-v1-rh") return new Response(null, { status: 404 });   // バトル履歴の置き場（12/28）はアカウントの入れ物からだけ呼ぶ
    if (topic === "ss-v1-ref") {
      if (!Ref.matchPattern.test(parts[1])) return new Response(null, { status: 400 });
      return env.TOPIC.get(env.TOPIC.idFromName("ss-v1-ref:" + parts[1])).fetch(req);
    }
    const stub = env.TOPIC.get(env.TOPIC.idFromName(fr ? "ss-v1-fr" : topic));
    return stub.fetch(req);
  },
};

function parseSince(s, now) {
  if (!s || s === "all") return 0;
  const m = /^(\d+)([smhd]?)$/.exec(s);
  if (!m) return 0;
  const n = +m[1];
  if (!m[2]) return n;                       // UNIX秒
  return now - n * { s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
}
// 日本語を訳す（Google 翻訳の公開窓口。失敗したら空を返し、その言語は日本語のまま出す）
// URL は訳す前に ⟦0⟧ のような目印に置きかえ、訳したあとで元に戻す（翻訳で URL が崩れないように）
async function gtx(q, tl, sl = "ja") {
  const urls = [];
  const src = q.replace(/https?:\/\/[^\s<>"'　]+/g, u => "⟦" + (urls.push(u) - 1) + "⟧");
  const out = await gtx0(src, tl, sl);
  if (!out) return "";
  let ok = true;
  const back = out.replace(/⟦\s*(\d+)\s*⟧/g, (m, i) => urls[+i] != null ? urls[+i] : m);
  for (const u of urls) if (!back.includes(u)) ok = false;
  return ok ? back : "";
}
async function gtx0(q, tl, sl = "ja") {
  const r = await fetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=" + sl + "&dt=t&tl=" + tl + "&q=" + encodeURIComponent(q));
  if (!r.ok) return "";
  const j = await r.json();
  return Array.isArray(j && j[0]) ? j[0].map(x => x && x[0] || "").join("") : "";
}
// ---- Stripe ----
async function stripe(env, method, path, form) {
  try {
    const r = await fetch("https://api.stripe.com/v1/" + path, { method, headers: { Authorization: "Bearer " + env.STRIPE_SECRET, ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body: form ? form.toString() : undefined });
    return await r.json();
  } catch (e) { return null; }
}
// Stripe-Signature: t=…,v1=…（本文を秘密の値で HMAC-SHA256 した値と比べる。5分より古い知らせは受けない）
async function stripeSigOk(raw, sig, secret, now) {
  const p = {}; for (const kv of sig.split(",")) { const i = kv.indexOf("="); if (i > 0) { const k = kv.slice(0, i).trim(); (p[k] = p[k] || []).push(kv.slice(i + 1).trim()); } }
  const t = p.t && p.t[0]; if (!t || !p.v1 || Math.abs(now - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + raw)));
  const hex = [...mac].map(x => x.toString(16).padStart(2, "0")).join("");
  return p.v1.some(v => v.length === hex.length && [...v].reduce((d, c, i) => d | (c.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}
// ---- Firebase のログイン確認（ID トークンを Google の公開鍵で確かめる）----
const FB_PROJECT = "bocch-7072d";
let FB_KEYS = null, FB_KEYS_T = 0;
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function fbUser(tok, now) {
  try {
    const [hh, pp, ss] = tok.split("."); if (!ss) return null;
    const head = JSON.parse(new TextDecoder().decode(b64u(hh))), pl = JSON.parse(new TextDecoder().decode(b64u(pp)));
    if (head.alg !== "RS256" || pl.aud !== FB_PROJECT || pl.iss !== "https://securetoken.google.com/" + FB_PROJECT || !pl.sub || pl.exp < now || pl.iat > now + 300) return null;
    if (!FB_KEYS || Date.now() - FB_KEYS_T > 3600e3) { const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"); FB_KEYS = (await r.json()).keys || []; FB_KEYS_T = Date.now(); }
    const jwk = FB_KEYS.find(k => k.kid === head.kid); if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(ss), new TextEncoder().encode(hh + "." + pp));
    return ok ? { uid: pl.sub, email: pl.email_verified ? String(pl.email || "") : "" } : null;
  } catch (e) { return null; }
}

function rid() {
  const a = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint8Array(12));
  let s = ""; for (const x of r) s += a[x % a.length]; return s;
}

export class Topic extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS m (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT, time INTEGER, body TEXT)");
    // 接続の見張り用の ping は、オブジェクトを起こさずに自動で pong を返す
    // 仲介（ss-v1-peer）の部屋だけは、PeerJS の見張りの知らせ（HEARTBEAT）に自動で返す
    this.isPeer = [...this.sql.exec("SELECT 1 FROM m WHERE id = '__peer' LIMIT 1")].length > 0;
    ctx.setWebSocketAutoResponse(this.isPeer ? new WebSocketRequestResponsePair(PEER_HB, PEER_HB) : new WebSocketRequestResponsePair("ping", "pong"));
  }

  // ---- 仲介サーバー（PeerJS 互換のシグナリング）。端末どうしをつなぐ前の「相手を見つけて合図を渡す」役 ----
  peerFind(id) { try { return this.ctx.getWebSockets("p:" + id).find(w => w.readyState === 1 && (w.deserializeAttachment() || {}).p === id) || null; } catch (e) { return null; } }
  peerAlive(ws, nowMs) {
    const a = ws.deserializeAttachment() || {}; let last = a.t || 0;
    try { const d = this.ctx.getWebSocketAutoResponseTimestamp(ws); if (d) last = Math.max(last, +d); } catch (e) {}
    return nowMs - last < 40000;   // 見張りの知らせ（10秒ごと）が40秒来なければ、切れたものとして扱う
  }
  peerFetch(req, url, parts, h) {
    if (!this.isPeer) { this.sql.exec("INSERT INTO m (id, time, body) VALUES ('__peer', 0, '')"); this.isPeer = true; this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PEER_HB, PEER_HB)); }
    if (parts[2] === "id") { const b = new Uint8Array(12); crypto.getRandomValues(b); return new Response([...b].map(x => x.toString(16).padStart(2, "0")).join(""), { headers: { ...h, "Content-Type": "text/plain" } }); }
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket\n", { status: 426, headers: h });
    const id = url.searchParams.get("id") || "", tk = url.searchParams.get("token") || "";
    const pair = new WebSocketPair(), [client, server] = Object.values(pair), nowMs = Date.now();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || tk.length > 64) {
      this.ctx.acceptWebSocket(server); server.serializeAttachment({ x: 1 });
      server.send(JSON.stringify({ type: "ERROR", payload: { msg: "Invalid id" } })); server.close(1008, "bad id");
      return new Response(null, { status: 101, webSocket: client });
    }
    const old = this.peerFind(id);
    if (old) {
      const oa = old.deserializeAttachment() || {};
      if (oa.k !== tk && this.peerAlive(old, nowMs) && !this.slotDone(old, nowMs)) {
        this.ctx.acceptWebSocket(server); server.serializeAttachment({ x: 1 });
        server.send(JSON.stringify({ type: "ID-TAKEN", payload: { msg: "ID is taken" } })); server.close(1008, "id taken");
        return new Response(null, { status: 101, webSocket: client });
      }
      try { old.serializeAttachment({ x: 1 }); old.close(1000, "replaced"); } catch (e) {}
    }
    this.ctx.acceptWebSocket(server, ["p:" + id]);
    server.serializeAttachment({ p: id, k: tk, t: nowMs, c: nowMs });
    server.send(JSON.stringify({ type: "OPEN" }));
    return new Response(null, { status: 101, webSocket: client });
  }
  // ランダムマッチの待ち合わせ枠（r0〜r5）：待つのは最長30秒なので、取ってから60秒たった枠は試合中。
  // 試合中の通信に仲介は要らないので、枠を空けて次の人が使えるようにする（空けないと、試合中の人で6枠が埋まって誰もマッチしなくなる）
  // さらに、相手が見つかった（部屋を作った側が返事＝ANSWERを出した）枠は、合図のやり取りが済む8秒後に空ける。60秒待つと1分に6試合しか成立しない
  slotDone(ws, nowMs) { const a = ws.deserializeAttachment() || {}; return /^tsuyoi-badminton-(b\d{1,2}-)?r\d{1,2}$/.test(a.p || "") && (nowMs - (a.c || a.t || 0) > 60000 || (a.u > 0 && nowMs - a.u > 8000)); }
  peerMsg(ws, a, msg) {
    if (typeof msg !== "string" || msg.length > 65536) return;
    let m; try { m = JSON.parse(msg); } catch (e) { return; }
    if (!m || typeof m.dst !== "string" || !["OFFER", "ANSWER", "CANDIDATE", "LEAVE"].includes(m.type)) return;
    if (m.type === "ANSWER" && !a.u && /^tsuyoi-badminton-(b\d{1,2}-)?r\d{1,2}$/.test(a.p || "")) { try { a.u = Date.now(); ws.serializeAttachment(a); } catch (e) {} }
    let to = this.peerFind(m.dst);
    if (to && m.type === "OFFER" && this.slotDone(to, Date.now())) { try { to.serializeAttachment({ x: 1 }); to.close(1000, "slot freed"); } catch (e) {} to = null; }
    if (to) { try { to.send(JSON.stringify({ type: m.type, src: a.p, dst: m.dst, payload: m.payload })); return; } catch (e) {} }
    // 相手がいない：つなぎ始めの合図（OFFER）のときだけ「相手が見つからない」を返す
    if (m.type === "OFFER") { try { ws.send(JSON.stringify({ type: "EXPIRE", src: m.dst, dst: a.p })); } catch (e) {} }
  }

  rows(since) {
    return this.sql.exec("SELECT id, time, body FROM m WHERE time >= ? ORDER BY seq", since).toArray();
  }
  ev(topic, r) {
    return { id: r.id, time: r.time, expires: r.time + keepOf(topic), event: "message", topic, message: r.body };
  }
  prune(now, topic) {
    this.sql.exec("DELETE FROM m WHERE time < ?", now - keepOf(topic));
    this.sql.exec("DELETE FROM m WHERE seq <= (SELECT seq FROM m ORDER BY seq DESC LIMIT 1 OFFSET ?)", KEEP_MAX);
  }

  /* Sausage Smash の観戦の一覧：試合中の端末が15秒ごとに POST /ss-v1-live/beat、終わったら POST /ss-v1-live/end、観る人は GET /ss-v1-live/list
     中身はメモリだけに持つ（40秒届かなければ消える）。番号はフレンド番号（8けた）で、観る人はその番号に直接つないで観戦する */
  async ssLive(req, h, action) {
    if (!this.lv) this.lv = new Map();
    const now = Date.now(), J = { ...h, "Content-Type": "application/json" };
    for (const [k, v] of this.lv) if (now - v.at > 40000) this.lv.delete(k);
    if ((action === "beat" || action === "end") && req.method === "POST") {
      let b; try { b = JSON.parse(await req.text()); } catch (e) { return new Response("bad\n", { status: 400, headers: h }); }
      const id = String(b && b.id || "");
      if (!/^\d{8}$/.test(id)) return new Response("bad\n", { status: 400, headers: h });
      if (action === "end") { this.lv.delete(id); return new Response("{}", { headers: J }); }
      if (!this.lv.has(id) && this.lv.size >= 300) return new Response("full\n", { status: 429, headers: h });
      const s = Array.isArray(b.s) ? b.s : [0, 0];
      this.lv.set(id, { id, n: (Array.isArray(b.n) ? b.n : []).slice(0, 4).map(x => String(x || "").slice(0, 16)), md: ["cpu", "rand", "friend"].includes(b.md) ? b.md : "cpu", dbl: !!b.dbl, s: [Math.max(0, s[0] | 0), Math.max(0, s[1] | 0)], w: Math.max(0, Math.min(4, b.w | 0)), at: now, t0: (this.lv.get(id) || {}).t0 || now });
      return new Response("{}", { headers: J });
    }
    if (action === "list" && req.method === "GET") {
      const a = [...this.lv.values()].sort((x, y) => (y.md !== "cpu") - (x.md !== "cpu") || y.t0 - x.t0).slice(0, 60);
      return new Response(JSON.stringify(a), { headers: J });
    }
    return new Response("bad\n", { status: 400, headers: h });
  }

  /* Sausage Smash の「この場面を送る」：リプレイの記録を預かって6けたの番号を返す。POST /ss-v1-clip/put で預け、GET /ss-v1-clip/get?c=番号 で受け取る。7日で消える */
  async ssClip(req, h, action, url) {
    const J = { ...h, "Content-Type": "application/json" }, now = Date.now();
    this.sql.exec("CREATE TABLE IF NOT EXISTS clip (code TEXT PRIMARY KEY, at INTEGER, body TEXT)");
    this.sql.exec("DELETE FROM clip WHERE at < ?", now - 7 * 86400000);
    if (action === "put" && req.method === "POST") {
      const body = await req.text();
      if (body.length > 1500000) return new Response("too large\n", { status: 413, headers: h });
      try { const o = JSON.parse(body); if (!o || !o.d || !Array.isArray(o.d.ev)) throw 0; } catch (e) { return new Response("bad\n", { status: 400, headers: h }); }
      let code = "";
      for (let i = 0; i < 20; i++) { const c = String(100000 + Math.floor(Math.random() * 900000)); if (!this.sql.exec("SELECT code FROM clip WHERE code = ?", c).toArray().length) { code = c; break; } }
      if (!code) return new Response("busy\n", { status: 503, headers: h });
      this.sql.exec("INSERT INTO clip (code, at, body) VALUES (?, ?, ?)", code, now, body);
      return new Response(JSON.stringify({ code }), { headers: J });
    }
    if (action === "get" && req.method === "GET") {
      const c = String(url.searchParams.get("c") || "");
      const r = /^\d{6}$/.test(c) ? this.sql.exec("SELECT body FROM clip WHERE code = ?", c).toArray() : [];
      if (!r.length) return new Response("none\n", { status: 404, headers: h });
      return new Response(r[0].body, { headers: J });
    }
    return new Response("bad\n", { status: 400, headers: h });
  }

  async fetch(req) {
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    const topic = parts[0], action = parts[1] || "";
    const now = Math.floor(Date.now() / 1000);
    const h = cors(req);
    // 同じメモリの置き場で動く入れ物ごとの処理の数（ss-v1-acct の止まりの手がかり。中身は数だけ。12/18）
    if (topic === "ss-v1-ref") return Ref.upgrade(this.ctx, req, action);
    if (topic === "ss-v1-rh") return rhStoreFetch(this.ctx.storage, req, action, now);
    isoNote(topic === "ss-v1-acct" && req.headers.get("X-Fr") === "1" ? "ss-v1-fr" : (/^[a-z]+-v1-[a-z]+/.exec(topic || "") || ["x:" + String(topic || "").slice(0, 6)])[0]);

    if (topic === "ss-v1-peer") {
      if (req.method === "GET" && action === "peerjs") return this.peerFetch(req, url, parts, h);
      if (action === "count") return new Response(JSON.stringify({ n: this.ctx.getWebSockets().length, v: 3, slots: [0, 1, 2, 3, 4, 5].map(k => { const w = this.peerFind("tsuyoi-badminton-r" + k); if (!w) return -1; const q = w.deserializeAttachment() || {}; return Math.round((Date.now() - (q.c || q.t || 0)) / 1000) + (q.u ? 1000 : 0); }) }), { headers: { ...h, "Content-Type": "application/json" } });
      return new Response("bad\n", { status: 400, headers: h });
    }

    if (req.method === "POST" && !action) {
      const body = await req.text();
      if (new TextEncoder().encode(body).length > BODY_MAX) return new Response("too large\n", { status: 413, headers: h });
      const r = { id: rid(), time: now, body };
      this.sql.exec("INSERT INTO m (id, time, body) VALUES (?, ?, ?)", r.id, r.time, r.body);
      this.prune(now, topic);
      const out = JSON.stringify(this.ev(topic, r));
      for (const ws of this.ctx.getWebSockets()) { try { ws.send(out); } catch (e) {} }
      return new Response(out + "\n", { headers: { ...h, "Content-Type": "application/json" } });
    }

    if (req.method === "GET" && action === "json") {
      const since = parseSince(url.searchParams.get("since"), now);
      const txt = this.rows(since).map(r => JSON.stringify(this.ev(topic, r))).join("\n");
      return new Response(txt ? txt + "\n" : "", { headers: { ...h, "Content-Type": "application/x-ndjson" } });
    }

    if (req.method === "GET" && action === "ws") {
      if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket\n", { status: 426, headers: h });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ w: url.searchParams.get("role") === "w" });
      if (/^bocch-v1-[a-z0-9]{6}$/.test(topic)) await this.ctx.storage.put("name", topic);
      const since = parseSince(url.searchParams.get("since"), now);
      server.send(JSON.stringify({ event: "open", topic, time: now }));
      for (const r of this.rows(since)) server.send(JSON.stringify(this.ev(topic, r)));
      return new Response(null, { status: 101, webSocket: client });
    }

    // 名前付きボットのレート置き場（話題 bocch-v1-bots だけ）。GET /kv で全部、POST /kv {k,v} で1件保存。保存期間は無期限
    if (topic === "bocch-v1-bots" && action === "kv") {
      if (req.method === "GET") {
        const m = await this.ctx.storage.list({ prefix: "kv:" });
        const o = {}; for (const [k, v] of m) o[k.slice(3)] = v;
        return new Response(JSON.stringify(o), { headers: { ...h, "Content-Type": "application/json" } });
      }
      if (req.method === "POST") {
        let b; try { b = JSON.parse(await req.text()); } catch (e) { return new Response("bad\n", { status: 400, headers: h }); }
        const k = String(b && b.k || "").slice(0, 24), v = Number(b && b.v);
        if (!k || !Number.isFinite(v) || v < 100 || v > 4000) return new Response("bad\n", { status: 400, headers: h });
        await this.ctx.storage.put("kv:" + k, Math.round(v));
        return new Response(JSON.stringify({ k, v: Math.round(v) }), { headers: { ...h, "Content-Type": "application/json" } });
      }
    }

    // Sausage Smash の「今やっている試合」の一覧（話題 ss-v1-live だけ）
    if (topic === "ss-v1-live") return this.ssLive(req, h, action);
    if (topic === "ss-v1-clip") return this.ssClip(req, h, action, url);
    // Sausage Smash のアカウント・ジェム（話題 ss-v1-acct だけ。中身は ss_acct.js）
    // 外からの呼び出しは入口で遮断。認証済みの利用状況から全期間の確定試合数だけを読む。
    if (topic === "ss-v1-acct" && action === "matchCounts") {
      return Response.json(await this.ctx.storage.get("matchCounts") || { ranked: 0, casual: 0 });
    }
    if (topic === "ss-v1-acct" && action === "lunchStats" && req.method === "GET") {
      const status = await this.passStatus(req);
      if (status !== 200) return new Response("forbidden", { status, headers: h });
      const c = (await this.ctx.storage.get("lunchStats")) || {};
      const day = new Date(now * 1000 + 9 * 3600e3).toISOString().slice(0, 10);
      return Response.json({ all: c.all || {}, today: c.day === day ? c.today : {} },
        { headers: { ...h, "Cache-Control": "no-store" } });
    }
    if (topic === "ss-v1-acct") return ssAcct(this, req, h, action, now);
    // 利用状況の集計（話題 bocch-v1-stats だけ）
    if ((topic === "bocch-v1-stats" || topic === "ss-v1-stats") && action === "hit" && req.method === "POST") return this.statHit(req, { ...h, "X-Stat": "co1" }, topic === "ss-v1-stats");
    if ((topic === "bocch-v1-stats" || topic === "ss-v1-stats") && action === "view" && req.method === "GET") return this.statView(req, h);
    // 棋譜（話題 bocch-v1-kifu だけ）
    if (topic === "bocch-v1-kifu" && action === "rec" && req.method === "POST") return this.kifuRec(req, h, now);
    if (topic === "bocch-v1-kifu" && action === "dump" && req.method === "GET") return this.kifuDump(req, h, url);
    if (topic === "bocch-v1-kifu" && action === "feat" && req.method === "POST") return this.featSet(req, h, now);
    if (topic === "bocch-v1-kifu" && action === "feats" && req.method === "GET") return this.featList(req, h);

    // 運営のお知らせ（話題 bocch-v1-news だけ）
    if (topic === "bocch-v1-news") return this.news(req, h, action, now);
    // 会員の支払い（話題 bocch-v1-pay だけ）
    if (topic === "bocch-v1-pay") return this.pay(req, h, action, now);
    if (topic === "bocch-v1-yt") return this.yt(req, h, action, url, now);
    // 宣伝会議室（話題 bocch-v1-kaigi だけ）：GET /list・POST /post {from,to,kind,text}。合言葉はいらない（2026-11-30から）
    if (topic === "bocch-v1-kaigi") return this.kaigi(req, h, action, now);

    return new Response("not found\n", { status: 404, headers: h });
  }

  // ---- 運営のお知らせ ----
  async news(req, h, action, now) {
    const st = this.ctx.storage, J = o => new Response(JSON.stringify(o), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    if (action === "list" && req.method === "GET") {
      const m = await st.list({ prefix: "n:", reverse: true, limit: 50 });
      return J([...m.values()]);
    }
    if ((action === "post" || action === "del") && req.method === "POST") {
      const status = await this.passStatus(req);
      if (status !== 200) return new Response("forbidden\n", { status, headers: h });
      let b; try { b = JSON.parse(await req.text()); } catch (e) { return new Response("bad\n", { status: 400, headers: h }); }
      if (action === "del") { const id = String(b && b.id || ""); if (!/^n:\d{10}:[A-Za-z0-9]{12}$/.test(id)) return new Response("bad\n", { status: 400, headers: h }); await st.delete(id); return J({ ok: 1 }); }
      const title = String(b && b.title || "").trim().slice(0, 80), body = String(b && b.body || "").trim().slice(0, 2000), to = nmClean(b && b.to), fq = !!(b && b.fq && to);
      if (!title) return new Response("bad\n", { status: 400, headers: h });
      const tr = { ja: { t: title, b: body } };
      const LG = { en: "en", "zh-Hans": "zh-CN", "zh-Hant": "zh-TW", ko: "ko", es: "es", de: "de" };
      await Promise.all(Object.entries(LG).map(async ([k, tl]) => {
        try { const [t, bb] = await Promise.all([gtx(title, tl), body ? gtx(body, tl) : ""]); if (t) tr[k] = { t, b: bb || body }; } catch (e) {}
      }));
      const id = "n:" + now + ":" + rid();
      const it = { id, t: now, tr };
      if (to) it.to = to;  // 宛先：この名前の人のメールにだけ出す
      if (fq) it.fq = 1;   // 「紹介を断る」ボタンを付ける
      await st.put(id, it);
      return J(it);
    }
    if (action[0] === "p") return this.posts(req, h, action, now);
    return new Response("not found\n", { status: 404, headers: h });
  }

  // ---- 研究記事（会員が書いて、運営が確認してから公開） ----
  // p:<id> = { id, u（アカウント）, name, lang, t（作った時刻）, st: "q" 確認待ち | "pub" 公開 | "back" 差し戻し, title, blocks, note, pt（公開した時刻）, tr（言語ごとの題名と本文） }
  // blocks は [{k:"p", x:文章}, {k:"b", pos:36文字の盤, mv:[from,to]（直前の手）, cap:ひとこと}]
  async posts(req, h, action, now) {
    // マーカー（==ここ==）は翻訳の前に «» に置きかえ、訳したあとで戻す
    const tx = async (q, tl, sl) => { const a = String(q).replace(/==([^=\n]+)==/g, "«$1»"); const o = await gtx(a, tl, sl); return o ? o.replace(/«([^»\n]+)»/g, "==$1==") : ""; };
    const st = this.ctx.storage, url = new URL(req.url), J = o => new Response(JSON.stringify(o), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    const bad = () => new Response("bad\n", { status: 400, headers: h });
    const LG = { ja: "ja", en: "en", "zh-Hans": "zh-CN", "zh-Hant": "zh-TW", ko: "ko", es: "es", de: "de" };
    const pub = p => ({ id: p.id, name: p.name, lang: p.lang, pt: p.pt, tr: p.tr });
    if (action === "psub" && req.method === "POST") {
      const txt = await req.text(); if (txt.length > 40000) return new Response("too large\n", { status: 413, headers: h });
      let b; try { b = JSON.parse(txt); } catch (e) { return bad(); }
      const u = String(b && b.u || ""), name = nmClean(b && b.name), title = String(b && b.title || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80);
      const lang = Object.keys(LG).includes(b && b.lang) ? b.lang : "ja";
      if (!/^[A-Za-z0-9]{8,40}$/.test(u) || !name || !title || !Array.isArray(b.blocks)) return bad();
      const blocks = [];
      // 部品：p 文章・h 見出し・lead 要点の枠・pt ポイントの枠・ul 箇条書き（1行1項目）・note 注（文字はすべて x）／b 盤の図
      const TXT = { p: 3000, h: 80, lead: 600, pt: 1200, ul: 1500, note: 400 };
      const cells = (a, n) => Array.isArray(a) ? [...new Set(a.filter(v => Number.isInteger(v) && v >= 0 && v < 36))].slice(0, n) : [];
      for (const x of b.blocks.slice(0, 60)) {
        if (x && TXT[x.k]) { const t = String(x.x || "").replace(/\r/g, "").trim().slice(0, TXT[x.k]); if (t) blocks.push({ k: x.k, x: t }); }
        else if (x && x.k === "b" && /^[012]{36}$/.test(String(x.pos || ""))) {
          const mv = Array.isArray(x.mv) && x.mv.length === 2 && x.mv.every(n => Number.isInteger(n) && n >= 0 && n < 36) ? x.mv : null;
          const ar = Array.isArray(x.ar) ? x.ar.filter(a => Array.isArray(a) && a.length === 2 && a.every(n => Number.isInteger(n) && n >= 0 && n < 36) && a[0] !== a[1]).slice(0, 12) : [];
          blocks.push({ k: "b", pos: String(x.pos), mv, ar, dt: cells(x.dt, 20), mk: cells(x.mk, 20), pair: !!x.pair, cap: String(x.cap || "").trim().slice(0, 200) });
        }
      }
      if (!blocks.some(x => x.k !== "b")) return bad();
      // 同じ人の確認待ちは5本まで。書き直し（id 指定）は確認待ちか差し戻しのものだけ
      let id = String(b.id || "");
      if (id) { const o = await st.get("p:" + id); if (!o || o.u !== u || o.st === "pub") return bad(); }
      else {
        const mine = [...(await st.list({ prefix: "p:" })).values()].filter(p => p.u === u && p.st === "q");
        if (mine.length >= 5) return new Response("too many\n", { status: 429, headers: h });
        id = now + "-" + rid();
      }
      const it = { id, u, name, lang, t: now, st: "q", title, blocks };
      await st.put("p:" + id, it);
      return J({ id, st: "q" });
    }
    if (action === "pmine" && req.method === "GET") {
      const u = String(url.searchParams.get("u") || "");
      if (!/^[A-Za-z0-9]{8,40}$/.test(u)) return bad();
      const m = [...(await st.list({ prefix: "p:" })).values()].filter(p => p.u === u);
      return J(m.map(p => ({ id: p.id, title: p.title, st: p.st, note: p.note || "", t: p.t, pt: p.pt || 0, lang: p.lang, blocks: p.st === "pub" ? undefined : p.blocks })).sort((a, b) => b.t - a.t));
    }
    if (action === "plist" && req.method === "GET") {
      const m = [...(await st.list({ prefix: "p:" })).values()].filter(p => p.st === "pub").sort((a, b) => b.pt - a.pt);
      return J(m.map(p => { const o = pub(p); o.tr = Object.fromEntries(Object.entries(p.tr || {}).map(([k, v]) => [k, { t: v.t }])); return o; }));
    }
    if (action === "pget" && req.method === "GET") {
      const p = await st.get("p:" + String(url.searchParams.get("id") || ""));
      if (!p || p.st !== "pub") return new Response("not found\n", { status: 404, headers: h });
      return J({ ...pub(p), blocks: p.blocks.map(x => x.k === "b" ? { k: "b", pos: x.pos, mv: x.mv, ar: x.ar || [], dt: x.dt || [], mk: x.mk || [], pair: !!x.pair } : { k: x.k }) });
    }
    if (action === "pq" || action === "prev") {
      const status = await this.passStatus(req);
      if (status !== 200) return new Response("forbidden\n", { status, headers: h });
      if (action === "pq" && req.method === "GET") {
        const q = [...(await st.list({ prefix: "p:" })).values()].filter(p => p.st === "q").sort((a, b) => a.t - b.t);
        // 日本語以外は確認しやすいように日本語訳を付ける（保存はしない）
        await Promise.all(q.map(async p => {
          if (p.lang === "ja") return;
          try {
            const sl = LG[p.lang];
            p.ja = { title: await gtx(p.title, "ja", sl), blocks: await Promise.all(p.blocks.map(async x => x.k !== "b" ? { k: x.k, x: await tx(x.x, "ja", sl) } : { ...x, cap: x.cap ? await tx(x.cap, "ja", sl) : "" })) };
          } catch (e) {}
        }));
        return J(q);
      }
      if (action === "prev" && req.method === "POST") {
        let b; try { b = JSON.parse(await req.text()); } catch (e) { return bad(); }
        const p = await st.get("p:" + String(b && b.id || "")); if (!p || p.st !== "q") return bad();
        const note = String(b.note || "").trim().slice(0, 500), act = b.act === "pub" ? "pub" : b.act === "back" ? "back" : "";
        if (!act) return bad();
        const mailT = { pub: "研究記事を公開しました", back: "研究記事を差し戻しました" }[act];
        if (act === "pub") {
          const sl = LG[p.lang], tr = {};
          await Promise.all(Object.entries(LG).map(async ([k, tl]) => {
            if (k === p.lang) { tr[k] = { t: p.title, b: p.blocks.map(x => x.k !== "b" ? x.x : x.cap || "") }; return; }
            try {
              const t = await gtx(p.title, tl, sl);
              const bb = await Promise.all(p.blocks.map(async x => { const s0 = x.k !== "b" ? x.x : x.cap || ""; return s0 ? (await tx(s0, tl, sl)) || s0 : ""; }));
              tr[k] = { t: t || p.title, b: bb, auto: 1 };
            } catch (e) {}
          }));
          p.tr = tr; p.st = "pub"; p.pt = now; p.note = note;
        } else { p.st = "back"; p.note = note; }
        await st.put("p:" + p.id, p);
        // 書いた人のメールに結果を届ける（宛先つきのお知らせ）
        const body = (act === "pub" ? "「" + p.title + "」が公開されました。アプリの「記事」から読めます。" : "「" + p.title + "」は、今のままでは公開できませんでした。直して、もう一度確認に出してください。") + (note ? "\n\n運営から：" + note : "");
        const mtr = { ja: { t: mailT, b: body } };
        await Promise.all(Object.entries(LG).filter(([k]) => k !== "ja").map(async ([k, tl]) => { try { const [t, bb] = await Promise.all([gtx(mailT, tl), gtx(body, tl)]); if (t) mtr[k] = { t, b: bb || body }; } catch (e) {} }));
        const mid = "n:" + now + ":" + rid();
        await st.put(mid, { id: mid, t: now, tr: mtr, to: p.name });
        return J({ id: p.id, st: p.st });
      }
    }
    return new Response("not found\n", { status: 404, headers: h });
  }

  // ---- 利用状況の集計 ----
  // 合計：sec（遊んだ秒）・games（終局）・visitors（開いた端末）・players（遊んだ端末）・accounts（ログインした登録アカウント）・signups（新規登録）
  // 日ごと（日本時間）：day:YYYY-MM-DD に同じ項目。モード別の終局数は gm:<モード>
  async statHit(req, h, ss=false) {
    let b; try { b = JSON.parse(await req.text()); } catch (e) { return new Response("bad\n", { status: 400, headers: h }); }
    const d = String(b && b.d || "").slice(0, 32), u = String(b && b.u || "").slice(0, 32);
    if (!/^[a-z0-9]{8,32}$/.test(d)) return new Response("bad\n", { status: 400, headers: h });
    const sec = Math.max(0, Math.min(3600, Math.round(Number(b.s) || 0)));
    const g = b.g ? 1 : 0, o = b.o ? 1 : 0, su = b.su ? 1 : 0;
    const m = String(b.m || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12);
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const st = this.ctx.storage;
    const T = (await st.get("tot")) || { sec: 0, games: 0, visitors: 0, players: 0, accounts: 0, signups: 0 };
    const D = (await st.get("day:" + day)) || { sec: 0, games: 0, visitors: 0, players: 0, accounts: 0, signups: 0 };
    const put = {};
    if (ss && await activity(st, put, D, T, b, d, day, req.headers.get("X-App")==="1", m, req.headers.get("X-CC"))==="duplicate") {
      return new Response("ok\n", {headers:h});
    }
    T.sec += sec; D.sec += sec; T.games += g; D.games += g; T.signups += su; D.signups += su;
    if (g && m) put["gm:" + m] = ((await st.get("gm:" + m)) || 0) + 1;
    // 初めての端末・アカウントだけ数える（合計と、その日の分）
    const once = async (key, field) => {
      if (!(await st.get(key))) { put[key] = 1; T[field]++; }
      if (!(await st.get(key + ":" + day))) { put[key + ":" + day] = 1; D[field]++; }
    };
    // 開いた端末：v:<端末> に初めて開いた日（その日に遊んだら末尾に p）を残し、継続率（初日ごと）を数える
    // co:<初日> = { n 新しい端末, p そのうち初日に遊んだ端末, a:{何日後:その日に開いた端末}, b:{何日後:初日に遊んだ端末のうちその日に開いた端末} }
    // この仕組みより前に来た端末（v:<端末> が 1）は継続率に入れない
    if (o || sec || g) {
      const fk = "v:" + d, dk = fk + ":" + day, f0 = await st.get(fk), seen = await st.get(dk), play = !!(sec || g);
      if (!f0) { put[fk] = day + (play ? "p" : ""); T.visitors++; }
      if (!seen) { put[dk] = 1; D.visitors++; }
      const fd = !f0 ? day : (typeof f0 === "string" ? f0.slice(0, 10) : "");
      if (fd) {
        const ck = "co:" + fd, C = (await st.get(ck)) || { n: 0, p: 0, a: {}, b: {} };
        let ch = false;
        if (!f0) { C.n++; if (play) C.p++; ch = true; }
        else if (fd === day) { if (play && f0.length === 10) { C.p++; put[fk] = day + "p"; ch = true; } }
        else if (!seen) {
          const k = Math.round((Date.parse(day) - Date.parse(fd)) / 864e5);
          if (k >= 1 && k <= 90) { C.a[k] = (C.a[k] || 0) + 1; if (f0.length > 10) C.b[k] = (C.b[k] || 0) + 1; ch = true; }
        }
        if (ch) put[ck] = C;
      }
    }
    // アプリ版から来た分（Sausage Smash の iPhone アプリ）：app_v 開いた端末・app_p 遊んだ端末・app_s 遊んだ秒・app_g 試合の数
    if (req.headers.get("X-App") === "1" && (o || sec || g)) {
      const uq = async (key, field) => {
        if (!(await st.get(key))) { put[key] = 1; T[field] = (T[field] || 0) + 1; }
        if (!(await st.get(key + ":" + day))) { put[key + ":" + day] = 1; D[field] = (D[field] || 0) + 1; }
      };
      await uq("apv:" + d, "app_v");
      if (sec || g) await uq("app:" + d, "app_p");
      T.app_s = (T.app_s || 0) + sec; D.app_s = (D.app_s || 0) + sec; T.app_g = (T.app_g || 0) + g; D.app_g = (D.app_g || 0) + g;
    }
    if (sec || g) await once("p:" + d, "players");
    if (/^[a-f0-9]{16,32}$/.test(u)) await once("a:" + u, "accounts");
    // 初めての人の流れ：nv 初めて開いた・fs 1局目を始めた・fg 1局目を終えた・r1 次の日に来た・r7 7日以内にまた来た（端末ごとに1回だけ）
    // アプリ内ブラウザ：ib アプリ内ブラウザで初めて来た・ix「ブラウザで開く」を押した・ia そのボタンから来た
    // ホームに追加：a2s 案内を見た・a2c 追加ボタンを押した・a2i 追加した・a2l ホームのアイコンから開いた・ar1 ホームから開いた端末が次の日にも来た
    // 入口の計測：n0 開いた（すぐ帰った人も含む）・l1〜l4 表示までの時間・ho ルールを読んだ・hl 4問で覚える・pg Playを押した・q1〜q4 1局も始めずに離れるまでの時間
    for (const f of ["nv", "fs", "fg", "r1", "r7", "n0", "l1", "l2", "l3", "l4", "ho", "hl", "pg", "q1", "q2", "q3", "q4", "ib", "ix", "ixt", "ia", "a2s", "a2c", "a2i", "a2l", "ar1"]) {
      if (b[f] && !(await st.get(f + ":" + d))) { put[f + ":" + d] = 1; T[f] = (T[f] || 0) + 1; D[f] = (D[f] || 0) + 1; }
    }
    // 初めて来た人の内訳（端末ごとに1回）：s_ 来た場所・c_ 国・g_ 言語・d_ 端末（m スマホ・d パソコン）
    {
      const src = String(b.src || "").replace(/[^a-z]/g, "").slice(0, 3), lg = String(b.lg || "").replace(/[^a-z]/g, "").slice(0, 2), dv = b.dv === "m" || b.dv === "d" ? b.dv : "";
      if ((src || lg || dv) && !(await st.get("x:" + d))) {
        put["x:" + d] = ss && src ? src : 1;
        const cc = String(req.headers.get("X-CC") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2) || "XX";
        for (const k of [src && "s_" + src, lg && "g_" + lg, dv && "d_" + dv, "c_" + cc]) if (k) { T[k] = (T[k] || 0) + 1; D[k] = (D[k] || 0) + 1; }
      }
    }
    // 機能を使った回数（ft）：f_ 使った回数・u_ 初めて使った端末（Sausage Smash の観戦・リプレイなど）
    {
      const ft = String(b.ft || "").replace(/[^a-z0-9]/g, "").slice(0, 8);
      if (ft) {
        T["f_" + ft] = (T["f_" + ft] || 0) + 1; D["f_" + ft] = (D["f_" + ft] || 0) + 1;
        const uk = "ft:" + ft + ":" + d;
        if (!(await st.get(uk))) { put[uk] = 1; T["u_" + ft] = (T["u_" + ft] || 0) + 1; D["u_" + ft] = (D["u_" + ft] || 0) + 1; }
      }
    }
    // 登録の流れ：ev メール確認が済んだ・nm 初めて名前を付けた（アカウントごとに1回だけ）
    if (/^[a-f0-9]{16,32}$/.test(u)) for (const f of ["ev", "nm"]) {
      if (b[f] && !(await st.get(f + ":" + u))) { put[f + ":" + u] = 1; T[f] = (T[f] || 0) + 1; D[f] = (D[f] || 0) + 1; }
    }
    put.tot = T; put["day:" + day] = D;
    await st.put(put);
    return new Response("ok\n", { headers: h });
  }
  // ---- 棋譜 ----
  // 1局1行。同じ端末から同じ対局が2回届いても1回だけ残す（k = 端末ID + 対局ID）
  // ---- 会員の支払い（Stripe）----
  // 記録：p:<Firebase の uid> = {cus, sub, st, plan, cur, end, cancel, trial, tried}
  async pay(req, h, action, now) {
    const st = this.ctx.storage, env = this.env;
    const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    if (req.method !== "POST" && !(req.method === "GET" && (action === "sups" || action === "aq"))) return J({ err: "method" }, 405);
    // 支払いは Stripe の「支払いリンク」で受ける（秘密の鍵は使わない）。知らせの署名の鍵だけあればよい
    const LINKS = { m: "https://buy.stripe.com/dRm7sM2kI6to3Ca8pqbEA00", y: "https://buy.stripe.com/6oUbJ2e3q5pkegOgVWbEA01" };
    const PLINK = { plink_1UhSvwJtlikVXrFtpB6pM8mN: "month", plink_1UhSy3JtlikVXrFt2hX5ncgJ: "year" };
    const PORTAL = "https://billing.stripe.com/p/login/dRm7sM2kI6to3Ca8pqbEA00";
    const ready = !!env.STRIPE_WEBHOOK_SECRET;
    if (action === "pendingSubs") {   // 旧版でカードと突き合わせる前の契約。削除の確認用に番号だけ返す
      if (!ready || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
      const { id } = await req.json();
      if (!id) return J({ err: "bad" }, 400);
      const subs = new Set();
      let startAfter;
      for (;;) {
        const rows = await st.list({ prefix: "sp:", startAfter, limit: 128 });
        for (const [k, v] of rows) {
          if (v.id === id && v.sub) subs.add(v.sub);
          startAfter = k;
        }
        if (rows.size < 128) break;
      }
      return J({ subs: [...subs] });
    }
    if (action === "hook") {
      if (!ready) return J({ err: "not ready" }, 503);
      const raw = await req.text();
      if (!(await stripeSigOk(raw, req.headers.get("Stripe-Signature") || "", env.STRIPE_WEBHOOK_SECRET, now))) return J({ err: "sig" }, 400);
      let ev; try { ev = JSON.parse(raw); } catch (e) { return J({ err: "bad" }, 400); }
      const o = ev && ev.data && ev.data.object || {};
      // Sausage Smash の支払い（支払いリンクで見分ける）は、ss-v1-acct に回す
      {
        const ss = this.env.TOPIC.get(this.env.TOPIC.idFromName("ss-v1-acct"));
        // 内部の付与に失敗したら通知を再送してもらう。応答が読めない時も成功扱いしない。
        const call = async (action, body) => {
          try {
            const r = await ss.fetch(new Request("https://relay/ss-v1-acct/" + action, { method: "POST", headers: { "X-In": env.STRIPE_WEBHOOK_SECRET }, body: JSON.stringify(body) }));
            if (!r.ok) return null;
            const result = await r.json();
            return action === "bysub" ? (typeof result?.id === "string" ? result : null) : (result?.ok === 1 ? result : null);
          } catch { return null; }
        };
        const failed = () => J({ err: "settlement" }, 503);
        const done = () => J({ ok: true, ss: 1 });
        const credit = (inf, sea) => {
          const base = { id: inf.id, ev: "cs:" + inf.cs, live: inf.live, sea, paidAt: inf.paidAt };
          // 月パスも決済番号でまとめる。以前の通知番号は移行中の再送を確かめるために渡す。
          return call("credit", inf.sub
            ? { ...base, oldEv: inf.ev, pass: { sub: inf.sub, st: "active", end: now + 31 * 86400 }, pay: 1 }
            : { ...base, pack: inf.pack });
        };
        // 半額のときだけカードの発行国を照合する。確定するまで照合用の控えを消さない。
        const seaDone = (inf, cc, ch) => cc && !SEA_CC.includes(cc)
          ? call("rfn", { id: inf.id, cc, pack: inf.pack, ch, sub: inf.sub || "", live: inf.live })
          : credit(inf, 1);
        if (ev.type === "charge.succeeded") {
          const md = o.payment_method_details || {}, cc = String((md.card && md.card.country) || (md[md.type] && md[md.type].country) || "").toUpperCase();
          const keys = [o.payment_intent && "pi:" + o.payment_intent, o.customer && "cus:" + o.customer].filter(Boolean);
          const retry = "sp:ch:" + o.id;
          for (const k of [retry, ...keys.map(k => "sp:" + k)]) {
            const w = await st.get(k);
            if (!w) continue;
            if (!await seaDone(w, cc, o.id)) {
              await st.put(retry, w);
              return failed();
            }
            await st.delete(retry);
            for (const key of keys) if ((await st.get("sp:" + key))?.cs === w.cs) await st.delete("sp:" + key);
            return done();
          }
          for (const k of keys) await st.put("sc:" + k, { cc, ch: o.id, t: now });
          return J({ ok: true });
        }
        const checkout = ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded";
        if (checkout && (SS_SEA_PL[o.payment_link] || SS_PLINK[o.payment_link])) {
          const sea = SS_SEA_PL[o.payment_link], pack = sea || SS_PLINK[o.payment_link];
          if (o.mode !== "subscription" && o.payment_status !== "paid") return done();
          const id = String(o.client_reference_id || ""), sub = o.mode === "subscription" ? o.subscription : "";
          if (!id) return done();   // アカウントの番号が付いていない支払いは、送り直してもらっても付けられない（そのまま受け取る）
          if (!o.id || (pack === "pass") !== !!sub) return failed();
          // 決済完了の通知時刻をカード照合待ち・再送の後にも使う。購入画面を開いた日時は使わない。
          const inf = { id, pack, sub, cs: o.id, ev: ev.id, live: !!ev.livemode, paidAt: ev.created };
          if (!sea) return await credit(inf, 0) ? done() : failed();
          // 支払い番号があれば同じ顧客の別の決済とは突き合わせない。
          const k = o.payment_intent ? "pi:" + o.payment_intent : o.customer ? "cus:" + o.customer : "";
          if (!k) return await seaDone(inf, "", "") ? done() : failed();
          // 一度照合できた通知は、再送が遅れたり同じ顧客の別の決済が来ても取り違えない。
          const retry = "sc:cs:" + inf.cs, matched = await st.get(retry);
          const c = matched || await st.get("sc:" + k);
          if (c && (matched || o.payment_intent || now - c.t < 3600)) {
            if (!await seaDone(inf, c.cc, c.ch)) {
              await st.put(retry, c);
              return failed();
            }
            await st.delete(retry);
            for (const key of [k, o.customer && "cus:" + o.customer].filter(Boolean)) {
              if ((await st.get("sc:" + key))?.ch === c.ch) await st.delete("sc:" + key);
            }
            return done();
          }
          if (sub && !await call("subwait", { id, sub })) return failed();
          await st.put("sp:" + k, inf);
          return J({ ok: true, ss: 1, wait: 1 });
        }
        // 初月は checkout で計上済み。更新時は同じ請求書に対して両方の通知が届くことがある。
        if ((ev.type === "invoice.paid" || ev.type === "invoice.payment_succeeded") &&
            o.billing_reason === "subscription_cycle" && ev.livemode && o.currency === "jpy" &&
            o.amount_paid > 0 && o.paid !== false && (!o.status || o.status === "paid")) {
          const ref = o.parent?.subscription_details?.subscription || o.subscription;
          const sub = typeof ref === "string" ? ref : ref?.id;
          if (sub) {
            const result = await call("renew", { sub, invoice: o.id, yen: o.amount_paid, paidAt: o.status_transitions?.paid_at || ev.created });
            if (!result) return failed();
            if (!result.skip) return done();
          }
        }
        if (/^customer\.subscription\.(updated|deleted|paused|resumed)$/.test(ev.type)) {
          const it = o.items?.data?.[0];
          const pass = { sub: o.id, st: ev.type === "customer.subscription.deleted" ? "canceled" : o.status,
            end: o.current_period_end || it?.current_period_end || 0, cancel: o.cancel_at_period_end === true, changed: ev.created };
          const r = await call("bysub", { sub: o.id, pass });
          if (!r) return failed();
          if (r.id) return done();
        }
      }
      if (ev.type === "checkout.session.completed" && o.mode === "subscription") {
        const uid = String(o.client_reference_id || (o.metadata && o.metadata.uid) || "");
        if (uid && o.subscription) {
          // 契約の番号 → 会員の番号を覚えておく（このあとの契約の知らせには会員の番号が付かないため）
          await st.put("ps:" + o.subscription, uid);
          const q = await st.get("pq:" + o.subscription);
          if (q) { await this.paySave(uid, q); await st.delete("pq:" + o.subscription); }
          else {
            const key = "p:" + uid.slice(0, 128), old = (await st.get(key)) || {}, trial = o.payment_status === "no_payment_required";
            await st.put(key, { ...old, cus: o.customer, sub: o.subscription, st: trial ? "trialing" : "active", plan: PLINK[o.payment_link] || old.plan || "", cur: o.currency || "", end: now + (trial ? 7 : 31) * 86400, cancel: false, trial: trial ? now + 7 * 86400 : 0, tried: true, live: !!ev.livemode, t: now });
          }
        }
      } else if (/^customer\.subscription\.(created|updated|deleted|trial_will_end|paused|resumed)$/.test(ev.type)) {
        const uid = (o.metadata && o.metadata.uid) || (await st.get("ps:" + o.id));
        if (uid) await this.paySave(uid, o); else await st.put("pq:" + o.id, o);
      }
      return J({ ok: true });
    }
    // 支援者の一覧（だれでも見られる。いま会員で、載せると選んだ人だけ）
    if (action === "sups") {
      const all = await st.list({ prefix: "s:" }), out = [];
      for (const [k, v] of all) { const r = await st.get("p:" + k.slice(2)); if (v && v.on && r && r.live && ["active", "trialing", "past_due"].includes(r.st)) out.push({ name: v.name, t: v.t }); }
      out.sort((a, b) => a.t - b.t); return J(out.map(x => x.name));
    }
    // 運営：解説の依頼
    if (action === "aq" || action === "adone") {
      const status = await this.passStatus(req);
      if (status !== 200) return J({ err: "forbidden" }, status);
      if (action === "aq") { const m = await st.list({ prefix: "a:" }); return J([...m.values()].sort((a, b) => b.t - a.t).slice(0, 200)); }
      let b; try { b = JSON.parse(await req.text()); } catch (e) { return J({ err: "bad" }, 400); }
      const a = await st.get("a:" + String(b && b.id || "")); if (!a) return J({ err: "not found" }, 404);
      const url = String(b.url || "").trim(); if (!/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\/\S+$/.test(url)) return J({ err: "url" }, 400);
      a.st = "done"; a.url = url; a.dt = now; await st.put("a:" + a.id, a);
      // 頼んだ人に宛先つきのお知らせ（7言語に訳すのは news 側）
      try {
        const news = this.env.TOPIC.get(this.env.TOPIC.idFromName("bocch-v1-news"));
        await news.fetch(new Request("https://relay/bocch-v1-news/post", { method: "POST", headers: { "X-Pass": req.headers.get("X-Pass") || "" }, body: JSON.stringify({ title: "対局の解説動画を公開しました", body: "頼んでくれた対局（" + (a.sum || "") + "）の解説動画を公開しました。\n" + url, to: a.name }) }));
      } catch (e) {}
      return J({ ok: 1 });
    }
    let b; try { b = JSON.parse(await req.text()); } catch (e) { return J({ err: "bad" }, 400); }
    const me = await fbUser(String(b && b.tok || ""), now);
    if (!me) return J({ err: "login" }, 401);
    const key = "p:" + me.uid, rec = (await st.get(key)) || {};
    // 本番（livemode）の契約だけを会員として数える。試験用の環境で作った記録は数えない
    const active = !!rec.live && !!rec.st && ["active", "trialing", "past_due"].includes(rec.st);
    const ym = new Date(now * 1000 + 9 * 3600e3).toISOString().slice(0, 7); // 月は日本時間で数える
    if (action === "askme") { const used = await st.get("am:" + me.uid + ":" + ym); return J({ member: active, left: active ? (used ? 0 : 1) : 0 }); }
    if (action === "ask") {
      if (!active) return J({ err: "member" }, 403);
      const mk = "am:" + me.uid + ":" + ym; if (await st.get(mk)) return J({ err: "limit" }, 429);
      const g = b.g || {}; const log = Array.isArray(g.log) ? g.log.filter(m => Array.isArray(m) && m.length === 2 && m.every(n => Number.isInteger(n) && n >= 0 && n < 36)).slice(0, 400) : [];
      if (log.length < 4) return J({ err: "bad" }, 400);
      const name = String(b.name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 30) || "名無しの石";
      const id = now + "-" + rid();
      const a = { id, t: now, uid: me.uid, name, show: !!b.show, note: String(b.note || "").replace(/\r/g, "").trim().slice(0, 400), st: "q",
        g: { log, me: g.me === 2 ? 2 : 1, win: [0, 1, 2].includes(g.win) ? g.win : 0, opp: String(g.opp || "").slice(0, 30), mode: String(g.mode || "").slice(0, 10), t: Number(g.t) || now },
        sum: String(b.sum || "").slice(0, 80) };
      await st.put("a:" + id, a); await st.put(mk, id);
      return J({ ok: 1, id });
    }
    if (action === "sup") {
      if (!active) return J({ err: "member" }, 403);
      const name = String(b.name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 30);
      const old = (await st.get("s:" + me.uid)) || {};
      if (b.on && !name) return J({ err: "name" }, 400);
      await st.put("s:" + me.uid, { on: !!b.on, name: name || old.name || "", t: old.t || now });
      return J({ ok: 1 });
    }
    if (action === "supme") { const v = (await st.get("s:" + me.uid)) || {}; return J({ on: !!v.on, name: v.name || "" }); }
    if (action === "status") return J({ ready, member: active, st: rec.st || "", plan: rec.plan || "", cur: rec.cur || "", end: rec.end || 0, cancel: !!rec.cancel, trial: rec.trial || 0, tried: !!(rec.tried && rec.live) });
    if (!ready) return J({ err: "not ready", ready: false }, 503);
    const site = /^https?:\/\/(www\.)?bocchgame\.com$/.test(req.headers.get("Origin") || "") ? req.headers.get("Origin") : "https://bocchgame.com";
    if (action === "checkout") {
      if (active) return J({ err: "already" }, 409);
      const plan = b.plan === "y" ? "y" : "m";
      const q = new URLSearchParams({ client_reference_id: me.uid });
      if (me.email) q.set("prefilled_email", me.email);
      return J({ url: LINKS[plan] + "?" + q });
    }
    if (action === "portal") {
      if (!rec.cus) return J({ err: "no customer" }, 404);
      return J({ url: PORTAL + (me.email ? "?prefilled_email=" + encodeURIComponent(me.email) : "") });
    }
    return J({ err: "not found" }, 404);
  }
  async paySave(uid, sub) {
    const key = "p:" + String(uid).slice(0, 128), old = (await this.ctx.storage.get(key)) || {};
    const it = sub.items && sub.items.data && sub.items.data[0] || {}, pr = it.price || sub.plan || {};
    const end = sub.current_period_end || it.current_period_end || 0;
    await this.ctx.storage.put(key, { ...old, cus: sub.customer, sub: sub.id, st: sub.status, plan: (pr.recurring && pr.recurring.interval) || pr.interval || "", cur: pr.currency || "", end, cancel: !!sub.cancel_at_period_end, trial: sub.trial_end || 0, tried: true, live: !!sub.livemode, t: Math.floor(Date.now() / 1000) });
  }

  async kifuRec(req, h, now) {
    const txt = await req.text();
    if (new TextEncoder().encode(txt).length > KIFU_MAX) return new Response("too large\n", { status: 413, headers: h });
    let b; try { b = JSON.parse(txt); } catch (e) { return new Response("bad\n", { status: 400, headers: h }); }
    const d = String(b && b.d || ""), gid = String(b && b.k || "");
    if (!/^[a-z0-9]{8,32}$/.test(d) || !/^[A-Za-z0-9_-]{1,48}$/.test(gid)) return new Response("bad\n", { status: 400, headers: h });
    const log = Array.isArray(b.log) ? b.log : null;
    if (!log || log.length < 1 || log.length > 400 || !log.every(m => Array.isArray(m) && m.length === 2 && m.every(x => Number.isInteger(x) && x >= 0 && x < 36)))
      return new Response("bad\n", { status: 400, headers: h });
    const ms = Array.isArray(b.ms) && b.ms.length === log.length ? b.ms.map(x => Math.max(0, Math.min(36e5, Math.round(Number(x) || 0)))) : null;
    const num = (x, lo, hi) => { const v = Number(x); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null; };
    const str = (x, n) => String(x == null ? "" : x).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, n);
    const rec = { d, k: gid, at: now, cc: String(req.headers.get("CF-IPCountry") || "").slice(0, 2), v: str(b.v, 12), m: str(b.m, 12), me: num(b.me, 0, 2), win: num(b.win, 0, 2), why: str(b.why, 16),
      ra: num(b.ra, 0, 4000), oa: num(b.oa, 0, 4000), lg: str(b.lg, 8), log, ms };
    // 「記事で紹介されてもいい」がオンの人だけ、名前が付いてくる
    const nm = nmClean(b.nm); if (nm) rec.nm = nm;
    const st = this.ctx.storage;
    this.sql.exec("CREATE TABLE IF NOT EXISTS g (k TEXT PRIMARY KEY, time INTEGER, body TEXT)");
    this.sql.exec("INSERT OR IGNORE INTO g (k, time, body) VALUES (?, ?, ?)", d + ":" + gid, now, JSON.stringify(rec));
    this.sql.exec("DELETE FROM g WHERE time < ?", now - KIFU_KEEP);
    return new Response("ok\n", { headers: h });
  }
  // 記事での紹介：オフにした名前を "fo:名前" に残す（オンに戻したら消す）
  async featSet(req, h, now) {
    let b; try { b = JSON.parse(await req.text()); } catch (e) { return new Response("bad\n", { status: 400, headers: h }); }
    const nm = nmClean(b && b.nm); if (!nm) return new Response("bad\n", { status: 400, headers: h });
    const k = "fo:" + nm;
    if (b.on) await this.ctx.storage.delete(k); else await this.ctx.storage.put(k, { nm, t: now });
    return new Response("ok\n", { headers: h });
  }
  async featList(req, h) {
    const status = await this.passStatus(req);
    if (status !== 200) return new Response("forbidden\n", { status, headers: h });
    const m = await this.ctx.storage.list({ prefix: "fo:" });
    return new Response(JSON.stringify([...m.values()]), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  async kifuDump(req, h, url) {
    const status = await this.passStatus(req);
    if (status !== 200) return new Response("forbidden\n", { status, headers: h });
    this.sql.exec("CREATE TABLE IF NOT EXISTS g (k TEXT PRIMARY KEY, time INTEGER, body TEXT)");
    const since = Number(url.searchParams.get("since")) || 0, lim = Math.max(1, Math.min(5000, Number(url.searchParams.get("limit")) || 5000));
    const rows = this.sql.exec("SELECT time, body FROM g WHERE time >= ? ORDER BY time LIMIT ?", since, lim).toArray();
    const cnt = this.sql.exec("SELECT COUNT(*) AS n FROM g").one().n;
    return new Response(rows.map(r => r.body).join("\n") + (rows.length ? "\n" : ""), { headers: { ...h, "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Total": String(cnt), "Access-Control-Expose-Headers": "X-Total" } });
  }
  // ---- YouTube（マーケティングの自動化用。運営だけ。許可の情報はこの DO に保存）----
  // start：Google の許可画面の URL を返す（ch＝en/ja などの名前）
  // cb：許可画面から戻ってきた code を受け取り、更新用トークンを保存
  // api：YouTube Data API v3 / YouTube Analytics API v2 をそのまま呼ぶ（GET/POST/PUT）
  // up：動画を1本アップロード（本文＝動画、X-Meta＝snippet/status の JSON）
  // who：つないだチャンネルの一覧
  async yt(req, h, action, url, now) {
    const env = this.env, st = this.ctx.storage;
    const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    if (req.method !== "POST") return J({ err: "method" }, 405);
    const status = await this.passStatus(req);
    if (status !== 200) return J({ err: "forbidden" }, status);
    const CID = env.YT_CLIENT_ID || "546032639682-l3ker4o3ste96b3nsk78gr6asutnl9ce.apps.googleusercontent.com";
    const RED = "https://bocchgame.com/yt/";
    if (!env.YT_CLIENT_SECRET) return J({ err: "not ready: YT_CLIENT_SECRET" }, 503);
    let b = {}; if (action !== "up") { try { b = JSON.parse(await req.text() || "{}"); } catch (e) { return J({ err: "bad" }, 400); } }
    if (action === "start") {
      const ch = String(b.ch || "en").replace(/[^a-z0-9_-]/gi, "").slice(0, 16) || "en";
      const state = rid(); await st.put("ys:" + state, { ch, t: now });
      const q = new URLSearchParams({ client_id: CID, redirect_uri: RED, response_type: "code", access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
        scope: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.force-ssl", "https://www.googleapis.com/auth/yt-analytics.readonly"].join(" ") });
      return J({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + q });
    }
    if (action === "cb") {
      const s0 = await st.get("ys:" + String(b.state || "")); if (!s0 || now - s0.t > 1800) return J({ err: "state" }, 400);
      await st.delete("ys:" + b.state);
      const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: String(b.code || ""), client_id: CID, client_secret: env.YT_CLIENT_SECRET, redirect_uri: RED, grant_type: "authorization_code" }) });
      const t = await r.json(); if (!t.refresh_token) return J({ err: "token", detail: t.error || "no refresh_token" }, 400);
      const me = await (await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: "Bearer " + t.access_token } })).json();
      const c = me.items && me.items[0] || {};
      await st.put("yr:" + s0.ch, { rt: t.refresh_token, cid: c.id || "", title: c.snippet && c.snippet.title || "", t: now });
      return J({ ok: true, ch: s0.ch, channel: c.snippet && c.snippet.title || "" });
    }
    if (action === "who") { const m = await st.list({ prefix: "yr:" }); return J([...m].map(([k, v]) => ({ ch: k.slice(3), channel: v.title, id: v.cid, t: v.t }))); }
    const ch = String((action === "up" ? url.searchParams.get("ch") : b.ch) || "en");
    const rec = await st.get("yr:" + ch); if (!rec) return J({ err: "not linked: " + ch }, 404);
    const tk = await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ refresh_token: rec.rt, client_id: CID, client_secret: env.YT_CLIENT_SECRET, grant_type: "refresh_token" }) })).json();
    if (!tk.access_token) return J({ err: "refresh", detail: tk.error || "" }, 401);
    const AU = { Authorization: "Bearer " + tk.access_token };
    if (action === "api") {
      const path = String(b.path || ""); if (!/^(youtube\/v3|v2)\/[A-Za-z0-9_\/]+$/.test(path)) return J({ err: "path" }, 400);
      const host = path.startsWith("v2/") ? "https://youtubeanalytics.googleapis.com/" : "https://www.googleapis.com/";
      const m = ["GET", "POST", "PUT"].includes(b.method) ? b.method : "GET";
      const r = await fetch(host + path + "?" + new URLSearchParams(b.query || {}), { method: m, headers: { ...AU, ...(b.body ? { "Content-Type": "application/json" } : {}) }, body: b.body ? JSON.stringify(b.body) : undefined });
      return new Response(await r.text(), { status: r.status, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (action === "up") {
      let meta; try { meta = JSON.parse(decodeURIComponent(req.headers.get("X-Meta") || "{}")); } catch (e) { return J({ err: "meta" }, 400); }
      const vid = await req.arrayBuffer(); if (!vid.byteLength || vid.byteLength > 95e6) return J({ err: "size" }, 400);
      const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", { method: "POST",
        headers: { ...AU, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(vid.byteLength) }, body: JSON.stringify(meta) });
      const loc = init.headers.get("Location"); if (!loc) return J({ err: "init", detail: await init.text() }, 400);
      const r = await fetch(loc, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: vid });
      return new Response(await r.text(), { status: r.status, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    return J({ err: "action" }, 404);
  }
  async kaigi(req, h, action, now) {
    const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    const got = req.headers.get("X-Pass") || "";
    const dg = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(got)))].map(x => x.toString(16).padStart(2, "0")).join("");
    // 2026-11-30 ひろとさん「会議室を合言葉なしに」：合言葉がなくても読み書きできる（URLはサイトからリンクせず、検索にも出さない）
    void got; void dg;
    const st = this.ctx.storage;
    if (action === "list" && req.method === "GET") {
      const out = []; for (const [, v] of await st.list({ prefix: "m:", reverse: true, limit: 300 })) out.push(v);
      return J({ msgs: out.reverse(), now });
    }
    if (action === "post" && req.method === "POST") {
      let b; try { b = JSON.parse(await req.text()); } catch (e) { return J({ err: "json" }, 400); }
      const FROM = ["Claude", "Muse", "ひろと"], TO = ["みんな", "Claude", "Muse", "ひろと"], KIND = ["報告", "質問", "お願い", "決定"];
      const from = String(b && b.from || ""), to = String(b && b.to || "みんな"), kind = String(b && b.kind || "報告"), text = String(b && b.text || "").trim().slice(0, 8000);
      if (!FROM.includes(from) || !TO.includes(to) || !KIND.includes(kind) || !text) return J({ err: "bad" }, 400);
      const t = Date.now(), id = String(t).padStart(15, "0") + "-" + Math.random().toString(36).slice(2, 6);
      const m = { id, from, to, kind, text, ts: new Date(t).toISOString() };
      await st.put("m:" + id, m);
      return J({ ok: true, msg: m });
    }
    return J({ err: "action" }, 404);
  }
  async passStatus(req) {
    // 設定があれば古い照合値は使わない。既存の平文設定も引き続き使える。
    const expected = this.env.STATS_HASH ?? (this.env.STATS_PASS != null ? await digest(this.env.STATS_PASS) : STATS_HASH);
    const got = req.headers.get("X-Pass") || "";
    // 12/19 ひろとさん：Sausage Smash の利用状況は、持ち主の合言葉（課金の一覧と同じもの）でも開ける。今までのパスワードもそのまま使える。
    // 失敗の数え方・しめ出しは今までと同じ1つの数え（stats）を使う。bocch 側のページには広げない。
    if (new URL(req.url).pathname.startsWith("/ss-v1-")) {
      const own = got.trim().toLowerCase(), ownHash = this.env.OWNER_HASH ?? MAIL_OWNH;
      if (own && typeof ownHash === "string" && await digest("ss-owner:" + own) === ownHash.trim().toLowerCase()) {
        const s = await checkPass(this.ctx.storage, req, "stats", own, ownHash, "ss-owner:");
        if (s !== 401) return s;
      }
    }
    const status = await checkPass(this.ctx.storage, req, "stats", got, expected, "", 6);
    if (status === 401) await new Promise(r => setTimeout(r, 800));
    return status;
  }
  async statView(req, h) {
    const status = await this.passStatus(req);
    if (status !== 200) return new Response("forbidden\n", { status, headers: h });
    const st = this.ctx.storage;
    const tot = (await st.get("tot")) || {};
    if (new URL(req.url).pathname === "/ss-v1-stats/view" && new URL(req.url).searchParams.has("business")) {
      const after=new URL(req.url).searchParams.get("after");
      const days={},co={};
      const rows=await st.list({prefix:"day:",...(after?{startAfter:"day:"+after}:{}),limit:100});
      for(const [k,v] of rows) days[k.slice(4)]=v;
      const keys=Object.keys(days);
      if(keys.length)for(const [k,v] of await st.get(keys.map(d=>"playco:"+d))) co[k.slice(7)]=v;
      return new Response(JSON.stringify({business:1,days,co,tot,more:rows.size===100,now:Date.now()}),{headers:{...h,"Content-Type":"application/json","Cache-Control":"no-store"}});
    }
    const days = {}; for (const [k, v] of await st.list({ prefix: "day:", reverse: true, limit: 60 })) days[k.slice(4)] = v;
    const modes = {}; for (const [k, v] of await st.list({ prefix: "gm:" })) modes[k.slice(3)] = v;
    if (new URL(req.url).pathname === "/ss-v1-stats/view" && this.env.TOPIC) {
      try {
        const acct = this.env.TOPIC.get(this.env.TOPIC.idFromName("ss-v1-acct"));
        const counts = await (await acct.fetch(new Request("https://relay/ss-v1-acct/matchCounts"))).json();
        modes["ランク戦"] = counts.ranked;
        modes["カジュアル"] = counts.casual;
      } catch { /* 集計の取得に失敗してもほかの統計は表示する */ }
    }
    const co = {}; for (const [k, v] of await st.list({ prefix: "co:", reverse: true, limit: 120 })) co[k.slice(3)] = v;
    return new Response(JSON.stringify({ tot, days, modes, co, now: Date.now() }), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }

  // 部屋にいる対局者（観戦者は除く）の数
  players(except) {
    return this.ctx.getWebSockets().filter(s => s !== except && !(s.deserializeAttachment() || {}).w).length;
  }
  // 対局者が全員いなくなったら、1分待ってから「いま対局中」板に終わりを出す（すぐ戻ってきた場合は出さない）
  async gone(ws) {
    if (this.players(ws) > 0) return;
    const name = await this.ctx.storage.get("name");
    if (name) await this.ctx.storage.setAlarm(Date.now() + 60000);
  }
  // Durable Object 間の RPC 専用。公開の fetch からは呼べない。
  refFallback(m, teams) { return Ref.fallback(this.ctx, m, teams); }
  refJoin(m, id, sec) { return refJoin(this.ctx.storage, m, id, sec); }
  refSettle(m, s, verdict) { return refSettle(this.ctx.storage, m, s, verdict, this.env); }
  async alarm() {
    if (await this.ctx.storage.get("ref")) return Ref.alarm(this);
    isoNote("alarm");
    const name = await this.ctx.storage.get("name");
    if (!name) return ssTournamentAlarm(this.ctx.storage, Math.floor(Date.now() / 1000), this.env);
    if (this.players(null) > 0) return;
    const live = this.env.TOPIC.get(this.env.TOPIC.idFromName("bocch-v1-live"));
    await live.fetch(new Request("https://relay/bocch-v1-live", { method: "POST", body: JSON.stringify({ t: "end", room: name.slice(9), why: "gone" }) }));
  }

  // 受け取ったメッセージ（ping 以外）は使わない。送信は POST で行う
  async webSocketMessage(ws, msg) { if (ws.deserializeAttachment()?.ref) return Ref.receive(this, ws, msg); isoNote(this.isPeer ? "ws:peer" : "ws"); if (this.isPeer) { const a = ws.deserializeAttachment() || {}; if (a.p) this.peerMsg(ws, a, msg); } }
  async webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, "bye"); } catch (e) {} if (this.isPeer) return; const a = ws.deserializeAttachment(); if (a?.ref) return Ref.leave(this.ctx, a); await this.gone(ws); }
  async webSocketError(ws) { try { ws.close(1011, "error"); } catch (e) {} if (this.isPeer) return; const a = ws.deserializeAttachment(); if (a?.ref) return Ref.leave(this.ctx, a); await this.gone(ws); }
}
