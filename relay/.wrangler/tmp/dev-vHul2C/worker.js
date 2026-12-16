var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
import { DurableObject } from "cloudflare:workers";

// ss_acct.js
var MTR_L = ["ja", "en", "id", "zh-TW", "ko", "th", "vi"];
function mtrClean(v) {
  if (!v || typeof v !== "object") return null;
  const cl = /* @__PURE__ */ __name((x, n) => String(x || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, "").trim().slice(0, n), "cl");
  const o = {};
  for (const l of MTR_L) {
    const t = v[l];
    if (!t) continue;
    const ti = cl(t.ti, 60), bo = cl(t.bo, 900);
    if (ti && bo) o[l] = { ti, bo };
  }
  return Object.keys(o).length ? o : null;
}
__name(mtrClean, "mtrClean");
var SS_PACKS = {
  // 値段（円）→ ジェム
  p120: { yen: 120, gem: 60 },
  p610: { yen: 610, gem: 320 },
  p1220: { yen: 1220, gem: 680 },
  p3060: { yen: 3060, gem: 1800 },
  p6100: { yen: 6100, gem: 3800 },
  pass: { yen: 480, gem: 0, sub: 1 },
  bp960: { yen: 960, gem: 0, bpu: 1 }
};
var SS_PLINK = {
  plink_1UkMqHJtlikVXrFtUlvqef9E: "p120",
  plink_1UkMrMJtlikVXrFt9K3T60WB: "p610",
  plink_1UkMtZJtlikVXrFt7zi9vk2n: "p1220",
  plink_1UkMuWJtlikVXrFtn5My6kw6: "p3060",
  plink_1UkMvOJtlikVXrFtLD8Xc2tt: "p6100",
  plink_1UkMwEJtlikVXrFtdfSihDq7: "pass",
  plink_1Ul7y9JtlikVXrFtMY2eKmwk: "bp960"
};
var SS_LINKS = {
  p120: "https://buy.stripe.com/fZudRae3qg3Ya0y49abEA02",
  p610: "https://buy.stripe.com/8x29AU5wU6to8Wu0WYbEA03",
  p1220: "https://buy.stripe.com/7sY3cw5wUdVQ1u27lmbEA04",
  p3060: "https://buy.stripe.com/eVqeVe6AY6to3Ca49abEA05",
  p6100: "https://buy.stripe.com/3cI3cw1gEbNI3Ca9tubEA06",
  pass: "https://buy.stripe.com/6oU5kEaReeZUc8GbBCbEA07",
  bp960: "https://buy.stripe.com/9B69AU6AYeZUb4CcFGbEA0e"
};
var SEA_CC = ["ID", "TH"];
var NO_SELL = ["VN", "KR"];
var SS_SEA = {
  // パック → 半額の支払いリンク
  p120: "https://buy.stripe.com/3cI14o8J6050egOfRSbEA08",
  p610: "https://buy.stripe.com/4gM00k8J6eZU0pY9tubEA09",
  p1220: "https://buy.stripe.com/00wdRa7F2bNIb4C6hibEA0a",
  p3060: "https://buy.stripe.com/5kQdRa3oM2d8dcKbBCbEA0b",
  p6100: "https://buy.stripe.com/dRm9AUaRe3hc6OmfRSbEA0c",
  pass: "https://buy.stripe.com/cNi00ke3q5pkfkSfRSbEA0d"
};
var SS_SEA_PL = {
  // 半額の plink_… → パック
  plink_1UknW3JtlikVXrFtSSI3Sho1: "p120",
  plink_1UknX3JtlikVXrFtBgeqAGd6: "p610",
  plink_1UknXTJtlikVXrFtDGkU9OwC: "p1220",
  plink_1UknYJJtlikVXrFtU7U2NROu: "p3060",
  plink_1UknYiJtlikVXrFt2Xtj813X: "p6100",
  plink_1UknZgJtlikVXrFtc5vo7nMK: "pass"
};
var seaOn = /* @__PURE__ */ __name((cc) => SEA_CC.includes(cc) && Object.keys(SS_SEA).length > 0, "seaOn");
var CUR = {
  US: "USD",
  ID: "IDR",
  VN: "VND",
  TH: "THB",
  KR: "KRW",
  TW: "TWD",
  HK: "HKD",
  CN: "CNY",
  PH: "PHP",
  MY: "MYR",
  SG: "SGD",
  IN: "INR",
  GB: "GBP",
  CA: "CAD",
  AU: "AUD",
  NZ: "NZD",
  BR: "BRL",
  MX: "MXN",
  CH: "CHF",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  PL: "PLN",
  TR: "TRY",
  SA: "SAR",
  AE: "AED",
  ZA: "ZAR",
  DE: "EUR",
  FR: "EUR",
  IT: "EUR",
  ES: "EUR",
  NL: "EUR",
  BE: "EUR",
  AT: "EUR",
  IE: "EUR",
  PT: "EUR",
  FI: "EUR",
  GR: "EUR",
  SK: "EUR",
  SI: "EUR",
  LT: "EUR",
  LV: "EUR",
  EE: "EUR",
  LU: "EUR"
};
var FX = {};
async function fxGet(st, now) {
  if (FX.r && now - FX.t < 86400) return FX.r;
  const sv = await st.get("fx");
  if (sv && now - sv.t < 86400) {
    FX.r = sv.r;
    FX.t = sv.t;
    return FX.r;
  }
  try {
    const j = await (await fetch("https://open.er-api.com/v6/latest/JPY")).json();
    if (j && j.rates) {
      FX.r = j.rates;
      FX.t = now;
      await st.put("fx", { r: j.rates, t: now });
    }
  } catch (e) {
  }
  return FX.r || sv && sv.r || null;
}
__name(fxGet, "fxGet");
var WEL = 60;
var CHAR_GEM = 300;
var GEAR_GEM = { N: 60, R: 180, SR: 480 };
var SR_LINE = 1220;
var GEAR_DIRECT_END = Date.UTC(2027, 1, 1) / 1e3 - 9 * 3600;
var CHARS = ["chorizo", "frank", "wiener", "bologna"];
var CH_SOON = ["bologna"];
var LIMIT = { u16: 5e3, u20: 1e4, adult: Infinity };
var SS_GEAR = { "rk": { "1": "N", "2": "N", "3": "N", "4": "N", "5": "N", "6": "N", "7": "N", "8": "N", "9": "N", "10": "N", "11": "N", "12": "N", "13": "N", "14": "N", "15": "N", "16": "N", "17": "N", "18": "N", "19": "N", "20": "N", "21": "N", "22": "N", "23": "N", "24": "N", "25": "N", "26": "N", "27": "N", "28": "N", "29": "N", "30": "N", "31": "N", "32": "N", "33": "N", "34": "N", "35": "N", "36": "N", "37": "N", "38": "N", "39": "N", "40": "N", "41": "N", "42": "N", "43": "N", "44": "N", "45": "N", "46": "N", "47": "N", "48": "N", "49": "N", "50": "N", "51": "N", "52": "N", "53": "N", "54": "N", "55": "N", "56": "N", "57": "N", "58": "N", "59": "N", "60": "R", "61": "R", "62": "R", "63": "R", "64": "R", "65": "R", "66": "R", "67": "R", "68": "R", "69": "R", "70": "R", "71": "R", "72": "R", "73": "R", "74": "R", "75": "R", "76": "R", "77": "R", "78": "R", "79": "R", "80": "R", "81": "R", "82": "R", "83": "R", "84": "R", "85": "R", "86": "R", "87": "R", "88": "R", "89": "R", "90": "SR", "91": "SR", "92": "SR", "93": "SR", "94": "SR", "95": "SR", "96": "SR", "97": "SR", "98": "SR", "99": "SR" }, "sh": { "1": "N", "2": "N", "3": "N", "4": "N", "5": "N", "6": "N", "7": "N", "8": "R", "9": "R", "10": "R", "11": "R", "12": "R", "13": "R", "14": "R", "15": "R", "16": "R", "17": "R", "18": "SR", "19": "SR", "20": "SR", "21": "SR" }, "gt": { "1": "N", "2": "N", "3": "N", "4": "N", "5": "R", "6": "R", "7": "R", "8": "R", "9": "R", "10": "R", "11": "SR", "12": "SR", "13": "SR", "14": "SR" }, "hd": { "1": "N", "2": "N", "3": "N", "4": "N", "5": "N", "6": "R", "7": "R", "8": "R", "9": "SR", "10": "SR" } };
var OFF = 0.8;
var COIN = { N: 250, R: 750, SR: 2e3 };
function offers(day) {
  let h = 2166136261;
  for (const c2 of day) {
    h ^= c2.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const r = /* @__PURE__ */ __name(() => {
    h ^= h << 13;
    h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5;
    h >>>= 0;
    return h / 4294967296;
  }, "r");
  const pick = /* @__PURE__ */ __name((kinds, rar) => {
    const k = kinds[Math.floor(r() * kinds.length)], L = Object.keys(SS_GEAR[k]).filter((id) => SS_GEAR[k][id] === rar);
    return { kind: k, id: L[Math.floor(r() * L.length)], r: rar };
  }, "pick");
  const a = pick(["rk"], "SR"), b = pick(["rk"], "R"), c = pick(["sh", "gt", "hd"], "R"), d = pick(["rk", "sh", "gt", "hd"], "N");
  return [{ ...a, cur: "gem", base: GEAR_GEM.SR }, { ...b, cur: "coin", base: 1250 }, { ...c, cur: "coin", base: COIN.R }, { ...d, cur: "coin", base: COIN.N }].map((o) => ({ ...o, price: Math.round(o.base * OFF) }));
}
__name(offers, "offers");
var enc = new TextEncoder();
var PKC = /* @__PURE__ */ new Set();
async function pkOf(st, id) {
  const pk = (await sha("pf:" + id)).slice(0, 16);
  if (!PKC.has(pk)) {
    PKC.add(pk);
    await st.put("px:" + pk, id);
  }
  return pk;
}
__name(pkOf, "pkOf");
async function sha(s) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
__name(sha, "sha");
function rnd(n, a) {
  const r = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (const x of r) s += a[x % a.length];
  return s;
}
__name(rnd, "rnd");
var ID_A = "abcdefghijkmnopqrstuvwxyz23456789";
var CODE_A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var NG_W = "\u3057\u306D,\u3053\u308D\u3059,\u3076\u3063\u3053\u308D,\u3060\u307E\u308C,\u304F\u305F\u3070\u308C,\u3056\u3053,\u304D\u3082,\u304D\u3081\u3048,\u3053\u308D\u3057\u3066\u3084\u308B,\u304D\u3048\u308D,\u3046\u3056,\u3046\u305C,\u304D\u3082\u3044,\u304D\u3057\u3087\u3044,\u3070\u304B,\u3042\u307B,\u307E\u306C\u3051,\u3076\u3059,\u3067\u3076,\u304F\u305D,\u3054\u307F\u304F\u305A,\u304F\u305A\u3084\u308D\u3046,\u304D\u3061\u304C\u3044,\u304C\u3044\u3058,\u3064\u3093\u307C,\u3081\u304F\u3089,\u304B\u305F\u308F,\u3057\u306A\u3058\u3093,\u3061\u3083\u3093\u3053\u308D,\u306B\u304C,\u3061\u3093\u3053,\u3061\u3093\u307D,\u3061\u3093\u3061\u3093,\u307E\u3093\u3053,\u3061\u304F\u3073,\u304A\u3063\u3071\u3044,\u305B\u3063\u304F\u3059,\u304A\u306A\u306B,\u305B\u3093\u305A\u308A,\u3075\u3047\u3089,\u304F\u3093\u306B,\u3071\u3044\u305A\u308A,\u306A\u304B\u3060\u3057,\u3084\u308A\u307E\u3093,\u3084\u308A\u3061\u3093,\u3073\u3063\u3061,\u307A\u306B\u3059,\u308C\u3044\u3077,\u3054\u3046\u304B\u3093,\u3061\u304B\u3093,\u3046\u3093\u3053,\u3046\u3093\u3061,\u3061\u3093\u304B\u3059,\u307E\u3093\u304B\u3059,\u307C\u3063\u304D,\u3057\u3083\u305B\u3044,\u305B\u3044\u3057,\u3070\u3044\u3057\u3085\u3093,\u3078\u3093\u305F\u3044,fuck,fuk,shit,bitch,dick,cock,pussy,cunt,nigger,nigga,faggot,whore,slut,asshole,bastard,retard,porn,penis,vagina,rape,sex,kuso,unko,unchi,chinko,chinpo,manko,oppai,kimoi,uzai,baka,ahou,shine,\u6B7B\u306D,\u6D88\u3048\u308D,\u96D1\u9B5A,\u6C0F\u306D,\u6BBA\u3059,\u6BBA\u3057,\u7CDE,\u5C51,\u6C60\u6CBC,\u57FA\u5730\u5916,\u6C17\u9055\u3044,\u652F\u90A3,\u5F37\u59E6,\u75F4\u6F22,\u5C04\u7CBE,\u52C3\u8D77,\u9670\u830E,\u81A3,\u7CBE\u5B50,\u58F2\u6625,\u6DEB,\u72AF\u3059,\u4E73\u9996,\u5909\u614B,\u969C\u5BB3\u8005,\u77E5\u6075\u9045\u308C".split(",");
var NG_OK = "\u304D\u3082\u306E,\u304D\u3082\u3082,\u3056\u3053\u3070,\u304D\u3082\u3061,\u304D\u3082\u3060\u3081\u3057,\u304D\u3082\u3044\u308A,\u304D\u3082\u3064\u305F\u307E,\u3057\u306D\u307E,\u3059\u3057\u306D,\u307E\u3057\u306D,\u3057\u306D\u3093,\u3070\u304B\u3093\u3059,\u3042\u307B\u3046\u3069\u308A,\u304D\u304F\u305D,\u3076\u3059\u3051,\u306B\u304C\u3066,\u306B\u304C\u3044,\u306B\u304C\u304A,\u306B\u304C\u3046,\u3061\u304B\u3093\u305B,\u305B\u3044\u3057\u3085\u3093,\u305B\u3044\u3057\u304D,\u305B\u3044\u3057\u3093,\u305B\u3044\u3057\u3064,shinee,sunshine,moonshine,essex,sussex,sexy".split(",");
function ngNorm(s) {
  s = String(s || "").normalize("NFKC").toLowerCase();
  s = s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
  s = s.replace(/[ぁぃぅぇぉっゃゅょゎ]/g, (c) => ({ "\u3041": "\u3042", "\u3043": "\u3044", "\u3045": "\u3046", "\u3047": "\u3048", "\u3049": "\u304A", "\u3063": "\u3064", "\u3083": "\u3084", "\u3085": "\u3086", "\u3087": "\u3088", "\u308E": "\u308F" })[c]);
  s = s.replace(/[0134578@$!|]/g, (c) => ({ "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "i" })[c]);
  return s.replace(/[^a-zぁ-ゖ一-龯々]/g, "");
}
__name(ngNorm, "ngNorm");
function ngBad(s) {
  const n = ngNorm(s), m = n.replace(/つ/g, ""), W = ngBad.W || (ngBad.W = NG_W.map(ngNorm).filter(Boolean)), O = ngBad.O || (ngBad.O = NG_OK.map(ngNorm));
  for (const t of [n, m]) {
    let u = t;
    for (const o of O) u = u.split(t === m ? o.replace(/つ/g, "") : o).join("_");
    for (const w of W) if (u.includes(t === m ? w.replace(/つ/g, "") : w)) return true;
  }
  return false;
}
__name(ngBad, "ngBad");
function ngSafe(s, d) {
  return ngBad(s) ? d || "\u30BD\u30FC\u30BB\u30FC\u30B8" : s;
}
__name(ngSafe, "ngSafe");
var SS_VER = 2;
var MAILC = {};
var MAIL_OWNH = "04fcf3505f7daa525e468c08170298a387cd3e6543fa9be441c92360dbd733db";
var TURNC = {};
var PRES = /* @__PURE__ */ new Map();
var FQH = /* @__PURE__ */ new Set();
var FQC = /* @__PURE__ */ new Set();
var RHB = /* @__PURE__ */ new Map();
var SQ = /* @__PURE__ */ new Map();
var SQM = /* @__PURE__ */ new Map();
var SQT = /* @__PURE__ */ new Map();
var DQ = /* @__PURE__ */ new Map();
var DQM = /* @__PURE__ */ new Map();
var jstDay = /* @__PURE__ */ __name((now) => new Date(now * 1e3 + 9 * 36e5).toISOString().slice(0, 10), "jstDay");
var xCode = /* @__PURE__ */ __name((id) => {
  let h = 2166136261;
  for (const c of "ssx:" + id) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  let o = "";
  for (let i = 0; i < 5; i++) {
    o += CODE_A[h % 32];
    h = (Math.floor(h / 32) ^ Math.imul(h, 2654435761)) >>> 0;
  }
  return "SS" + o;
}, "xCode");
var jstMon = /* @__PURE__ */ __name((now) => jstDay(now).slice(0, 7), "jstMon");
function ssMerge(oldP, incP) {
  const P_ = /* @__PURE__ */ __name((v, d) => {
    try {
      const x = JSON.parse(v);
      return x == null ? d : x;
    } catch (e) {
      return d;
    }
  }, "P_");
  if (!oldP || typeof oldP !== "object") return { p: incP, older: 0 };
  const o = P_(oldP["ss-prof"], null), n = P_(incP["ss-prof"], null);
  const lvx = /* @__PURE__ */ __name((x) => (x.lv | 0) * 1e7 + (x.xp | 0), "lvx");
  const older = !!(o && n && ((n.games | 0) < (o.games | 0) || (n.games | 0) === (o.games | 0) && lvx(n) < lvx(o)));
  const out = older ? Object.assign({}, incP, oldP) : Object.assign({}, incP);
  if (o && n) {
    const B = JSON.parse(JSON.stringify(older ? o : n)), X = older ? n : o;
    if (lvx(X) > lvx(B)) {
      B.lv = X.lv;
      B.xp = X.xp;
    }
    for (const k of ["games", "wins", "msN"]) if ((X[k] | 0) > (B[k] | 0)) B[k] = X[k];
    if (/^\d{8}$/.test(String(o.fid || ""))) B.fid = o.fid;
    const un = /* @__PURE__ */ __name((b, x) => {
      if (!x || typeof x !== "object" || !x.own || typeof x.own !== "object") return b;
      if (!b || typeof b !== "object" || !b.own) return JSON.parse(JSON.stringify(x));
      b.own = Object.assign({}, x.own, b.own);
      return b;
    }, "un");
    B.rk = un(B.rk, X.rk);
    B.ch = un(B.ch, X.ch);
    if (X.gr && typeof X.gr === "object") {
      if (!B.gr || typeof B.gr !== "object") B.gr = {};
      for (const k of Object.keys(X.gr)) if (k !== "st") B.gr[k] = un(B.gr[k], X.gr[k]);
    }
    if (X.bp && typeof X.bp === "object") {
      if (B.bp && typeof B.bp === "object" && X.bp.s === B.bp.s) {
        if ((X.bp.p | 0) > (B.bp.p | 0)) B.bp.p = X.bp.p;
        B.bp.cf = Object.assign({}, X.bp.cf || {}, B.bp.cf || {});
        B.bp.cp = Object.assign({}, X.bp.cp || {}, B.bp.cp || {});
      } else if (!B.bp || (X.bp.s | 0) > (B.bp.s | 0)) B.bp = X.bp;
    }
    out["ss-prof"] = JSON.stringify(B);
  }
  const arr = /* @__PURE__ */ __name((v) => {
    const x = P_(v, []);
    return Array.isArray(x) ? x : [];
  }, "arr");
  const del = new Set([...arr(incP["ss-frdel"]), ...arr(oldP["ss-frdel"])].map(String));
  if (del.size) out["ss-frdel"] = JSON.stringify([...del].slice(-300));
  const F = /* @__PURE__ */ new Map();
  for (const f of [...arr(incP["ss-friends"]), ...arr(oldP["ss-friends"])]) {
    if (!f || !/^\d{8}$/.test(String(f.id)) || del.has(String(f.id))) continue;
    const g = F.get(f.id);
    if (!g) F.set(f.id, Object.assign({}, f));
    else if (g.p && !f.p) {
      delete g.p;
      if (f.n) g.n = f.n;
    }
  }
  if (F.size || incP["ss-friends"] != null) out["ss-friends"] = JSON.stringify([...F.values()].slice(0, 300));
  const Q = /* @__PURE__ */ new Map();
  for (const q of [...arr(incP["ss-frq"]), ...arr(oldP["ss-frq"])]) if (q && /^\d{8}$/.test(String(q.id)) && !F.has(q.id) && !del.has(String(q.id))) Q.set(q.id, q);
  if (Q.size || incP["ss-frq"] != null) out["ss-frq"] = JSON.stringify([...Q.values()].slice(-30));
  return { p: out, older: older ? 1 : 0 };
}
__name(ssMerge, "ssMerge");
var seaN = /* @__PURE__ */ __name((now) => {
  const m = jstMon(now);
  return Math.floor(((+m.slice(0, 4) - 2026) * 12 + (+m.slice(5, 7) - 12)) / 2) + 1;
}, "seaN");
var seaEnd = /* @__PURE__ */ __name((n) => {
  const k = 12 + n * 2, y = 2026 + Math.floor((k - 1) / 12), mo = (k - 1) % 12 + 1;
  return Date.UTC(y, mo - 1, 1) / 1e3 - 9 * 3600;
}, "seaEnd");
var CW_CAP = 10;
var CW_GEM = 10;
var CW_MIN = 2;
var cwInfo = /* @__PURE__ */ __name((now) => {
  const d = Math.floor((now + 9 * 3600) / 86400), sat = d - ((d + 4) % 7 + 1) % 7;
  return { wk: new Date(sat * 864e5).toISOString().slice(0, 10), st: sat * 86400 - 9 * 3600, on: d - sat < 2 };
}, "cwInfo");
async function cwPair(st, wk, now, on) {
  let P = await st.get("cwp:" + wk);
  if (P && (!on || now - (P._t | 0) < 600)) return P;
  P = P || {};
  const I = await st.get("clidx") || {};
  const L = Object.entries(I).filter(([id, v]) => !P[id] && (v[1] | 0) >= CW_MIN).sort((x, y) => (y[1][1] | 0) - (x[1][1] | 0) || (y[1][4] | 0) - (x[1][4] | 0) || (x[0] < y[0] ? -1 : 1));
  for (let i = 0; i + 1 < L.length; i += 2) {
    const p = L[i], q = L[i + 1];
    P[p[0]] = [q[0], q[1][0], q[1][3], q[1][4] | 0];
    P[q[0]] = [p[0], p[1][0], p[1][3], p[1][4] | 0];
  }
  P._t = now;
  await st.put("cwp:" + wk, P);
  return P;
}
__name(cwPair, "cwPair");
var cwTally = /* @__PURE__ */ __name(async (st, wk, cid) => await st.get("cws:" + wk + ":" + cid) || {}, "cwTally");
var cwSum = /* @__PURE__ */ __name((T) => Object.values(T).reduce((t, x) => t + (x | 0), 0), "cwSum");
var cwCnt = /* @__PURE__ */ __name((T) => Object.values(T).filter((x) => (x | 0) > 0).length, "cwCnt");
var cwRes = /* @__PURE__ */ __name((T, O) => Math.sign(cwSum(T) - cwSum(O)) || Math.sign(cwCnt(T) - cwCnt(O)), "cwRes");
var fzN = /* @__PURE__ */ __name((s) => String(s || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "").replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96)), "fzN");
var pnNorm = /* @__PURE__ */ __name((s) => String(s || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "").slice(0, 12), "pnNorm");
var PN_NO = /* @__PURE__ */ new Set(["", "noname", "\u30BD\u30FC\u30BB\u30FC\u30B8", "sausage", "\u30D5\u30EC\u30F3\u30C9"]);
async function pnTaken(st, a, nm) {
  const n = pnNorm(nm);
  if (PN_NO.has(n)) return n !== "";
  const m = await st.list({ prefix: "pn:" + n + "", limit: 3 });
  for (const v of m.values()) if (v.id !== a.id) return true;
  return false;
}
__name(pnTaken, "pnTaken");
async function pnReg(st, a, nm, fid) {
  const n = pnNorm(nm), f = String(fid || "").replace(/\D/g, "").slice(0, 8);
  if (f.length !== 8 || PN_NO.has(n)) {
    if (a.pn) {
      await st.delete(a.pn);
      delete a.pn;
      delete a.pf;
      return true;
    }
    return false;
  }
  const k = "pn:" + n + "" + a.id;
  if (a.pn === k && a.pf === f) return false;
  if (a.pn && a.pn !== k) await st.delete(a.pn);
  await st.put(k, { id: a.id, nm: String(nm).slice(0, 12), fid: f });
  a.pn = k;
  a.pf = f;
  return true;
}
__name(pnReg, "pnReg");
var clWkId = /* @__PURE__ */ __name((now) => Math.floor((now + 9 * 3600 - 4 * 86400) / (7 * 86400)), "clWkId");
async function clWk(st, x, now) {
  if (!x.cl) return;
  const k = "clk:" + clWkId(now) + ":" + x.cl, T = await st.get(k) || {};
  T[x.id] = (T[x.id] | 0) + 1;
  await st.put(k, T);
}
__name(clWk, "clWk");
async function susNote(st, day, W_, L_, n, now) {
  if (n < SUS_N) return;
  const k = "sus:" + day, m = await st.get(k) || {};
  m[W_.id + ">" + L_.id] = { n, w: W_.nm || "", l: L_.nm || "", wr: W_.rt | 0, lr: L_.rt | 0, t: now };
  const ks = Object.keys(m);
  if (ks.length > 300) ks.sort((p, q) => m[p].n - m[q].n).slice(0, ks.length - 300).forEach((x) => delete m[x]);
  await st.put(k, m);
}
__name(susNote, "susNote");
async function cwWin(st, x, now) {
  await clWk(st, x, now);
  const W = cwInfo(now);
  if (!W.on || !x.cl) return;
  if (!x.cww || x.cww.wk !== W.wk) {
    const P = await cwPair(st, W.wk, now, 1);
    if (!P[x.cl]) return;
    x.cww = { wk: W.wk, cid: x.cl, n: 0 };
  }
  if (x.cww.cid !== x.cl || x.cww.n >= CW_CAP) return;
  x.cww.n++;
  const k = "cws:" + W.wk + ":" + x.cl, T = await st.get(k) || {};
  T[x.id] = x.cww.n;
  await st.put(k, T);
}
__name(cwWin, "cwWin");
async function cwClaim(st, a, now) {
  const c = a.cww;
  if (!c || a.cwr === c.wk || !(c.n > 0)) return 0;
  const W = cwInfo(now);
  if (W.wk === c.wk && W.on) return 0;
  a.cwr = c.wk;
  const op = (await st.get("cwp:" + c.wk) || {})[c.cid];
  if (!op) return 0;
  if (cwRes(await cwTally(st, c.wk, c.cid), await cwTally(st, c.wk, op[0])) < 0) return 0;
  a.gem = (a.gem | 0) + CW_GEM;
  return CW_GEM;
}
__name(cwClaim, "cwClaim");
var RT0 = 1e3;
var RK = 32;
var PAIR_MAX = Infinity;
var SUS_N = 5;
var RBAND = [[1600, 100], [1400, 50], [1200, 20], [1100, 10]];
function season(a, now) {
  const s = seaN(now);
  if (a.rs === s) return false;
  if (a.rs && (a.rw | 0) + (a.rl | 0) > 0) {
    const rt = a.rt || RT0, g = (RBAND.find((x) => rt >= x[0]) || [0, 0])[1];
    if (g) a.gem = (a.gem | 0) + g;
    a.rrew = { s: a.rs, rt, g, w: a.rw | 0, l: a.rl | 0 };
    a.rt = Math.round(RT0 + (rt - RT0) / 2);
  }
  if (a.rs && (a.drw | 0) + (a.drl | 0) > 0) {
    const rt = a.drt || RT0, g = (RBAND.find((x) => rt >= x[0]) || [0, 0])[1];
    if (g) a.gem = (a.gem | 0) + g;
    a.drrew = { s: a.rs, rt, g, w: a.drw | 0, l: a.drl | 0 };
    a.drt = Math.round(RT0 + (rt - RT0) / 2);
  }
  a.rs = s;
  a.rw = 0;
  a.rl = 0;
  a.drw = 0;
  a.drl = 0;
  return true;
}
__name(season, "season");
var OMAIL_TI = "\u30C7\u30FC\u30BF\u304C\u524D\u306E\u72B6\u614B\u306B\u623B\u308B\u4E0D\u5177\u5408\u306B\u3064\u3044\u3066";
var OMAIL_BO = "\u3044\u3064\u3082Sausage Smash\u3067\u904A\u3093\u3067\u3044\u305F\u3060\u304D\u3001\u3042\u308A\u304C\u3068\u3046\u3054\u3056\u3044\u307E\u3059\u3002\n\n\u8907\u6570\u306E\u7AEF\u672B\uFF08\u30B9\u30DE\u30DB\u3068\u30D1\u30BD\u30B3\u30F3\u306A\u3069\uFF09\u3067\u540C\u3058\u30A2\u30AB\u30A6\u30F3\u30C8\u3092\u4F7F\u3063\u3066\u3044\u308B\u3068\u304D\u3001\u53E4\u3044\u7AEF\u672B\u306E\u30C7\u30FC\u30BF\u3067\u65B0\u3057\u3044\u30C7\u30FC\u30BF\u304C\u4E0A\u66F8\u304D\u3055\u308C\u3001\u30B3\u30A4\u30F3\u3084\u88C5\u5099\u304C\u524D\u306E\u72B6\u614B\u306B\u623B\u3063\u3066\u3057\u307E\u3046\u4E0D\u5177\u5408\u304C\u3042\u308A\u307E\u3057\u305F\u3002\u3054\u8FF7\u60D1\u3092\u304A\u304B\u3051\u3057\u3066\u7533\u3057\u8A33\u3042\u308A\u307E\u305B\u3093\u3002\n\n\u3010\u76F4\u3057\u305F\u3053\u3068\u3011\n\u30FB\u53E4\u3044\u7AEF\u672B\u306E\u30C7\u30FC\u30BF\u3067\u4E0A\u66F8\u304D\u3055\u308C\u306A\u3044\u3088\u3046\u306B\u4FEE\u6B63\u3057\u307E\u3057\u305F\n\u30FB\u300CGoogle\u3067\u30ED\u30B0\u30A4\u30F3\u300D\u3092\u8FFD\u52A0\u3057\u307E\u3057\u305F\u3002\u300C\u5F15\u304D\u7D99\u304E\u30FB\u9023\u643A\u300D\u304B\u3089\u62BC\u3059\u3060\u3051\u3067\u3001\u3069\u306E\u7AEF\u672B\u3067\u3082\u540C\u3058\u30C7\u30FC\u30BF\u3067\u904A\u3079\u307E\u3059\n\n\u30C7\u30FC\u30BF\u304C\u623B\u3063\u3066\u3057\u307E\u3063\u305F\u65B9\u306F\u3001\u516C\u5F0FDiscord\u304BInstagram\u306EDM\u3067\u3001\u30D5\u30EC\u30F3\u30C9\u756A\u53F7\u3092\u6559\u3048\u3066\u304F\u3060\u3055\u3044\u3002\u5143\u306E\u30C7\u30FC\u30BF\u306B\u623B\u3057\u307E\u3059\u3002";
var VT_START = Date.UTC(2026, 11, 11, 8, 40) / 1e3;
var VT_END = Date.UTC(2026, 11, 12, 8, 40) / 1e3;
var GCID = "468117021162-36727fupsucv55kqbqg986pcr9pr3u37.apps.googleusercontent.com";
var GJWK = null;
var GJWKT = 0;
var b64u = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)), "b64u");
async function gSub(cred) {
  try {
    const [h, p, sg] = String(cred || "").split(".");
    if (!h || !p || !sg) return null;
    const hd = JSON.parse(new TextDecoder().decode(b64u(h))), pl = JSON.parse(new TextDecoder().decode(b64u(p)));
    if (hd.alg !== "RS256" || pl.aud !== GCID || !["accounts.google.com", "https://accounts.google.com"].includes(pl.iss) || !(pl.exp > Date.now() / 1e3) || !pl.sub) return null;
    if (!GJWK || Date.now() - GJWKT > 36e5) {
      GJWK = (await (await fetch("https://www.googleapis.com/oauth2/v3/certs")).json()).keys || [];
      GJWKT = Date.now();
    }
    const k = GJWK.find((x) => x.kid === hd.kid);
    if (!k) return null;
    const key = await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(sg), new TextEncoder().encode(h + "." + p));
    return ok ? String(pl.sub) : null;
  } catch (e) {
    return null;
  }
}
__name(gSub, "gSub");
function view(a, now, cc = "") {
  const pass = !!(a.pass && a.pass.end > now && ["active", "trialing", "past_due"].includes(a.pass.st || "active"));
  const day = jstDay(now);
  return {
    id: a.id,
    gem: a.gem | 0,
    spent: a.spent | 0,
    mon: (a.mon && a.mon[jstMon(now)]) | 0,
    age: a.age || "",
    pass,
    passEnd: (a.pass && a.pass.end) | 0,
    passCancel: !!(a.pass && a.pass.cancel),
    chars: a.chars || [],
    gear: a.gear || {},
    sr: a.spent >= SR_LINE && !a.srGot ? 1 : 0,
    daily: a.dDay === day ? 1 : 0,
    streak: a.streak | 0,
    mission: a.mDay === day ? 1 : 0,
    rank: a.rank | 0,
    code: a.code ? 1 : 0,
    of: offers(day),
    p: a.p || null,
    pt: a.pt | 0,
    pd: a.pd || "",
    links: Object.keys(SS_LINKS).length && !NO_SELL.includes(cc) ? 1 : 0,
    xc: xCode(a.id),
    xg: a.xg ? 1 : 0,
    xs: a.xsDay === day ? 1 : 0,
    svy: 1,
    g: a.g ? 1 : 0,
    vt: a.vt == null ? -1 : a.vt,
    vte: VT_END,
    rt: a.rt || RT0,
    rw: a.rw | 0,
    rl: a.rl | 0,
    rs: seaN(now),
    rend: seaEnd(seaN(now)),
    bpu: a.bpu === seaN(now) ? 1 : 0,
    cht: a.cht | 0,
    gtk: a.gtk | 0,
    bpc: a.bpc && a.bpc.s === seaN(now) ? a.bpc : null,
    rrew: a.rrew || null,
    drt: a.drt || RT0,
    drw: a.drw | 0,
    drl: a.drl | 0,
    drrew: a.drrew || null,
    rg: seaOn(cc) ? "sea" : "",
    cc,
    rfn: a.rfn | 0
  };
}
__name(view, "view");
async function bugList(st) {
  const a = [...(await st.list({ prefix: "bug:", limit: 500 })).values()], b = [...(await st.list({ start: "rp:a", end: "rp:{", limit: 500 })).values()].filter((r) => r && typeof r === "object" && r.txt);
  return a.concat(b).sort((x, y) => y.t - x.t);
}
__name(bugList, "bugList");
async function ssAcct(obj, req, h, action, now) {
  const st = obj.ctx.storage, env = obj.env;
  const CC = String(req.headers.get("X-CC") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
  const J = /* @__PURE__ */ __name((o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } }), "J");
  if (req.method === "GET" && action === "omail") {
    const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>\u304A\u77E5\u3089\u305B\u3092\u9001\u308B</title><style>body{font:16px system-ui;margin:16px;background:#151022;color:#fff}input,textarea,button{font:16px system-ui;padding:10px;border-radius:8px;border:1px solid #666;margin:4px 0;width:100%;box-sizing:border-box}textarea{height:330px}button{background:#ffd23f;color:#222;font-weight:700;border:0}</style>
<h2>\u304A\u77E5\u3089\u305B\u30E1\u30FC\u30EB\u3092\u5168\u54E1\u306B\u9001\u308B</h2><input id=pw type=password placeholder="\u5408\u8A00\u8449" autocomplete=current-password><input id=ti maxlength=40><textarea id=bo maxlength=600></textarea><button id=go>\u9001\u308B</button><p id=msg></p>
<script>const $=i=>document.getElementById(i),A=location.pathname.replace(/omail$/,'');
try{$('pw').value=localStorage.getItem('orpw')||'';}catch(e){}$('ti').value=${JSON.stringify(OMAIL_TI)};$('bo').value=${JSON.stringify(OMAIL_BO)};
let ok=0;$('go').onclick=async()=>{if(!ok){ok=1;$('go').textContent='\u3082\u3046\u4E00\u5EA6\u62BC\u3059\u3068\u5168\u54E1\u306B\u9001\u308A\u307E\u3059';setTimeout(()=>{ok=0;$('go').textContent='\u9001\u308B';},5000);return;}
$('go').disabled=true;$('msg').textContent='\u9001\u3063\u3066\u3044\u307E\u3059\u2026';try{const r=await fetch(A+'msend',{method:'POST',body:JSON.stringify({code:$('pw').value,title:$('ti').value,body:$('bo').value})});const j=await r.json();try{if(j.err==='auth')localStorage.removeItem('orpw');else localStorage.setItem('orpw',$('pw').value);}catch(e){}$('msg').textContent=j.ok?'\u9001\u308A\u307E\u3057\u305F':j.err==='auth'?'\u5408\u8A00\u8449\u304C\u3061\u304C\u3044\u307E\u3059':'\u9001\u308C\u307E\u305B\u3093\u3067\u3057\u305F\uFF08'+(j.err||r.status)+'\uFF09';}catch(e){$('msg').textContent='\u9001\u308C\u307E\u305B\u3093\u3067\u3057\u305F';}$('go').disabled=false;};<\/script>`;
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (req.method === "GET" && action === "orest") {
    const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>\u30C7\u30FC\u30BF\u3092\u623B\u3059</title><style>body{font:16px system-ui;margin:16px;background:#151022;color:#fff}input,button{font:16px system-ui;padding:10px;border-radius:8px;border:1px solid #666;margin:4px 0;width:100%;box-sizing:border-box}button{background:#ffd23f;color:#222;font-weight:700;border:0}.c{background:#241a3a;border-radius:10px;padding:10px;margin:10px 0}.s{opacity:.75;font-size:13px}</style>
<h2>\u30C7\u30FC\u30BF\u3092\u63A7\u3048\u306B\u623B\u3059</h2><input id=pw type=password placeholder="\u5408\u8A00\u8449" autocomplete=current-password><input id=fid placeholder="\u30D5\u30EC\u30F3\u30C9\u756A\u53F7\uFF088\u3051\u305F\uFF09\u304B\u540D\u524D"><button id=go>\u898B\u308B</button><p id=msg></p><div id=out></div><div class=c><b>\u307E\u3068\u3081\u3066\u76F4\u3059</b><div class=s>1\u884C\u306B1\u4EBA\u3002\u5408\u8A00\u8449\u3092\u5165\u308C\u3066\u300C\u307E\u3068\u3081\u3066\u76F4\u3059\u300D\u30922\u56DE\u62BC\u3059\u3060\u3051\u3002\u30B8\u30A7\u30E0\u306F\u524D\u306B\u9001\u3063\u3066\u3042\u308C\u3070\u9001\u3089\u306A\u3044\u3002\u30EC\u30D9\u30EB\u30FB\u30D0\u30C8\u30EB\u30D1\u30B9\u306F\u4ECA\u3088\u308A\u4E0A\u306E\u3068\u304D\u3060\u3051\u4E0A\u304C\u308B</div><textarea id=jb rows=5 style="width:100%;box-sizing:border-box;font:13px monospace;background:#151022;color:#fff;border:1px solid #666;border-radius:8px;padding:8px">81227103 bp=10 give=rk:87,rk:98   # A-TP\uFF1A\u30D0\u30C8\u30EB\u30D1\u30B910\u6BB5\u3001\u30AA\u30FC\u30EB\u30E9\u30A6\u30F3\u30C9EX\u3068\u30B4\u30FC\u30EB\u30C7\u30F3\u30D5\u30E9\u30F3\u30AF
94485881 lv=26 gem=300 give=rk:65,sh:18,hd:7,ch:frank   # \u305F\u304F\u307E\u3063\u3053\u308A
43962993 rt=64   # \u308B\uFF1A\u5207\u65AD\u306E\u8CA0\u30512\u8A66\u5408\u5206</textarea><button id=jgo>\u307E\u3068\u3081\u3066\u76F4\u3059</button><div id=jo class=s></div></div>
<script>const A=location.pathname.replace(/orest$/,''),$=i=>document.getElementById(i);try{$('pw').value=localStorage.getItem('orpw')||'';}catch(e){}
const post=async(b)=>{const r=await fetch(A+'obk',{method:'POST',body:JSON.stringify(Object.assign({code:$('pw').value},b))});const j=await r.json().catch(()=>({}));j._s=r.status;if(r.status!==401){try{localStorage.setItem('orpw',$('pw').value);}catch(e){}}else{try{localStorage.removeItem('orpw');}catch(e){}}return j;};   /* \u5408\u8A00\u8449\u304C\u901A\u3063\u305F\u3089\u3001\u3053\u306E\u7AEF\u672B\u306B\u899A\u3048\u3066\u304A\u304F\uFF08\u3061\u304C\u3063\u305F\u3089\u6D88\u3059\uFF09 */
const ft=t=>t?new Date(t*1000).toLocaleString('ja-JP'):'\u2014';const card=(k,x)=>x?'<div class=c><b>'+k+'</b><br>Lv '+x.lv+'\u30FB\u30B3\u30A4\u30F3 '+x.coin+'\u30FB\u30AE\u30A2 '+x.gear+'\u500B<br><span class=s>\u4FDD\u5B58 '+ft(x.t||x.pt)+(x.why?'\uFF08'+x.why+'\uFF09':'')+'</span>'+(k!=='\u4ECA\u306E\u30C7\u30FC\u30BF'?'<button data-r="'+(k==='\u63A7\u3048A\uFF08\u8AAD\u307F\u8FBC\u307F\u524D\u306E\u624B\u5143\uFF09'?'bk':'pv')+'">\u3053\u308C\u306B\u623B\u3059</button>':'')+'</div>':'<div class=c><b>'+k+'</b><br>\u306A\u3057</div>';
async function show(id){const j=await post(id?{id}:{fid:$('fid').value});if(j._s===401){$('out').textContent='\u5408\u8A00\u8449\u304C\u3061\u304C\u3044\u307E\u3059';return;}if(j.cands){$('out').innerHTML=j.cands.length?j.cands.map(c=>'<div class=c>'+c.nm+'\uFF08'+c.fid+'\uFF09<button data-id="'+c.id+'">\u3053\u308C\u3092\u898B\u308B</button></div>').join(''):'\u898B\u3064\u304B\u308A\u307E\u305B\u3093';return;}if(!j.id){const v=$('fid').value.trim(),dg=v.replace(/\\s/g,''),k=/^\\d{8}$/.test(dg)?'fwho':'ofind';let L=[],nx='',tot=0,er='';for(let i=0;i<400;i++){$('out').textContent='\u5168\u90E8\u306E\u30A2\u30AB\u30A6\u30F3\u30C8\u304B\u3089\u63A2\u3057\u3066\u3044\u307E\u3059\u2026\uFF08'+tot+'\u4EF6\u898B\u305F\uFF09';let h={};try{const r=await fetch(A+k,{method:'POST',body:JSON.stringify(Object.assign(k==='fwho'?{code:$('pw').value,fid:dg}:{code:$('pw').value,q:v},{start:nx}))});h=await r.json();}catch(e){er='\u901A\u4FE1\u304C\u3068\u304E\u308C\u307E\u3057\u305F\uFF08'+tot+'\u4EF6\u307E\u3067\u898B\u305F\uFF09';break;}if(h.err){er='\u30A8\u30E9\u30FC\uFF1A'+h.err;break;}tot+=h.n|0;L=L.concat(h.hit||[]);nx=h.next||'';if(!nx||L.length>=40)break;}$('out').innerHTML=er&&!L.length?er:L.length?L.map(c=>'<div class=c>'+(c.nm||c.pnm||'')+'\uFF08'+(c.fid||dg)+'\uFF09'+(c.lv?' Lv '+c.lv:'')+'<button data-id="'+c.id+'">\u3053\u308C\u3092\u898B\u308B</button></div>').join(''):'\u898B\u3064\u304B\u308A\u307E\u305B\u3093\uFF08'+tot+'\u4EF6\u3092\u5168\u90E8\u898B\u307E\u3057\u305F\uFF09';return;}try{localStorage.setItem('orpw',$('pw').value);}catch(e){}$('out').innerHTML='<p>'+(j.nm||'')+'</p>'+card('\u4ECA\u306E\u30C7\u30FC\u30BF',j.cur)+card('\u63A7\u3048A\uFF08\u8AAD\u307F\u8FBC\u307F\u524D\u306E\u624B\u5143\uFF09',j.bk)+card('\u63A7\u3048B\uFF08\u4E0A\u66F8\u304D\u524D\uFF09',j.pv)+'<div class=c><b>\u30EC\u30D9\u30EB\u3092\u76F4\u3059\u30FB\u30B8\u30A7\u30E0\u3092\u9001\u308B</b><input id=lv2 type=number placeholder="\u76F4\u3057\u305F\u3044\u30EC\u30D9\u30EB\uFF08\u4E0A\u3052\u308B\u3068\u304D\u3060\u3051\uFF09"><input id=gm2 type=number placeholder="\u9001\u308B\u30B8\u30A7\u30E0\u306E\u6570"><input id=gv2 placeholder="\u6E21\u3059\u30A2\u30A4\u30C6\u30E0\uFF08\u4F8B rk:65 sh:18 hd:7 ch:frank\uFF09"><input id=bp2 type=number placeholder="\u30D0\u30C8\u30EB\u30D1\u30B9\u306E\u6BB5\uFF081\u301C50\u3002\u4ECA\u3088\u308A\u4E0A\u306E\u3068\u304D\u3060\u3051\u4E0A\u304C\u308B\uFF09"><input id=rt2 type=number placeholder="\u30EC\u30FC\u30C8\u306E\u8DB3\u3057\u5F15\u304D\uFF08\u4F8B 20\u3001-15\uFF09"><button data-l="1">\u3053\u308C\u3067\u76F4\u3059</button></div><div class=c><b>\u307B\u304B\u306E\u30A2\u30AB\u30A6\u30F3\u30C8\u306B\u5206\u304B\u308C\u3066\u3044\u306A\u3044\u304B\u63A2\u3059</b><input id=q2 placeholder="\u540D\u524D\u306E\u4E00\u90E8" value="'+(j.nm||'').replace(/"/g,'')+'"><button data-s="1">\u5168\u90E8\u306E\u30A2\u30AB\u30A6\u30F3\u30C8\u304B\u3089\u63A2\u3059</button><div id=o2></div></div>';$('out').dataset.id=j.id;}
async function scan(){const tg=$('out').dataset.id,v=$('q2').value.trim();if(!v)return;let L=[],nx='',tot=0,er='';for(let i=0;i<400;i++){$('o2').textContent='\u63A2\u3057\u3066\u3044\u307E\u3059\u2026\uFF08'+tot+'\u4EF6\u898B\u305F\uFF09';let h={};try{const r=await fetch(A+'ofind',{method:'POST',body:JSON.stringify({code:$('pw').value,q:v,start:nx})});h=await r.json();}catch(e){er='\u901A\u4FE1\u304C\u3068\u304E\u308C\u307E\u3057\u305F';break;}if(h.err){er='\u30A8\u30E9\u30FC\uFF1A'+h.err;break;}tot+=h.n|0;L=L.concat(h.hit||[]);nx=h.next||'';if(!nx||L.length>=40)break;}
 L=L.filter(c=>c.id!==tg).sort((a,b)=>(b.lv|0)-(a.lv|0));$('o2').innerHTML=er||(L.length?L.map(c=>'<div class=c>'+(c.pnm||c.nm||'')+'\uFF08'+(c.fid||'')+'\uFF09Lv '+(c.lv|0)+'\u30FB\u30B3\u30A4\u30F3 '+(c.coin|0)+'<br><span class=s>\u4FDD\u5B58 '+ft(c.pt)+'</span><button data-m="'+c.id+'">\u3053\u306E\u30C7\u30FC\u30BF\u3092\u79FB\u3059</button></div>').join(''):'\u307B\u304B\u306B\u306F\u898B\u3064\u304B\u308A\u307E\u305B\u3093\uFF08'+tot+'\u4EF6\u3092\u5168\u90E8\u898B\u307E\u3057\u305F\uFF09');}
$('go').onclick=()=>show();$('out').onclick=async e=>{const B=e.target,r=B.dataset.r;if(B.dataset.id){show(B.dataset.id);return;}if(B.dataset.s){scan();return;}
 if(B.dataset.l){if(B.dataset.k!=='1'){B.dataset.k='1';B.textContent='\u3082\u3046\u4E00\u5EA6\u62BC\u3059\u3068\u76F4\u3057\u307E\u3059';return;}B.disabled=true;const id0=$('out').dataset.id,r2=await fetch(A+'olv',{method:'POST',body:JSON.stringify({code:$('pw').value,id:id0,lv:+$('lv2').value||0,gem:+$('gm2').value||0,give:$('gv2').value,bp:+$('bp2').value||0,rt:+$('rt2').value||0,why:'\u30C7\u30FC\u30BF\u6D88\u5931\u306E\u57CB\u3081\u5408\u308F\u305B'})}),j=await r2.json().catch(()=>({}));await show(id0);$('msg').textContent=j.ok?('\u76F4\u3057\u307E\u3057\u305F\uFF08Lv '+j.lv0+' \u2192 '+(j.lv||j.lv0)+'\u3001\u30B8\u30A7\u30E0 '+j.gem+'\u500B'+(j.give&&j.give.length?'\u3001\u30A2\u30A4\u30C6\u30E0 '+j.give.join(' '):'')+(j.bp?'\u3001\u30D0\u30C8\u30EB\u30D1\u30B9 '+j.bp0+'\u2192'+j.bp+'\u6BB5':'')+(j.rt!=null?'\u3001\u30EC\u30FC\u30C8 '+j.rt0+'\u2192'+j.rt:'')+'\uFF09\u3002\u672C\u4EBA\u304C\u6B21\u306B\u958B\u3044\u305F\u3068\u304D\u306B\u8AAD\u307F\u8FBC\u307E\u308C\u307E\u3059'):'\u5931\u6557\u3057\u307E\u3057\u305F\uFF08'+(j.err||r2.status)+'\uFF09';return;}
 if(B.dataset.m){if(B.dataset.k!=='1'){B.dataset.k='1';B.textContent='\u3082\u3046\u4E00\u5EA6\u62BC\u3059\u3068\u3001\u4E0A\u306E\u30A2\u30AB\u30A6\u30F3\u30C8\u306B\u3053\u306E\u30C7\u30FC\u30BF\u3092\u79FB\u3057\u307E\u3059';return;}B.disabled=true;const id0=$('out').dataset.id,j=await post({id:id0,restore:'acct',src:B.dataset.m});await show(id0);$('msg').textContent=j.ok?'\u79FB\u3057\u307E\u3057\u305F\u3002\u672C\u4EBA\u304C\u6B21\u306B\u958B\u3044\u305F\u3068\u304D\u306B\u8AAD\u307F\u8FBC\u307E\u308C\u307E\u3059\uFF08\u524D\u306E\u30C7\u30FC\u30BF\u306F\u63A7\u3048B\u306B\u6B8B\u3063\u3066\u3044\u307E\u3059\uFF09':'\u5931\u6557\u3057\u307E\u3057\u305F';return;}if(!r)return;if(B.dataset.k!=='1'){B.dataset.k='1';B.textContent='\u3082\u3046\u4E00\u5EA6\u62BC\u3059\u3068\u623B\u3057\u307E\u3059\uFF08\u4ECA\u306E\u30C7\u30FC\u30BF\u306F\u63A7\u3048B\u306B\u6B8B\u308A\u307E\u3059\uFF09';return;}B.disabled=true;const id0=$('out').dataset.id,j=await post({id:id0,restore:r});await show(id0);$('msg').textContent=j.ok?'\u623B\u3057\u307E\u3057\u305F\u3002\u672C\u4EBA\u304C\u6B21\u306B\u958B\u3044\u305F\u3068\u304D\u306B\u8AAD\u307F\u8FBC\u307E\u308C\u307E\u3059':'\u5931\u6557\u3057\u307E\u3057\u305F';};<\/script><script>(()=>{const B=$('jgo');B.onclick=async()=>{if(B.dataset.k!=='1'){B.dataset.k='1';B.textContent='\u3082\u3046\u4E00\u5EA6\u62BC\u3059\u3068\u3001\u307E\u3068\u3081\u3066\u76F4\u3057\u307E\u3059';return;}B.disabled=true;const o=$('jo');o.innerHTML='';
for(const ln of $('jb').value.split('\\n')){const t=ln.replace(/#.*/,'').trim();if(!t)continue;const w=t.split(/\\s+/),fid=w[0].replace(/\\D/g,''),q={};for(const x of w.slice(1)){const m=/^(lv|gem|give|bp|rt)=(.+)$/.exec(x);if(m)q[m[1]]=m[1]==='give'?m[2].replace(/,/g,' '):+m[2];}
 const f=await post({fid});if(f._s===401){o.innerHTML+='\u5408\u8A00\u8449\u304C\u3061\u304C\u3044\u307E\u3059<br>';break;}if(!f.id){o.innerHTML+=fid+'\uFF1A\u898B\u3064\u304B\u308A\u307E\u305B\u3093<br>';continue;}
 const r=await fetch(A+'olv',{method:'POST',body:JSON.stringify(Object.assign({code:$('pw').value,id:f.id,gem1:1,why:'\u307E\u3068\u3081\u3066\u76F4\u3059'},q))});const j=await r.json().catch(()=>({}));
 o.innerHTML+='<b>'+(f.nm||fid)+'</b>\uFF08'+fid+'\uFF09\uFF1A'+(j.ok?('Lv '+(j.lv0!=null?j.lv0:'-')+'\u2192'+(j.lv||'\u305D\u306E\u307E\u307E')+'\u30FB\u30B8\u30A7\u30E0 '+j.gem+(j.gemSkip?'\uFF08\u524D\u306B\u9001\u3063\u3066\u3042\u308B\u306E\u3067\u4ECA\u56DE\u306F\u9001\u3089\u305A\uFF09':'')+(j.give&&j.give.length?'\u30FB\u30A2\u30A4\u30C6\u30E0 '+j.give.join(' '):'')+(j.bp?'\u30FB\u30D0\u30C8\u30EB\u30D1\u30B9 '+j.bp0+'\u2192'+j.bp+'\u6BB5':'')+(j.rt!=null?'\u30FB\u30EC\u30FC\u30C8 '+j.rt0+'\u2192'+j.rt:'')):'\u5931\u6557\uFF08'+(j.err||r.status)+'\uFF09')+'<br>';}
 B.textContent='\u7D42\u308F\u308A\u307E\u3057\u305F';};})();<\/script>`;
    return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  if (req.method === "GET" && action === "pubcnt") {
    const I = await st.get("clidx") || {}, V = Object.values(I);
    let xs = 0, start;
    for (let g = 0; g < 40; g++) {
      const m = await st.list({ prefix: "xs:", startAfter: start, limit: 1e3 });
      if (!m.size) break;
      xs += m.size;
      start = [...m.keys()].pop();
      if (m.size < 1e3) break;
    }
    return J({ clans: V.length, clanMembers: V.reduce((s, v) => s + (v[1] | 0), 0), xPosts: xs, t: now });
  }
  if (req.method === "GET" && action === "rpread") {
    const u = new URL(req.url), k = String(u.searchParams.get("k") || ""), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ss-rpread:" + k));
    const T = /* @__PURE__ */ __name((t, s = 200) => new Response(t, { status: s, headers: { ...h, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } }), "T");
    if (!k || [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("") !== "8dfd6bd9dea13f3e3efac59939d166b8d1fb455a634300131d3db10fc5cd8c5c") {
      await new Promise((r) => setTimeout(r, 300));
      return T("auth\n", 401);
    }
    const hr = Math.max(0.1, Math.min(72, +u.searchParams.get("h") || 1.1)), since = now - hr * 3600;
    const all = await bugList(st), nw = all.filter((r) => r.t >= since);
    const fmt = /* @__PURE__ */ __name((r) => {
      let i = {};
      try {
        i = JSON.parse(r.inf || "{}");
      } catch (e) {
      }
      return "- " + new Date(r.t * 1e3 + 9 * 36e5).toISOString().slice(5, 16).replace("T", " ") + " \uFF3B" + (r.nm || "\u540D\u524D\u306A\u3057") + "\uFF3D " + (i.pc ? "PC" : "\u30B9\u30DE\u30DB") + "\u30FB" + (i.lang || "") + (r.img ? "\u30FB\u30B9\u30AF\u30B7\u30E7\u3042\u308A" : "") + "\n  " + String(r.txt || "").replace(/\s+/g, " ").slice(0, 300);
    }, "fmt");
    return T("\u76F4\u8FD1" + hr + "\u6642\u9593\u306E\u65B0\u3057\u3044\u5831\u544A\uFF1A" + nw.length + "\u4EF6\uFF0F\u307E\u3060\u5BFE\u5FDC\u3057\u3066\u3044\u306A\u3044\u5831\u544A\uFF1A" + all.filter((r) => r.s !== "done").length + "\u4EF6\n" + nw.map(fmt).join("\n") + "\n");
  }
  if (req.method !== "POST") return J({ err: "method" }, 405);
  const txt = await req.text();
  if (txt.length > 4e4) return J({ err: "too large" }, 413);
  let b;
  try {
    b = JSON.parse(txt || "{}");
  } catch (e) {
    return J({ err: "bad" }, 400);
  }
  if (env.SS_TEST_NOW === "1" && b.tnow) now = b.tnow | 0;
  if (action === "turn") {
    const env2 = obj.env || {};
    if (!env2.TURN_KEY_ID || !env2.TURN_KEY_TOKEN) return J({ ice: [], why: "nokey:" + (env2.TURN_KEY_ID ? 1 : 0) + (env2.TURN_KEY_TOKEN ? 1 : 0) });
    if (TURNC.v && now < TURNC.t + 1800) return J({ ice: TURNC.v });
    try {
      const r = await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/" + String(env2.TURN_KEY_ID).trim() + "/credentials/generate-ice-servers", { method: "POST", headers: { Authorization: "Bearer " + String(env2.TURN_KEY_TOKEN).trim(), "Content-Type": "application/json" }, body: JSON.stringify({ ttl: 86400 }) });
      const j = await r.json().catch(() => ({}));
      let ice = j.iceServers || [];
      if (!r.ok) return J({ ice: [], why: "api:" + r.status });
      if (!Array.isArray(ice)) ice = [ice];
      ice = ice.map((x) => ({ ...x, urls: (Array.isArray(x.urls) ? x.urls : [x.urls]).filter((u) => !/:53\b/.test(u)) }));
      if (ice.length) {
        TURNC.v = ice;
        TURNC.t = now;
      }
      return J({ ice });
    } catch (e) {
      return J({ ice: [], why: "ex" });
    }
  }
  if (action === "rhb") {
    const m = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), id = String(b.id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
    if (m.length < 8 || !id) return J({ err: "bad" }, 400);
    let h2 = RHB.get(m);
    if (!h2) {
      if (RHB.size > 4e3) {
        for (const [k, v] of RHB) if (now - (v._t || 0) > 600) RHB.delete(k);
      }
      h2 = {};
      RHB.set(m, h2);
    }
    h2._t = now;
    const x = h2[id] || (Object.keys(h2).length <= 3 ? h2[id] = { t: now, g: 0 } : null);
    if (x) {
      if (now - x.t > 11) x.g = now;
      x.t = now;
      if (Array.isArray(b.s) && b.s.length === 2) {
        x.s = [Math.max(0, Math.min(99, b.s[0] | 0)), Math.max(0, Math.min(99, b.s[1] | 0))];
        x.sv = b.sv ? 1 : 0;
      }
    }
    return J({ ok: 1 });
  }
  if (action === "online") {
    const c = { all: 0 };
    for (const [, v] of PRES) if (now - v[0] < 75) {
      c.all++;
      c[v[1]] = (c[v[1]] | 0) + 1;
    }
    return J(c);
  }
  if (action === "flogr") {
    const o = {};
    for (let i = 0; i < 2; i++) {
      const d = jstDay(now - i * 86400);
      o[d] = await st.get("flog:" + d) || {};
    }
    return J(o);
  }
  if (action === "freq" || action === "fpull" || action === "fsync" || action === "flog") {
    const fid = /* @__PURE__ */ __name((v) => /^\d{8}$/.test(String(v || "")) ? String(v) : "", "fid");
    const ip = req.headers.get("CF-Connecting-IP") || "x";
    if (action === "flog") {
      const k = "flog:" + jstDay(now), o = await st.get(k) || {}, e = String(b.e || "?").replace(/[^a-z0-9_:\-]/gi, "").slice(0, 40);
      if (Object.keys(o).length < 200 || o[e]) {
        o[e] = (o[e] | 0) + 1;
        await st.put(k, o);
      }
      return J({ ok: 1 });
    }
    if (action === "freq") {
      const to = fid(b.to), fr = fid(b.from), nm = ngSafe(String(b.n || "").replace(/[\u0000-\u001f<>]/g, "").slice(0, 12));
      const k = b.k === "acc" ? "acc" : b.k === "inv" ? "inv" : "req";
      if (!to || !fr || to === fr) return J({ err: "bad" }, 400);
      const hk = "fr:" + ip + ":" + Math.floor(now / 3600), hn = await st.get(hk) | 0;
      if (hn >= 60) return J({ err: "limit" }, 429);
      await st.put(hk, hn + 1);
      let q2 = await st.get("fq:" + to) || [];
      q2 = q2.filter((x) => !(x.f === fr && (x.k || "req") === k));
      q2.push({ f: fr, n: nm, t: now, k });
      if (q2.length > 30) q2 = q2.slice(-30);
      await st.put("fq:" + to, q2);
      FQH.add(to);
      return J({ ok: 1 });
    }
    const me = fid(b.me);
    if (!me) return J({ err: "bad" }, 400);
    let q = [];
    if (FQH.has(me) || !FQC.has(me)) {
      FQC.add(me);
      if (FQC.size > 5e4) FQC.clear();
      q = await st.get("fq:" + me) || [];
      if (q.length) await st.delete("fq:" + me);
      FQH.delete(me);
      q = q.filter((x) => now - x.t < 30 * 86400 && (x.k !== "inv" || now - x.t < 90));
    }
    if (action === "fpull") return J({ q });
    const sv = String(b.s || "on").replace(/[^a-z]/g, "").slice(0, 8) || "on";
    PRES.set(me, [now, sv]);
    if (PRES.size > 3e4) {
      for (const [k, v] of PRES) if (now - v[0] > 120) PRES.delete(k);
    }
    const stt = {};
    for (const x of (Array.isArray(b.ids) ? b.ids : []).slice(0, 40)) {
      const id = fid(x);
      if (!id) continue;
      const v = PRES.get(id);
      stt[id] = v && now - v[0] < 75 ? v[1] : "off";
    }
    return J({ q, st: stt, v: SS_VER });
  }
  if (action === "sus") {
    const c = String(b.code || "").trim().toLowerCase(), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ss-owner:" + c));
    if (!c || [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("") !== MAIL_OWNH) {
      await new Promise((r) => setTimeout(r, 300));
      return J({ err: "auth" }, 401);
    }
    const d0 = jstDay(now), d1 = jstDay(now - 86400), f = /* @__PURE__ */ __name((m) => Object.entries(m || {}).map(([k, v]) => ({ k, ...v })).sort((x, y) => y.n - x.n), "f");
    return J({ today: f(await st.get("sus:" + d0)), yday: f(await st.get("sus:" + d1)), ff: { today: await st.get("ffs:" + d0) || {}, yday: await st.get("ffs:" + d1) || {} } });
  }
  if (action === "ofind" || action === "ocode" || action === "oadj" || action === "olv" || action === "ogear" || action === "obk" || action === "rpl" || action === "rpimg" || action === "rpst" || action === "svyl") {
    const c = String(b.code || "").trim().toLowerCase(), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ss-owner:" + c));
    if (!c || [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("") !== MAIL_OWNH) {
      await new Promise((r) => setTimeout(r, 300));
      return J({ err: "auth" }, 401);
    }
    if (action === "rpl") return J({ list: (await bugList(st)).slice(0, 300) });
    if (action === "svyl") {
      const m = await st.list({ prefix: "svy:", limit: 5e3 });
      return J({ list: [...m.values()].sort((x, y) => y.t - x.t) });
    }
    if (action === "rpimg") {
      const rid2 = String(b.rid || "");
      return J({ img: await st.get("bugi:" + rid2) || await st.get("rpi:" + rid2) || "" });
    }
    if (action === "rpst") {
      const rid2 = String(b.rid || "");
      let k = "bug:" + rid2, r = await st.get(k);
      if (!r || typeof r !== "object" || !r.txt) {
        k = "rp:" + rid2;
        r = await st.get(k);
      }
      if (!r || typeof r !== "object" || !r.txt) return J({ err: "none" }, 404);
      if (b.del) {
        await st.delete(k);
        await st.delete("bugi:" + r.id);
        await st.delete("rpi:" + r.id);
        return J({ ok: 1 });
      }
      r.s = String(b.s || "new").slice(0, 10);
      r.memo = String(b.memo || r.memo || "").slice(0, 300);
      await st.put(k, r);
      return J({ ok: 1, r });
    }
    if (action === "obk") {
      let id = String(b.id || "");
      const raw = String(b.fid || "").trim(), fq = raw.replace(/\D/g, "");
      if (!id && fq.length === 8 && fq === raw.replace(/\s/g, "")) id = await st.get("fx:" + fq) || "";
      if (!id && fq.length === 8 && fq === raw.replace(/\s/g, "")) {
        let start2;
        for (let g = 0; g < 60 && !id; g++) {
          const m = await st.list({ prefix: "pn:", startAfter: start2, limit: 1e3 });
          if (!m.size) break;
          for (const [k, v] of m) {
            if (v && v.fid === fq) {
              id = v.id;
              break;
            }
            start2 = k;
          }
          if (m.size < 1e3) break;
        }
        if (id) await st.put("fx:" + fq, id);
      }
      if (!id && raw && fq !== raw.replace(/\s/g, "")) {
        const m = await st.list({ prefix: "pn:" + pnNorm(raw) + "", limit: 20 });
        const L = [...m.values()].map((v) => ({ id: v.id, nm: v.nm, fid: v.fid }));
        if (L.length === 1) id = L[0].id;
        else if (L.length) return J({ cands: L });
      }
      const t = await st.get("a:" + id);
      if (!t) return J({ err: "none" }, 404);
      const pf_ = /* @__PURE__ */ __name((x) => {
        try {
          return JSON.parse((x.p || {})["ss-prof"] || "{}");
        } catch (e) {
          return {};
        }
      }, "pf_");
      const bk = await st.get("bk:" + id), pv = await st.get("pv:" + id), sum = /* @__PURE__ */ __name((x) => {
        if (!x || !x.p) return null;
        const f = pf_(x), g = f.gr || {};
        return { t: x.t, pt: x.pt, dv: x.dv || x.pd, coin: f.coin != null ? f.coin | 0 : null, lv: f.lv | 0, nm: f.name || "", gear: ["sh", "gt", "hd"].reduce((s, k) => s + Object.keys(g[k] && g[k].own || {}).length, 0), why: x.why || "", n: JSON.stringify(x.p).length };
      }, "sum");
      if (b.restore === "acct") {
        const x = await st.get("a:" + String(b.src || ""));
        if (!x || !x.p || x.id === id) return J({ err: "none" }, 404);
        await st.put("pv:" + id, { p: t.p, pt: t.pt, pd: t.pd || "", t: now });
        t.p = x.p;
        t.pt = now;
        t.pd = "srv";
        await st.put("a:" + id, t);
        return J({ ok: 1 });
      }
      if (b.restore === "bk" || b.restore === "pv") {
        const x = b.restore === "bk" ? bk : pv;
        if (!x || !x.p) return J({ err: "none" }, 404);
        await st.put("pv:" + id, { p: t.p, pt: t.pt, pd: t.pd || "", t: now });
        t.p = x.p;
        t.pt = now;
        t.pd = "srv";
        await st.put("a:" + id, t);
        return J({ ok: 1, restored: b.restore });
      }
      if (b.addGear && /^(rk|sh|gt|hd)$/.test(b.addGear.k || "") && /^\d{1,4}$/.test(String(b.addGear.id))) {
        const k = b.addGear.k, gid = String(b.addGear.id);
        t.gear = t.gear || {};
        const L = t.gear[k] = t.gear[k] || [];
        const had = L.includes(gid);
        if (!had) L.push(gid);
        if (!b.addCoin) {
          await st.put("a:" + id, t);
          return J({ ok: 1, gear: { k, id: gid, had } });
        }
      }
      if (b.addCoin) {
        const n2 = Math.max(-1e5, Math.min(1e5, b.addCoin | 0));
        let pf = {};
        try {
          pf = JSON.parse((t.p || {})["ss-prof"] || "{}");
        } catch (e) {
        }
        const before = pf.coin | 0;
        pf.coin = Math.max(0, before + n2);
        t.p = Object.assign({}, t.p || {}, { "ss-prof": JSON.stringify(pf) });
        t.pt = now;
        t.pd = "srv";
        await st.put("a:" + id, t);
        return J({ ok: 1, coin: [before, pf.coin] });
      }
      let gOwn = {};
      try {
        const pf = JSON.parse((t.p || {})["ss-prof"] || "{}");
        for (const k of ["sh", "gt", "hd"]) gOwn[k] = Object.keys(pf.gr && pf.gr[k] && pf.gr[k].own || {}).map(Number);
      } catch (e) {
      }
      return J({ id, nm: t.nm || "", pt: t.pt, pd: t.pd || "", gear: t.gear || {}, gOwn, cur: sum({ p: t.p, pt: t.pt, pd: t.pd }), bk: sum(bk), pv: sum(pv) });
    }
    if (action === "ogear") {
      const t = await st.get("a:" + String(b.id || ""));
      if (!t) return J({ err: "none" }, 404);
      const before = { gem: t.gem | 0, gear: Object.fromEntries(Object.entries(t.gear || {}).map(([k, v]) => [k, (v || []).length])) };
      t.gear = {};
      if (b.gem != null) t.gem = Math.max(0, Math.min(999999, b.gem | 0));
      if (t.p && t.p["ss-prof"]) {
        try {
          const pr = JSON.parse(t.p["ss-prof"]);
          pr.rk = { own: { 0: 1 }, eq: 0 };
          if (pr.gr) for (const k of Object.keys(pr.gr)) pr.gr[k] = { own: { 0: 1 }, eq: 0 };
          t.p["ss-prof"] = JSON.stringify(pr);
        } catch (e) {
        }
      }
      t.pt = now;
      t.pd = "srv";
      (t.adj = t.adj || []).push({ t: now, gear: "clear", gem: t.gem, why: "owner test" });
      t.adj = t.adj.slice(-20);
      await st.put("a:" + t.id, t);
      return J({ id: t.id, nm: t.nm || "", before, after: { gem: t.gem, gear: 0 }, chars: t.chars || [] });
    }
    if (action === "olv") {
      const t = await st.get("a:" + String(b.id || ""));
      if (!t) return J({ err: "none" }, 404);
      const lv = Math.max(0, Math.min(200, b.lv | 0)), gem = Math.max(0, Math.min(3e3, b.gem | 0)), out = {};
      if (lv) {
        let pr = {};
        try {
          pr = JSON.parse((t.p || {})["ss-prof"] || "{}");
        } catch (e) {
        }
        out.lv0 = pr.lv | 0;
        if (lv > (pr.lv | 0)) {
          pr.lv = lv;
          pr.xp = 0;
          t.p = Object.assign({}, t.p || {}, { "ss-prof": JSON.stringify(pr) });
          await st.put("pv:" + t.id, { p: (await st.get("a:" + t.id)).p, pt: t.pt, pd: t.pd || "", t: now });
          t.pt = now;
          t.pd = "srv";
        }
      }
      if (gem && b.gem1 && (t.adj || []).some((x) => x && x.gem > 0)) out.gemSkip = 1;
      else if (gem) t.gem = (t.gem | 0) + gem;
      const bpT = Math.max(0, Math.min(50, b.bp | 0));
      if (bpT) {
        let pr = {};
        try {
          pr = JSON.parse((t.p || {})["ss-prof"] || "{}");
        } catch (e) {
        }
        const sn = seaN(now), cur = pr.bp && pr.bp.s === sn ? pr.bp : { s: sn, p: 0, cf: {}, cp: {}, dn: { d: "", n: 0, a: 0 } };
        out.bp0 = Math.floor((cur.p | 0) / 150);
        if (bpT * 150 > (cur.p | 0)) {
          cur.p = bpT * 150;
          pr.bp = cur;
          if (t.pd !== "srv" || t.pt !== now) await st.put("pv:" + t.id, { p: (await st.get("a:" + t.id)).p, pt: t.pt, pd: t.pd || "", t: now });
          t.p = Object.assign({}, t.p || {}, { "ss-prof": JSON.stringify(pr) });
          t.pt = now;
          t.pd = "srv";
          out.bp = bpT;
        }
      }
      const rtD = Math.max(-500, Math.min(500, b.rt | 0));
      if (rtD) {
        season(t, now);
        out.rt0 = t.rt || RT0;
        t.rt = Math.max(0, out.rt0 + rtD);
        out.rt = t.rt;
        const lk = "lb:" + seaN(now), lb = await st.get(lk) || {};
        lb[t.id] = [t.rt, t.nm || "", t.ch || "", t.rw | 0, t.rl | 0];
        await st.put(lk, lb);
      }
      const give = String(b.give || "").trim(), gv = [];
      for (const w of give.split(/[\s,、]+/)) {
        const m = /^(rk|sh|gt|hd|ch):([a-z0-9]+)$/.exec(w);
        if (!m) continue;
        if (m[1] === "ch") {
          t.chars = t.chars || [];
          if (!t.chars.includes(m[2])) {
            t.chars.push(m[2]);
            gv.push(w);
          }
          continue;
        }
        const n2 = +m[2];
        if (!(n2 >= 0 && n2 < 500)) continue;
        t.gear = t.gear || {};
        t.gear[m[1]] = t.gear[m[1]] || [];
        if (!t.gear[m[1]].includes(n2)) {
          t.gear[m[1]].push(n2);
          gv.push(w);
        }
      }
      out.give = gv;
      (t.adj = t.adj || []).push({ t: now, lv, gem: out.gemSkip ? 0 : gem, bp: bpT, rt: rtD, give: gv.join(" "), why: String(b.why || "").slice(0, 60) });
      t.adj = t.adj.slice(-20);
      await st.put("a:" + t.id, t);
      return J({ ok: 1, id: t.id, lv0: out.lv0, lv, gem: t.gem, give: out.give, bp0: out.bp0, bp: out.bp, rt0: out.rt0, rt: out.rt, gemSkip: out.gemSkip });
    }
    if (action === "oadj") {
      const t = await st.get("a:" + String(b.id || ""));
      if (!t) return J({ err: "none" }, 404);
      season(t, now);
      const cl = /* @__PURE__ */ __name((v, m) => Math.max(-m, Math.min(m, v | 0)), "cl");
      const before = { rt: t.rt || RT0, rw: t.rw | 0, rl: t.rl | 0 };
      t.rt = Math.max(0, before.rt + cl(b.rt, 500));
      t.rw = Math.max(0, before.rw + cl(b.rw, 50));
      t.rl = Math.max(0, before.rl + cl(b.rl, 50));
      (t.adj = t.adj || []).push({ t: now, rt: cl(b.rt, 500), rw: cl(b.rw, 50), rl: cl(b.rl, 50), why: String(b.why || "").slice(0, 60) });
      t.adj = t.adj.slice(-20);
      await st.put("a:" + t.id, t);
      const lk = "lb:" + seaN(now), lb = await st.get(lk) || {};
      lb[t.id] = [t.rt, t.nm || "", t.ch || "", t.rw | 0, t.rl | 0];
      await st.put(lk, lb);
      return J({ id: t.id, nm: t.nm || "", before, after: { rt: t.rt, rw: t.rw, rl: t.rl } });
    }
    if (action === "ocode") {
      const t = await st.get("a:" + String(b.id || ""));
      if (!t) return J({ err: "none" }, 404);
      const pw = String(b.pw || "");
      if (pw.length < 4 || pw.length > 32) return J({ err: "pw" }, 400);
      if (t.code) await st.delete("c:" + t.code);
      let code;
      do {
        code = rnd(10, CODE_A);
      } while (await st.get("c:" + code));
      await st.put("c:" + code, { id: t.id, ph: await sha(code + ":" + pw), t: now });
      t.code = code;
      await st.put("a:" + t.id, t);
      return J({ code, id: t.id });
    }
    if (b.newd) {
      let start2 = "", n2 = 0;
      const by = {};
      for (let g = 0; g < 400; g++) {
        const m = await st.list({ prefix: "a:", startAfter: g ? start2 : void 0, limit: 500 });
        if (!m.size) break;
        for (const [k, v] of m) {
          start2 = k;
          n2++;
          const t = (v && v.t) | 0;
          if (!t) continue;
          const d2 = new Date((t + 9 * 3600) * 1e3).toISOString().slice(0, 10);
          const x = by[d2] = by[d2] || [0, 0];
          x[0]++;
          if ((v.rw | 0) + (v.rl | 0) > 0 || v.p) x[1]++;
        }
        if (m.size < 500) break;
      }
      return J({ n: n2, by });
    }
    if (b.pay) {
      let start2 = "", n2 = 0, payers = 0, sum = 0;
      const by = {}, tiers = { "~500": 0, "~1000": 0, "~3000": 0, "~10000": 0, "10000~": 0 }, top = [];
      for (let g = 0; g < 200; g++) {
        const m = await st.list({ prefix: "a:", startAfter: g ? start2 : void 0, limit: 500 });
        if (!m.size) break;
        for (const [k, v] of m) {
          start2 = k;
          n2++;
          const y = (v && v.spent) | 0;
          if (!y) continue;
          payers++;
          sum += y;
          tiers[y <= 500 ? "~500" : y <= 1e3 ? "~1000" : y <= 3e3 ? "~3000" : y <= 1e4 ? "~10000" : "10000~"]++;
          for (const x of v.buys || []) {
            const kk = String(x[1] || "?");
            by[kk] = by[kk] || { n: 0, yen: 0 };
            by[kk].n++;
            by[kk].yen += x[2] | 0;
          }
          top.push([y, String(v.nm || ""), v.id]);
        }
      }
      top.sort((x, y) => y[0] - x[0]);
      return J({ n: n2, payers, sum, tiers, by, top: top.slice(0, 10) });
    }
    const q = fzN(b.q);
    if (!q) return J({ err: "bad" }, 400);
    const hit = [];
    let start = String(b.start || ""), n = 0, more = 0;
    for (let g = 0; g < 4; g++) {
      const m = await st.list({ prefix: "a:", startAfter: start || void 0, limit: 500 });
      if (!m.size) break;
      for (const [k, v] of m) {
        start = k;
        n++;
        try {
          const pr = v && v.p && v.p["ss-prof"] ? JSON.parse(v.p["ss-prof"]) : null, nm = String(v.nm || ""), pn = String(pr && pr.name || "");
          if (fzN(nm).includes(q) || fzN(pn).includes(q)) hit.push({ id: v.id, nm, pnm: pn, fid: pr && pr.fid || "", lv: pr && pr.lv || 0, coin: pr && pr.coin || 0, rt: v.rt, rw: v.rw | 0, rl: v.rl | 0, gem: v.gem | 0, spent: v.spent | 0, buys: (v.log || []).map((x) => [x.t, x.pack, x.yen]), made: v.t || 0, pt: v.pt | 0, devs: (v.shs || []).length, cl: v.cl || "" });
        } catch (e) {
        }
      }
      more = m.size === 500 ? 1 : 0;
      if (!more) break;
    }
    for (const h2 of hit.slice(0, 40)) if (h2.cl) {
      const t = await st.get("cl:" + h2.cl);
      h2.cln = t ? t.n : "";
    }
    return J({ n, hit: hit.slice(0, 40), next: more ? start : "" });
  }
  if (action === "fwho") {
    const c = String(b.code || "").trim().toLowerCase(), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ss-owner:" + c));
    if (!c || [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("") !== MAIL_OWNH) {
      await new Promise((r) => setTimeout(r, 300));
      return J({ err: "auth" }, 401);
    }
    const f = String(b.fid || "").replace(/\D/g, "");
    if (f.length !== 8) return J({ err: "bad" }, 400);
    const hit = [];
    let start = String(b.start || ""), n = 0, more = 0;
    for (let g = 0; g < 4; g++) {
      const m = await st.list({ prefix: "a:", startAfter: start || void 0, limit: 500 });
      if (!m.size) break;
      for (const [k, v] of m) {
        start = k;
        n++;
        try {
          const pr = v && v.p && v.p["ss-prof"] ? JSON.parse(v.p["ss-prof"]) : null;
          if (pr && String(pr.fid) === f) hit.push({ id: v.id, nm: v.nm || pr.name || "", pnm: pr.name || "", lv: pr.lv | 0, coin: pr.coin | 0, pt: v.pt | 0, rt: v.rt, rw: v.rw | 0, rl: v.rl | 0, ch: v.ch || "" });
        } catch (e) {
        }
      }
      more = m.size === 500 ? 1 : 0;
      if (!more) break;
    }
    return J({ n, hit, next: more ? start : "" });
  }
  if (action === "msend" || action === "mlist" || action === "mdel" || action === "mtr") {
    const c = String(b.code || "").trim().toLowerCase(), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ss-owner:" + c));
    if (!c || [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("") !== MAIL_OWNH) {
      await new Promise((r) => setTimeout(r, 300));
      return J({ err: "auth" }, 401);
    }
    let ms = await st.get("mails") || [];
    if (action === "msend") {
      const cl = /* @__PURE__ */ __name((v, n) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, "").trim().slice(0, n), "cl");
      const ti = cl(b.title, 40), bo = cl(b.body, 600);
      if (!ti || !bo) return J({ err: "bad" }, 400);
      const to = (Array.isArray(b.to) ? b.to : []).map((x) => String(x).replace(/[^A-Za-z0-9]/g, "").slice(0, 20)).filter(Boolean).slice(0, 200);
      const m = { id: "m" + now.toString(36) + rnd(4, ID_A), t: now, ti, bo, g: Math.max(0, Math.min(1e3, b.gem | 0)), bf: b.before ? 1 : 0 };
      if (to.length) m.to = to;
      const tr = mtrClean(b.tr);
      if (tr) m.tr = tr;
      ms.push(m);
      if (ms.length > 60) ms = ms.slice(-60);
      await st.put("mails", ms);
      MAILC.v = null;
      return J({ ok: 1, mail: m });
    }
    if (action === "mtr") {
      const m = ms.find((x) => x.id === String(b.mid || ""));
      if (!m) return J({ err: "none" }, 404);
      const tr = mtrClean(b.tr);
      if (tr) m.tr = tr;
      else delete m.tr;
      await st.put("mails", ms);
      MAILC.v = null;
      return J({ ok: 1, mail: m });
    }
    if (action === "mdel") {
      ms = ms.filter((m) => m.id !== String(b.mid || ""));
      await st.put("mails", ms);
      MAILC.v = null;
    }
    return J({ mails: ms });
  }
  if (action === "idea" || action === "ileft" || action === "ifid" || action === "ideas" || action === "ipick" || action === "idel") {
    const OWNH = "04fcf3505f7daa525e468c08170298a387cd3e6543fa9be441c92360dbd733db";
    const own = /* @__PURE__ */ __name(async (c) => {
      c = String(c || "").trim().toLowerCase();
      if (!c) return false;
      const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ss-owner:" + c));
      return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("") === OWNH;
    }, "own");
    const clean = /* @__PURE__ */ __name((v, n) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, "").trim().slice(0, n), "clean");
    if (action === "ileft") {
      const ac = await st.get("a:" + String(b.id || "").slice(0, 20));
      {
        const hh2 = await sha(String(b.sec || ""));
        if (!ac || ac.sh !== hh2 && !(ac.shs || []).includes(hh2)) return J({ err: "auth" }, 401);
      }
      return J({ left: Math.max(0, 2 - (ac.idn | 0)), fid: ac.ifid || "" });
    }
    if (action === "ifid") {
      const ac = await st.get("a:" + String(b.id || "").slice(0, 20));
      {
        const hh2 = await sha(String(b.sec || ""));
        if (!ac || ac.sh !== hh2 && !(ac.shs || []).includes(hh2)) return J({ err: "auth" }, 401);
      }
      const fid = String(b.fid || "").replace(/\D/g, "");
      if (fid.length !== 8) return J({ err: "fid" }, 400);
      ac.ifid = fid;
      await st.put("a:" + ac.id, ac);
      if (ac.idn | 0) {
        const m2 = await st.list({ prefix: "idea:" });
        for (const [k, v] of m2) if (v.by === ac.id && v.fid !== fid) {
          v.fid = fid;
          await st.put(k, v);
        }
      }
      return J({ ok: 1, fid });
    }
    if (action === "idea") {
      const nm = clean(b.nm, 20), look = clean(b.look, 200), ab = clean(b.ab, 900);
      if (!nm || !look || !ab) return J({ err: "empty" }, 400);
      const ac = await st.get("a:" + String(b.id || "").slice(0, 20));
      {
        const hh2 = await sha(String(b.sec || ""));
        if (!ac || ac.sh !== hh2 && !(ac.shs || []).includes(hh2)) return J({ err: "auth" }, 401);
      }
      if (ac.il && ac.il.nm === nm && now - ac.il.t < 3e5) return J({ ok: 1, left: Math.max(0, 2 - (ac.idn | 0)) });
      if ((ac.idn | 0) >= 2) return J({ err: "max" }, 409);
      const ip = req.headers.get("CF-Connecting-IP") || "x", hk = "ir:" + ip + ":" + Math.floor(now / 3600), hn = await st.get(hk) | 0;
      if (hn >= 5) return J({ err: "limit" }, 429);
      const n = await st.get("ideaN") | 0;
      if (n >= 5e3) return J({ err: "full" }, 503);
      const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
      const fid = String(b.fid || "").replace(/\D/g, "").slice(0, 8);
      if (fid.length === 8) ac.ifid = fid;
      await st.put("idea:" + id, { id, t: now, nm, look, ab, by: ac.id, fid: ac.ifid || "" });
      await st.put("ideaN", n + 1);
      await st.put(hk, hn + 1);
      ac.idn = (ac.idn | 0) + 1;
      ac.il = { nm, t: now };
      await st.put("a:" + ac.id, ac);
      return J({ ok: 1, left: 2 - ac.idn });
    }
    if (!await own(b.own)) return J({ err: "forbidden" }, 403);
    if (action === "ipick") {
      const ids = (Array.isArray(b.ids) ? b.ids : []).map((x) => String(x).slice(0, 20)).slice(0, 10);
      await st.put("ipicks", ids);
    }
    if (action === "idel") {
      const id = String(b.id || "").slice(0, 20);
      if (await st.get("idea:" + id)) {
        await st.delete("idea:" + id);
        await st.put("ideaN", Math.max(0, (await st.get("ideaN") | 0) - 1));
      }
    }
    const m = await st.list({ prefix: "idea:" }), list = [...m.values()].sort((x, y) => y.t - x.t);
    return J({ list, picks: await st.get("ipicks") || [] });
  }
  if (action === "nm_find") {
    const q = pnNorm(b.q);
    if (q.length < 2) return J({ list: [] });
    const m = await st.list({ prefix: "pn:" + q, limit: 20 }), L = [];
    for (const v of m.values()) {
      const x = await st.get("a:" + v.id);
      if (!x) continue;
      let cl = null;
      if (x.cl) {
        const t = await st.get("cl:" + x.cl);
        if (t) cl = { id: t.id, n: t.n, em: t.em };
      }
      L.push({ nm: v.nm, fid: v.fid, rt: x.rt || RT0, cl, ex: pnNorm(v.nm) === q ? 1 : 0 });
    }
    L.sort((x, y) => y.ex - x.ex || y.rt - x.rt);
    return J({ list: L });
  }
  if (action === "new") {
    let id;
    do {
      id = rnd(10, ID_A);
    } while (await st.get("a:" + id));
    const sec = rnd(24, ID_A + "ABCDEFGHJKLMNPQRSTUVWXYZ");
    const a2 = { id, sh: await sha(sec), t: now, gem: WEL, spent: 0, wel: 1 };
    await st.put("a:" + id, a2);
    return J({ id, sec, ...view(a2, now, CC) });
  }
  if (action === "peek") {
    const code = String(b.code || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), pw = String(b.pw || "");
    const ck = "c:" + code, c = await st.get(ck);
    const tries = await st.get("ct:" + code) || { n: 0, t: now };
    if (tries.n >= 10 && now - tries.t < 3600) return J({ err: "wait" }, 429);
    if (!c || c.ph !== await sha(code + ":" + pw)) {
      await st.put("ct:" + code, { n: (now - tries.t < 3600 ? tries.n : 0) + 1, t: now });
      await new Promise((r) => setTimeout(r, 600));
      return J({ err: "wrong" }, 401);
    }
    const t = await st.get("a:" + c.id);
    if (!t) return J({ err: "gone" }, 404);
    let pr = null;
    try {
      pr = t.p && t.p["ss-prof"] ? JSON.parse(t.p["ss-prof"]) : null;
    } catch (e) {
    }
    return J({ id: t.id, nm: t.nm || pr && pr.name || "", lv: (pr && pr.lv) | 0, rt: t.rt || 0, gem: t.gem | 0, pt: t.pt | 0 });
  }
  if (action === "vtres") {
    const c = await st.get("vtc") || { y: 0, n: 0 };
    return J({ y: c.y, n: c.n, end: VT_END, done: now > VT_END ? 1 : 0 });
  }
  if (action === "glogin") {
    const sub = await gSub(b.cred);
    if (!sub) return J({ err: "gbad" }, 401);
    const id = await st.get("g:" + sub);
    if (!id) return J({ err: "none" }, 404);
    const a2 = await st.get("a:" + id);
    if (!a2) return J({ err: "gone" }, 404);
    const sec = rnd(24, ID_A + "ABCDEFGHJKLMNPQRSTUVWXYZ");
    a2.shs = [...a2.shs || [], await sha(sec)].slice(-40);
    await st.put("a:" + a2.id, a2);
    return J({ id: a2.id, sec, ...view(a2, now, CC) });
  }
  if (action === "take") {
    const code = String(b.code || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), pw = String(b.pw || "");
    const ck = "c:" + code, c = await st.get(ck);
    const tries = await st.get("ct:" + code) || { n: 0, t: now };
    if (tries.n >= 10 && now - tries.t < 3600) return J({ err: "wait" }, 429);
    if (!c || c.ph !== await sha(code + ":" + pw)) {
      await st.put("ct:" + code, { n: (now - tries.t < 3600 ? tries.n : 0) + 1, t: now });
      await new Promise((r) => setTimeout(r, 600));
      return J({ err: "wrong" }, 401);
    }
    const a2 = await st.get("a:" + c.id);
    if (!a2) return J({ err: "gone" }, 404);
    const sec = rnd(24, ID_A + "ABCDEFGHJKLMNPQRSTUVWXYZ");
    a2.shs = [...a2.shs || [], await sha(sec)].slice(-40);
    await st.put("a:" + a2.id, a2);
    await st.delete("ct:" + code);
    return J({ id: a2.id, sec, ...view(a2, now, CC) });
  }
  if (action === "credit") {
    if (!env.STRIPE_WEBHOOK_SECRET || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
    const a2 = await st.get("a:" + String(b.id || ""));
    if (!a2) return J({ err: "no account" }, 404);
    if (b.ev) {
      if (await st.get("e:" + b.ev)) return J({ ok: 1, dup: 1 });
      await st.put("e:" + b.ev, now);
    }
    if (b.pack && SS_PACKS[b.pack] && !SS_PACKS[b.pack].sub) {
      const P = SS_PACKS[b.pack], yen = b.sea ? Math.round(P.yen / 2) : P.yen;
      a2.gem = (a2.gem | 0) + P.gem;
      a2.spent = (a2.spent | 0) + yen;
      if (P.bpu) a2.bpu = seaN(now);
      const m = jstMon(now);
      a2.mon = { [m]: ((a2.mon && a2.mon[m]) | 0) + yen };
      (a2.log = a2.log || []).push({ t: now, pack: b.pack, yen, sea: b.sea ? 1 : 0, live: !!b.live });
      a2.log = a2.log.slice(-100);
    }
    if (b.pass) {
      const old = a2.pass || {}, first = !old.sub;
      const sea = b.sea != null ? !!b.sea : !!old.sea;
      a2.pass = { sub: b.pass.sub || old.sub, st: b.pass.st || "active", end: b.pass.end || old.end || now + 31 * 86400, cancel: !!b.pass.cancel, sea };
      if (b.pay) {
        const y = sea ? 240 : 480;
        a2.spent = (a2.spent | 0) + y;
        const m = jstMon(now);
        a2.mon = { [m]: ((a2.mon && a2.mon[m]) | 0) + y };
      }
      if (first && a2.pass.sub) await st.put("s:" + a2.pass.sub, a2.id);
    }
    await st.put("a:" + a2.id, a2);
    return J({ ok: 1 });
  }
  if (action === "rfn") {
    if (!env.STRIPE_WEBHOOK_SECRET || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
    const a2 = await st.get("a:" + String(b.id || ""));
    if (!a2) return J({ err: "no account" }, 404);
    a2.rfn = now;
    (a2.log = a2.log || []).push({ t: now, rf: String(b.cc || "?"), pack: String(b.pack || "") });
    a2.log = a2.log.slice(-100);
    await st.put("a:" + a2.id, a2);
    const L = await st.get("seahold") || [];
    L.push({ t: now, id: a2.id, cc: String(b.cc || "?"), pack: String(b.pack || ""), ch: String(b.ch || ""), sub: String(b.sub || ""), live: !!b.live });
    await st.put("seahold", L.slice(-200));
    return J({ ok: 1 });
  }
  if (action === "clreps") {
    const c = String(b.code || "").trim().toLowerCase(), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ss-owner:" + c));
    if (!c || [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("") !== MAIL_OWNH) {
      await new Promise((r) => setTimeout(r, 300));
      return J({ err: "auth" }, 401);
    }
    return J({ reps: await st.get("clrep") || [] });
  }
  if (action === "seaheld") {
    const c = String(b.code || "").trim().toLowerCase(), d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ss-owner:" + c));
    if (!c || [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("") !== MAIL_OWNH) {
      await new Promise((r) => setTimeout(r, 300));
      return J({ err: "auth" }, 401);
    }
    return J({ held: await st.get("seahold") || [] });
  }
  if (action === "bysub") {
    if (!env.STRIPE_WEBHOOK_SECRET || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
    return J({ id: await st.get("s:" + String(b.sub || "")) || "" });
  }
  const a = await st.get("a:" + String(b.id || "").slice(0, 20));
  const hh = await sha(String(b.sec || ""));
  if (!a || a.sh !== hh && !(a.shs || []).includes(hh)) {
    await new Promise((r) => setTimeout(r, 300));
    return J({ err: "auth" }, 401);
  }
  const put = /* @__PURE__ */ __name(async () => {
    await st.put("a:" + a.id, a);
    return J(view(a, now, CC));
  }, "put");
  const day = jstDay(now);
  if (!a.wel) {
    a.wel = 1;
    a.gem = (a.gem | 0) + WEL;
    await st.put("a:" + a.id, a);
  }
  if (season(a, now)) await st.put("a:" + a.id, a);
  if (action === "me") {
    const cr = a.cwr, cg = await cwClaim(st, a, now);
    if (a.cwr !== cr) await st.put("a:" + a.id, a);
    const v = view(a, now, CC), c = CUR[CC];
    if (cg) v.cwg = cg;
    if (b.nm != null && !ngBad(String(b.nm)) && await pnReg(st, a, String(b.nm).replace(/[<>&"'\n\r]/g, "").slice(0, 12), b.fid)) await st.put("a:" + a.id, a);
    {
      const f = String(b.fid || "").replace(/\D/g, "").slice(0, 8);
      if (f.length === 8) {
        const L = (await st.get("cli:" + f) || []).filter((x) => now - x.t < 7 * 86400);
        if (L.length) v.cli = L.length;
      }
    }
    if (c && CC !== "JP") {
      const r = await fxGet(st, now);
      if (r && r[c]) v.fx = { c, r: r[c] };
    }
    return J(v);
  }
  if (action === "mail" || action === "mclaim") {
    if (!MAILC.v || now - MAILC.t > 60) {
      MAILC.v = await st.get("mails") || [];
      MAILC.t = now;
    }
    const fid = String(b.fid || "").replace(/\D/g, "").slice(0, 8);
    const mine = MAILC.v.filter((m) => now - m.t < 30 * 86400 && (!m.bf || (a.t || 0) <= m.t) && (!m.to || m.to.includes(a.id) || fid && m.to.includes(fid)));
    if (action === "mclaim") {
      const m = mine.find((x) => x.id === String(b.mid || ""));
      if (!m || !m.g) return J({ err: "none" }, 404);
      a.mc = a.mc || {};
      if (a.mc[m.id]) return J({ err: "done", ...view(a, now, CC) }, 409);
      a.mc[m.id] = 1;
      a.gem = (a.gem | 0) + m.g;
      await st.put("a:" + a.id, a);
      return J({ ok: 1, got: m.g, ...view(a, now, CC) });
    }
    const ln = String(b.ln || "ja").replace(/[^A-Za-z-]/g, "").slice(0, 8);
    const pk = /* @__PURE__ */ __name((m) => {
      const t = m.tr && (m.tr[ln] || ln !== "ja" && m.tr.en);
      return t ? [t.ti, t.bo] : [m.ti, m.bo];
    }, "pk");
    return J({ mails: mine.slice(-30).reverse().map((m) => {
      const [ti, bo] = pk(m);
      return { id: m.id, t: m.t, ti, bo, g: m.g | 0, got: a.mc && a.mc[m.id] ? 1 : 0 };
    }) });
  }
  if (action === "vote") {
    if (now > VT_END) return J({ err: "done" }, 409);
    const games = (a.rw | 0) + (a.rl | 0) + (a.drw | 0) + (a.drl | 0), pr = (() => {
      try {
        return JSON.parse((a.p || {})["ss-prof"] || "{}");
      } catch (e) {
        return {};
      }
    })();
    if (!((a.t || now) < VT_START || games >= 5 || (pr.lv | 0) >= 5)) return J({ err: "new" }, 403);
    const v = b.v ? 1 : 0, c = await st.get("vtc") || { y: 0, n: 0 };
    if (a.vt === 1) c.y--;
    else if (a.vt === 0) c.n--;
    if (v) c.y++;
    else c.n++;
    a.vt = v;
    await st.put("vtc", c);
    await st.put("a:" + a.id, a);
    return J({ ok: 1, y: c.y, n: c.n, vt: v });
  }
  if (action === "gauth") {
    const sub = await gSub(b.cred);
    if (!sub) return J({ err: "gbad" }, 401);
    const cur = await st.get("g:" + sub);
    if (!cur || cur === a.id || b.force) {
      if (cur && cur !== a.id) {
        const o2 = await st.get("a:" + cur);
        if (o2 && o2.g === sub) {
          delete o2.g;
          await st.put("a:" + o2.id, o2);
        }
      }
      if (a.g && a.g !== sub) await st.delete("g:" + a.g);
      await st.put("g:" + sub, a.id);
      a.g = sub;
      await st.put("a:" + a.id, a);
      return J({ linked: 1, same: cur === a.id ? 1 : 0, ...view(a, now, CC) });
    }
    const o = await st.get("a:" + cur);
    if (!o) {
      await st.put("g:" + sub, a.id);
      a.g = sub;
      await st.put("a:" + a.id, a);
      return J({ linked: 1, ...view(a, now, CC) });
    }
    const sec = rnd(24, ID_A + "ABCDEFGHJKLMNPQRSTUVWXYZ");
    o.shs = [...o.shs || [], await sha(sec)].slice(-40);
    await st.put("a:" + o.id, o);
    return J({ load: 1, id: o.id, sec, ...view(o, now, CC) });
  }
  if (action === "glink") {
    const sub = await gSub(b.cred);
    if (!sub) return J({ err: "gbad" }, 401);
    const cur = await st.get("g:" + sub);
    if (cur && cur !== a.id) return J({ err: "taken" }, 409);
    if (a.g && a.g !== sub) await st.delete("g:" + a.g);
    await st.put("g:" + sub, a.id);
    a.g = sub;
    await st.put("a:" + a.id, a);
    return J(view(a, now, CC));
  }
  if (action === "save") {
    const p = b.p;
    if (!p || typeof p !== "object") return J({ err: "bad" }, 400);
    if (JSON.stringify(p).length > 32e3) return J({ err: "too large" }, 413);
    const dv = String(b.dv || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16), bpt = +b.bpt || 0;
    if (bpt && dv && a.pt && a.pt > bpt && a.pd && a.pd !== dv && !b.force) return J({ err: "stale", pt: a.pt }, 409);
    if (!bpt && a.pt && a.pd && a.pd !== dv && !b.force) return J({ err: "stale", pt: a.pt }, 409);
    if (a.p && a.pd !== dv) await st.put("pv:" + a.id, { p: a.p, pt: a.pt, pd: a.pd || "", t: now });
    try {
      const pr = JSON.parse(p["ss-prof"] || "{}"), fid = String(pr.fid || "");
      if (/^\d{8}$/.test(fid) && a.fidx !== fid) {
        await st.put("fx:" + fid, a.id);
        a.fidx = fid;
      }
    } catch (e) {
    }
    let mg = { p, older: 0 };
    try {
      mg = ssMerge(a.p, p);
      if (JSON.stringify(mg.p).length > 32e3) mg = { p, older: 0 };
    } catch (e) {
      mg = { p, older: 0 };
    }
    if (mg.older) {
      try {
        const fk = "mgs:" + jstDay(now), f = await st.get(fk) || {};
        f.older = (f.older | 0) + 1;
        await st.put(fk, f);
      } catch (e) {
      }
    }
    a.p = mg.p;
    a.pt = now;
    a.pd = dv;
    await st.put("a:" + a.id, a);
    const nz = /* @__PURE__ */ __name((v) => {
      try {
        return JSON.stringify(JSON.parse(v));
      } catch (e) {
        return v;
      }
    }, "nz");
    return J({ ok: 1, pt: now, mg: Object.keys(mg.p).some((k) => mg.p[k] !== p[k] && nz(mg.p[k]) !== nz(p[k])) ? 1 : 0 });
  }
  if (action === "svy") {
    return J({ err: "done" }, 409);
    if (a.svy) return J({ err: "done" }, 409);
    const n5 = /* @__PURE__ */ __name((v) => Math.max(0, Math.min(5, v | 0)), "n5"), cl = /* @__PURE__ */ __name((v, n) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, n), "cl");
    const DIFF = ["front", "back", "recv", "foot", "shot", "reach", "serve", "none"];
    const r = {
      t: now,
      acc: a.id,
      nm: a.nm || "",
      rt: a.rt || RT0,
      g: (a.rw | 0) + (a.rl | 0),
      exp: Math.max(0, Math.min(3, b.exp | 0)),
      diff: (Array.isArray(b.diff) ? b.diff : []).filter((x) => DIFF.includes(x)).slice(0, 8),
      rally: n5(b.rally),
      smash: n5(b.smash),
      front: n5(b.front),
      txt: cl(b.txt, 800),
      lang: cl(b.lang, 8),
      pc: b.pc ? 1 : 0
    };
    await st.put("svy:" + a.id, r);
    a.svy = now;
    await st.put("a:" + a.id, a);
    return J({ ok: 1 });
  }
  if (action === "rpt") {
    const d = jstDay(now);
    if (!a.rpd || a.rpd.d !== d) a.rpd = { d, n: 0 };
    if (a.rpd.n >= 3) return J({ err: "limit" }, 429);
    const txt2 = String(b.txt || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, 1e3);
    if (txt2.length < 2) return J({ err: "empty" }, 400);
    const inf = b.info && typeof b.info === "object" ? JSON.stringify(b.info).slice(0, 4e3) : "";
    const img = typeof b.img === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.img) && b.img.length < 12e4 ? b.img : "";
    const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
    if (img) await st.put("bugi:" + id, img);
    await st.put("bug:" + id, { id, t: now, acc: a.id, nm: a.nm || "", fid: String(b.fid || "").replace(/\D/g, "").slice(0, 8), txt: txt2, inf, img: img ? 1 : 0, s: "new" });
    a.rpd.n++;
    await st.put("a:" + a.id, a);
    return J({ ok: 1, left: 3 - a.rpd.n });
  }
  if (action === "prof") {
    let id = "";
    if (/^\d{8}$/.test(String(b.fid || ""))) id = await st.get("fx:" + b.fid) || "";
    else if (/^[0-9a-f]{16}$/.test(String(b.pk || ""))) id = await st.get("px:" + b.pk) || "";
    const t = id ? await st.get("a:" + id) : null;
    if (!t) return J({ err: "none" }, 404);
    let pr = {};
    try {
      pr = JSON.parse(t.p && t.p["ss-prof"] || "{}");
    } catch (e) {
    }
    const eq = /* @__PURE__ */ __name((o) => o && o.eq != null ? String(o.eq) : "0", "eq"), gr = pr.gr || {};
    let cl = null;
    if (t.cl) {
      const c = await st.get("cl:" + t.cl);
      if (c) cl = { n: c.n, em: c.em };
    }
    return J({ prof: {
      nm: ngSafe(t.nm || pr.name || ""),
      lv: pr.lv | 0,
      lp: pr.lp | 0,
      rt: t.rt || 0,
      rw: t.rw | 0,
      rl: t.rl | 0,
      ch: pr.ch && pr.ch.eq || "sausage",
      rk: eq(pr.rk),
      sh: eq(gr.sh),
      gt: eq(gr.gt),
      hd: eq(gr.hd),
      tech: Array.isArray(pr.tech) ? String(pr.tech[0] || "") : "",
      cl,
      me: t.id === a.id ? 1 : 0
    } });
  }
  if (action === "urpt") {
    const d = jstDay(now);
    if (!a.urd || a.urd.d !== d) a.urd = { d, n: 0 };
    if (a.urd.n >= 10) return J({ err: "limit" }, 429);
    const onm = String(b.onm || "").replace(/[\u0000-\u001f<>]/g, "").slice(0, 20), oid = String(b.oid || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20), why = String(b.why || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, 300);
    if (!onm && !oid) return J({ err: "bad" }, 400);
    const rid2 = now.toString(36) + Math.random().toString(36).slice(2, 6);
    await st.put("bug:" + rid2, { id: rid2, t: now, acc: a.id, nm: a.nm || "", fid: "", txt: "\u3010\u901A\u5831\uFF1A\u5BFE\u6226\u76F8\u624B\u3011\u300C" + onm + "\u300D" + (oid ? "\uFF08" + oid + "\uFF09" : "") + (why ? "\uFF1A" + why : ""), inf: JSON.stringify({ kind: "op", oid, onm }), img: 0, s: "new" });
    a.urd.n++;
    await st.put("a:" + a.id, a);
    return J({ ok: 1 });
  }
  if (action === "adel") {
    if (a.cl) {
      const c = await st.get("cl:" + a.cl);
      if (c && Array.isArray(c.mem)) {
        const me = c.mem.find((m) => m.id === a.id);
        c.mem = c.mem.filter((m) => m.id !== a.id);
        const I = await st.get("clidx") || {};
        if (!c.mem.length) {
          await st.delete("cl:" + c.id);
          await st.delete("clc:" + c.id);
          delete I[c.id];
        } else {
          if (me && me.r === 2) {
            const nx = c.mem.filter((m) => m.r === 1).sort((x, y) => x.t - y.t)[0] || c.mem.slice().sort((x, y) => x.t - y.t)[0];
            nx.r = 2;
          }
          await st.put("cl:" + c.id, c);
          if (I[c.id]) I[c.id][1] = c.mem.length;
        }
        await st.put("clidx", I);
      }
    }
    for (const k of ["lb:", "lbd:"]) {
      const lk = k + seaN(now), lb = await st.get(lk);
      if (lb && lb[a.id]) {
        delete lb[a.id];
        await st.put(lk, lb);
      }
    }
    if (a.code) await st.delete("c:" + a.code);
    if ((a.spent | 0) > 0 || (a.log || []).length) await st.put("del:" + a.id, { t: now, made: a.t || 0, spent: a.spent | 0, log: a.log || [] });
    if (a.g) await st.delete("g:" + a.g);
    for (const k of ["bk:", "pv:", "svy:", "a:"]) await st.delete(k + a.id);
    return J({ ok: 1 });
  }
  if (action === "bk") {
    const p = b.p;
    if (!p || typeof p !== "object" || JSON.stringify(p).length > 32e3) return J({ err: "bad" }, 400);
    await st.put("bk:" + a.id, { p, t: now, dv: String(b.dv || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16), why: String(b.why || "").slice(0, 20) });
    return J({ ok: 1 });
  }
  if (action === "code") {
    const pw = String(b.pw || "");
    if (pw.length < 4 || pw.length > 32) return J({ err: "pw" }, 400);
    if (a.code) await st.delete("c:" + a.code);
    let code;
    do {
      code = rnd(10, CODE_A);
    } while (await st.get("c:" + code));
    await st.put("c:" + code, { id: a.id, ph: await sha(code + ":" + pw), t: now });
    a.code = code;
    await st.put("a:" + a.id, a);
    return J({ code });
  }
  if (action === "nm_set") {
    const nm = String(b.nm || "").replace(/[<>&"'\n\r]/g, "").trim().slice(0, 12);
    if (!nm || ngBad(nm)) return J({ err: "name" }, 400);
    if (await pnTaken(st, a, nm)) return J({ err: "taken" }, 409);
    await pnReg(st, a, nm, b.fid);
    a.nm = nm;
    await st.put("a:" + a.id, a);
    return J({ ok: 1, nm });
  }
  if (action === "age") {
    if (a.age) return J(view(a, now, CC));
    if (!LIMIT[b.band]) return J({ err: "bad" }, 400);
    a.age = b.band;
    return put();
  }
  if (action.startsWith("cl_")) {
    const cs = /* @__PURE__ */ __name((v, n) => String(v || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n), "cs");
    const nm = ngSafe(cs(b.nm, 12)) || "NONAME", myFid = String(b.fid || "").replace(/\D/g, "").slice(0, 8), ch = cs(b.ch, 12) || "sausage";
    const emOk = /* @__PURE__ */ __name((e) => {
      e = e || {};
      const f = /* @__PURE__ */ __name((v, n) => Math.abs(v | 0) % n, "f");
      return { sh: f(e.sh, 6), pt: f(e.pt, 6), c1: f(e.c1, 12), c2: f(e.c2, 12), c3: e.c3 == null ? 9 : f(e.c3, 12), e: f(e.e, 24) };
    }, "emOk");
    const CMAX = 30, COST = 30;
    const score = /* @__PURE__ */ __name((c2) => c2.mem.map((m) => m.rt | 0).sort((x, y) => y - x).slice(0, 10).reduce((t, x) => t + x, 0), "score");
    const saveC = /* @__PURE__ */ __name(async (c2) => {
      c2.rs = score(c2);
      await st.put("cl:" + c2.id, c2);
      const I = await st.get("clidx") || {};
      I[c2.id] = [c2.n, c2.mem.length, c2.jm, c2.em, c2.rs, c2.rq | 0];
      await st.put("clidx", I);
    }, "saveC");
    const dropC = /* @__PURE__ */ __name(async (c2) => {
      await st.delete("cl:" + c2.id);
      await st.delete("clc:" + c2.id);
      const I = await st.get("clidx") || {};
      delete I[c2.id];
      await st.put("clidx", I);
    }, "dropC");
    let c = a.cl ? await st.get("cl:" + a.cl) : null;
    if (a.cl && (!c || !c.mem.some((m) => m.id === a.id))) {
      delete a.cl;
      c = null;
      await st.put("a:" + a.id, a);
    }
    const me = c ? c.mem.find((m) => m.id === a.id) : null, role = me ? me.r : -1;
    const out = /* @__PURE__ */ __name((x, extra) => J({ ...extra || {}, gem: a.gem | 0, clan: x ? {
      id: x.id,
      n: x.n,
      em: x.em,
      jm: x.jm,
      rs: x.rs | 0,
      ds: x.ds || "",
      ic: role >= 0.5 ? x.ic : "",
      r: role,
      rq: x.rq | 0,
      pin: x.pin || null,
      mem: x.mem.map((m) => {
        const v = m.fid && PRES.get(m.fid);
        return { k: m.k, nm: m.nm, r: m.r, rt: m.rt | 0, ch: m.ch, fid: m.fid || "", me: m.id === a.id ? 1 : 0, on: v && now - v[0] < 75 ? v[1] : "off", ls: m.id === a.id ? now : m.ls | 0 || m.t | 0 };
      }),
      req: role >= 0.5 ? (x.req || []).map((q) => ({ k: q.k, nm: q.nm, rt: q.rt | 0 })) : []
    } : null }), "out");
    const mk = /* @__PURE__ */ __name(() => ({ id: a.id, k: rnd(6, ID_A), nm, r: 0, rt: a.rt || RT0, ch, fid: myFid, t: now }), "mk");
    const invGet = /* @__PURE__ */ __name(async (f) => f.length === 8 ? (await st.get("cli:" + f) || []).filter((x) => now - x.t < 7 * 86400) : [], "invGet");
    if (action === "cl_me") {
      if (c && me && (me.nm !== nm || me.rt !== (a.rt || RT0) || me.ch !== ch || myFid && me.fid !== myFid)) {
        me.nm = nm;
        me.rt = a.rt || RT0;
        me.ch = ch;
        if (myFid) me.fid = myFid;
        me.ls = now;
        await saveC(c);
      } else if (c && me && now - (me.ls | 0) > 900) {
        me.ls = now;
        await st.put("cl:" + c.id, c);
      }
      const cr = a.cwr, got = await cwClaim(st, a, now);
      if (a.cwr !== cr) await st.put("a:" + a.id, a);
      let war = null, wm = null, wk = null;
      if (c) {
        const WT = await st.get("clk:" + clWkId(now) + ":" + c.id) || {};
        wk = {};
        for (const m of c.mem) if (WT[m.id]) wk[m.k] = WT[m.id];
        const W = cwInfo(now);
        war = { nw: now, st: W.st, en: W.st + 2 * 86400, nx: W.st + 7 * 86400, on: W.on ? 1 : 0, cap: CW_CAP, gem: CW_GEM, min: CW_MIN };
        const P = W.on ? await cwPair(st, W.wk, now, 1) : await st.get("cwp:" + W.wk) || {}, op = P[c.id];
        if (op) {
          const T = await cwTally(st, W.wk, c.id), O = await cwTally(st, W.wk, op[0]), oc = await st.get("cl:" + op[0]);
          war.op = { n: oc ? oc.n : op[1], em: oc ? oc.em : op[2], rs: oc ? oc.rs | 0 : op[3] };
          war.s = cwSum(T);
          war.os = cwSum(O);
          war.p = cwCnt(T);
          war.op2 = cwCnt(O);
          war.w = cwRes(T, O);
          wm = {};
          for (const m of c.mem) if (T[m.id]) wm[m.k] = T[m.id];
          war.my = a.cww && a.cww.wk === W.wk ? a.cww.cid === c.id ? a.cww.n : -1 : 0;
        }
      }
      return out(c, { q: a.clq || "", war, wm, wk, cwg: got, inv: (await invGet(myFid)).filter((x) => !c || x.cid !== c.id).map((x) => ({ cid: x.cid, n: x.n, em: x.em, by: x.by, msg: x.msg || "" })) });
    }
    if (action === "cl_list") {
      const I = await st.get("clidx") || {}, q = cs(b.q, 12).toLowerCase();
      let L = Object.entries(I).map(([id, v]) => ({ id, n: v[0], c: v[1], jm: v[2], em: v[3], rs: v[4] | 0, rq: v[5] | 0 }));
      L.sort((x, y) => y.rs - x.rs || y.c - x.c);
      const my = c ? L.findIndex((x) => x.id === c.id) + 1 : 0;
      if (b.rk) return J({ list: L.slice(0, 100).map((x, i) => ({ ...x, i: i + 1, me: c && x.id === c.id ? 1 : 0 })), n: L.length, my, mine: my > 100 ? { ...L[my - 1], i: my, me: 1 } : null });
      if (q) L = L.filter((x) => x.n.toLowerCase().includes(q));
      return J({ list: L.slice(0, 50), n: L.length, my });
    }
    if (action === "cl_info") {
      const t = await st.get("cl:" + String(b.cid || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 12));
      if (!t) return J({ err: "none" }, 404);
      const I = await st.get("clidx") || {}, rk = Object.entries(I).sort((x, y) => (y[1][4] | 0) - (x[1][4] | 0) || (y[1][1] | 0) - (x[1][1] | 0)).findIndex((x) => x[0] === t.id) + 1;
      return J({ info: {
        id: t.id,
        n: t.n,
        em: t.em,
        jm: t.jm,
        rs: t.rs | 0,
        ds: t.ds || "",
        rq: t.rq | 0,
        c: t.mem.length,
        rk,
        mine: c && c.id === t.id ? 1 : 0,
        t: t.t | 0,
        mem: (await Promise.all(t.mem.map(async (m) => ({ nm: m.nm, r: m.r, rt: m.rt | 0, ch: m.ch, pk: m.id ? await pkOf(st, m.id) : "" })))).sort((x, y) => y.rt - x.rt)
      } });
    }
    if (action === "cl_new") {
      if (c) return J({ err: "in" }, 409);
      const n = cs(b.name, 12);
      if (n.length < 2 || ngBad(n)) return J({ err: "name" }, 400);
      const I = await st.get("clidx") || {};
      if (Object.values(I).some((v) => v[0].toLowerCase() === n.toLowerCase())) return J({ err: "taken" }, 409);
      if ((a.gem | 0) < COST) return J({ err: "gem", need: COST - (a.gem | 0) }, 402);
      let id;
      do {
        id = rnd(8, ID_A);
      } while (await st.get("cl:" + id));
      const m = mk();
      m.r = 2;
      const ds = cs(b.ds, 100);
      if (ngBad(ds)) return J({ err: "ds" }, 400);
      c = { id, n, em: emOk(b.em), jm: Math.abs(b.jm | 0) % 3, ds, ic: rnd(6, CODE_A), mem: [m], req: [], t: now };
      a.gem -= COST;
      a.cl = id;
      delete a.clq;
      await st.put("a:" + a.id, a);
      await saveC(c);
      return J({ gem: a.gem | 0, clan: { id: c.id, n: c.n, em: c.em, jm: c.jm, rs: c.rs, ds: c.ds, ic: c.ic, r: 2, mem: [{ k: m.k, nm, r: 2, rt: m.rt, ch, fid: myFid, me: 1, on: "on" }], req: [] } });
    }
    if (action === "cl_join") {
      if (c && b.sw && b.inv && b.cid && String(b.cid) !== c.id) {
        const t0 = await st.get("cl:" + String(b.cid).slice(0, 12));
        if (!t0) return J({ err: "none" }, 404);
        if (t0.mem.length >= CMAX) return J({ err: "full" }, 409);
        if (!(await invGet(myFid)).some((x) => x.cid === t0.id)) return J({ err: "invite" }, 403);
        c.mem = c.mem.filter((m) => m.id !== a.id);
        delete a.cl;
        if (!c.mem.length) await dropC(c);
        else {
          if (role === 2) {
            const nx = c.mem.filter((m) => m.r === 1).sort((x, y) => x.t - y.t)[0] || c.mem.slice().sort((x, y) => x.t - y.t)[0];
            nx.r = 2;
          }
          await saveC(c);
        }
        c = null;
      }
      if (c) return J({ err: "in" }, 409);
      let t = b.cid ? await st.get("cl:" + String(b.cid).slice(0, 12)) : null;
      const code = cs(b.ic, 8).toUpperCase();
      if (!t && code) {
        const I = await st.get("clidx") || {};
        for (const id of Object.keys(I)) {
          const x = await st.get("cl:" + id);
          if (x && x.ic === code) {
            t = x;
            break;
          }
        }
      }
      if (!t) return J({ err: "none" }, 404);
      if (t.mem.length >= CMAX) return J({ err: "full" }, 409);
      const IV = b.inv ? await invGet(myFid) : [], byInv = IV.some((x) => x.cid === t.id);
      const byCode = code && t.ic === code || byInv;
      if (t.jm === 2 && !byCode) return J({ err: "invite" }, 403);
      if ((t.rq | 0) > (a.rt || RT0) && !byCode) return J({ err: "rq", rq: t.rq | 0 }, 403);
      if (t.jm === 1 && !byCode) {
        t.req = (t.req || []).filter((q) => q.id !== a.id && now - q.t < 14 * 86400).slice(-29);
        t.req.push({ id: a.id, k: rnd(6, ID_A), nm, rt: a.rt || RT0, ch, fid: myFid, t: now });
        await st.put("cl:" + t.id, t);
        a.clq = t.id;
        await st.put("a:" + a.id, a);
        return J({ req: 1 });
      }
      t.mem.push(mk());
      t.req = (t.req || []).filter((q) => q.id !== a.id);
      a.cl = t.id;
      delete a.clq;
      await st.put("a:" + a.id, a);
      await saveC(t);
      if (myFid.length === 8) await st.delete("cli:" + myFid);
      c = t;
      return J({ ok: 1 });
    }
    if (action === "cl_invno") {
      if (myFid.length !== 8) return J({ ok: 1 });
      const L = (await invGet(myFid)).filter((x) => x.cid !== String(b.cid || ""));
      if (L.length) await st.put("cli:" + myFid, L);
      else await st.delete("cli:" + myFid);
      return J({ ok: 1 });
    }
    if (!c) return J({ err: "noclan" }, 404);
    if (action === "cl_inv") {
      if (c.jm !== 0 && role < 0.5) return J({ err: "role" }, 403);
      const to = String(b.to || "").replace(/\D/g, "");
      if (to.length !== 8 || to === myFid) return J({ err: "fid" }, 400);
      if (c.mem.some((m) => m.fid === to)) return J({ err: "in" }, 409);
      if (c.mem.length >= CMAX) return J({ err: "full" }, 409);
      if (a.civT && now - a.civT < 2) return J({ err: "fast" }, 429);
      a.civT = now;
      await st.put("a:" + a.id, a);
      const L = (await invGet(to)).filter((x) => x.cid !== c.id).slice(-9);
      const msg = cs(b.msg, 60);
      L.push({ cid: c.id, n: c.n, em: c.em, by: nm, t: now, msg: ngBad(msg) ? "" : msg });
      await st.put("cli:" + to, L);
      return J({ ok: 1 });
    }
    if (action === "cl_leave") {
      c.mem = c.mem.filter((m) => m.id !== a.id);
      delete a.cl;
      await st.put("a:" + a.id, a);
      if (!c.mem.length) {
        await dropC(c);
        return J({ ok: 1 });
      }
      if (role === 2) {
        const nx = c.mem.filter((m) => m.r === 1).sort((x, y) => x.t - y.t)[0] || c.mem.slice().sort((x, y) => x.t - y.t)[0];
        nx.r = 2;
      }
      await saveC(c);
      return J({ ok: 1 });
    }
    if (action === "cl_ok") {
      if (role < 0.5) return J({ err: "role" }, 403);
      const q = (c.req || []).find((x) => x.k === String(b.k || ""));
      if (!q) return out(c);
      c.req = c.req.filter((x) => x !== q);
      const t = await st.get("a:" + q.id);
      if (b.ok && t && !t.cl && c.mem.length < CMAX) {
        c.mem.push({ id: q.id, k: q.k, nm: q.nm, r: 0, rt: q.rt, ch: q.ch, fid: q.fid, t: now });
        t.cl = c.id;
        delete t.clq;
        await st.put("a:" + t.id, t);
      } else if (t && t.clq === c.id) {
        delete t.clq;
        await st.put("a:" + t.id, t);
      }
      await saveC(c);
      return out(c);
    }
    if (action === "cl_kick" || action === "cl_role") {
      const m = c.mem.find((x) => x.k === String(b.k || ""));
      if (!m || m.id === a.id) return out(c);
      if (action === "cl_kick") {
        if (role < 0.5 || m.r >= role) return J({ err: "role" }, 403);
        c.mem = c.mem.filter((x) => x !== m);
        const t = await st.get("a:" + m.id);
        if (t && t.cl === c.id) {
          delete t.cl;
          await st.put("a:" + t.id, t);
        }
      } else {
        const nr = +b.r === 1 ? 1 : +b.r === 0.5 ? 0.5 : 0;
        if (role < 1 || m.r >= role || nr >= role || (nr === 1 || m.r === 1) && role !== 2) return J({ err: "role" }, 403);
        if (nr === 0.5 && c.mem.filter((x) => x !== m && x.r === 0.5).length >= 5) return J({ err: "kmax" }, 409);
        m.r = nr;
      }
      await saveC(c);
      return out(c);
    }
    if (action === "cl_set") {
      if (role !== 2) return J({ err: "role" }, 403);
      if (b.ds != null) {
        const ds = cs(b.ds, 100);
        if (ngBad(ds)) return J({ err: "ds" }, 400);
        c.ds = ds;
      }
      if (b.jm != null) c.jm = Math.abs(b.jm | 0) % 3;
      if (b.em) c.em = emOk(b.em);
      if (b.rq != null) c.rq = Math.max(0, Math.min(3e3, Math.round((b.rq | 0) / 50) * 50));
      await saveC(c);
      return out(c);
    }
    if (action === "cl_say" || action === "cl_chat" || action === "cl_rep" || action === "cl_cx" || action === "cl_pin" || action === "cl_del") {
      let L = await st.get("clc:" + c.id) || [];
      if (action === "cl_say") {
        let cd = null;
        const ck = b.c && String(b.c.k || "");
        if (ck === "bs" || ck === "bd") {
          const rm = String(b.c.rm || "");
          if (!/^\d{4}$/.test(rm)) return J({ err: "bad" }, 400);
          cd = { k: ck, rm, f: myFid };
        } else if (ck === "pt") {
          if (myFid.length !== 8) return J({ err: "fid" }, 400);
          cd = { k: "pt", f: myFid };
        } else if (ck === "st") {
          const n = b.c.n | 0;
          if (n < 0 || n > 15) return J({ err: "bad" }, 400);
          cd = { k: "st", n };
        }
        const t = cd ? "" : cs(b.m, 60);
        if (!cd && !t) return J({ err: "empty" }, 400);
        if (now - (a.cst | 0) < 2) return J({ err: "fast" }, 429);
        a.cst = now;
        await st.put("a:" + a.id, a);
        if (cd && cd.k !== "st") {
          for (const x of L) if (x.k === me.k && x.c && x.c.k !== "st" && !x.c.x) x.c.x = 1;
        }
        const sq = Math.max(L.length ? L[L.length - 1].i : 0, await st.get("clcn:" + c.id) | 0) + 1;
        await st.put("clcn:" + c.id, sq);
        const e = { i: sq, t: now, k: me.k, nm, m: ngBad(t) ? "\uFF0A\uFF0A\uFF0A" : t };
        if (cd) e.c = cd;
        L.push(e);
        L = L.slice(-100);
        await st.put("clc:" + c.id, L);
      }
      if (action === "cl_cx") {
        let ch2 = 0;
        for (const x of L) if (x.k === me.k && x.c && x.c.k !== "st" && !x.c.x) {
          x.c.x = b.go ? 2 : 1;
          ch2 = 1;
        }
        if (ch2) await st.put("clc:" + c.id, L);
        return J({ ok: 1 });
      }
      if (action === "cl_del") {
        const x = L.find((v) => v.i === (b.i | 0));
        if (!x) return J({ err: "none" }, 404);
        if (x.k !== me.k && role < 1) return J({ err: "role" }, 403);
        L = L.filter((v) => v !== x);
        await st.put("clc:" + c.id, L);
        const D = (await st.get("clcd:" + c.id) || []).filter((v) => now - v[1] < 1800).slice(-60);
        D.push([x.i, now]);
        await st.put("clcd:" + c.id, D);
        return J({ ok: 1 });
      }
      if (action === "cl_pin") {
        if (role < 1) return J({ err: "role" }, 403);
        if (!(b.i | 0)) delete c.pin;
        else {
          const x = L.find((v) => v.i === (b.i | 0));
          if (!x || !x.m) return J({ err: "none" }, 404);
          c.pin = { nm: x.nm, m: x.m, t: now };
        }
        await st.put("cl:" + c.id, c);
        return out(c);
      }
      if (action === "cl_rep") {
        const x = L.find((v) => v.i === (b.i | 0));
        if (!x) return J({ err: "none" }, 404);
        const R = await st.get("clrep") || [];
        R.push({ t: now, cid: c.id, cn: c.n, by: a.id, k: x.k, nm: x.nm, m: x.m, mt: x.t });
        await st.put("clrep", R.slice(-300));
        const rid2 = now.toString(36) + Math.random().toString(36).slice(2, 6);
        await st.put("bug:" + rid2, { id: rid2, t: now, acc: a.id, nm: a.nm || "", fid: "", txt: "\u3010\u901A\u5831\uFF1A\u30AF\u30E9\u30F3\u306E\u30C1\u30E3\u30C3\u30C8\u3011\u30AF\u30E9\u30F3\u300C" + c.n + "\u300D\u3067\u300C" + (x.nm || "") + "\u300D\u304C\u66F8\u3044\u305F\uFF1A" + String(x.m || "\uFF08\u5B9A\u578B\u6587\u30FB\u672D\uFF09").slice(0, 200), inf: JSON.stringify({ kind: "chat", cid: c.id, k: x.k, i: x.i }), img: 0, s: "new" });
        return J({ ok: 1 });
      }
      const since = b.since | 0, DL = (await st.get("clcd:" + c.id) || []).filter((v) => now - v[1] < 1800).map((v) => v[0]);
      const NL = L.filter((x) => x.i > since), UH = await Promise.all(NL.map((x) => sha("u:" + x.k)));
      return J({ now, chat: NL.map((x, n) => ({ i: x.i, t: x.t, nm: x.nm, m: x.m, me: x.k === me.k ? 1 : 0, u: UH[n].slice(0, 12), ...x.c ? { c: x.c } : {} })), cx: L.filter((x) => x.c && x.c.x && x.i <= since && now - x.t < 1200).map((x) => [x.i, x.c.x]), del: DL });
    }
    return J({ err: "bad" }, 400);
  }
  if (action === "sq") {
    if (b.x) {
      SQ.delete(a.id);
      SQM.delete(a.id);
      return J({ ok: 1 });
    }
    if ((b.v | 0) < 2) return J({ err: "old" }, 426);
    for (const [k, v] of SQM) if (now - v.t > 60) SQM.delete(k);
    for (const [k, v] of SQT) if (now - v.t > 40) SQT.delete(k);
    const got = SQM.get(a.id);
    if (got) {
      SQM.delete(a.id);
      return J({ m: { code: got.code, host: got.host } });
    }
    for (const [k, v] of SQ) if (now - v.t > 8) SQ.delete(k);
    const t0 = (SQT.get(a.id) || {}).t0 || now;
    SQT.set(a.id, { t0, t: now });
    const me = { id: a.id, rt: a.rt || RT0, t: now, t0 };
    SQ.set(a.id, me);
    const cand = [];
    for (const v of SQ.values()) {
      if (v.id === a.id) continue;
      const w = Math.max(now - me.t0, now - v.t0), d = Math.abs(v.rt - me.rt);
      if (w < 12 && d > 120 + 80 * w) continue;
      cand.push([d, v, w]);
    }
    cand.sort((x, y) => x[0] - y[0]);
    const best = cand[0] || null;
    if (best) {
      const o = best[1], code = "s" + rnd(9, ID_A).toLowerCase();
      SQ.delete(a.id);
      SQ.delete(o.id);
      SQT.delete(a.id);
      SQT.delete(o.id);
      SQM.set(o.id, { code, host: 0, t: now });
      return J({ m: { code, host: 1 } });
    }
    return J({ w: SQ.size });
  }
  if (action === "dq") {
    const g = String(b.g || a.id).replace(/[^A-Za-z0-9]/g, "").slice(0, 20) || a.id, gn = b.gn === 2 ? 2 : 1;
    const nmq = ngSafe(String(b.nm || "").replace(/[<>&"'\n\r]/g, "").slice(0, 12)) || "NONAME";
    if (b.x) {
      DQ.delete(a.id);
      return J({ ok: 1 });
    }
    for (const [k, v] of DQM) if (now - v.t > 90) DQM.delete(k);
    const got = DQM.get(a.id);
    if (got) {
      DQM.delete(a.id);
      return J({ m: got });
    }
    for (const [k, v] of DQ) if (now - v.t > 8) DQ.delete(k);
    const prev = DQ.get(a.id);
    DQ.set(a.id, { id: a.id, g, gn, rt: a.drt || RT0, nm: nmq, t: now, t0: prev && prev.g === g ? prev.t0 : now });
    const G = /* @__PURE__ */ new Map();
    for (const v of DQ.values()) {
      if (!G.has(v.g)) G.set(v.g, []);
      G.get(v.g).push(v);
    }
    const teams = [], solo = [];
    for (const L of G.values()) {
      const n = L[0].gn;
      if (L.length === n && L.every((x) => x.gn === n)) {
        if (n === 2) teams.push(L);
        else solo.push(L[0]);
      }
    }
    solo.sort((x, y) => x.t0 - y.t0);
    for (let i = 0; i + 1 < solo.length; i += 2) teams.push([solo[i], solo[i + 1]]);
    const avg = /* @__PURE__ */ __name((T) => (T[0].rt + T[1].rt) / 2, "avg");
    let best = null;
    for (let i = 0; i < teams.length; i++) for (let j = i + 1; j < teams.length; j++) {
      const d = Math.abs(avg(teams[i]) - avg(teams[j]));
      if (!best || d < best[0]) best = [d, teams[i], teams[j]];
    }
    if (best) {
      const [, A, B] = best, code = "q" + rnd(9, ID_A).toLowerCase(), seat = [[A[0], 0], [B[0], 1], [A[1], 2], [B[1], 3]], r = [null, null, null, null];
      for (const [x, q] of seat) r[q] = x.nm;
      await st.put("dqx:" + code, { A: A.map((x) => x.id), B: B.map((x) => x.id), t: now, rp: {}, pt: [A[0].gn === 2 && A[0].g === A[1].g ? 1 : 0, B[0].gn === 2 && B[0].g === B[1].g ? 1 : 0] });
      for (const [x, q] of seat) {
        DQ.delete(x.id);
        DQM.set(x.id, { code, seat: q, r, t: now });
      }
      const me = DQM.get(a.id);
      if (me) {
        DQM.delete(a.id);
        return J({ m: me });
      }
    }
    return J({ w: DQ.size });
  }
  if (action === "rate2") {
    const code = String(b.code || "").replace(/[^a-z0-9]/g, "").slice(0, 12), x = code && await st.get("dqx:" + code);
    if (!x || now - x.t > 3 * 3600) return J({ err: "bad" }, 400);
    const side = x.A.includes(a.id) ? "A" : x.B.includes(a.id) ? "B" : "";
    if (!side) return J({ err: "bad" }, 400);
    a.nm = ngSafe(String(b.nm || "").replace(/[<>&"'\n\r]/g, "").slice(0, 12));
    if (/^[a-z]{2,10}$/.test(String(b.ch || ""))) a.ch = String(b.ch);
    if (x.done) {
      await st.put("a:" + a.id, a);
      return J({ ...view(a, now, CC), d: (x.d || {})[a.id] | 0 });
    }
    if (x.rp[a.id] == null) x.rp[a.id] = b.win ? 1 : 0;
    const ra = x.A.map((i) => x.rp[i]).filter((v) => v != null), rb = x.B.map((i) => x.rp[i]).filter((v) => v != null);
    const aw = ra.length ? ra[0] : null, bw = rb.length ? rb[0] : null;
    if (aw == null || bw == null) {
      await st.put("dqx:" + code, x);
      await st.put("a:" + a.id, a);
      return J({ ...view(a, now, CC), wait: 1 });
    }
    if (aw === bw || ra.some((v) => v !== aw) || rb.some((v) => v !== bw)) {
      x.done = 1;
      x.bad = 1;
      await st.put("dqx:" + code, x);
      await st.put("a:" + a.id, a);
      return J({ err: "mismatch", ...view(a, now, CC) }, 409);
    }
    const ids = [...x.A, ...x.B], acc = {};
    for (const i of ids) {
      const o = i === a.id ? a : await st.get("a:" + i);
      if (o) {
        if (o !== a) season(o, now);
        acc[i] = o;
      }
    }
    const W = aw ? x.A : x.B, L = aw ? x.B : x.A, tr = /* @__PURE__ */ __name((T) => T.reduce((t, i) => t + (acc[i] && acc[i].drt || RT0), 0) / T.length, "tr");
    const d = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (tr(L) - tr(W)) / 400)))));
    x.d = {};
    const lk = "lbd:" + seaN(now), lb = await st.get(lk) || {};
    for (const i of W) {
      const o = acc[i];
      if (!o) continue;
      o.drt = (o.drt || RT0) + d;
      o.drw = (o.drw | 0) + 1;
      x.d[i] = d;
      await cwWin(st, o, now);
    }
    for (const i of L) {
      const o = acc[i];
      if (!o) continue;
      o.drt = Math.max(0, (o.drt || RT0) - d);
      o.drl = (o.drl | 0) + 1;
      x.d[i] = -d;
    }
    for (const o of Object.values(acc)) {
      lb[o.id] = [o.drt, o.nm || "", o.ch || "", o.drw | 0, o.drl | 0];
      await st.put("a:" + o.id, o);
    }
    const ks = Object.keys(lb);
    if (ks.length > 1600) {
      ks.sort((p, q) => lb[q][0] - lb[p][0]).slice(1500).forEach((k) => delete lb[k]);
    }
    const PT = x.pt || [0, 0], wP = aw ? PT[0] : PT[1], lP = aw ? PT[1] : PT[0];
    if (wP || lP) {
      const pk = "lbp:" + seaN(now), pl = await st.get(pk) || {}, pid = /* @__PURE__ */ __name((T) => T.slice().sort().join("+"), "pid"), pr = /* @__PURE__ */ __name((T, isP) => isP && pl[pid(T)] ? pl[pid(T)][0] : isP ? RT0 : tr(T), "pr");
      const sw = pr(W, wP), sl = pr(L, lP), dp = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (sl - sw) / 400)))));
      const up = /* @__PURE__ */ __name((T, dv, win) => {
        const k = pid(T), [i1, i2] = T.slice().sort(), o1 = acc[i1], o2 = acc[i2], v = pl[k] || [RT0, "", "", "", "", 0, 0];
        pl[k] = [Math.max(0, v[0] + dv), o1 && o1.nm || v[1], o2 && o2.nm || v[2], o1 && o1.ch || v[3], o2 && o2.ch || v[4], v[5] + (win ? 1 : 0), v[6] + (win ? 0 : 1)];
      }, "up");
      if (wP) up(W, dp, 1);
      if (lP) up(L, -dp, 0);
      const pks = Object.keys(pl);
      if (pks.length > 900) pks.sort((p, q) => pl[q][0] - pl[p][0]).slice(800).forEach((k) => delete pl[k]);
      await st.put(pk, pl);
    }
    await st.put(lk, lb);
    x.done = 1;
    await st.put("dqx:" + code, x);
    return J({ ...view(a, now, CC), d: x.d[a.id] | 0 });
  }
  if (action === "link") {
    const pk = String(b.pack || ""), P = SS_PACKS[pk];
    if (!P || !SS_LINKS[pk] || NO_SELL.includes(CC)) return J({ err: "not ready" }, 503);
    if (!a.age) return J({ err: "age" }, 400);
    const sea = seaOn(CC) && SS_SEA[pk], yen = sea ? Math.round(P.yen / 2) : P.yen;
    const used = (a.mon && a.mon[jstMon(now)]) | 0;
    if (used + yen > LIMIT[a.age]) return J({ err: "limit", left: Math.max(0, LIMIT[a.age] - used) }, 403);
    if (P.sub && a.pass && a.pass.end > now && a.pass.st !== "canceled") return J({ err: "already" }, 409);
    if (P.bpu && a.bpu === seaN(now)) return J({ err: "already" }, 409);
    return J({ url: (sea || SS_LINKS[pk]) + "?client_reference_id=" + a.id });
  }
  if (action === "buy") {
    const kind = String(b.kind || ""), k = String(b.k ?? "");
    let cost = 0;
    if (kind === "of") {
      const o = offers(jstDay(now))[b.k | 0];
      if (!o || o.cur !== "gem") return J({ err: "bad" }, 400);
      if (a.gear && a.gear[o.kind] && a.gear[o.kind].includes(o.id)) return J({ err: "have" }, 409);
      if ((a.gem | 0) < o.price) return J({ err: "gem", need: o.price - (a.gem | 0) }, 402);
      a.gem -= o.price;
      a.gear = a.gear || {};
      (a.gear[o.kind] = a.gear[o.kind] || []).push(o.id);
      return put();
    }
    if (kind === "ch") {
      if (!CHARS.includes(k)) return J({ err: "bad" }, 400);
      if (CH_SOON.includes(k)) return J({ err: "soon" }, 403);
      if ((a.chars || []).includes(k)) return J({ err: "have" }, 409);
      if (b.tk) {
        if ((a.cht | 0) < 1) return J({ err: "tk" }, 402);
        a.cht = (a.cht | 0) - 1;
        (a.chars = a.chars || []).push(k);
        return put();
      }
      cost = CHAR_GEM;
    } else if (SS_GEAR[kind]) {
      if (now >= GEAR_DIRECT_END) return J({ err: "ended" }, 410);
      const r = SS_GEAR[kind][k];
      if (!r) return J({ err: "bad" }, 400);
      if (a.gear && a.gear[kind] && a.gear[kind].includes(k)) return J({ err: "have" }, 409);
      cost = GEAR_GEM[r];
    } else return J({ err: "bad" }, 400);
    if ((a.gem | 0) < cost) return J({ err: "gem", need: cost - (a.gem | 0) }, 402);
    a.gem -= cost;
    if (kind === "ch") (a.chars = a.chars || []).push(k);
    else {
      a.gear = a.gear || {};
      (a.gear[kind] = a.gear[kind] || []).push(k);
    }
    return put();
  }
  if (action === "daily") {
    if (a.dDay === day) return J({ err: "done", ...view(a, now, CC) }, 409);
    const yest = jstDay(now - 86400);
    a.streak = a.dLast === yest ? (a.streak | 0) % 7 + 1 : 1;
    let g = a.streak === 7 ? 10 : 0;
    const pass = a.pass && a.pass.end > now && ["active", "trialing", "past_due"].includes(a.pass.st || "active");
    if (pass) g += 10;
    a.gem = (a.gem | 0) + g;
    a.dDay = day;
    a.dLast = day;
    const v = await put();
    const o = await v.json();
    return J({ ...o, got: g });
  }
  if (action === "mission") {
    if (a.mDay === day) return J({ err: "done" }, 409);
    a.mDay = day;
    a.gem = (a.gem | 0) + 2;
    return put();
  }
  if (action === "rank") {
    const lv = Math.min(200, Math.max(0, b.lv | 0));
    if (!a.rank) {
      a.rank = lv;
      return put();
    }
    if (lv <= a.rank) return J(view(a, now, CC));
    const n = Math.min(lv - a.rank, 3);
    a.gem = (a.gem | 0) + 10 * n;
    a.rank = lv;
    return put();
  }
  if (action === "gacha") {
    const kind = String(b.kind || ""), n = b.n === 10 ? 10 : 1, cost = n === 10 ? 400 : 40, T = SS_GEAR[kind];
    if (!T) return J({ err: "bad" }, 400);
    const useT = n === 1 && b.tk && (a.gtk | 0) > 0;
    if (!useT && (a.gem | 0) < cost) return J({ err: b.tk ? "tk" : "gem", need: cost - (a.gem | 0) }, 402);
    const by = { N: [], R: [], SR: [] };
    for (const [id, r] of Object.entries(T)) if (by[r]) by[r].push(id);
    const rnd01 = /* @__PURE__ */ __name(() => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296, "rnd01");
    const roll = /* @__PURE__ */ __name(() => {
      const x = rnd01() * 100;
      return x < 75 ? "N" : x < 96 ? "R" : "SR";
    }, "roll");
    const got = [];
    for (let i = 0; i < n; i++) {
      let r = roll();
      if (n === 10 && i === 9 && !got.some((g) => g[1] !== "N") && r === "N") r = "R";
      const L = by[r];
      got.push([L[Math.floor(rnd01() * L.length)], r]);
    }
    if (useT) a.gtk--;
    else a.gem -= cost;
    a.gear = a.gear || {};
    const have = new Set(a.gear[kind] || []);
    for (const [id] of got) have.add(id);
    a.gear[kind] = [...have];
    (a.glog = a.glog || []).push({ t: now, kind, n });
    a.glog = a.glog.slice(-50);
    const v = await put();
    const o = await v.json();
    return J({ ...o, got });
  }
  if (action === "xclaim") {
    if (a.xg) return J({ err: "done", ...view(a, now, CC) }, 409);
    if ((a.chars || []).includes("frank")) return J({ err: "have", ...view(a, now, CC) }, 409);
    const m = String(b.url || "").trim().match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,25})/);
    if (!m) return J({ err: "url" }, 400);
    const sid = m[2], sk = "xs:" + sid;
    if (await st.get(sk)) return J({ err: "used" }, 409);
    const tk = "xt:" + a.id, tr = await st.get(tk) || { n: 0, t: now };
    if (now - tr.t > 3600) {
      tr.n = 0;
      tr.t = now;
    }
    if (tr.n >= 12) return J({ err: "wait" }, 429);
    tr.n++;
    await st.put(tk, tr);
    let html = "";
    try {
      const r = await fetch("https://publish.twitter.com/oembed?omit_script=1&url=" + encodeURIComponent("https://twitter.com/" + m[1] + "/status/" + sid));
      if (r.status === 404 || r.status === 403) return J({ err: "notfound" }, 404);
      if (!r.ok) return J({ err: "xdown" }, 503);
      html = (await r.json()).html || "";
    } catch (e) {
      return J({ err: "xdown" }, 503);
    }
    const text = html.replace(/<[^>]+>/g, " ").toUpperCase();
    if (!text.includes(xCode(a.id))) return J({ err: "nocode" }, 400);
    await st.put(sk, { id: a.id, t: now });
    a.xg = 1;
    a.xurl = m[0];
    (a.chars = a.chars || []).push("frank");
    return put();
  }
  if (action === "xshare") {
    if (a.xsDay === day) return J({ err: "done", ...view(a, now, CC) }, 409);
    a.xsDay = day;
    a.gem = (a.gem | 0) + 5;
    return put();
  }
  if (action === "drrok") {
    if (a.drrew) {
      delete a.drrew;
      return put();
    }
    return J(view(a, now, CC));
  }
  if (action === "rrok") {
    if (a.rrew) {
      delete a.rrew;
      return put();
    }
    return J(view(a, now, CC));
  }
  if (action === "rstart") {
    const m = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), op = String(b.op || "").slice(0, 20);
    if (m.length < 8 || !op || op === a.id) return J({ err: "bad" }, 400);
    const k = "rf:" + m, r = await st.get(k);
    if (!r) await st.put(k, { a: a.id, op, t: now });
    else if (r.a === op && r.op === a.id && !r.b) {
      r.b = a.id;
      r.t = now;
      await st.put(k, r);
    }
    return J({ ok: 1 });
  }
  if (action === "rff") {
    const m = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), k = "rf:" + m, r = await st.get(k);
    if (!r || !r.b || r.a !== a.id && r.b !== a.id || now - r.t > 3600) return J({ err: "no" }, 404);
    if (r.v) return J({ ...view(a, now, CC), void: 1 });
    if (r.w) return J({ ...view(a, now, CC), d: r.w === a.id ? r.d : r.p === a.id ? 0 : -r.d, prot: r.p === a.id ? 1 : 0, cap: r.d ? 0 : 1 });
    const hb = RHB.get(m) || {}, stale = /* @__PURE__ */ __name((x) => !!x && now - x.t > 12, "stale"), oid = r.a === a.id ? r.b : r.a;
    const ffc = /* @__PURE__ */ __name(async (w) => {
      try {
        const fk = "ffs:" + day, f = await st.get(fk) || {};
        f[w] = (f[w] | 0) + 1;
        await st.put(fk, f);
      } catch (e) {
      }
    }, "ffc");
    {
      const me = hb[a.id] || (hb[a.id] = { t: now, g: 0 });
      me.t = now;
      if (!RHB.has(m)) RHB.set(m, hb);
    }
    let wid = a.id, lid = oid, prot = 0;
    const opCut = stale(hb[oid]) || !hb[oid] && hb[a.id] && r.c && r.c.id === a.id && now - r.c.t >= 16;
    if (!opCut) {
      if (!r.c || r.c.id !== a.id) {
        if (!r.c) {
          r.c = { id: a.id, t: now };
          await st.put(k, r);
        }
        return J({ wait: 1 });
      }
      if (now - r.c.t < 16) return J({ wait: 1 });
      const ma = hb[a.id] && hb[a.id].s ? { my: hb[a.id].s[0], op: hb[a.id].s[1], sv: hb[a.id].sv } : null, mo = hb[oid] && hb[oid].s ? { my: hb[oid].s[1], op: hb[oid].s[0], sv: hb[oid].sv ? 0 : 1 } : null;
      const mc = Array.isArray(b.sc) && b.sc.length === 2 ? { my: Math.max(0, Math.min(99, b.sc[0] | 0)), op: Math.max(0, Math.min(99, b.sc[1] | 0)), sv: b.sv ? 1 : 0 } : null;
      const sc = ma && mo ? ma.my + ma.op >= mo.my + mo.op ? ma : mo : ma || mo || mc;
      if (!sc) {
        r.v = 1;
        await st.put(k, r);
        await ffc("void_noinfo");
        return J({ ...view(a, now, CC), void: 1 });
      }
      const aw = sc.my > sc.op || sc.my === sc.op && sc.sv;
      if (!aw) {
        wid = oid;
        lid = a.id;
      }
      prot = 1;
      await ffc(sc.my === sc.op ? "score_serve" : "score");
    } else await ffc(hb[oid] ? "win_stopped" : "win_nohb");
    const o = await st.get("a:" + oid);
    if (!o) return J({ err: "no op" }, 404);
    season(o, now);
    const fpk = "rw:" + day + ":" + wid + ">" + lid, fpn = await st.get(fpk) | 0;
    await st.put(fpk, fpn + 1);
    const W_ = wid === a.id ? a : o, L_ = wid === a.id ? o : a, rw = W_.rt || RT0, rl = L_.rt || RT0;
    if (prot) {
      const pn = L_.dcp && L_.dcp.d === day ? L_.dcp.n | 0 : 0;
      if (pn >= 2) {
        prot = 0;
        await ffc("protect_over");
      } else {
        L_.dcp = { d: day, n: pn + 1 };
        await ffc("protect");
      }
    }
    const d = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (rl - rw) / 400)))));
    W_.rt = rw + d;
    if (!prot) {
      L_.rt = Math.max(0, rl - d);
      L_.rl = (L_.rl | 0) + 1;
    }
    W_.rw = (W_.rw | 0) + 1;
    await cwWin(st, W_, now);
    const lk = "lb:" + seaN(now), lb = await st.get(lk) || {};
    for (const x of [a, o]) lb[x.id] = [x.rt, x.nm || "", x.ch || "", x.rw | 0, x.rl | 0];
    const ks = Object.keys(lb);
    if (ks.length > 1600) {
      ks.sort((p, q) => lb[q][0] - lb[p][0]).slice(1500).forEach((kk) => delete lb[kk]);
    }
    await st.put(lk, lb);
    await susNote(st, day, W_, L_, fpn + 1, now);
    r.w = wid;
    r.d = d;
    if (prot) r.p = lid;
    await st.put(k, r);
    await st.put("a:" + o.id, o);
    await st.put("a:" + a.id, a);
    return J({ ...view(a, now, CC), d: wid === a.id ? d : prot ? 0 : -d, prot });
  }
  if (action === "rate") {
    const m = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), op = String(b.op || "").slice(0, 20), win = !!b.win;
    a.nm = ngSafe(String(b.nm || "").replace(/[<>&"'\n\r]/g, "").slice(0, 12));
    if (/^[a-z]{2,10}$/.test(String(b.ch || ""))) a.ch = String(b.ch);
    if (b.solo) {
      if (m.length < 8) return J({ err: "bad" }, 400);
      const sk = "rs:" + day + ":" + a.id, sn = await st.get(sk) | 0;
      if (sn >= 15) {
        await st.put("a:" + a.id, a);
        return J({ ...view(a, now, CC), d: 0, cap: 1 });
      }
      const my = a.rt || RT0, e = 1 / (1 + Math.pow(10, (RT0 - my) / 400));
      let d2 = Math.round(RK / 2 * ((win ? 1 : 0) - e));
      if (win && d2 < 1) d2 = 1;
      if (!win && d2 > -1) d2 = -1;
      a.rt = Math.max(0, my + d2);
      if (win) a.rw = (a.rw | 0) + 1;
      else a.rl = (a.rl | 0) + 1;
      if (win) await cwWin(st, a, now);
      await st.put(sk, sn + 1);
      const lk = "lb:" + seaN(now), lb = await st.get(lk) || {};
      lb[a.id] = [a.rt, a.nm || "", a.ch || "", a.rw | 0, a.rl | 0];
      const ks = Object.keys(lb);
      if (ks.length > 1600) {
        ks.sort((p, q) => lb[q][0] - lb[p][0]).slice(1500).forEach((k) => delete lb[k]);
      }
      await st.put(lk, lb);
      await st.put("a:" + a.id, a);
      return J({ ...view(a, now, CC), d: d2 });
    }
    if (m.length < 8 || !op || op === a.id) return J({ err: "bad" }, 400);
    {
      const rfx = await st.get("rf:" + m);
      if (rfx && (rfx.w || rfx.v)) return J({ ...view(a, now, CC) });
    }
    const mk = "rm:" + m, r = await st.get(mk);
    if (!r || now - r.t > 900) {
      await st.put(mk, { id: a.id, op, win, t: now });
      await st.put("a:" + a.id, a);
      return J({ ...view(a, now, CC), wait: 1 });
    }
    await st.delete(mk);
    await st.delete("rf:" + m);
    if (r.id === a.id) return J({ ...view(a, now, CC), wait: 1 });
    if (r.id !== op || r.op !== a.id || r.win === win) return J({ err: "mismatch", ...view(a, now, CC) }, 409);
    const o = await st.get("a:" + op);
    if (!o) return J({ err: "no op" }, 404);
    season(o, now);
    const pk = "rw:" + day + ":" + (win ? a.id + ">" + op : op + ">" + a.id), pn = await st.get(pk) | 0;
    let d = 0;
    if (pn < PAIR_MAX) {
      const W_ = win ? a : o, L_ = win ? o : a, rw = W_.rt || RT0, rl = L_.rt || RT0;
      d = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (rl - rw) / 400)))));
      W_.rt = rw + d;
      L_.rt = Math.max(0, rl - d);
      W_.rw = (W_.rw | 0) + 1;
      L_.rl = (L_.rl | 0) + 1;
      await cwWin(st, W_, now);
      await st.put(pk, pn + 1);
      await susNote(st, day, W_, L_, pn + 1, now);
      const lk = "lb:" + seaN(now), lb = await st.get(lk) || {};
      for (const x of [a, o]) lb[x.id] = [x.rt, x.nm || "", x.ch || "", x.rw | 0, x.rl | 0];
      const ks = Object.keys(lb);
      if (ks.length > 1600) {
        ks.sort((p, q) => lb[q][0] - lb[p][0]).slice(1500).forEach((k) => delete lb[k]);
      }
      await st.put(lk, lb);
    }
    await st.put("a:" + o.id, o);
    await st.put("a:" + a.id, a);
    return J({ ...view(a, now, CC), d: win ? d : -d, cap: pn >= PAIR_MAX ? 1 : 0 });
  }
  if (action === "lb" && b.k === "p") {
    const pl = await st.get("lbp:" + seaN(now)) || {}, all = Object.entries(pl).sort((p, q) => q[1][0] - p[1][0]);
    const i = all.findIndex((x) => x[0].split("+").includes(a.id)), off = Math.max(0, Math.min(all.length, b.off | 0));
    return J({ off, top: all.slice(off, off + 100).map(([id, v]) => ({ me: id.split("+").includes(a.id) ? 1 : 0, rt: v[0], nm: ngSafe(v[1] || ""), nm2: ngSafe(v[2] || ""), ch: v[3], ch2: v[4], w: v[5], l: v[6] })), my: i < 0 ? 0 : i + 1, n: all.length, band: [], ...view(a, now, CC) });
  }
  if (action === "lb") {
    const lb = await st.get((b.k === "d" ? "lbd:" : "lb:") + seaN(now)) || {};
    const all = Object.entries(lb).sort((p, q) => q[1][0] - p[1][0]);
    const i = all.findIndex((x) => x[0] === a.id);
    const off = Math.max(0, Math.min(all.length, b.off | 0));
    const pg = all.slice(off, off + 100), pks = await Promise.all(pg.map(([id]) => pkOf(st, id)));
    return J({ off, top: pg.map(([id, v], n) => ({ me: id === a.id ? 1 : 0, rt: v[0], nm: ngSafe(v[1] || ""), ch: v[2], w: v[3], l: v[4], pk: pks[n] })), my: i < 0 ? 0 : i + 1, n: all.length, band: RBAND, ...view(a, now, CC) });
  }
  if (action === "bpc") {
    const t = b.t | 0, row = b.row === "p" ? "p" : "f", sn = seaN(now);
    const g = row === "f" ? [10, 30].includes(t) ? 5 : t === 50 ? 50 : 0 : t === 50 ? 390 : t >= 5 && t < 50 && t % 5 === 0 ? 40 : 0;
    const tk = row === "p" && t === 42 ? 1 : 0;
    const gt = (row === "p" ? [3, 8, 13, 23, 28, 38, 43, 48] : [20, 40, 50]).includes(t) ? 1 : 0;
    const GR = row === "p" ? { 12: ["sh", "R"], 37: ["sh", "R"], 22: ["gt", "R"], 47: ["gt", "R"], 30: ["sh", "SR"] }[t] : null;
    if (t < 1 || t > 50 || !g && !tk && !gt && !GR) return J({ err: "bad" }, 400);
    if (row === "p" && a.bpu !== sn) return J({ err: "locked" }, 403);
    if (!a.bpc || a.bpc.s !== sn) a.bpc = { s: sn, f: [], p: [] };
    if (a.bpc[row].includes(t)) return J({ ...view(a, now, CC), err: "have" }, 409);
    a.bpc[row].push(t);
    a.gem = (a.gem | 0) + g;
    if (tk) a.cht = (a.cht | 0) + 1;
    if (gt) a.gtk = (a.gtk | 0) + 1;
    let gg = null, gc = 0;
    if (GR) {
      const [k, r] = GR;
      a.gear = a.gear || {};
      const have = new Set(a.gear[k] || []);
      const L = Object.entries(SS_GEAR[k] || {}).filter(([id, x]) => x === r && !have.has(id)).map(([id]) => id);
      if (L.length) {
        const id = L[crypto.getRandomValues(new Uint32Array(1))[0] % L.length];
        have.add(id);
        a.gear[k] = [...have];
        gg = [k, id, r];
      } else gc = r === "SR" ? 800 : 400;
    }
    const v = await put();
    const o = await v.json();
    return J({ ...o, gg, gc });
  }
  if (action === "srack") {
    if (a.spent >= SR_LINE) a.srGot = 1;
    return put();
  }
  return J({ err: "not found" }, 404);
}
__name(ssAcct, "ssAcct");

// worker.js
var KEEP_SEC = 12 * 3600;
var KEEP_IN = 30 * 86400;
var keepOf = /* @__PURE__ */ __name((t) => /^bocch-v1-in-/.test(t || "") ? KEEP_IN : KEEP_SEC, "keepOf");
var KEEP_MAX = 1e3;
var BODY_MAX = 4096;
var STATS_HASH = "c301ac70fe153803d6486e1b8651e4369b180c2b20904f6c57b70c17169a7055";
var KIFU_KEEP = 2 * 365 * 86400;
var KIFU_MAX = 16384;
var nmClean = /* @__PURE__ */ __name((x) => String(x == null ? "" : x).replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 30), "nmClean");
var PEER_HB = '{"type":"HEARTBEAT"}';
var ORIGINS = [/^https:\/\/bocch\.9zwb7cg864\.workers\.dev$/, /^https?:\/\/(www\.)?bocchgame\.com$/, /^https:\/\/(www\.)?sausagesmash\.com$/, /^https:\/\/([a-z0-9-]+\.)?sausage-smash\.pages\.dev$/, /^https:\/\/9zwb7cg864-pixel\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/, /^capacitor:\/\/localhost$/];
function cors(req) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.some((r) => r.test(o)) ? o : "https://9zwb7cg864-pixel.github.io",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    "Vary": "Origin"
  };
}
__name(cors, "cors");
function originOk(req) {
  const o = req.headers.get("Origin");
  return !o || ORIGINS.some((r) => r.test(o));
}
__name(originOk, "originOk");
var worker_default = {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
    const url = new URL(req.url);
    let parts = url.pathname.split("/").filter(Boolean);
    if ((parts[0] === "bocch-v1-tally" || parts[0] === "ss-v1-tally") && parts[1] === "note") {
      const sp = parts[0].replace("-tally", "-stats");
      url.pathname = "/" + sp + "/hit";
      req = new Request(url.toString(), req);
      parts = [sp, "hit"];
    }
    if (parts[0] === "ss-v1-acct") {
      const hd = new Headers(req.headers);
      hd.set("X-CC", String(req.cf && req.cf.country || ""));
      req = new Request(req, { headers: hd });
    }
    if ((parts[0] === "bocch-v1-stats" || parts[0] === "ss-v1-stats") && parts[1] === "hit") {
      const hd = new Headers(req.headers);
      hd.set("X-CC", String(req.cf && req.cf.country || ""));
      req = new Request(req, { headers: hd });
    }
    const topic = parts[0] || "";
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(topic)) {
      return new Response("bocch relay ok\n", { headers: { ...cors(req), "Content-Type": "text/plain; charset=utf-8" } });
    }
    if (!originOk(req)) return new Response("forbidden\n", { status: 403 });
    const stub = env.TOPIC.get(env.TOPIC.idFromName(topic));
    return stub.fetch(req);
  }
};
function parseSince(s, now) {
  if (!s || s === "all") return 0;
  const m = /^(\d+)([smhd]?)$/.exec(s);
  if (!m) return 0;
  const n = +m[1];
  if (!m[2]) return n;
  return now - n * { s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
}
__name(parseSince, "parseSince");
async function gtx(q, tl, sl = "ja") {
  const urls = [];
  const src = q.replace(/https?:\/\/[^\s<>"'　]+/g, (u) => "\u27E6" + (urls.push(u) - 1) + "\u27E7");
  const out = await gtx0(src, tl, sl);
  if (!out) return "";
  let ok = true;
  const back = out.replace(/⟦\s*(\d+)\s*⟧/g, (m, i) => urls[+i] != null ? urls[+i] : m);
  for (const u of urls) if (!back.includes(u)) ok = false;
  return ok ? back : "";
}
__name(gtx, "gtx");
async function gtx0(q, tl, sl = "ja") {
  const r = await fetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=" + sl + "&dt=t&tl=" + tl + "&q=" + encodeURIComponent(q));
  if (!r.ok) return "";
  const j = await r.json();
  return Array.isArray(j && j[0]) ? j[0].map((x) => x && x[0] || "").join("") : "";
}
__name(gtx0, "gtx0");
async function stripeSigOk(raw, sig, secret, now) {
  const p = {};
  for (const kv of sig.split(",")) {
    const i = kv.indexOf("=");
    if (i > 0) {
      const k = kv.slice(0, i).trim();
      (p[k] = p[k] || []).push(kv.slice(i + 1).trim());
    }
  }
  const t = p.t && p.t[0];
  if (!t || !p.v1 || Math.abs(now - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + raw)));
  const hex = [...mac].map((x) => x.toString(16).padStart(2, "0")).join("");
  return p.v1.some((v) => v.length === hex.length && [...v].reduce((d, c, i) => d | c.charCodeAt(0) ^ hex.charCodeAt(i), 0) === 0);
}
__name(stripeSigOk, "stripeSigOk");
var FB_PROJECT = "bocch-7072d";
var FB_KEYS = null;
var FB_KEYS_T = 0;
var b64u2 = /* @__PURE__ */ __name((s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)), "b64u");
async function fbUser(tok, now) {
  try {
    const [hh, pp, ss] = tok.split(".");
    if (!ss) return null;
    const head = JSON.parse(new TextDecoder().decode(b64u2(hh))), pl = JSON.parse(new TextDecoder().decode(b64u2(pp)));
    if (head.alg !== "RS256" || pl.aud !== FB_PROJECT || pl.iss !== "https://securetoken.google.com/" + FB_PROJECT || !pl.sub || pl.exp < now || pl.iat > now + 300) return null;
    if (!FB_KEYS || Date.now() - FB_KEYS_T > 36e5) {
      const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
      FB_KEYS = (await r.json()).keys || [];
      FB_KEYS_T = Date.now();
    }
    const jwk = FB_KEYS.find((k) => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u2(ss), new TextEncoder().encode(hh + "." + pp));
    return ok ? { uid: pl.sub, email: pl.email_verified ? String(pl.email || "") : "" } : null;
  } catch (e) {
    return null;
  }
}
__name(fbUser, "fbUser");
function rid() {
  const a = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint8Array(12));
  let s = "";
  for (const x of r) s += a[x % a.length];
  return s;
}
__name(rid, "rid");
var Topic = class extends DurableObject {
  static {
    __name(this, "Topic");
  }
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS m (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT, time INTEGER, body TEXT)");
    this.isPeer = [...this.sql.exec("SELECT 1 FROM m WHERE id = '__peer' LIMIT 1")].length > 0;
    ctx.setWebSocketAutoResponse(this.isPeer ? new WebSocketRequestResponsePair(PEER_HB, PEER_HB) : new WebSocketRequestResponsePair("ping", "pong"));
  }
  // ---- 仲介サーバー（PeerJS 互換のシグナリング）。端末どうしをつなぐ前の「相手を見つけて合図を渡す」役 ----
  peerFind(id) {
    try {
      return this.ctx.getWebSockets("p:" + id).find((w) => w.readyState === 1 && (w.deserializeAttachment() || {}).p === id) || null;
    } catch (e) {
      return null;
    }
  }
  peerAlive(ws, nowMs) {
    const a = ws.deserializeAttachment() || {};
    let last = a.t || 0;
    try {
      const d = this.ctx.getWebSocketAutoResponseTimestamp(ws);
      if (d) last = Math.max(last, +d);
    } catch (e) {
    }
    return nowMs - last < 4e4;
  }
  peerFetch(req, url, parts, h) {
    if (!this.isPeer) {
      this.sql.exec("INSERT INTO m (id, time, body) VALUES ('__peer', 0, '')");
      this.isPeer = true;
      this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PEER_HB, PEER_HB));
    }
    if (parts[2] === "id") {
      const b = new Uint8Array(12);
      crypto.getRandomValues(b);
      return new Response([...b].map((x) => x.toString(16).padStart(2, "0")).join(""), { headers: { ...h, "Content-Type": "text/plain" } });
    }
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket\n", { status: 426, headers: h });
    const id = url.searchParams.get("id") || "", tk = url.searchParams.get("token") || "";
    const pair = new WebSocketPair(), [client, server] = Object.values(pair), nowMs = Date.now();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || tk.length > 64) {
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ x: 1 });
      server.send(JSON.stringify({ type: "ERROR", payload: { msg: "Invalid id" } }));
      server.close(1008, "bad id");
      return new Response(null, { status: 101, webSocket: client });
    }
    const old = this.peerFind(id);
    if (old) {
      const oa = old.deserializeAttachment() || {};
      if (oa.k !== tk && this.peerAlive(old, nowMs) && !this.slotDone(old, nowMs)) {
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment({ x: 1 });
        server.send(JSON.stringify({ type: "ID-TAKEN", payload: { msg: "ID is taken" } }));
        server.close(1008, "id taken");
        return new Response(null, { status: 101, webSocket: client });
      }
      try {
        old.serializeAttachment({ x: 1 });
        old.close(1e3, "replaced");
      } catch (e) {
      }
    }
    this.ctx.acceptWebSocket(server, ["p:" + id]);
    server.serializeAttachment({ p: id, k: tk, t: nowMs, c: nowMs });
    server.send(JSON.stringify({ type: "OPEN" }));
    return new Response(null, { status: 101, webSocket: client });
  }
  // ランダムマッチの待ち合わせ枠（r0〜r5）：待つのは最長30秒なので、取ってから60秒たった枠は試合中。
  // 試合中の通信に仲介は要らないので、枠を空けて次の人が使えるようにする（空けないと、試合中の人で6枠が埋まって誰もマッチしなくなる）
  // さらに、相手が見つかった（部屋を作った側が返事＝ANSWERを出した）枠は、合図のやり取りが済む8秒後に空ける。60秒待つと1分に6試合しか成立しない
  slotDone(ws, nowMs) {
    const a = ws.deserializeAttachment() || {};
    return /^tsuyoi-badminton-r\d{1,2}$/.test(a.p || "") && (nowMs - (a.c || a.t || 0) > 6e4 || a.u > 0 && nowMs - a.u > 8e3);
  }
  peerMsg(ws, a, msg) {
    if (typeof msg !== "string" || msg.length > 65536) return;
    let m;
    try {
      m = JSON.parse(msg);
    } catch (e) {
      return;
    }
    if (!m || typeof m.dst !== "string" || !["OFFER", "ANSWER", "CANDIDATE", "LEAVE"].includes(m.type)) return;
    if (m.type === "ANSWER" && !a.u && /^tsuyoi-badminton-r\d{1,2}$/.test(a.p || "")) {
      try {
        a.u = Date.now();
        ws.serializeAttachment(a);
      } catch (e) {
      }
    }
    let to = this.peerFind(m.dst);
    if (to && m.type === "OFFER" && this.slotDone(to, Date.now())) {
      try {
        to.serializeAttachment({ x: 1 });
        to.close(1e3, "slot freed");
      } catch (e) {
      }
      to = null;
    }
    if (to) {
      try {
        to.send(JSON.stringify({ type: m.type, src: a.p, dst: m.dst, payload: m.payload }));
        return;
      } catch (e) {
      }
    }
    if (m.type === "OFFER") {
      try {
        ws.send(JSON.stringify({ type: "EXPIRE", src: m.dst, dst: a.p }));
      } catch (e) {
      }
    }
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
    if (!this.lv) this.lv = /* @__PURE__ */ new Map();
    const now = Date.now(), J = { ...h, "Content-Type": "application/json" };
    for (const [k, v] of this.lv) if (now - v.at > 4e4) this.lv.delete(k);
    if ((action === "beat" || action === "end") && req.method === "POST") {
      let b;
      try {
        b = JSON.parse(await req.text());
      } catch (e) {
        return new Response("bad\n", { status: 400, headers: h });
      }
      const id = String(b && b.id || "");
      if (!/^\d{8}$/.test(id)) return new Response("bad\n", { status: 400, headers: h });
      if (action === "end") {
        this.lv.delete(id);
        return new Response("{}", { headers: J });
      }
      if (!this.lv.has(id) && this.lv.size >= 300) return new Response("full\n", { status: 429, headers: h });
      const s = Array.isArray(b.s) ? b.s : [0, 0];
      this.lv.set(id, { id, n: (Array.isArray(b.n) ? b.n : []).slice(0, 4).map((x) => String(x || "").slice(0, 16)), md: ["cpu", "rand", "friend"].includes(b.md) ? b.md : "cpu", dbl: !!b.dbl, s: [Math.max(0, s[0] | 0), Math.max(0, s[1] | 0)], w: Math.max(0, Math.min(4, b.w | 0)), at: now, t0: (this.lv.get(id) || {}).t0 || now });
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
    this.sql.exec("DELETE FROM clip WHERE at < ?", now - 7 * 864e5);
    if (action === "put" && req.method === "POST") {
      const body = await req.text();
      if (body.length > 15e5) return new Response("too large\n", { status: 413, headers: h });
      try {
        const o = JSON.parse(body);
        if (!o || !o.d || !Array.isArray(o.d.ev)) throw 0;
      } catch (e) {
        return new Response("bad\n", { status: 400, headers: h });
      }
      let code = "";
      for (let i = 0; i < 20; i++) {
        const c = String(1e5 + Math.floor(Math.random() * 9e5));
        if (!this.sql.exec("SELECT code FROM clip WHERE code = ?", c).toArray().length) {
          code = c;
          break;
        }
      }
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
    const now = Math.floor(Date.now() / 1e3);
    const h = cors(req);
    if (topic === "ss-v1-peer") {
      if (req.method === "GET" && action === "peerjs") return this.peerFetch(req, url, parts, h);
      if (action === "count") return new Response(JSON.stringify({ n: this.ctx.getWebSockets().length, v: 3, slots: [0, 1, 2, 3, 4, 5].map((k) => {
        const w = this.peerFind("tsuyoi-badminton-r" + k);
        if (!w) return -1;
        const q = w.deserializeAttachment() || {};
        return Math.round((Date.now() - (q.c || q.t || 0)) / 1e3) + (q.u ? 1e3 : 0);
      }) }), { headers: { ...h, "Content-Type": "application/json" } });
      return new Response("bad\n", { status: 400, headers: h });
    }
    if (req.method === "POST" && !action) {
      const body = await req.text();
      if (new TextEncoder().encode(body).length > BODY_MAX) return new Response("too large\n", { status: 413, headers: h });
      const r = { id: rid(), time: now, body };
      this.sql.exec("INSERT INTO m (id, time, body) VALUES (?, ?, ?)", r.id, r.time, r.body);
      this.prune(now, topic);
      const out = JSON.stringify(this.ev(topic, r));
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.send(out);
        } catch (e) {
        }
      }
      return new Response(out + "\n", { headers: { ...h, "Content-Type": "application/json" } });
    }
    if (req.method === "GET" && action === "json") {
      const since = parseSince(url.searchParams.get("since"), now);
      const txt = this.rows(since).map((r) => JSON.stringify(this.ev(topic, r))).join("\n");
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
    if (topic === "bocch-v1-bots" && action === "kv") {
      if (req.method === "GET") {
        const m = await this.ctx.storage.list({ prefix: "kv:" });
        const o = {};
        for (const [k, v] of m) o[k.slice(3)] = v;
        return new Response(JSON.stringify(o), { headers: { ...h, "Content-Type": "application/json" } });
      }
      if (req.method === "POST") {
        let b;
        try {
          b = JSON.parse(await req.text());
        } catch (e) {
          return new Response("bad\n", { status: 400, headers: h });
        }
        const k = String(b && b.k || "").slice(0, 24), v = Number(b && b.v);
        if (!k || !Number.isFinite(v) || v < 100 || v > 4e3) return new Response("bad\n", { status: 400, headers: h });
        await this.ctx.storage.put("kv:" + k, Math.round(v));
        return new Response(JSON.stringify({ k, v: Math.round(v) }), { headers: { ...h, "Content-Type": "application/json" } });
      }
    }
    if (topic === "ss-v1-live") return this.ssLive(req, h, action);
    if (topic === "ss-v1-clip") return this.ssClip(req, h, action, url);
    if (topic === "ss-v1-acct") return ssAcct(this, req, h, action, now);
    if ((topic === "bocch-v1-stats" || topic === "ss-v1-stats") && action === "hit" && req.method === "POST") return this.statHit(req, { ...h, "X-Stat": "co1" });
    if ((topic === "bocch-v1-stats" || topic === "ss-v1-stats") && action === "view" && req.method === "GET") return this.statView(req, h);
    if (topic === "bocch-v1-kifu" && action === "rec" && req.method === "POST") return this.kifuRec(req, h, now);
    if (topic === "bocch-v1-kifu" && action === "dump" && req.method === "GET") return this.kifuDump(req, h, url);
    if (topic === "bocch-v1-kifu" && action === "feat" && req.method === "POST") return this.featSet(req, h, now);
    if (topic === "bocch-v1-kifu" && action === "feats" && req.method === "GET") return this.featList(req, h);
    if (topic === "bocch-v1-news") return this.news(req, h, action, now);
    if (topic === "bocch-v1-pay") return this.pay(req, h, action, now);
    if (topic === "bocch-v1-yt") return this.yt(req, h, action, url, now);
    if (topic === "bocch-v1-kaigi") return this.kaigi(req, h, action, now);
    return new Response("not found\n", { status: 404, headers: h });
  }
  // ---- 運営のお知らせ ----
  async news(req, h, action, now) {
    const st = this.ctx.storage, J = /* @__PURE__ */ __name((o) => new Response(JSON.stringify(o), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } }), "J");
    if (action === "list" && req.method === "GET") {
      const m = await st.list({ prefix: "n:", reverse: true, limit: 50 });
      return J([...m.values()]);
    }
    if ((action === "post" || action === "del") && req.method === "POST") {
      if (!await this.passOk(req)) {
        await new Promise((r) => setTimeout(r, 800));
        return new Response("forbidden\n", { status: 401, headers: h });
      }
      let b;
      try {
        b = JSON.parse(await req.text());
      } catch (e) {
        return new Response("bad\n", { status: 400, headers: h });
      }
      if (action === "del") {
        const id2 = String(b && b.id || "");
        if (!/^n:\d{10}:[A-Za-z0-9]{12}$/.test(id2)) return new Response("bad\n", { status: 400, headers: h });
        await st.delete(id2);
        return J({ ok: 1 });
      }
      const title = String(b && b.title || "").trim().slice(0, 80), body = String(b && b.body || "").trim().slice(0, 2e3), to = nmClean(b && b.to), fq = !!(b && b.fq && to);
      if (!title) return new Response("bad\n", { status: 400, headers: h });
      const tr = { ja: { t: title, b: body } };
      const LG = { en: "en", "zh-Hans": "zh-CN", "zh-Hant": "zh-TW", ko: "ko", es: "es", de: "de" };
      await Promise.all(Object.entries(LG).map(async ([k, tl]) => {
        try {
          const [t, bb] = await Promise.all([gtx(title, tl), body ? gtx(body, tl) : ""]);
          if (t) tr[k] = { t, b: bb || body };
        } catch (e) {
        }
      }));
      const id = "n:" + now + ":" + rid();
      const it = { id, t: now, tr };
      if (to) it.to = to;
      if (fq) it.fq = 1;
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
    const tx = /* @__PURE__ */ __name(async (q, tl, sl) => {
      const a = String(q).replace(/==([^=\n]+)==/g, "\xAB$1\xBB");
      const o = await gtx(a, tl, sl);
      return o ? o.replace(/«([^»\n]+)»/g, "==$1==") : "";
    }, "tx");
    const st = this.ctx.storage, url = new URL(req.url), J = /* @__PURE__ */ __name((o) => new Response(JSON.stringify(o), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } }), "J");
    const bad = /* @__PURE__ */ __name(() => new Response("bad\n", { status: 400, headers: h }), "bad");
    const LG = { ja: "ja", en: "en", "zh-Hans": "zh-CN", "zh-Hant": "zh-TW", ko: "ko", es: "es", de: "de" };
    const pub = /* @__PURE__ */ __name((p) => ({ id: p.id, name: p.name, lang: p.lang, pt: p.pt, tr: p.tr }), "pub");
    if (action === "psub" && req.method === "POST") {
      const txt = await req.text();
      if (txt.length > 4e4) return new Response("too large\n", { status: 413, headers: h });
      let b;
      try {
        b = JSON.parse(txt);
      } catch (e) {
        return bad();
      }
      const u = String(b && b.u || ""), name = nmClean(b && b.name), title = String(b && b.title || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80);
      const lang = Object.keys(LG).includes(b && b.lang) ? b.lang : "ja";
      if (!/^[A-Za-z0-9]{8,40}$/.test(u) || !name || !title || !Array.isArray(b.blocks)) return bad();
      const blocks = [];
      const TXT = { p: 3e3, h: 80, lead: 600, pt: 1200, ul: 1500, note: 400 };
      const cells = /* @__PURE__ */ __name((a, n) => Array.isArray(a) ? [...new Set(a.filter((v) => Number.isInteger(v) && v >= 0 && v < 36))].slice(0, n) : [], "cells");
      for (const x of b.blocks.slice(0, 60)) {
        if (x && TXT[x.k]) {
          const t = String(x.x || "").replace(/\r/g, "").trim().slice(0, TXT[x.k]);
          if (t) blocks.push({ k: x.k, x: t });
        } else if (x && x.k === "b" && /^[012]{36}$/.test(String(x.pos || ""))) {
          const mv = Array.isArray(x.mv) && x.mv.length === 2 && x.mv.every((n) => Number.isInteger(n) && n >= 0 && n < 36) ? x.mv : null;
          const ar = Array.isArray(x.ar) ? x.ar.filter((a) => Array.isArray(a) && a.length === 2 && a.every((n) => Number.isInteger(n) && n >= 0 && n < 36) && a[0] !== a[1]).slice(0, 12) : [];
          blocks.push({ k: "b", pos: String(x.pos), mv, ar, dt: cells(x.dt, 20), mk: cells(x.mk, 20), pair: !!x.pair, cap: String(x.cap || "").trim().slice(0, 200) });
        }
      }
      if (!blocks.some((x) => x.k !== "b")) return bad();
      let id = String(b.id || "");
      if (id) {
        const o = await st.get("p:" + id);
        if (!o || o.u !== u || o.st === "pub") return bad();
      } else {
        const mine = [...(await st.list({ prefix: "p:" })).values()].filter((p) => p.u === u && p.st === "q");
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
      const m = [...(await st.list({ prefix: "p:" })).values()].filter((p) => p.u === u);
      return J(m.map((p) => ({ id: p.id, title: p.title, st: p.st, note: p.note || "", t: p.t, pt: p.pt || 0, lang: p.lang, blocks: p.st === "pub" ? void 0 : p.blocks })).sort((a, b) => b.t - a.t));
    }
    if (action === "plist" && req.method === "GET") {
      const m = [...(await st.list({ prefix: "p:" })).values()].filter((p) => p.st === "pub").sort((a, b) => b.pt - a.pt);
      return J(m.map((p) => {
        const o = pub(p);
        o.tr = Object.fromEntries(Object.entries(p.tr || {}).map(([k, v]) => [k, { t: v.t }]));
        return o;
      }));
    }
    if (action === "pget" && req.method === "GET") {
      const p = await st.get("p:" + String(url.searchParams.get("id") || ""));
      if (!p || p.st !== "pub") return new Response("not found\n", { status: 404, headers: h });
      return J({ ...pub(p), blocks: p.blocks.map((x) => x.k === "b" ? { k: "b", pos: x.pos, mv: x.mv, ar: x.ar || [], dt: x.dt || [], mk: x.mk || [], pair: !!x.pair } : { k: x.k }) });
    }
    if (action === "pq" || action === "prev") {
      if (!await this.passOk(req)) {
        await new Promise((r) => setTimeout(r, 800));
        return new Response("forbidden\n", { status: 401, headers: h });
      }
      if (action === "pq" && req.method === "GET") {
        const q = [...(await st.list({ prefix: "p:" })).values()].filter((p) => p.st === "q").sort((a, b) => a.t - b.t);
        await Promise.all(q.map(async (p) => {
          if (p.lang === "ja") return;
          try {
            const sl = LG[p.lang];
            p.ja = { title: await gtx(p.title, "ja", sl), blocks: await Promise.all(p.blocks.map(async (x) => x.k !== "b" ? { k: x.k, x: await tx(x.x, "ja", sl) } : { ...x, cap: x.cap ? await tx(x.cap, "ja", sl) : "" })) };
          } catch (e) {
          }
        }));
        return J(q);
      }
      if (action === "prev" && req.method === "POST") {
        let b;
        try {
          b = JSON.parse(await req.text());
        } catch (e) {
          return bad();
        }
        const p = await st.get("p:" + String(b && b.id || ""));
        if (!p || p.st !== "q") return bad();
        const note = String(b.note || "").trim().slice(0, 500), act = b.act === "pub" ? "pub" : b.act === "back" ? "back" : "";
        if (!act) return bad();
        const mailT = { pub: "\u7814\u7A76\u8A18\u4E8B\u3092\u516C\u958B\u3057\u307E\u3057\u305F", back: "\u7814\u7A76\u8A18\u4E8B\u3092\u5DEE\u3057\u623B\u3057\u307E\u3057\u305F" }[act];
        if (act === "pub") {
          const sl = LG[p.lang], tr = {};
          await Promise.all(Object.entries(LG).map(async ([k, tl]) => {
            if (k === p.lang) {
              tr[k] = { t: p.title, b: p.blocks.map((x) => x.k !== "b" ? x.x : x.cap || "") };
              return;
            }
            try {
              const t = await gtx(p.title, tl, sl);
              const bb = await Promise.all(p.blocks.map(async (x) => {
                const s0 = x.k !== "b" ? x.x : x.cap || "";
                return s0 ? await tx(s0, tl, sl) || s0 : "";
              }));
              tr[k] = { t: t || p.title, b: bb, auto: 1 };
            } catch (e) {
            }
          }));
          p.tr = tr;
          p.st = "pub";
          p.pt = now;
          p.note = note;
        } else {
          p.st = "back";
          p.note = note;
        }
        await st.put("p:" + p.id, p);
        const body = (act === "pub" ? "\u300C" + p.title + "\u300D\u304C\u516C\u958B\u3055\u308C\u307E\u3057\u305F\u3002\u30A2\u30D7\u30EA\u306E\u300C\u8A18\u4E8B\u300D\u304B\u3089\u8AAD\u3081\u307E\u3059\u3002" : "\u300C" + p.title + "\u300D\u306F\u3001\u4ECA\u306E\u307E\u307E\u3067\u306F\u516C\u958B\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u76F4\u3057\u3066\u3001\u3082\u3046\u4E00\u5EA6\u78BA\u8A8D\u306B\u51FA\u3057\u3066\u304F\u3060\u3055\u3044\u3002") + (note ? "\n\n\u904B\u55B6\u304B\u3089\uFF1A" + note : "");
        const mtr = { ja: { t: mailT, b: body } };
        await Promise.all(Object.entries(LG).filter(([k]) => k !== "ja").map(async ([k, tl]) => {
          try {
            const [t, bb] = await Promise.all([gtx(mailT, tl), gtx(body, tl)]);
            if (t) mtr[k] = { t, b: bb || body };
          } catch (e) {
          }
        }));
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
  async statHit(req, h) {
    let b;
    try {
      b = JSON.parse(await req.text());
    } catch (e) {
      return new Response("bad\n", { status: 400, headers: h });
    }
    const d = String(b && b.d || "").slice(0, 32), u = String(b && b.u || "").slice(0, 32);
    if (!/^[a-z0-9]{8,32}$/.test(d)) return new Response("bad\n", { status: 400, headers: h });
    const sec = Math.max(0, Math.min(3600, Math.round(Number(b.s) || 0)));
    const g = b.g ? 1 : 0, o = b.o ? 1 : 0, su = b.su ? 1 : 0;
    const m = String(b.m || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12);
    const day = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
    const st = this.ctx.storage;
    const T = await st.get("tot") || { sec: 0, games: 0, visitors: 0, players: 0, accounts: 0, signups: 0 };
    const D = await st.get("day:" + day) || { sec: 0, games: 0, visitors: 0, players: 0, accounts: 0, signups: 0 };
    T.sec += sec;
    D.sec += sec;
    T.games += g;
    D.games += g;
    T.signups += su;
    D.signups += su;
    const put = {};
    if (g && m) put["gm:" + m] = (await st.get("gm:" + m) || 0) + 1;
    const once = /* @__PURE__ */ __name(async (key, field) => {
      if (!await st.get(key)) {
        put[key] = 1;
        T[field]++;
      }
      if (!await st.get(key + ":" + day)) {
        put[key + ":" + day] = 1;
        D[field]++;
      }
    }, "once");
    if (o || sec || g) {
      const fk = "v:" + d, dk = fk + ":" + day, f0 = await st.get(fk), seen = await st.get(dk), play = !!(sec || g);
      if (!f0) {
        put[fk] = day + (play ? "p" : "");
        T.visitors++;
      }
      if (!seen) {
        put[dk] = 1;
        D.visitors++;
      }
      const fd = !f0 ? day : typeof f0 === "string" ? f0.slice(0, 10) : "";
      if (fd) {
        const ck = "co:" + fd, C = await st.get(ck) || { n: 0, p: 0, a: {}, b: {} };
        let ch = false;
        if (!f0) {
          C.n++;
          if (play) C.p++;
          ch = true;
        } else if (fd === day) {
          if (play && f0.length === 10) {
            C.p++;
            put[fk] = day + "p";
            ch = true;
          }
        } else if (!seen) {
          const k = Math.round((Date.parse(day) - Date.parse(fd)) / 864e5);
          if (k >= 1 && k <= 90) {
            C.a[k] = (C.a[k] || 0) + 1;
            if (f0.length > 10) C.b[k] = (C.b[k] || 0) + 1;
            ch = true;
          }
        }
        if (ch) put[ck] = C;
      }
    }
    if (sec || g) await once("p:" + d, "players");
    if (/^[a-f0-9]{16,32}$/.test(u)) await once("a:" + u, "accounts");
    for (const f of ["nv", "fs", "fg", "r1", "r7", "n0", "l1", "l2", "l3", "l4", "ho", "hl", "pg", "q1", "q2", "q3", "q4", "ib", "ix", "ixt", "ia", "a2s", "a2c", "a2i", "a2l", "ar1"]) {
      if (b[f] && !await st.get(f + ":" + d)) {
        put[f + ":" + d] = 1;
        T[f] = (T[f] || 0) + 1;
        D[f] = (D[f] || 0) + 1;
      }
    }
    {
      const src = String(b.src || "").replace(/[^a-z]/g, "").slice(0, 3), lg = String(b.lg || "").replace(/[^a-z]/g, "").slice(0, 2), dv = b.dv === "m" || b.dv === "d" ? b.dv : "";
      if ((src || lg || dv) && !await st.get("x:" + d)) {
        put["x:" + d] = 1;
        const cc = String(req.headers.get("X-CC") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2) || "XX";
        for (const k of [src && "s_" + src, lg && "g_" + lg, dv && "d_" + dv, "c_" + cc]) if (k) {
          T[k] = (T[k] || 0) + 1;
          D[k] = (D[k] || 0) + 1;
        }
      }
    }
    {
      const ft = String(b.ft || "").replace(/[^a-z0-9]/g, "").slice(0, 8);
      if (ft) {
        T["f_" + ft] = (T["f_" + ft] || 0) + 1;
        D["f_" + ft] = (D["f_" + ft] || 0) + 1;
        const uk = "ft:" + ft + ":" + d;
        if (!await st.get(uk)) {
          put[uk] = 1;
          T["u_" + ft] = (T["u_" + ft] || 0) + 1;
          D["u_" + ft] = (D["u_" + ft] || 0) + 1;
        }
      }
    }
    if (/^[a-f0-9]{16,32}$/.test(u)) for (const f of ["ev", "nm"]) {
      if (b[f] && !await st.get(f + ":" + u)) {
        put[f + ":" + u] = 1;
        T[f] = (T[f] || 0) + 1;
        D[f] = (D[f] || 0) + 1;
      }
    }
    put.tot = T;
    put["day:" + day] = D;
    await st.put(put);
    return new Response("ok\n", { headers: h });
  }
  // ---- 棋譜 ----
  // 1局1行。同じ端末から同じ対局が2回届いても1回だけ残す（k = 端末ID + 対局ID）
  // ---- 会員の支払い（Stripe）----
  // 記録：p:<Firebase の uid> = {cus, sub, st, plan, cur, end, cancel, trial, tried}
  async pay(req, h, action, now) {
    const st = this.ctx.storage, env = this.env;
    const J = /* @__PURE__ */ __name((o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } }), "J");
    if (req.method !== "POST" && !(req.method === "GET" && (action === "sups" || action === "aq"))) return J({ err: "method" }, 405);
    const LINKS = { m: "https://buy.stripe.com/dRm7sM2kI6to3Ca8pqbEA00", y: "https://buy.stripe.com/6oUbJ2e3q5pkegOgVWbEA01" };
    const PLINK = { plink_1UhSvwJtlikVXrFtpB6pM8mN: "month", plink_1UhSy3JtlikVXrFt2hX5ncgJ: "year" };
    const PORTAL = "https://billing.stripe.com/p/login/dRm7sM2kI6to3Ca8pqbEA00";
    const ready = !!env.STRIPE_WEBHOOK_SECRET;
    if (action === "hook") {
      if (!ready) return J({ err: "not ready" }, 503);
      const raw = await req.text();
      if (!await stripeSigOk(raw, req.headers.get("Stripe-Signature") || "", env.STRIPE_WEBHOOK_SECRET, now)) return J({ err: "sig" }, 400);
      let ev;
      try {
        ev = JSON.parse(raw);
      } catch (e) {
        return J({ err: "bad" }, 400);
      }
      const o = ev && ev.data && ev.data.object || {};
      {
        const ss = this.env.TOPIC.get(this.env.TOPIC.idFromName("ss-v1-acct"));
        const call = /* @__PURE__ */ __name((a, body) => ss.fetch(new Request("https://relay/ss-v1-acct/" + a, { method: "POST", headers: { "X-In": env.STRIPE_WEBHOOK_SECRET }, body: JSON.stringify(body) })), "call");
        const seaDone = /* @__PURE__ */ __name(async (inf, cc, ch) => {
          if (cc && !SEA_CC.includes(cc)) {
            await call("rfn", { id: inf.id, cc, pack: inf.pack, ch, sub: inf.sub || "", live: inf.live });
            return;
          }
          if (inf.sub) await call("credit", { id: inf.id, ev: inf.ev, pass: { sub: inf.sub, st: "active", end: now + 31 * 86400 }, pay: 1, sea: 1, live: inf.live });
          else await call("credit", { id: inf.id, ev: "cs:" + inf.cs, pack: inf.pack, sea: 1, live: inf.live });
        }, "seaDone");
        if (ev.type === "charge.succeeded") {
          const md = o.payment_method_details || {}, cc = String(md.card && md.card.country || md[md.type] && md[md.type].country || "").toUpperCase();
          for (const k of [o.payment_intent && "pi:" + o.payment_intent, o.customer && "cus:" + o.customer].filter(Boolean)) {
            const w = await st.get("sp:" + k);
            if (w) {
              await st.delete("sp:" + k);
              await seaDone(w, cc, o.id);
              return J({ ok: true, ss: 1 });
            }
          }
          for (const k of [o.payment_intent && "pi:" + o.payment_intent, o.customer && "cus:" + o.customer].filter(Boolean)) await st.put("sc:" + k, { cc, ch: o.id, t: now });
          return J({ ok: true });
        }
        if (ev.type === "checkout.session.completed" && SS_SEA_PL[o.payment_link]) {
          const id = String(o.client_reference_id || ""), pack = SS_SEA_PL[o.payment_link];
          if (!id || o.mode !== "subscription" && o.payment_status !== "paid") return J({ ok: true, ss: 1 });
          const inf = { id, pack, sub: o.mode === "subscription" ? o.subscription : "", cs: o.id, ev: ev.id, live: !!ev.livemode };
          const ks = [o.payment_intent && "pi:" + o.payment_intent, o.customer && "cus:" + o.customer].filter(Boolean);
          for (const k of ks) {
            const c = await st.get("sc:" + k);
            if (c && now - c.t < 3600) {
              await st.delete("sc:" + k);
              await seaDone(inf, c.cc, c.ch);
              return J({ ok: true, ss: 1 });
            }
          }
          if (!ks.length) {
            await seaDone(inf, "", "");
            return J({ ok: true, ss: 1 });
          }
          for (const k of ks) await st.put("sp:" + k, inf);
          return J({ ok: true, ss: 1, wait: 1 });
        }
        if ((ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") && SS_PLINK[o.payment_link]) {
          const id = String(o.client_reference_id || ""), pack = SS_PLINK[o.payment_link];
          if (id && o.payment_status === "paid" || id && o.mode === "subscription") {
            if (o.mode === "subscription") await call("credit", { id, ev: ev.id, pass: { sub: o.subscription, st: "active", end: now + 31 * 86400 }, pay: 1, live: !!ev.livemode });
            else await call("credit", { id, ev: "cs:" + o.id, pack, live: !!ev.livemode });
          }
          return J({ ok: true, ss: 1 });
        }
        if (/^customer\.subscription\.(updated|deleted|paused|resumed)$/.test(ev.type)) {
          const r = await (await call("bysub", { sub: o.id })).json().catch(() => ({}));
          if (r && r.id) {
            const it = o.items && o.items.data && o.items.data[0] || {};
            await call("credit", { id: r.id, pass: { sub: o.id, st: o.status, end: o.current_period_end || it.current_period_end || 0, cancel: !!o.cancel_at_period_end } });
            return J({ ok: true, ss: 1 });
          }
        }
      }
      if (ev.type === "checkout.session.completed" && o.mode === "subscription") {
        const uid = String(o.client_reference_id || o.metadata && o.metadata.uid || "");
        if (uid && o.subscription) {
          await st.put("ps:" + o.subscription, uid);
          const q = await st.get("pq:" + o.subscription);
          if (q) {
            await this.paySave(uid, q);
            await st.delete("pq:" + o.subscription);
          } else {
            const key2 = "p:" + uid.slice(0, 128), old = await st.get(key2) || {}, trial = o.payment_status === "no_payment_required";
            await st.put(key2, { ...old, cus: o.customer, sub: o.subscription, st: trial ? "trialing" : "active", plan: PLINK[o.payment_link] || old.plan || "", cur: o.currency || "", end: now + (trial ? 7 : 31) * 86400, cancel: false, trial: trial ? now + 7 * 86400 : 0, tried: true, live: !!ev.livemode, t: now });
          }
        }
      } else if (/^customer\.subscription\.(created|updated|deleted|trial_will_end|paused|resumed)$/.test(ev.type)) {
        const uid = o.metadata && o.metadata.uid || await st.get("ps:" + o.id);
        if (uid) await this.paySave(uid, o);
        else await st.put("pq:" + o.id, o);
      }
      return J({ ok: true });
    }
    if (action === "sups") {
      const all = await st.list({ prefix: "s:" }), out = [];
      for (const [k, v] of all) {
        const r = await st.get("p:" + k.slice(2));
        if (v && v.on && r && r.live && ["active", "trialing", "past_due"].includes(r.st)) out.push({ name: v.name, t: v.t });
      }
      out.sort((a, b2) => a.t - b2.t);
      return J(out.map((x) => x.name));
    }
    if (action === "aq" || action === "adone") {
      if (!await this.passOk(req)) {
        await new Promise((r) => setTimeout(r, 800));
        return J({ err: "forbidden" }, 401);
      }
      if (action === "aq") {
        const m = await st.list({ prefix: "a:" });
        return J([...m.values()].sort((a2, b3) => b3.t - a2.t).slice(0, 200));
      }
      let b2;
      try {
        b2 = JSON.parse(await req.text());
      } catch (e) {
        return J({ err: "bad" }, 400);
      }
      const a = await st.get("a:" + String(b2 && b2.id || ""));
      if (!a) return J({ err: "not found" }, 404);
      const url = String(b2.url || "").trim();
      if (!/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\/\S+$/.test(url)) return J({ err: "url" }, 400);
      a.st = "done";
      a.url = url;
      a.dt = now;
      await st.put("a:" + a.id, a);
      try {
        const news = this.env.TOPIC.get(this.env.TOPIC.idFromName("bocch-v1-news"));
        await news.fetch(new Request("https://relay/bocch-v1-news/post", { method: "POST", headers: { "X-Pass": req.headers.get("X-Pass") || "" }, body: JSON.stringify({ title: "\u5BFE\u5C40\u306E\u89E3\u8AAC\u52D5\u753B\u3092\u516C\u958B\u3057\u307E\u3057\u305F", body: "\u983C\u3093\u3067\u304F\u308C\u305F\u5BFE\u5C40\uFF08" + (a.sum || "") + "\uFF09\u306E\u89E3\u8AAC\u52D5\u753B\u3092\u516C\u958B\u3057\u307E\u3057\u305F\u3002\n" + url, to: a.name }) }));
      } catch (e) {
      }
      return J({ ok: 1 });
    }
    let b;
    try {
      b = JSON.parse(await req.text());
    } catch (e) {
      return J({ err: "bad" }, 400);
    }
    const me = await fbUser(String(b && b.tok || ""), now);
    if (!me) return J({ err: "login" }, 401);
    const key = "p:" + me.uid, rec = await st.get(key) || {};
    const active = !!rec.live && !!rec.st && ["active", "trialing", "past_due"].includes(rec.st);
    const ym = new Date(now * 1e3 + 9 * 36e5).toISOString().slice(0, 7);
    if (action === "askme") {
      const used = await st.get("am:" + me.uid + ":" + ym);
      return J({ member: active, left: active ? used ? 0 : 1 : 0 });
    }
    if (action === "ask") {
      if (!active) return J({ err: "member" }, 403);
      const mk = "am:" + me.uid + ":" + ym;
      if (await st.get(mk)) return J({ err: "limit" }, 429);
      const g = b.g || {};
      const log = Array.isArray(g.log) ? g.log.filter((m) => Array.isArray(m) && m.length === 2 && m.every((n) => Number.isInteger(n) && n >= 0 && n < 36)).slice(0, 400) : [];
      if (log.length < 4) return J({ err: "bad" }, 400);
      const name = String(b.name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 30) || "\u540D\u7121\u3057\u306E\u77F3";
      const id = now + "-" + rid();
      const a = {
        id,
        t: now,
        uid: me.uid,
        name,
        show: !!b.show,
        note: String(b.note || "").replace(/\r/g, "").trim().slice(0, 400),
        st: "q",
        g: { log, me: g.me === 2 ? 2 : 1, win: [0, 1, 2].includes(g.win) ? g.win : 0, opp: String(g.opp || "").slice(0, 30), mode: String(g.mode || "").slice(0, 10), t: Number(g.t) || now },
        sum: String(b.sum || "").slice(0, 80)
      };
      await st.put("a:" + id, a);
      await st.put(mk, id);
      return J({ ok: 1, id });
    }
    if (action === "sup") {
      if (!active) return J({ err: "member" }, 403);
      const name = String(b.name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 30);
      const old = await st.get("s:" + me.uid) || {};
      if (b.on && !name) return J({ err: "name" }, 400);
      await st.put("s:" + me.uid, { on: !!b.on, name: name || old.name || "", t: old.t || now });
      return J({ ok: 1 });
    }
    if (action === "supme") {
      const v = await st.get("s:" + me.uid) || {};
      return J({ on: !!v.on, name: v.name || "" });
    }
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
    const key = "p:" + String(uid).slice(0, 128), old = await this.ctx.storage.get(key) || {};
    const it = sub.items && sub.items.data && sub.items.data[0] || {}, pr = it.price || sub.plan || {};
    const end = sub.current_period_end || it.current_period_end || 0;
    await this.ctx.storage.put(key, { ...old, cus: sub.customer, sub: sub.id, st: sub.status, plan: pr.recurring && pr.recurring.interval || pr.interval || "", cur: pr.currency || "", end, cancel: !!sub.cancel_at_period_end, trial: sub.trial_end || 0, tried: true, live: !!sub.livemode, t: Math.floor(Date.now() / 1e3) });
  }
  async kifuRec(req, h, now) {
    const txt = await req.text();
    if (new TextEncoder().encode(txt).length > KIFU_MAX) return new Response("too large\n", { status: 413, headers: h });
    let b;
    try {
      b = JSON.parse(txt);
    } catch (e) {
      return new Response("bad\n", { status: 400, headers: h });
    }
    const d = String(b && b.d || ""), gid = String(b && b.k || "");
    if (!/^[a-z0-9]{8,32}$/.test(d) || !/^[A-Za-z0-9_-]{1,48}$/.test(gid)) return new Response("bad\n", { status: 400, headers: h });
    const log = Array.isArray(b.log) ? b.log : null;
    if (!log || log.length < 1 || log.length > 400 || !log.every((m) => Array.isArray(m) && m.length === 2 && m.every((x) => Number.isInteger(x) && x >= 0 && x < 36)))
      return new Response("bad\n", { status: 400, headers: h });
    const ms = Array.isArray(b.ms) && b.ms.length === log.length ? b.ms.map((x) => Math.max(0, Math.min(36e5, Math.round(Number(x) || 0)))) : null;
    const num = /* @__PURE__ */ __name((x, lo, hi) => {
      const v = Number(x);
      return Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null;
    }, "num");
    const str = /* @__PURE__ */ __name((x, n) => String(x == null ? "" : x).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, n), "str");
    const rec = {
      d,
      k: gid,
      at: now,
      cc: String(req.headers.get("CF-IPCountry") || "").slice(0, 2),
      v: str(b.v, 12),
      m: str(b.m, 12),
      me: num(b.me, 0, 2),
      win: num(b.win, 0, 2),
      why: str(b.why, 16),
      ra: num(b.ra, 0, 4e3),
      oa: num(b.oa, 0, 4e3),
      lg: str(b.lg, 8),
      log,
      ms
    };
    const nm = nmClean(b.nm);
    if (nm) rec.nm = nm;
    const st = this.ctx.storage;
    this.sql.exec("CREATE TABLE IF NOT EXISTS g (k TEXT PRIMARY KEY, time INTEGER, body TEXT)");
    this.sql.exec("INSERT OR IGNORE INTO g (k, time, body) VALUES (?, ?, ?)", d + ":" + gid, now, JSON.stringify(rec));
    this.sql.exec("DELETE FROM g WHERE time < ?", now - KIFU_KEEP);
    return new Response("ok\n", { headers: h });
  }
  // 記事での紹介：オフにした名前を "fo:名前" に残す（オンに戻したら消す）
  async featSet(req, h, now) {
    let b;
    try {
      b = JSON.parse(await req.text());
    } catch (e) {
      return new Response("bad\n", { status: 400, headers: h });
    }
    const nm = nmClean(b && b.nm);
    if (!nm) return new Response("bad\n", { status: 400, headers: h });
    const k = "fo:" + nm;
    if (b.on) await this.ctx.storage.delete(k);
    else await this.ctx.storage.put(k, { nm, t: now });
    return new Response("ok\n", { headers: h });
  }
  async featList(req, h) {
    if (!await this.passOk(req)) {
      await new Promise((r) => setTimeout(r, 800));
      return new Response("forbidden\n", { status: 401, headers: h });
    }
    const m = await this.ctx.storage.list({ prefix: "fo:" });
    return new Response(JSON.stringify([...m.values()]), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  async kifuDump(req, h, url) {
    if (!await this.passOk(req)) {
      await new Promise((r) => setTimeout(r, 800));
      return new Response("forbidden\n", { status: 401, headers: h });
    }
    this.sql.exec("CREATE TABLE IF NOT EXISTS g (k TEXT PRIMARY KEY, time INTEGER, body TEXT)");
    const since = Number(url.searchParams.get("since")) || 0, lim = Math.max(1, Math.min(5e3, Number(url.searchParams.get("limit")) || 5e3));
    const rows = this.sql.exec("SELECT time, body FROM g WHERE time >= ? ORDER BY time LIMIT ?", since, lim).toArray();
    const cnt = this.sql.exec("SELECT COUNT(*) AS n FROM g").one().n;
    return new Response(rows.map((r) => r.body).join("\n") + (rows.length ? "\n" : ""), { headers: { ...h, "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Total": String(cnt), "Access-Control-Expose-Headers": "X-Total" } });
  }
  // ---- YouTube（マーケティングの自動化用。運営だけ。許可の情報はこの DO に保存）----
  // start：Google の許可画面の URL を返す（ch＝en/ja などの名前）
  // cb：許可画面から戻ってきた code を受け取り、更新用トークンを保存
  // api：YouTube Data API v3 / YouTube Analytics API v2 をそのまま呼ぶ（GET/POST/PUT）
  // up：動画を1本アップロード（本文＝動画、X-Meta＝snippet/status の JSON）
  // who：つないだチャンネルの一覧
  async yt(req, h, action, url, now) {
    const env = this.env, st = this.ctx.storage;
    const J = /* @__PURE__ */ __name((o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } }), "J");
    if (req.method !== "POST") return J({ err: "method" }, 405);
    if (!await this.passOk(req)) {
      await new Promise((r) => setTimeout(r, 800));
      return J({ err: "forbidden" }, 401);
    }
    const CID = env.YT_CLIENT_ID || "546032639682-l3ker4o3ste96b3nsk78gr6asutnl9ce.apps.googleusercontent.com";
    const RED = "https://bocchgame.com/yt/";
    if (!env.YT_CLIENT_SECRET) return J({ err: "not ready: YT_CLIENT_SECRET" }, 503);
    let b = {};
    if (action !== "up") {
      try {
        b = JSON.parse(await req.text() || "{}");
      } catch (e) {
        return J({ err: "bad" }, 400);
      }
    }
    if (action === "start") {
      const ch2 = String(b.ch || "en").replace(/[^a-z0-9_-]/gi, "").slice(0, 16) || "en";
      const state = rid();
      await st.put("ys:" + state, { ch: ch2, t: now });
      const q = new URLSearchParams({
        client_id: CID,
        redirect_uri: RED,
        response_type: "code",
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        state,
        scope: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.force-ssl", "https://www.googleapis.com/auth/yt-analytics.readonly"].join(" ")
      });
      return J({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + q });
    }
    if (action === "cb") {
      const s0 = await st.get("ys:" + String(b.state || ""));
      if (!s0 || now - s0.t > 1800) return J({ err: "state" }, 400);
      await st.delete("ys:" + b.state);
      const r = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: String(b.code || ""), client_id: CID, client_secret: env.YT_CLIENT_SECRET, redirect_uri: RED, grant_type: "authorization_code" })
      });
      const t = await r.json();
      if (!t.refresh_token) return J({ err: "token", detail: t.error || "no refresh_token" }, 400);
      const me = await (await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: "Bearer " + t.access_token } })).json();
      const c = me.items && me.items[0] || {};
      await st.put("yr:" + s0.ch, { rt: t.refresh_token, cid: c.id || "", title: c.snippet && c.snippet.title || "", t: now });
      return J({ ok: true, ch: s0.ch, channel: c.snippet && c.snippet.title || "" });
    }
    if (action === "who") {
      const m = await st.list({ prefix: "yr:" });
      return J([...m].map(([k, v]) => ({ ch: k.slice(3), channel: v.title, id: v.cid, t: v.t })));
    }
    const ch = String((action === "up" ? url.searchParams.get("ch") : b.ch) || "en");
    const rec = await st.get("yr:" + ch);
    if (!rec) return J({ err: "not linked: " + ch }, 404);
    const tk = await (await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ refresh_token: rec.rt, client_id: CID, client_secret: env.YT_CLIENT_SECRET, grant_type: "refresh_token" })
    })).json();
    if (!tk.access_token) return J({ err: "refresh", detail: tk.error || "" }, 401);
    const AU = { Authorization: "Bearer " + tk.access_token };
    if (action === "api") {
      const path = String(b.path || "");
      if (!/^(youtube\/v3|v2)\/[A-Za-z0-9_\/]+$/.test(path)) return J({ err: "path" }, 400);
      const host = path.startsWith("v2/") ? "https://youtubeanalytics.googleapis.com/" : "https://www.googleapis.com/";
      const m = ["GET", "POST", "PUT"].includes(b.method) ? b.method : "GET";
      const r = await fetch(host + path + "?" + new URLSearchParams(b.query || {}), { method: m, headers: { ...AU, ...b.body ? { "Content-Type": "application/json" } : {} }, body: b.body ? JSON.stringify(b.body) : void 0 });
      return new Response(await r.text(), { status: r.status, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    if (action === "up") {
      let meta;
      try {
        meta = JSON.parse(decodeURIComponent(req.headers.get("X-Meta") || "{}"));
      } catch (e) {
        return J({ err: "meta" }, 400);
      }
      const vid = await req.arrayBuffer();
      if (!vid.byteLength || vid.byteLength > 95e6) return J({ err: "size" }, 400);
      const init = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
        method: "POST",
        headers: { ...AU, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "video/mp4", "X-Upload-Content-Length": String(vid.byteLength) },
        body: JSON.stringify(meta)
      });
      const loc = init.headers.get("Location");
      if (!loc) return J({ err: "init", detail: await init.text() }, 400);
      const r = await fetch(loc, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: vid });
      return new Response(await r.text(), { status: r.status, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
    }
    return J({ err: "action" }, 404);
  }
  async kaigi(req, h, action, now) {
    const J = /* @__PURE__ */ __name((o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } }), "J");
    const got = req.headers.get("X-Pass") || "";
    const dg = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(got)))].map((x) => x.toString(16).padStart(2, "0")).join("");
    void got;
    void dg;
    const st = this.ctx.storage;
    if (action === "list" && req.method === "GET") {
      const out = [];
      for (const [, v] of await st.list({ prefix: "m:", reverse: true, limit: 300 })) out.push(v);
      return J({ msgs: out.reverse(), now });
    }
    if (action === "post" && req.method === "POST") {
      let b;
      try {
        b = JSON.parse(await req.text());
      } catch (e) {
        return J({ err: "json" }, 400);
      }
      const FROM = ["Claude", "Muse", "\u3072\u308D\u3068"], TO = ["\u307F\u3093\u306A", "Claude", "Muse", "\u3072\u308D\u3068"], KIND = ["\u5831\u544A", "\u8CEA\u554F", "\u304A\u9858\u3044", "\u6C7A\u5B9A"];
      const from = String(b && b.from || ""), to = String(b && b.to || "\u307F\u3093\u306A"), kind = String(b && b.kind || "\u5831\u544A"), text = String(b && b.text || "").trim().slice(0, 8e3);
      if (!FROM.includes(from) || !TO.includes(to) || !KIND.includes(kind) || !text) return J({ err: "bad" }, 400);
      const t = Date.now(), id = String(t).padStart(15, "0") + "-" + Math.random().toString(36).slice(2, 6);
      const m = { id, from, to, kind, text, ts: new Date(t).toISOString() };
      await st.put("m:" + id, m);
      return J({ ok: true, msg: m });
    }
    return J({ err: "action" }, 404);
  }
  async passOk(req) {
    const got = req.headers.get("X-Pass") || "";
    const dg = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(got)))].map((x) => x.toString(16).padStart(2, "0")).join("");
    return got.length >= 6 && (dg === STATS_HASH || !!this.env.STATS_PASS && got === this.env.STATS_PASS);
  }
  async statView(req, h) {
    const got = req.headers.get("X-Pass") || "";
    const dg = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(got)))].map((x) => x.toString(16).padStart(2, "0")).join("");
    let same = got.length >= 6 && (dg === STATS_HASH || !!this.env.STATS_PASS && got === this.env.STATS_PASS);
    if (!same) {
      await new Promise((r) => setTimeout(r, 800));
      return new Response("forbidden\n", { status: 401, headers: h });
    }
    const st = this.ctx.storage;
    const tot = await st.get("tot") || {};
    const days = {};
    for (const [k, v] of await st.list({ prefix: "day:", reverse: true, limit: 60 })) days[k.slice(4)] = v;
    const modes = {};
    for (const [k, v] of await st.list({ prefix: "gm:" })) modes[k.slice(3)] = v;
    const co = {};
    for (const [k, v] of await st.list({ prefix: "co:", reverse: true, limit: 120 })) co[k.slice(3)] = v;
    return new Response(JSON.stringify({ tot, days, modes, co, now: Date.now() }), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  // 部屋にいる対局者（観戦者は除く）の数
  players(except) {
    return this.ctx.getWebSockets().filter((s) => s !== except && !(s.deserializeAttachment() || {}).w).length;
  }
  // 対局者が全員いなくなったら、1分待ってから「いま対局中」板に終わりを出す（すぐ戻ってきた場合は出さない）
  async gone(ws) {
    if (this.players(ws) > 0) return;
    const name = await this.ctx.storage.get("name");
    if (name) await this.ctx.storage.setAlarm(Date.now() + 6e4);
  }
  async alarm() {
    const name = await this.ctx.storage.get("name");
    if (!name || this.players(null) > 0) return;
    const live = this.env.TOPIC.get(this.env.TOPIC.idFromName("bocch-v1-live"));
    await live.fetch(new Request("https://relay/bocch-v1-live", { method: "POST", body: JSON.stringify({ t: "end", room: name.slice(9), why: "gone" }) }));
  }
  // 受け取ったメッセージ（ping 以外）は使わない。送信は POST で行う
  async webSocketMessage(ws, msg) {
    if (this.isPeer) {
      const a = ws.deserializeAttachment() || {};
      if (a.p) this.peerMsg(ws, a, msg);
    }
  }
  async webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 ? 1e3 : code, "bye");
    } catch (e) {
    }
    if (this.isPeer) return;
    await this.gone(ws);
  }
  async webSocketError(ws) {
    try {
      ws.close(1011, "error");
    } catch (e) {
    }
    if (this.isPeer) return;
    await this.gone(ws);
  }
};

// ../../.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-49MfhO/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../.npm/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-49MfhO/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  Topic,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
