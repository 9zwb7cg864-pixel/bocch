import { rhStorePut, rhStoreGet, rhStoreDel, rhStoreSize } from "./rhstore.js";
import { reportReadKey, recentReports, monitorKey } from "./report_read.mjs";
import * as Bn from "./banners.js";
import { tournament, tournamentAlarm } from "./tournament.js";
import * as Week from "./weekrank.js";
import { matchPattern, won } from "./referee.js";
import {business, ingest} from "./business.js";
import * as Titles from "./titles.js";
import { rkSave } from "./rackets.js";
import { titleIndex, grantTitle } from "./titles.js";
import * as Xmas from "./xmas.js";
import * as NewYear from "./newyear.js";
// 期間のあるイベントに、決着した試合を知らせる（イベントごとに1回だけ数える）
const evOn = (now, env) => Xmas.active(now) || NewYear.active(now) || env.SS_TEST_NOW === "1";
async function evRated(...x) { await Xmas.rated(...x); await NewYear.rated(...x); }
import * as Invite from "./invite.js";
export { ticketCount as costumeTenCount, consumeCostumeTen } from "./xmas.js";
import { checkPass, cleanAdminData, reportImage, saveFields } from "./security.js";

// Sausage Smash のアカウント・ジェム・引き継ぎ（話題 ss-v1-acct の Durable Object の中で動く）
// 端末は最初に POST /ss-v1-acct/new で {id, sec} を受け取り、以後は毎回 {id, sec} を付けて呼ぶ。
// 名前・メールは受け取らない。ジェムの残高と買った記録はサーバーが持ち、コインや装備などのプロフィールは端末の写し（save）を預かる。
//   POST new                               … アカウントを作る → {id, sec}
//   POST me {id,sec}                       … 残高・月パス・特典・預けたプロフィール
//   POST save {id,sec,p}                   … プロフィールを預ける（32KBまで）
//   POST code {id,sec,pw}                  … 引き継ぎコードを出す（合言葉は4〜32文字）→ {code}
//   POST peek {code,pw}                  … つなぐ前に、つなぐ先の名前・レベル・レートを見るだけ
//   POST take {code,pw}                    … 別の端末をつなぐ → {id, sec}（前の端末もそのまま使える。最大8台。コードは何回でも使える）
//   POST age {id,sec,band}                 … 年齢区分（u16 / u20 / adult）。一度決めたら変えられない
//   POST link {id,sec,pack}                … 支払いリンクの URL（月の上限を超える場合は断る）
//   POST buy {id,sec,kind,k}               … ジェムでキャラ・ギアを買う（値段はサーバーの表で決める）
//   POST daily {id,sec}                    … ログインボーナス（日本時間で1日1回。7日目は10。1〜6日目のコインはゲーム側）＋月パスの毎日10
//   POST mission {id,sec}                  … 毎日のミッション3つ達成の報酬 2（1日1回）
//   POST rank {id,sec,lv}                  … ランクが上がった報酬 10（上がった分だけ、1回ずつ）
//   POST gacha {id,sec,kind,n}             … ジェムでガチャ（1回20・10連200でレア以上1つ確定）。抽選はサーバー → got:[[id,レア度]]
//   POST xclaim {id,sec,url}               … Xに感想を投稿した人にフランクフルト（投稿に自分のコードが入っているかを oEmbed で確かめる。1アカウント1回・1投稿1回）
//   POST xshare {id,sec}                  … 結果画面の「Xで結果をポスト」を押したお礼 5（日本時間で1日1回）
//   POST rate {id,sec,m,op,win,nm,ch}     … ランダム対戦の結果。両方の端末から同じ試合番号 m で届き、勝ち負けが合ったらレートを動かす
//   POST lb {id,sec}                      … 今シーズン（2か月ごと）のレート順位 上位100と自分の順位
//   POST srack {id,sec}                    … スーパーレアのラケットを受け取った印
//   POST adgo {id,sec}                    … アプリの「広告を見て100ジェム」を始める → {n}（合い札）。1日 AD_DAY 回まで
//   POST tvc {id,sec,k,q}                  … 「広告を見てコイン」の回数を数える（日本時間で1日 TV_DAY 回）。q を付けると聞くだけ → {n, max}。k＝その1回の合い札（同じ k は数え直さない）。コインはゲーム側
//   GET  adssv?…                           … Google（AdMob）からの「見終わった」の知らせ。署名を確かめてジェムを足す
//   POST bst {id,sec,v,md,n,r,T,S,L,H,E} … 調整のための集計（人どうしのシングルス1試合ぶんの数の表）。版・日・レートの帯ごとの合計に足す。GET bstr で合計を読む
//   POST credit（中継の中からだけ）         … Stripe の知らせを受けてジェム・月パスを付ける

// メールの言語ごとの版：{ en: {ti, bo}, ko: {...}, ... }
const MTR_L = ["ja", "en", "id", "zh-TW", "ko", "th", "vi"];
function mtrClean(v) { if (!v || typeof v !== "object") return null; const cl = (x, n) => String(x || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, "").trim().slice(0, n); const o = {};
  for (const l of MTR_L) { const t = v[l]; if (!t) continue; const ti = cl(t.ti, 60), bo = cl(t.bo, 900); if (ti && bo) o[l] = { ti, bo }; } return Object.keys(o).length ? o : null; }
export const SS_PACKS = {          // 値段（円）→ ジェム
  p120: { yen: 120, gem: 60 }, p610: { yen: 610, gem: 320 }, p1220: { yen: 1220, gem: 680 },
  p3060: { yen: 3060, gem: 1800 }, p6100: { yen: 6100, gem: 3800 }, pass: { yen: 480, gem: 0, sub: 1 }, bp960: { yen: 960, gem: 0, bpu: 1 },
  st480: { yen: 480, gem: 180, cht: 1, one: 1 },   // 初心者パック（12/25）：キャラ引換券1枚＋ジェム180個。まだお金を払っていない人が1回だけ
};
// 初心者パックを買えるか：まだ1回も払っていない・引換券で仲間にできるキャラが残っている
const stCan = a => !a.st1 && !(a.spent > 0) && !a.pass && !(a.payHold || []).some(x => x.pack === "st480") &&
  !(a.log || []).some(x => x?.pack && SS_PACKS[x.pack] && !x.rf && !x.sb && x.live !== false) &&
  CHARS.filter(k => !CH_SOON.includes(k) && !(a.chars || []).includes(k)).length > (a.cht | 0);
const stKey = id => "stPaid:" + id;
// 有償ジェム（お金で買ったジェム）を無償と分けて数える（12/20。資金決済法の基準日未使用残高を出すため）。
// gp＝持っているジェムのうち有償の個数、gy＝その円の値段。使う時は無償から先に減らすので、ジェムが gp より少なくなった分だけ有償が減る。
// 配ったジェム（イベント・報酬・埋め合わせ）は無償のまま。試しの買い物（sb）・テストの支払い（live でない）は有償に数えない。
// 月パスの毎日のジェム（10個）は、お金を払った人だけが受け取るので有償に数える（1個あたり 480円÷300個）。
const PASS_GEM_YEN = 480 / 300;
function paidInit(a) {
  if (a.gp != null) return a;
  let n = 0, y = 0;   // 前からある残高：買った記録から有償の分を出す（多めに見積もる＝残っているジェムを有償から数える）
  for (const x of a.log || []) { const P = SS_PACKS[x?.pack]; if (!P || !P.gem || x.live === false || x.sb) continue; n += P.gem; y += +x.yen || P.yen; }
  a.gp = Math.min(Math.max(0, a.gem | 0), n); a.gy = n ? Math.round(y * a.gp / n) : 0; return a;
}
function paidClamp(a) { paidInit(a); const g = Math.max(0, a.gem | 0); if (a.gp > g) { a.gy = a.gp ? Math.round(a.gy * g / a.gp) : 0; a.gp = g; } return a; }
function paidAdd(a, n, yen) { paidInit(a); a.gp += n; a.gy = Math.round(a.gy + yen); return a; }
export const ssPaid = { paidInit, paidClamp, paidAdd };
// Stripe の支払いリンク（作ったら番号と URL をここに書く）。plink_… → パックの名前
export const SS_PLINK = {
  plink_1UkMqHJtlikVXrFtUlvqef9E: "p120", plink_1UkMrMJtlikVXrFt9K3T60WB: "p610", plink_1UkMtZJtlikVXrFt7zi9vk2n: "p1220",
  plink_1UkMuWJtlikVXrFtn5My6kw6: "p3060", plink_1UkMvOJtlikVXrFtLD8Xc2tt: "p6100", plink_1UkMwEJtlikVXrFtdfSihDq7: "pass",
  plink_1Ul7y9JtlikVXrFtMY2eKmwk: "bp960", plink_1UqWlVJtlikVXrFttpqivTdI: "st480",
};
export const SS_LINKS = {
  p120: "https://buy.stripe.com/fZudRae3qg3Ya0y49abEA02", p610: "https://buy.stripe.com/8x29AU5wU6to8Wu0WYbEA03",
  p1220: "https://buy.stripe.com/7sY3cw5wUdVQ1u27lmbEA04", p3060: "https://buy.stripe.com/eVqeVe6AY6to3Ca49abEA05",
  p6100: "https://buy.stripe.com/3cI3cw1gEbNI3Ca9tubEA06", pass: "https://buy.stripe.com/6oU5kEaReeZUc8GbBCbEA07",
  bp960: "https://buy.stripe.com/9B69AU6AYeZUb4CcFGbEA0e", st480: "https://buy.stripe.com/28E7sMbVieZU0pY5debEA0f",
};
// 東南アジア（インドネシア・ベトナム・タイ）だけ半額。出すかどうかは、つないでいる国（Cloudflare の判定）で決める。
// 払った後に、カードの発行国も確かめる（worker.js の hook。違えば自動で返金）
export const SEA_CC = ["ID", "TH"];
const NO_SELL = ["VN", "KR"];   // 現地の消費税の登録が済むまで、売らない国（遊ぶのは今まで通り）
export const SS_SEA = {   // パック → 半額の支払いリンク
  p120: "https://buy.stripe.com/3cI14o8J6050egOfRSbEA08", p610: "https://buy.stripe.com/4gM00k8J6eZU0pY9tubEA09",
  p1220: "https://buy.stripe.com/00wdRa7F2bNIb4C6hibEA0a", p3060: "https://buy.stripe.com/5kQdRa3oM2d8dcKbBCbEA0b",
  p6100: "https://buy.stripe.com/dRm9AUaRe3hc6OmfRSbEA0c", pass: "https://buy.stripe.com/cNi00ke3q5pkfkSfRSbEA0d",
};
export const SS_SEA_PL = {   // 半額の plink_… → パック
  plink_1UknW3JtlikVXrFtSSI3Sho1: "p120", plink_1UknX3JtlikVXrFtBgeqAGd6: "p610", plink_1UknXTJtlikVXrFtDGkU9OwC: "p1220",
  plink_1UknYJJtlikVXrFtU7U2NROu: "p3060", plink_1UknYiJtlikVXrFt2Xtj813X: "p6100", plink_1UknZgJtlikVXrFtc5vo7nMK: "pass",
};
const seaOn = cc => SEA_CC.includes(cc) && Object.keys(SS_SEA).length > 0;
// 国 → 通貨（ゲームの中で「約 $0.80」の目安を出す）
const CUR = { US: "USD", ID: "IDR", VN: "VND", TH: "THB", KR: "KRW", TW: "TWD", HK: "HKD", CN: "CNY", PH: "PHP", MY: "MYR", SG: "SGD", IN: "INR", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", BR: "BRL", MX: "MXN", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", TR: "TRY", SA: "SAR", AE: "AED", ZA: "ZAR",
  DE: "EUR", FR: "EUR", IT: "EUR", ES: "EUR", NL: "EUR", BE: "EUR", AT: "EUR", IE: "EUR", PT: "EUR", FI: "EUR", GR: "EUR", SK: "EUR", SI: "EUR", LT: "EUR", LV: "EUR", EE: "EUR", LU: "EUR" };
const FX = {};   // 為替（1円あたり）。1日1回取りに行く
async function fxGet(st, now) {
  if (FX.r && now - FX.t < 86400) return FX.r;
  const sv = await st.get("fx"); if (sv && now - sv.t < 86400) { FX.r = sv.r; FX.t = sv.t; return FX.r; }
  try { const j = await (await fetch("https://open.er-api.com/v6/latest/JPY")).json(); if (j && j.rates) { FX.r = j.rates; FX.t = now; await st.put("fx", { r: j.rates, t: now }); } } catch (e) {}
  return FX.r || (sv && sv.r) || null;
}
const WEL = 60;   // はじめましてのジェム（アカウントごとに1回）
const CHAR_GEM = 300, GEAR_GEM = { N: 60, R: 180, SR: 480 }, SR_LINE = 1220;
const GEAR_DIRECT_END = Date.UTC(2027, 1, 1) / 1000 - 9 * 3600;   // ギアを一覧から直接買えるのは今シーズン（2027年1月31日）まで。2月1日0時（日本時間）から受け付けない。「今日のおすすめ」は続く
const CHARS = ["chorizo", "frank", "wiener", "bologna", "hotdog"];
const profileChar = k => CHARS.includes(k) ? k : "sausage";
const PROFILE_SKILLS = new Set(["hayai", "kime", "kankyu", "line", "renda", "kabe", "rejump"]);
const CH_SOON = ["bologna"];   // 近日公開（まだ買えない）。ゲームにも soon で送るので、ここから外すとブラウザ版とアプリ版で同時に買えるようになる
// 衣装（キャラ専用。名前は「キャラ_衣装」）。COS_BP：シーズン番号 → そのシーズンのバトルパス有料50段目の衣装
// 衣装ガチャの中身（ゲームの衣装の一覧 COSD から書き出したもの。サンタ・非公開・準備中は除く）。名前 → [キャラ, N/R/SR]
export const SS_COS = {"sausage_hero":["sausage","N"],"sausage_hachimaki":["sausage","N"],"sausage_halo":["sausage","N"],"sausage_medal":["sausage","N"],"sausage_bandana":["sausage","N"],"chorizo_vampire":["chorizo","N"],"chorizo_champion":["chorizo","N"],"chorizo_medal":["chorizo","N"],"chorizo_bandana":["chorizo","N"],"chorizo_scarf":["chorizo","N"],"frank_king":["frank","N"],"frank_bowtie":["frank","N"],"frank_scarf":["frank","N"],"frank_halo":["frank","N"],"frank_hachimaki":["frank","N"],"wiener_knight":["wiener","N"],"wiener_scarf":["wiener","N"],"wiener_bandana":["wiener","N"],"wiener_medal":["wiener","N"],"wiener_bowtie":["wiener","N"],"bologna_angel":["bologna","N"],"bologna_ribbon":["bologna","N"],"bologna_scarf":["bologna","N"],"bologna_halo":["bologna","N"],"bologna_bandana":["bologna","N"],"sausage_neko":["sausage","N"],"sausage_tie":["sausage","N"],"sausage_hara":["sausage","N"],"chorizo_horns":["chorizo","N"],"chorizo_phones":["chorizo","N"],"chorizo_bell":["chorizo","N"],"frank_neko":["frank","N"],"frank_sash":["frank","N"],"frank_tie":["frank","N"],"wiener_phones":["wiener","N"],"wiener_hara":["wiener","N"],"wiener_horns":["wiener","N"],"bologna_neko":["bologna","N"],"bologna_bell":["bologna","N"],"bologna_sash":["bologna","N"],"sausage_cape_blue":["sausage","N"],"sausage_cape_black":["sausage","N"],"sausage_scarf_blue":["sausage","N"],"sausage_scarf_yellow":["sausage","N"],"sausage_phones_red":["sausage","N"],"sausage_horns_gold":["sausage","N"],"sausage_bow_red":["sausage","N"],"sausage_bow_black":["sausage","N"],"sausage_sash_white":["sausage","N"],"sausage_tie_blue":["sausage","N"],"sausage_bell_red":["sausage","N"],"sausage_bandana_red":["sausage","N"],"sausage_set_0":["sausage","N"],"sausage_set_1":["sausage","N"],"sausage_set_2":["sausage","N"],"chorizo_cape_purple":["chorizo","N"],"chorizo_cape_white":["chorizo","N"],"chorizo_scarf_red":["chorizo","N"],"chorizo_scarf_sky":["chorizo","N"],"chorizo_phones_silver":["chorizo","N"],"chorizo_horns_silver":["chorizo","N"],"chorizo_bow_black":["chorizo","N"],"chorizo_band_black":["chorizo","N"],"chorizo_hara_black":["chorizo","N"],"chorizo_sash_gold":["chorizo","N"],"chorizo_tie_black":["chorizo","N"],"chorizo_bandana_sky":["chorizo","N"],"chorizo_set_3":["chorizo","N"],"chorizo_set_4":["chorizo","N"],"chorizo_set_5":["chorizo","N"],"frank_cape_red":["frank","N"],"frank_cape_green":["frank","N"],"frank_scarf_blue":["frank","N"],"frank_scarf_purple":["frank","N"],"frank_phones_yellow":["frank","N"],"frank_horns_black":["frank","N"],"frank_band_red":["frank","N"],"frank_bandana_green":["frank","N"],"frank_hara_green":["frank","N"],"frank_bell_green":["frank","N"],"frank_bow_yellow":["frank","N"],"frank_tie_purple":["frank","N"],"frank_set_6":["frank","N"],"frank_set_7":["frank","N"],"frank_set_2":["frank","N"],"wiener_cape_red":["wiener","N"],"wiener_cape_pink":["wiener","N"],"wiener_scarf_green":["wiener","N"],"wiener_scarf_black":["wiener","N"],"wiener_phones_pink":["wiener","N"],"wiener_horns_gold":["wiener","N"],"wiener_band_white":["wiener","N"],"wiener_bandana_black":["wiener","N"],"wiener_sash_blue":["wiener","N"],"wiener_tie_red":["wiener","N"],"wiener_bell_blue":["wiener","N"],"wiener_hara_blue":["wiener","N"],"wiener_set_0":["wiener","N"],"wiener_set_4":["wiener","N"],"wiener_set_3":["wiener","N"],"bologna_cape_purple":["bologna","N"],"bologna_cape_sky":["bologna","N"],"bologna_scarf_blue":["bologna","N"],"bologna_scarf_yellow":["bologna","N"],"bologna_phones_purple":["bologna","N"],"bologna_horns_pink":["bologna","N"],"bologna_band_pink":["bologna","N"],"bologna_bow_sky":["bologna","N"],"bologna_hara_pink":["bologna","N"],"bologna_tie_pink":["bologna","N"],"bologna_bell_pink":["bologna","N"],"bologna_ribbon_sky":["bologna","N"],"bologna_set_8":["bologna","N"],"bologna_set_1":["bologna","N"],"bologna_set_6":["bologna","N"],"sausage_fx_fire":["sausage","R"],"sausage_fx_stars":["sausage","R"],"sausage_fx_rainbow":["sausage","R"],"sausage_fx_thunder":["sausage","R"],"chorizo_fx_dark":["chorizo","R"],"chorizo_fx_fire":["chorizo","R"],"chorizo_fx_bolt":["chorizo","R"],"chorizo_fx_boom":["chorizo","R"],"frank_fx_ice":["frank","R"],"frank_fx_sakura":["frank","R"],"frank_fx_gold":["frank","R"],"frank_fx_fire":["frank","R"],"wiener_fx_thunder":["wiener","R"],"wiener_fx_ice":["wiener","R"],"wiener_fx_star":["wiener","R"],"wiener_fx_comet":["wiener","R"],"bologna_fx_heart":["bologna","R"],"bologna_fx_rainbow":["bologna","R"],"bologna_fx_heart2":["bologna","R"],"bologna_fx_sakura":["bologna","R"],"sausage_fx2_0":["sausage","R"],"chorizo_fx2_0":["chorizo","R"],"frank_fx2_1":["frank","R"],"wiener_fx2_1":["wiener","R"],"bologna_fx2_2":["bologna","R"],"sausage_fx2_2":["sausage","R"],"chorizo_fx2_3":["chorizo","R"],"frank_fx2_3":["frank","R"],"wiener_fx2_4":["wiener","R"],"bologna_fx2_4":["bologna","R"],"sausage_fx2_5":["sausage","R"],"chorizo_fx2_5":["chorizo","R"],"frank_fx2_6":["frank","R"],"wiener_fx2_6":["wiener","R"],"bologna_fx2_7":["bologna","R"],"sausage_fx2_7":["sausage","R"],"chorizo_fx2_8":["chorizo","R"],"frank_fx2_8":["frank","R"],"wiener_fx2_9":["wiener","R"],"bologna_fx2_9":["bologna","R"],"sausage_fx2_10":["sausage","R"],"chorizo_fx2_10":["chorizo","R"],"frank_fx2_11":["frank","R"],"wiener_fx2_11":["wiener","R"],"bologna_fx2_12":["bologna","R"],"sausage_fx2_12":["sausage","R"],"chorizo_fx2_13":["chorizo","R"],"frank_fx2_13":["frank","R"],"wiener_fx2_14":["wiener","R"],"bologna_fx2_14":["bologna","R"],"sausage_fx2_15":["sausage","R"],"chorizo_fx2_15":["chorizo","R"],"frank_fx2_16":["frank","R"],"wiener_fx2_16":["wiener","R"],"bologna_fx2_17":["bologna","R"],"sausage_fx2_17":["sausage","R"],"chorizo_fx2_18":["chorizo","R"],"frank_fx2_18":["frank","R"],"wiener_fx2_19":["wiener","R"],"bologna_fx2_19":["bologna","R"],"sausage_fx2_20":["sausage","R"],"chorizo_fx2_20":["chorizo","R"],"frank_fx2_21":["frank","R"],"wiener_fx2_21":["wiener","R"],"bologna_fx2_22":["bologna","R"],"sausage_fx2_22":["sausage","R"],"chorizo_fx2_23":["chorizo","R"],"frank_fx2_23":["frank","R"],"wiener_fx2_24":["wiener","R"],"bologna_fx2_24":["bologna","R"],"sausage_fx2_25":["sausage","R"],"chorizo_fx2_25":["chorizo","R"],"frank_fx2_26":["frank","R"],"wiener_fx2_26":["wiener","R"],"bologna_fx2_27":["bologna","R"],"sausage_fx2_27":["sausage","R"],"chorizo_fx2_28":["chorizo","R"],"frank_fx2_28":["frank","R"],"wiener_fx2_29":["wiener","R"],"bologna_fx2_29":["bologna","R"],"sausage_fx2_30":["sausage","R"],"chorizo_fx2_30":["chorizo","R"],"frank_fx2_31":["frank","R"],"wiener_fx2_31":["wiener","R"],"bologna_fx2_32":["bologna","R"],"sausage_fx2_32":["sausage","R"],"chorizo_fx2_33":["chorizo","R"],"frank_fx2_33":["frank","R"],"wiener_fx2_34":["wiener","R"],"bologna_fx2_34":["bologna","R"],"sausage_fx2_35":["sausage","R"],"chorizo_fx2_35":["chorizo","R"],"frank_fx2_36":["frank","R"],"wiener_fx2_36":["wiener","R"],"bologna_fx2_37":["bologna","R"],"sausage_fx2_37":["sausage","R"],"chorizo_fx2_38":["chorizo","R"],"frank_fx2_38":["frank","R"],"wiener_fx2_39":["wiener","R"],"bologna_fx2_39":["bologna","R"],"sausage_fx2_40":["sausage","R"],"chorizo_fx2_40":["chorizo","R"],"frank_fx2_41":["frank","R"],"wiener_fx2_41":["wiener","R"],"bologna_fx2_42":["bologna","R"],"sausage_fx2_42":["sausage","R"],"chorizo_fx2_43":["chorizo","R"],"frank_fx2_43":["frank","R"],"frank_ousama":["frank","SR"],"frank_blackcoat":["frank","SR"],"frank_samurai":["frank","SR"],"frank_hoodie":["frank","SR"],"frank_wizard":["frank","SR"],"frank_adventurer":["frank","SR"],"frank_chef":["frank","SR"],"frank_aloha":["frank","SR"],"sausage_baseball":["sausage","SR"],"sausage_pilot":["sausage","SR"],"sausage_explorer":["sausage","SR"],"chorizo_firefighter":["chorizo","SR"],"chorizo_football":["chorizo","SR"],"chorizo_rock":["chorizo","SR"],"wiener_happi":["wiener","SR"],"wiener_basket":["wiener","SR"],"wiener_diver":["wiener","SR"],"wiener_matador":["wiener","SR"],"sausage_knight":["sausage","SR"],"sausage_detective":["sausage","SR"],"chorizo_cowboy":["chorizo","SR"]};
const COS = ["sausage_santa", "chorizo_santa", "frank_santa", "wiener_santa", ...Object.keys(SS_COS), ...Object.keys(NewYear.COS)];
// 衣装ガチャ（ひろとさん 12/17）：ジェムだけ。1回40・10連400（10連はレア以上1つ確定）。N80・R18・SR2%。SRが出ないまま100回目はSR確定（全キャラ合わせて数え、SRで0に戻る）。かぶりはコイン N35・R105・SR280
export const COSGA_OFF = new Set(["frank_blackcoat", "frank_samurai", "frank_hoodie", "frank_wizard", "sausage_baseball"]);   // 衣装ガチャから外したスーパーレア（どのキャラも4着。持っている人の分はそのまま）
const NY_POOL = { cosR: [], cosN: [] };   // おみくじの中吉・吉で出る衣装（衣装ガチャのスーパーレア以外。準備中のキャラは除く）
for (const [k, [c, r]] of Object.entries(SS_COS)) if (r !== "SR" && !COSGA_OFF.has(k) && !CH_SOON.includes(c)) NY_POOL["cos" + r].push([k, c]);
export const COSGA = { c1: 40, odds: [["N", 80], ["R", 18], ["SR", 2]], ten: 100, dupe: { N: 35, R: 105, SR: 280 } };
const RK_LIM = 100;   // パスの50段目の限定ラケットの番号（ゲームの LIM と同じ）
const COS_BP = { 1: ["sausage_santa", "chorizo_santa", "frank_santa", "wiener_santa"] };   // 50段目でもらえる衣装（ボロニアのサンタは無し）
// 持っている衣装。今のシーズンの有料50段目を受け取り済みなら、その衣装も入れる（衣装を足す前に受け取った人の分）
const cosOf = (a, now) => { const s = new Set((a && a.cos) || []), sn = seaN(now), c = COS_BP[sn]; if (c && a && a.bpu === sn && a.bpc && a.bpc.s === sn && (a.bpc.p || []).includes(50)) c.forEach(k => s.add(k)); return [...s].filter(k => COS.includes(k)); };
const LIMIT = { u16: 5000, u20: 10000, adult: Infinity };
// ギアのレア度（ゲームの一覧から書き出したもの）。kind: rk ラケット・sh シューズ・gt ガット・hd 被り物 → id → N/R/SR
export const SS_GEAR = {"rk":{"1":"N","2":"N","3":"N","4":"N","5":"N","6":"N","7":"N","8":"N","9":"N","10":"N","11":"N","12":"N","13":"N","14":"N","15":"N","16":"N","17":"N","18":"N","19":"N","20":"N","21":"N","22":"N","23":"N","24":"N","25":"N","26":"N","27":"N","28":"N","29":"N","30":"N","31":"N","32":"N","33":"N","34":"N","35":"N","36":"N","37":"N","38":"N","39":"N","40":"N","41":"N","42":"N","43":"N","44":"N","45":"N","46":"N","47":"N","48":"N","49":"N","50":"N","51":"N","52":"N","53":"N","54":"N","55":"N","56":"N","57":"N","58":"N","59":"N","60":"R","61":"R","62":"R","63":"R","64":"R","65":"R","66":"R","67":"R","68":"R","69":"R","70":"R","71":"R","72":"R","73":"R","74":"R","75":"R","76":"R","77":"R","78":"R","79":"R","80":"R","81":"R","82":"R","83":"R","84":"R","85":"R","86":"R","87":"R","88":"R","89":"R","90":"SR","91":"SR","92":"SR","93":"SR","94":"SR","95":"SR","96":"SR","97":"SR","98":"SR","99":"SR"},"sh":{"1":"N","2":"N","3":"N","4":"N","5":"N","6":"N","7":"N","8":"R","9":"R","10":"R","11":"R","12":"R","13":"R","14":"R","15":"R","16":"R","17":"R","18":"SR","19":"SR","20":"SR","21":"SR"},"gt":{"1":"N","2":"N","3":"N","4":"N","5":"R","6":"R","7":"R","8":"R","9":"R","10":"R","11":"SR","12":"SR","13":"SR","14":"SR"},"hd":{"1":"N","2":"N","3":"N","4":"N","5":"N","6":"R","7":"R","8":"R","9":"SR","10":"SR"}};

// 今日のおすすめ（日本時間の日付で決まる。全員同じ。2割引）。ジェムの品はサーバーで買う、コインの品はゲーム側
const OFF = 0.8, COIN = { N: 250, R: 750, SR: 2000 };
function offers(day) {
  let h = 2166136261; for (const c of day) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const r = () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
  const pick = (kinds, rar) => { const k = kinds[Math.floor(r() * kinds.length)], L = Object.keys(SS_GEAR[k]).filter(id => SS_GEAR[k][id] === rar); return { kind: k, id: L[Math.floor(r() * L.length)], r: rar }; };
  const a = pick(["rk"], "SR"), b = pick(["rk"], "R"), c = pick(["sh", "gt", "hd"], "R"), d = pick(["rk", "sh", "gt", "hd"], "N");
  return [{ ...a, cur: "gem", base: GEAR_GEM.SR }, { ...b, cur: "coin", base: 1250 }, { ...c, cur: "coin", base: COIN.R }, { ...d, cur: "coin", base: COIN.N }].map(o => ({ ...o, price: Math.round(o.base * OFF) }));
}
const enc = new TextEncoder();
// ===== iPhone アプリの購入（Apple のアプリ内課金）を確かめる =====
// アプリが送ってくる購入の証明（JWS）は、Apple の証明書 3 枚（x5c）で署名されている。
// いちばん上が Apple Root CA - G3 であること、3 枚が順につながっていること、署名が合うことを確かめる。秘密の鍵はいらない。
const APPLE_G3 = "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179";
const b64d = s => { const t = atob(String(s).replace(/-/g, "+").replace(/_/g, "/").replace(/\s/g, "")); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
const hexOf = u => [...u].map(x => x.toString(16).padStart(2, "0")).join("");
function tlv(u, p) { let l = u[p + 1], h = 2; if (l & 0x80) { const n = l & 0x7f; if (n < 1 || n > 4) throw new Error("der"); l = 0; for (let i = 0; i < n; i++) l = l * 256 + u[p + 2 + i]; h = 2 + n; } if (p + h + l > u.length) throw new Error("der"); return { tag: u[p], s: p + h, e: p + h + l, h }; }
function kids(u, t) { const o = []; let p = t.s; while (p < t.e) { const c = tlv(u, p); o.push(c); p = c.e; } return o; }
function certOf(der) {
  const top = tlv(der, 0), [tbs, alg, sig] = kids(der, top), f = kids(der, tbs), o = f[0].tag === 0xa0 ? 1 : 0;
  const tm = t => { const s = new TextDecoder().decode(der.subarray(t.s, t.e)), y = t.tag === 0x17 ? (+s.slice(0, 2) < 50 ? "20" : "19") + s.slice(0, 2) : s.slice(0, 4), r = t.tag === 0x17 ? s.slice(2) : s.slice(4);
    return Date.UTC(+y, +r.slice(0, 2) - 1, +r.slice(2, 4), +r.slice(4, 6), +r.slice(6, 8), +r.slice(8, 10)) / 1000; };
  const v = kids(der, f[o + 3]), spki = f[o + 5];
  return { tbs: der.subarray(tbs.s - tbs.h, tbs.e), alg: hexOf(der.subarray(alg.s, alg.e)), sig: der.subarray(sig.s + 1, sig.e), from: tm(v[0]), to: tm(v[1]), spki: der.subarray(spki.s - spki.h, spki.e) };
}
function rawSig(d, n) { const t = tlv(d, 0), [r, s] = kids(d, t), o = new Uint8Array(2 * n); const put = (x, at) => { let b = d.subarray(x.s, x.e); while (b.length > n && b[0] === 0) b = b.subarray(1); if (b.length > n) throw new Error("sig"); o.set(b, at + n - b.length); }; put(r, 0); put(s, n); return o; }
async function ecKey(spki) { const h = hexOf(spki), c = h.includes("2a8648ce3d030107") ? "P-256" : h.includes("2b81040022") ? "P-384" : null; if (!c) throw new Error("curve");
  return { k: await crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: c }, false, ["verify"]), n: c === "P-256" ? 32 : 48 }; }
async function signedBy(c, parent) { const hash = c.alg.includes("2a8648ce3d040303") ? "SHA-384" : c.alg.includes("2a8648ce3d040302") ? "SHA-256" : null; if (!hash) return false;
  const K = await ecKey(parent.spki); return crypto.subtle.verify({ name: "ECDSA", hash }, K.k, rawSig(c.sig, K.n), c.tbs); }
// 合っていれば購入の中身（productId, transactionId, bundleId, environment など）を返す。合わなければ null
async function appleJws(jws, now, root = APPLE_G3) {
  try {
    const p = String(jws || "").split("."); if (p.length !== 3 || jws.length > 20000) return null;
    const hd = JSON.parse(new TextDecoder().decode(b64d(p[0]))); if (hd.alg !== "ES256" || !Array.isArray(hd.x5c) || hd.x5c.length !== 3) return null;
    const ders = hd.x5c.map(b64d), cs = ders.map(certOf);
    if (hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", ders[2]))) !== root) return null;
    for (const c of cs) if (now < c.from - 300 || now > c.to) return null;
    if (!(await signedBy(cs[1], cs[2])) || !(await signedBy(cs[0], cs[1]))) return null;
    const K = await ecKey(cs[0].spki); if (K.n !== 32) return null;
    if (!(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, K.k, b64d(p[2]), new TextEncoder().encode(p[0] + "." + p[1])))) return null;
    return JSON.parse(new TextDecoder().decode(b64d(p[1])));
  } catch (e) { return null; }
}
// ===== iPhone アプリの「広告を見てジェム」（AdMob のリワード広告）=====
// 見終わると Google がこのサーバーを直接呼ぶ（GET adssv）。その知らせの署名を Google の公開鍵で確かめてから足す。
// ゲームからの「見たよ」では足さない（作り物の知らせ・連打で増えないようにするため）。足すだけで、ほかの中身は変えない。
export const AD_GEM = 100, AD_DAY = 0;   // 1回のジェム、1日の回数（日本時間）。12/14：ごほうびはコインに変わった（ゲーム側で渡す）ので、ジェムは配らない＝0回
export const TV_COIN = 100, TV_DAY = 3;   // 「広告を見てコイン」（ブラウザ・アプリ共通）：1回のコイン、1日の回数（日本時間）。回数は tvc で数える（12/19。前は端末の日付で数えていて、端末の日付を変えると何度でも受け取れた）
export const AD_UNITS = ["1093153338"];   // 自分の広告枠の番号（ca-app-pub-…/ の後ろの数字）。入れると、ほかの人の広告枠からの知らせは受けない
const AD_KEYS_URL = "https://www.gstatic.com/admob/reward/verifier-keys.json";
let adKeys = null, adKeysT = 0;
async function adKey(kid, now) {
  if (!adKeys || now - adKeysT > 43200 || !adKeys[kid]) {   // 鍵は入れ替わるので、半日ごと・知らない番号が来た時に取り直す
    if (adKeys && now - adKeysT < 60) return adKeys[kid] || null;
    try { const r = await fetch(AD_KEYS_URL), j = await r.json(), o = {}; for (const k of (j && j.keys) || []) o[String(k.keyId)] = k.base64; if (Object.keys(o).length) { adKeys = o; adKeysT = now; } } catch (e) {}
  }
  return (adKeys && adKeys[kid]) || null;
}
// 知らせの URL（? より後ろ）を確かめる。合っていれば中身（user_id, custom_data, transaction_id, ad_unit など）を返す。合わなければ null
export async function adVerify(query, now, keyOf = adKey) {
  try {
    const q = String(query || "").replace(/^\?/, ""), i = q.indexOf("&signature="); if (i < 1 || q.length > 4000) return null;
    const msg = q.slice(0, i), P = new URLSearchParams(q), kid = String(P.get("key_id") || ""), sig = String(P.get("signature") || "");
    const pub = kid && sig && await keyOf(kid, now); if (!pub) return null;
    const K = await ecKey(b64d(pub)); if (K.n !== 32) return null;
    if (!(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, K.k, rawSig(b64d(sig), 32), enc.encode(msg)))) return null;
    const o = {}; for (const [k, v] of P) o[k] = v; return o;
  } catch (e) { return null; }
}
// App Store の商品の番号 → パック（月パスは、アプリではまだ売らない）
const IAP_BUNDLE = "com.sausagesmash.game";
export const SS_IAP = { "com.sausagesmash.game.gem60": "p120", "com.sausagesmash.game.gem320": "p610", "com.sausagesmash.game.gem680": "p1220",
  "com.sausagesmash.game.gem1800": "p3060", "com.sausagesmash.game.gem3800": "p6100", "com.sausagesmash.game.bp960": "bp960", "com.sausagesmash.game.start480": "st480" };
const PKC = new Set();   // この入れ物の中で、もう索引を書いたプロフィールの鍵
async function pkOf(st, id) { const pk = (await sha("pf:" + id)).slice(0, 16); if (!PKC.has(pk)) { PKC.add(pk); await st.put("px:" + pk, id); } return pk; }   // プロフィールを開くための鍵（アカウントの番号そのものは出さない）
async function sha(s) { const b = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))); return [...b].map(x => x.toString(16).padStart(2, "0")).join(""); }
function rnd(n, a) { const r = crypto.getRandomValues(new Uint8Array(n)); let s = ""; for (const x of r) s += a[x % a.length]; return s; }
const ID_A = "abcdefghijkmnopqrstuvwxyz23456789", CODE_A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/* 名前の禁止ワード（暴言・下ネタ・差別など）。正規化してから部分一致で見る */
const NG_W="しね,ころす,ぶっころ,だまれ,くたばれ,ざこ,きも,きめえ,ころしてやる,きえろ,うざ,うぜ,きもい,きしょい,ばか,あほ,まぬけ,ぶす,でぶ,くそ,ごみくず,くずやろう,きちがい,がいじ,つんぼ,めくら,かたわ,しなじん,ちゃんころ,にが,ちんこ,ちんぽ,ちんちん,まんこ,ちくび,おっぱい,せっくす,おなに,せんずり,ふぇら,くんに,ぱいずり,なかだし,やりまん,やりちん,びっち,ぺにす,れいぷ,ごうかん,ちかん,うんこ,うんち,ちんかす,まんかす,ぼっき,しゃせい,せいし,ばいしゅん,へんたい,fuck,fuk,shit,bitch,dick,cock,pussy,cunt,nigger,nigga,faggot,whore,slut,asshole,bastard,retard,porn,penis,vagina,rape,sex,kuso,unko,unchi,chinko,chinpo,manko,oppai,kimoi,uzai,baka,ahou,shine,死ね,消えろ,雑魚,氏ね,殺す,殺し,糞,屑,池沼,基地外,気違い,支那,強姦,痴漢,射精,勃起,陰茎,膣,精子,売春,淫,犯す,乳首,変態,障害者,知恵遅れ,おっぱ,勃ち,おちん,おまん,けつあな,けつのあな,珍古,ちん棒,ちんぼう,ぽこちん,がちいき,ダウン症,だうんしょう,しょうがいず,しょうがいじ".split(",");
const NG_OK="きもの,きもも,ざこば,きもち,きもだめし,きもいり,きもつたま,しねま,すしね,ましね,しねん,ばかんす,あほうどり,きくそ,ぶすけ,にがて,にがい,にがお,にがう,ちかんせ,せいしゅん,せいしき,せいしん,せいしつ,shinee,sunshine,moonshine,essex,sussex,sexy,おまんじゅう,おまんじゆう,おちんぎん,たおちん".split(",");
function ngNorm(s){s=String(s||"").normalize("NFKC").toLowerCase();
 s=s.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));
 s=s.replace(/[ぁぃぅぇぉっゃゅょゎ]/g,c=>({"ぁ":"あ","ぃ":"い","ぅ":"う","ぇ":"え","ぉ":"お","っ":"つ","ゃ":"や","ゅ":"ゆ","ょ":"よ","ゎ":"わ"})[c]);
 s=s.replace(/[0134578@$!|]/g,c=>({"0":"o","1":"i","3":"e","4":"a","5":"s","7":"t","8":"b","@":"a","$":"s","!":"i","|":"i"})[c]);
 return s.replace(/[^a-zぁ-ゖ一-龯々]/g,"");}
function ngBad(s){const n=ngNorm(s),m=n.replace(/つ/g,""),W=ngBad.W||(ngBad.W=NG_W.map(ngNorm).filter(Boolean)),O=ngBad.O||(ngBad.O=NG_OK.map(ngNorm));
 for(const t of [n,m]){let u=t;for(const o of O)u=u.split(t===m?o.replace(/つ/g,""):o).join("_");for(const w of W)if(u.includes(t===m?w.replace(/つ/g,""):w))return true;}return false;}
function ngSafe(s,d){return ngBad(s)?(d||"ソーセージ"):s;}
// ゲームの版。開いたままの人に「新しい版があります」を出したいとき、ゲーム（fr.js の SSV）を同じ数に上げて公開したあとで、ここを上げる
const SS_VER = 3;
// iPhone アプリ向け。アプリの中のゲームは入れた時の版のままなので、ここで「更新してください」を出させる。
//  APP_VER＝App Store に出ている版（ゲームの SSV）。アプリの SSV がこれより小さいと「App Storeで更新してください」の帯が出る。
//           App Store に新しい版が出てから進める（審査中に進めると、まだ更新できない人に案内が出る）。
//  APP_MIN＝これより古い SSV のアプリは遊べなくする。SSV 6 以上（1.0.3 ビルド29〜）はゲーム全体を止めて App Store へ案内し、
//           それより前のアプリはオンライン対戦の入口だけ止まる。ひろとさんの決まり（12/16）：新しい版が出たら、更新しないと遊べない
//           → ふだんは APP_VER と同じ数（下の行のまま）。新しい版を App Store に出して、ページで更新できるのを確かめてから APP_VER を進める。
//  APP_URL＝App Store のページ。
const APP_VER = 13, APP_MIN = APP_VER, APP_URL = "https://apps.apple.com/jp/app/id6845876443";
const T1_LST = "sysm_t1top";   // 試験版に誘う上位10人の一覧の置き場
// 運営の決まったメール（合言葉なしで出す分）。lst があるものは、出した瞬間の対象者を1回だけ数えて、その人たちにだけ届ける
const SYSM = [
  { id: "s_ios1", t: 1797073133, g: 0, ti: "iOS版、近日公開！",
    bo: "Sausage SmashのiOS版（iPhoneアプリ）を、近日App Storeで公開します🍎\n\nアプリ版とブラウザ版は別のゲームではなく、中身は同じです。同じアカウントで遊べて、データもそのままつながります。ブラウザ版もこれまでどおり遊べるので、好きな方で遊んでください。\n\nアプリ版は動きが軽く、ホーム画面からすぐ遊べるのが良いところです。公開したらまたお知らせします！\n\nAndroid版も近日お知らせします🤖",
    tr: { en: { ti: "iOS version coming soon!", bo: "The iOS (iPhone app) version of Sausage Smash is coming to the App Store soon 🍎\n\nThe app and the browser version are the same game. You can play with the same account and your data carries over. The browser version stays, so play whichever you like.\n\nThe app runs lighter and opens right from your home screen. We'll let you know when it's out!\n\nAndroid is coming soon too 🤖" } } },
  { id: "s_en1", t: 1797073342, g: 300, lst: "sysm_en1", ti: "エナジーについて",   // t：ゲームでエナジーを外したあとに、その時刻へ書き換える
    bo: "エナジーへのご意見をたくさんいただき、ありがとうございます。\n\nエナジーは、このゲームをもっと小さな規模で考えていた頃に入れた仕組みです。ここ数日でたくさんの方に遊んでいただけるようになり、正直なところ、ここまで伸びるとは想定していませんでした。状況が大きく変わったので、エナジーはなくしました。\n\nなくすと決めていながらすぐに対応できず、そのあいだ不便な思いをさせてしまい、申し訳ありません。\n\n月パス、またはバトルパスのアップグレードをお持ちの方には、お詫びとして300ジェムをお送りします。" },
  { id: "s_v2", t: 1797086350, g: 0, ti: "調整をいつ入れるかの投票を始めました",
    bo: "いつもSausage Smashで遊んでいただき、ありがとうございます。\n\nヘアピンなど、ネット前の球が強すぎる今の状態を直す調整の投票は、賛成1,729票・反対123票で、調整を入れることに決まりました。結果がはっきりしたため、12月31日を待たずに締め切りました。予定を変えることになり、申し訳ありません。\n\n続いて、この調整をいつ入れるかを決める投票を始めました。\n① なるべく早く調整する（シーズンの途中で入れる）\n② シーズンが終わるのを待つ（次のシーズンから入れる）\n\nそれぞれのよい点と気になる点は、ホームの「いつ調整する？」から見られます。票の多い方に決めます。\n\n締め切り：12月15日 23:59\nどちらに投票しても、ジェム10個をお渡しします（始めたばかりの方は、5試合遊ぶと投票できます）。",
    tr: { en: { ti: "Vote: when should the fix be made?", bo: "Thank you for playing Sausage Smash.\n\nThe vote on fixing the current state where net shots such as hairpins are too strong ended with 1,729 for and 123 against, so the fix will be made. Since the result was clear, we closed the vote early instead of waiting until December 31. Sorry for the change of plans.\n\nWe have now started a vote on when to make the fix:\n(1) As soon as possible (in the middle of the season)\n(2) Wait for the season to end (from the next season)\n\nYou can see the pros and cons of each from \"When to adjust?\" on the home screen. The option with more votes wins.\n\nDeadline: December 15, 23:59 (JST)\nWhichever you vote for, you get 10 gems (new players can vote after playing 5 matches)." } } },
  { id: "s_ios2", t: 1797243925, g: 0, ti: "iOS版を公開しました！",
    bo: "Sausage SmashのiOS版（iPhone・iPadアプリ）を、App Storeで公開しました🍎\nApp Storeで「Sausage Smash」と検索して入れてください。無料です。アプリは動きが軽く、ホーム画面からすぐ遊べます。\n\n【ブラウザ版で遊んでいる方へ】\nアプリでのGoogle・Appleのかんたん連携は、まもなくのアップデートで入ります。アップデート後は、ブラウザ版と同じGoogleかAppleでサインインするだけで、同じデータで遊べます。\n今すぐつなぎたい方は、設定の「引き継ぎ・連携」からコードと合言葉でつなげます。\n\nブラウザ版もこれまでどおり遊べます。Android版も準備中です🤖",
    tr: { en: { ti: "The iOS version is out!", bo: "The iOS version of Sausage Smash (iPhone and iPad app) is now on the App Store 🍎\nSearch for \"Sausage Smash\" on the App Store to get it. It's free. The app runs lighter and opens right from your home screen.\n\n[If you play in the browser]\nEasy linking with Google and Apple in the app is coming in an update very soon. After the update, just sign in with the same Google or Apple account as the browser version to play with the same data.\nTo link right now, open \"Transfer / Link\" in Settings and use the code and passphrase.\n\nThe browser version stays as it is. An Android version is on the way too 🤖" } } },
  { id: "s_t1inv", t: 1797345259, g: 0, lst: T1_LST, top: 10, ti: "調整の試験版 テストプレイのお願い",   // 試験版（sausagesmash.com/t1）に誘う。シングルスのランキング上位10人（GET t1top で固定した一覧）にだけ届く
    bo: "いつもSausage Smashで遊んでいただき、ありがとうございます。\nこのメールは、シングルスのランキング上位10人の方だけに送っています。\n\nネット前の球が強すぎる今の状態を直す調整の「試験版」を作りました。本番に入れる前に、上位のみなさんに遊んでもらい、手応えを教えてほしいです。\n\n【試験版で変えたところ】\n・ドロップとカット：軌道の低さはそのままで、少し遅くしました（落ちるまでが約0.1秒長くなります）\n・ネット（ふつうのネット前の球）：ネットの上を通る高さを16cm低くしました\n・ネット前で浮いた球（タイミングがずれた球、崩れた体勢で打った球など、1.65mより高い所で触れる球）は、強く叩けるようにしました（スマッシュの返しは今までどおりです）\n・ブロック（スマッシュを前に落とす返し）：落ちる場所を約40cm奥にしました。スマッシュを打った人が、前の球に間に合いやすくなります\n・スピンネット：試験版では無くしました。スピンネットの操作をすると、ふつうのネット前の球が出ます\n\n【スピンネットを無くした理由】\nスピンネットは白帯のすぐ上を通ってネットのすぐ近くに落ちるので、相手は叩けません。しかも、どの高さからでも打てます。そのため、ふつうのネット前を叩けるようにしても、スピンネットを打ち続ければリスクなしでネット前の打ち合いを続けられてしまいます。こちらの試しでも、打ち合いの中身はほとんどがスピンネットでした。「ネット前から抜け出せない」を直すために、試験版ではいったん無くして様子を見ます。無くして物足りないか、打ち合いが減ったかを、ぜひ教えてください。\n\nスマッシュ・クリア・ロブ・足の速さは変えていません。数値はまだ仮のもので、みなさんの声を見て決めます。\n\n【お礼】\nご協力いただいた方（試験版で対戦して、感想を送ってくれた方）には、お礼に300ジェムをプレゼントします。後日、ゲームの中のメールでお送りします。\n\n【参加のしかた】\n1. 公式Discordに入ってください：discord.gg/AusxzphP3Z\n2. 運営のアカウント（Sausagesmash.official）にDMで、このメールの画面の画像（スクリーンショット）と、ゲーム内の名前を送ってください\n3. 確認できたら、招待した方だけが入れる試験用のチャンネルにお招きします。試験版のアドレスと遊び方は、そこに置いてあります\n\n【試験版について】\n・本番とは別のページです。本番のレート・コイン・装備は変わりません\n・装備なしの最初の状態で始まります\n・対戦は、試験版を開いている人どうしだけで当たります。相手を探しやすいように、試験用のチャンネルで対戦の募集ができます。感想もそこに書けます\n\nよろしくお願いします。",
    tr: { en: { ti: "Invitation: playtest the balance test build", bo: "Thank you for playing Sausage Smash.\nThis mail is sent only to the top 10 players in the singles ranking.\n\nWe made a test build of the fix for net shots being too strong. Before it goes into the real game, we would like top players to try it and tell us how it feels.\n\n[What is changed in the test build]\n- Drops and cuts: the same low path, but a little slower (about 0.1 s longer until they land)\n- Net shot (the normal one): passes 16 cm lower over the net\n- A shuttle floating at the net (a mistimed shot, a shot hit off balance, and so on: one you can touch higher than 1.65 m) can now be hit down hard (returns of smashes are as before)\n- Block (the smash return dropped to the front): lands about 40 cm deeper, so the player who smashed can reach it more easily\n- Spin net: removed in the test build. The spin net input now gives a normal net shot\n\n[Why the spin net is removed]\nThe spin net passes just above the tape and lands right next to the net, so the opponent cannot hit it down. It can also be played from any height. So even if normal net shots can be hit down, a player can keep a net rally going with no risk by playing spin nets again and again. In our own trials, most shots in net rallies were spin nets. To fix \"you cannot get out of the net rally\", the test build removes it for now to see what happens. Please tell us whether the game feels lacking without it, and whether net rallies became fewer.\n\nSmash, clear, lob and movement speed are unchanged. The numbers are not final. We will decide after hearing from you.\n\n[Thank-you gift]\nPlayers who help (play matches in the test build and send us their thoughts) will receive 300 gems as thanks. We will send them later by in-game mail.\n\n[How to join]\n1. Join the official Discord: discord.gg/AusxzphP3Z\n2. Send a DM to the staff account (Sausagesmash.official) with a screenshot of this mail and your in-game name\n3. After we check it, we will invite you to a test channel that only invited players can enter. The address of the test build and how to play are posted there\n\n[About the test build]\n- It is a separate page. Your rating, coins and gear in the real game do not change\n- You start from scratch with no gear\n- You are matched only with other players who have the test build open. To make it easier to find an opponent, you can look for matches in the test channel. You can also write your thoughts there\n\nThank you!" } } },
  { id: "s_t1inv2", t: 1797345259, g: 0, fids: ["81227103", "97318320", "36736346", "82191975", "11260824", "66838167"], ti: "調整の試験版 テストプレイのお願い",   // 同じ誘い。テストプレイに手を挙げてくれた人（フレンド番号）にだけ届く。人を足す時は fids に番号を足す
    bo: "いつもSausage Smashで遊んでいただき、ありがとうございます。\nこのメールは、テストプレイに手を挙げてくださった方にお送りしています。\n\nネット前の球が強すぎる今の状態を直す調整の「試験版」を作りました。本番に入れる前に、みなさんに遊んでもらい、手応えを教えてほしいです。\n\n【試験版で変えたところ】\n・ドロップとカット：軌道の低さはそのままで、少し遅くしました（落ちるまでが約0.1秒長くなります）\n・ネット（ふつうのネット前の球）：ネットの上を通る高さを16cm低くしました\n・ネット前で浮いた球（タイミングがずれた球、崩れた体勢で打った球など、1.65mより高い所で触れる球）は、強く叩けるようにしました（スマッシュの返しは今までどおりです）\n・ブロック（スマッシュを前に落とす返し）：落ちる場所を約40cm奥にしました。スマッシュを打った人が、前の球に間に合いやすくなります\n・スピンネット：試験版では無くしました。スピンネットの操作をすると、ふつうのネット前の球が出ます\n\n【スピンネットを無くした理由】\nスピンネットは白帯のすぐ上を通ってネットのすぐ近くに落ちるので、相手は叩けません。しかも、どの高さからでも打てます。そのため、ふつうのネット前を叩けるようにしても、スピンネットを打ち続ければリスクなしでネット前の打ち合いを続けられてしまいます。こちらの試しでも、打ち合いの中身はほとんどがスピンネットでした。「ネット前から抜け出せない」を直すために、試験版ではいったん無くして様子を見ます。無くして物足りないか、打ち合いが減ったかを、ぜひ教えてください。\n\nスマッシュ・クリア・ロブ・足の速さは変えていません。数値はまだ仮のもので、みなさんの声を見て決めます。\n\n【お礼】\nご協力いただいた方（試験版で対戦して、感想を送ってくれた方）には、お礼に300ジェムをプレゼントします。後日、ゲームの中のメールでお送りします。\n\n【参加のしかた】\n1. 公式Discordに入ってください：discord.gg/AusxzphP3Z\n2. 運営のアカウント（Sausagesmash.official）にDMで、このメールの画面の画像（スクリーンショット）と、ゲーム内の名前を送ってください\n3. 確認できたら、招待した方だけが入れる試験用のチャンネルにお招きします。試験版のアドレスと遊び方は、そこに置いてあります\n\n【試験版について】\n・本番とは別のページです。本番のレート・コイン・装備は変わりません\n・装備なしの最初の状態で始まります\n・対戦は、試験版を開いている人どうしだけで当たります。相手を探しやすいように、試験用のチャンネルで対戦の募集ができます。感想もそこに書けます\n\nよろしくお願いします。",
    tr: { en: { ti: "Invitation: playtest the balance test build", bo: "Thank you for playing Sausage Smash.\nThis mail is sent to players who offered to help with playtesting.\n\nWe made a test build of the fix for net shots being too strong. Before it goes into the real game, we would like you to try it and tell us how it feels.\n\n[What is changed in the test build]\n- Drops and cuts: the same low path, but a little slower (about 0.1 s longer until they land)\n- Net shot (the normal one): passes 16 cm lower over the net\n- A shuttle floating at the net (a mistimed shot, a shot hit off balance, and so on: one you can touch higher than 1.65 m) can now be hit down hard (returns of smashes are as before)\n- Block (the smash return dropped to the front): lands about 40 cm deeper, so the player who smashed can reach it more easily\n- Spin net: removed in the test build. The spin net input now gives a normal net shot\n\n[Why the spin net is removed]\nThe spin net passes just above the tape and lands right next to the net, so the opponent cannot hit it down. It can also be played from any height. So even if normal net shots can be hit down, a player can keep a net rally going with no risk by playing spin nets again and again. In our own trials, most shots in net rallies were spin nets. To fix \"you cannot get out of the net rally\", the test build removes it for now to see what happens. Please tell us whether the game feels lacking without it, and whether net rallies became fewer.\n\nSmash, clear, lob and movement speed are unchanged. The numbers are not final. We will decide after hearing from you.\n\n[Thank-you gift]\nPlayers who help (play matches in the test build and send us their thoughts) will receive 300 gems as thanks. We will send them later by in-game mail.\n\n[How to join]\n1. Join the official Discord: discord.gg/AusxzphP3Z\n2. Send a DM to the staff account (Sausagesmash.official) with a screenshot of this mail and your in-game name\n3. After we check it, we will invite you to a test channel that only invited players can enter. The address of the test build and how to play are posted there\n\n[About the test build]\n- It is a separate page. Your rating, coins and gear in the real game do not change\n- You start from scratch with no gear\n- You are matched only with other players who have the test build open. To make it easier to find an opponent, you can look for matches in the test channel. You can also write your thoughts there\n\nThank you!" } } },
  { id: "s_t1gem", t: 1797920321, g: 300, fids: ["81227103", "17417481", "66838167", "85113962", "75254380", "81429008", "95083306"], ti: "テストプレイのお礼（300ジェム）",   // 試験版で対戦して感想を書き、Discord の試験用チャンネルにフレンド番号を書いた人にだけ届く。人を足す時は fids に番号を足す
    bo: "試験版のテストプレイにご協力いただき、ありがとうございました。\n感想はこれからの調整に役立てます。\n\nお礼として300ジェムをお送りします。\n\nこれからもSausage Smashをよろしくお願いします。",
    tr: { en: { ti: "Thanks for playtesting (300 gems)", bo: "Thank you for helping us playtest the test build.\nWe will use your feedback for future balance changes.\n\nAs thanks, here are 300 gems.\n\nThank you for playing Sausage Smash!" } } },
  { id: "s_v3", t: 1797399811, g: 0, ti: "調整は「なるべく早く」に決まりました",   // いつ調整するかの投票の結果（① 2,495票・② 562票）。全員に届く
    bo: "いつもSausage Smashで遊んでいただき、ありがとうございます。\n\n調整をいつ入れるかの投票は、12月15日 23:59に締め切りました。\n\n① なるべく早く調整する：2,495票\n② シーズンが終わるのを待つ：562票\n\nこの結果から、調整はシーズンの途中で、なるべく早く入れます。投票してくださったみなさん、ありがとうございました。\n\nいまは、ランキング上位の方々と一緒に調整を進めています。本番に入れる前の試験版を遊んでもらい、その手応えをもとに数値を決めてから入れます。入れる日が決まったら、またお知らせします。\n\n投票の時にお伝えしたとおり、調整のあとは次のようにします。\n・調整のすぐあとの数試合は、負けてもレートが下がらないようにします\n・レートが変わらない対戦も作り、新しい調整に慣れる練習ができるようにします\n\nこれからもSausage Smashをよろしくお願いします。",
    tr: { en: { ti: "The fix will come as soon as possible", bo: "Thank you for playing Sausage Smash.\n\nThe vote on when to make the fix closed on December 15 at 23:59 (Japan time).\n\n1. Fix it as soon as possible: 2,495 votes\n2. Wait until the season ends: 562 votes\n\nBased on this result, the fix will be made as soon as possible, during the season. Thank you to everyone who voted.\n\nWe are now working on the fix together with top-ranked players. They are playing a test build before it goes live, and we will set the numbers based on their feedback. We will let you know once the date is decided.\n\nAs promised when the vote started, after the fix:\n- For the first few matches right after the fix, your rating will not go down even if you lose\n- We will add matches where your rating does not change, so you can practice and get used to the new balance\n\nThank you for your continued support of Sausage Smash." } } },
  { id: "s_107", t: 1798068995, g: 0, ti: "不具合を修正しました（1.0.7）",   // 1.0.7 の不具合修正のお知らせ。全員に届く（12/24）
    bo: "いつもSausage Smashで遊んでいただき、ありがとうございます。\n\n不具合の修正を行いました。\n\n【直したこと】\n・クランランキングを開くと落ちることがある\n・フレンド対戦や観戦で、画面が固まることがある\n・ランダム対戦で勝っても、レートが付かないことがある\n・通信が遅れた時に、相手の球が急に飛ぶ\n・キャラクターの体が真っ黒になることがある\n・試合の後、ホームのキャラクターに試合中の姿勢や光が残る\n・シーズンパスの報酬を受け取る途中で、コインが消えることがある\n・iOS 16・17で、アプリを開いた瞬間に落ちることがある\n\n対戦中に回線が切れた時の、勝ち負けの決め方も見直しました。\n\n【アプリで遊んでいる方へ】\nApp Storeで1.0.7に更新してください。ブラウザ版は、そのまま遊べます。\n\n不具合を見つけた時は、公式Discordの不具合報告に送っていただけると助かります。",
    tr: { en: { ti: "Bug fixes (1.0.7)", bo: "Thank you for playing Sausage Smash.\n\nWe have fixed several bugs.\n\n[Fixed]\n- The game could crash when opening the clan ranking\n- The screen could freeze in friend matches or while watching\n- Rating was sometimes not added after winning a random match\n- The opponent's shot could jump suddenly when the connection was slow\n- The character's body could turn completely black\n- The character on the home screen could keep its pose or glow from the match\n- Coins could disappear while claiming season pass rewards\n- On iOS 16 and 17, the app could crash right after opening\n\nWe also improved how the winner is decided when the connection drops during a match.\n\n[If you play in the app]\nPlease update to 1.0.7 on the App Store. The browser version needs no update.\n\nIf you find a bug, please report it in the bug report channel on our official Discord." } } },
  { id: "s_andtest", t: 1798197480, g: 0, ti: "📱 Android版のテスター募集中！",   // Android 版のクローズドテスト（12人×14日）のテスター募集。全員に届く
    bo: "Google Play で公開するため、14日間テストに参加してくれる人を探しています。Android のスマホかタブレットがあれば参加できます。参加のしかたは Discord のお知らせを見てね。",
    tr: { en: { ti: "📱 Looking for Android testers!", bo: "To release on Google Play, we are looking for people to join a 14-day test. Anyone with an Android phone or tablet can join. See the announcement on our Discord for how to join." } } },
];
// 持ち主の道具・まとめて数える処理の読み込み（12/18）：この入れ物（SQLite）の読み込みは同期で、1回に数千件読むとその間（1〜2秒）全員の処理が止まっていた。
// 12/17 の夜は混む時間に全件読みが続き、そのたびに試合の結果・保存が待たされて、結果が届かない試合が増えた（20:47 からは数分すべて 500）。
// 100件ずつ読み、そのたびにタイマーで一息ついて、待っているほかの人の処理を先に通す。返すものは st.list と同じ（同じ並び・同じ上限）
const LIST_PAGE = 100, nap = () => new Promise(r => setTimeout(r, 0));
async function slowList(st, o) {
  const lim = o.limit > 0 ? o.limit : Infinity, out = new Map(); let q = Object.assign({}, o);
  for (;;) {
    const n = Math.min(LIST_PAGE, lim - out.size); q.limit = n;
    const m = await st.list(q); let last;
    for (const [k, v] of m) { out.set(k, v); last = k; }
    if (m.size < n || out.size >= lim) return out;
    q = Object.assign({}, o);
    if (o.reverse) q.end = last;   // 降順では前のページの末尾を含めず、それより古いキーへ
    else { delete q.start; q.startAfter = last; }
    await nap();
  }
}
const SYSB = new Map(), XSC = {};   // 対象者の一覧を作っている途中（同じ一覧を何人もが同時に作り始めないように）
async function sysmList(st, m, now) {   // 対象者の一覧（出した瞬間に1回だけ作る）
  let L = await st.get(m.lst); if (L) return L;
  if (m.top) return sysmBuild(st, m, now);   // ランキングの上位は1件読むだけなので、その場で作る
  // 全部のアカウントから作る一覧は、100件ずつ一息つきながら作るので、この問い合わせでは待たない（待つ間に同じ人の別の処理が入り、
  // 呼んだ側が読んだ古いアカウントで上書きしないように。Codex の指摘 12/18）。できるまでは「まだ入っていない」として扱い、次の問い合わせから届く
  if (!SYSB.has(m.lst)) { const job = sysmBuild(st, m, now).catch(() => null).finally(() => SYSB.delete(m.lst)); SYSB.set(m.lst, job); }
  return null;
}
// シングルスのランキング（lb:季節）はメモリに持ち、ストレージへの書き込みは10秒に1回にまとめる（12/18）。
// 前は試合が決まるたびに最大1600人分（約100KB）を読み書きしていた。中身はアカウント（a:）の写しなので、入れ物が入れかわって最後の10秒分が消えても、次の試合で戻る
const LBC = new WeakMap();
async function lbGet(st, lk) {
  let C = LBC.get(st); if (!C) { C = { k: "", v: null, dirty: false, tm: 0 }; LBC.set(st, C); }
  if (C.k !== lk) { if (C.dirty) await lbFlush(st); const v = (await st.get(lk)) || {}; if (C.k !== lk) { C.k = lk; C.v = v; C.dirty = false; } }
  return C.v;
}
function lbDirty(st) {   // 中身を変えた後に呼ぶ（10秒以内に書く）
  const C = LBC.get(st); if (!C) return; C.dirty = true;
  if (!C.tm) C.tm = setTimeout(() => { C.tm = 0; lbFlush(st).catch(() => {}); }, 10000);
}
async function lbFlush(st) { const C = LBC.get(st); if (!C || !C.dirty || !C.k) return; C.dirty = false; await st.put(C.k, C.v); }
function lbTrim(lb) { const ks = Object.keys(lb); if (ks.length > 1600) ks.sort((p, q) => lb[q][0] - lb[p][0]).slice(1500).forEach(k => delete lb[k]); }
async function sysmBuild(st, m, now) {
  let L;
  if (m.top) {   // シングルスのランキング（レート）の上位 m.top 人。作った瞬間の順位で固定する（並べ方はランキングの画面 lb と同じ）。top は確かめ用の [レート, 名前]
    const all = Object.entries(await lbGet(st, "lb:" + seaN(now))).sort((p, q) => q[1][0] - p[1][0]).slice(0, m.top);
    L = { t: now, ids: all.map(x => x[0]), top: all.map(x => [x[1][0], x[1][1] || ""]) }; await st.put(m.lst, L); return L;
  }
  const ids = []; let after;   // 全部のアカウントを一度に覚えない（500件ずつ見て、番号だけ残す）
  for (;;) { const all = await slowList(st, { prefix: "a:", startAfter: after, limit: 500 });
    for (const [k, v] of all) { after = k; if (!v || !v.id) continue; const pass = v.pass && v.pass.end > now && ["active", "trialing", "past_due"].includes(v.pass.st || "active"); if (pass || v.bpu === seaN(now)) ids.push(v.id); }
    if (all.size < 500) break; }
  L = { t: now, ids }; await st.put(m.lst, L); return L;
}
const MAILC = {}, MAIL_OWNH = "04fcf3505f7daa525e468c08170298a387cd3e6543fa9be441c92360dbd733db";
export { MAIL_OWNH };
const TURNC = {};
/* 中継（TURN）の一時パス（Cloudflare Realtime TURN、期限24時間）。30分は同じものを返す。now は秒。
   12/25：アカウントの入れ物を通さず、入口（worker.js）でも返す。前は入れ物の中だけで返していて、入れ物が落ちた・重い時（12/25 13:12〜18:04）に
   起動したゲームは一時パスを受け取れず、その後ずっと中継なしだった（つなぐ記録の56%が中継なし。ふだんは2%） */
export async function ssTurn(env, now) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) return { ice: [], why: "nokey:" + (env.TURN_KEY_ID ? 1 : 0) + (env.TURN_KEY_TOKEN ? 1 : 0) };
  if (TURNC.v && now < TURNC.t + 1800) return { ice: TURNC.v };
  try {
    const r = await fetch("https://rtc.live.cloudflare.com/v1/turn/keys/" + String(env.TURN_KEY_ID).trim() + "/credentials/generate-ice-servers", { method: "POST", headers: { Authorization: "Bearer " + String(env.TURN_KEY_TOKEN).trim(), "Content-Type": "application/json" }, body: JSON.stringify({ ttl: 86400 }), signal: AbortSignal.timeout(5000) });
    const j = await r.json().catch(() => ({})); let ice = j.iceServers || [];
    if (!r.ok) return { ice: [], why: "api:" + r.status };
    if (!Array.isArray(ice)) ice = [ice];
    ice = ice.map(x => ({ ...x, urls: (Array.isArray(x.urls) ? x.urls : [x.urls]).filter(u => !/:53\b/.test(u)) }));
    if (ice.length) { TURNC.v = ice; TURNC.t = now; }
    return { ice };
  } catch (e) { return { ice: [], why: "ex" }; }
}
const FQ_MOVE_END = Date.parse("2026-12-25T00:00:00+09:00") / 1000;   // 分ける前（12/18）の申請・さそいを ss-v1-acct から引き取るのはこの時まで
const RMD = new Map();   // 決まった試合の結果（試合の番号 → { t, w: 勝った人, l: 負けた人, d: 動いたレート }）。15分だけ覚える
const rdGet = async (st, m) => { let dn = RMD.get(m); if (!dn) { try { dn = await st.get("rd:" + m); } catch (e) {} } return dn || null; };   // 結果（rate）で決まった試合か（メモリ → ストレージ。rd: は消さないので古い試合も分かる）
const GO_1219 = 1797606000;   // 12/19 0:00（日本時間）
const DELA_KEEP = 30 * 86400;
const delaRest = a => { const { sh, shs, outh, code, p, glog, log, req, adj, gem, gp, gy, bpu, bpc, gear, cos, chars, cht, gtk, gtk10, ctk10, cgp, spent, titles, srGot, xg, ...r } = a || {}; return r; };   // 控え dela: の rest（12/22）   // 消したアカウントの持ち物の控え（dela:）を残す日数（12/22）
const SRV_VER = "1/2-ch2";   // サーバーの版（持ち主の見張りの一覧 sus に出す。本番に出たかを確かめるため。サーバーを直すたびに進める）
// 途中で切れた試合が、どの道で決まったか（rf の y）を、負けた側の画面に出す理由にまとめる（12/15）。
// 前は理由を返していなくて、自分の通信がとぎれて負けた人にも「その時の点数で負けになりました」と出ていた（点数で勝っていた人には不具合に見える）
// gap＝負けた側の合図が止まっていた／away＝負けた側が画面を離れていた／done＝相手の結果で試合が終わっていた／score＝どちらが切ったか分からず点数で決めた
const ffWhy = y => { const s = String(y || ""); return /gap|stopped|nohb/.test(s) ? "gap" : /away/.test(s) ? "away" : /^done/.test(s) ? "done" : /^score/.test(s) ? "score" : ""; };
const RHB = new Map();   // 対戦中の合図：試合の番号 → { アカウント: { t: 最後に届いた時刻, g: 途切れに気づいた時刻 } }（メモリだけ）
// シングルスの試合番号は組み合わせの後で端末が作る。再戦も同じ2人の記録から引き継ぐ。
async function singlesPair(st, id, op, now) {
  const pair = await st.get("sqLast:" + id);
  if (!pair || pair.op !== op || now - pair.t > 10800) return null;
  const other = await st.get("sqLast:" + op);
  return other?.code === pair.code && other.op === id ? pair : null;
}
const waiting = (queue, cs) => Array.from(queue.values()).filter(v => v.cs === cs).length;
// 決着と利用状況を一緒に保存し、同じ試合を再送で数え直さない。
const titlesOn = env => env?.SS_RANK === "1" && env.SS_TEST_NOW !== "1";
const rankClock = (now,env) => ({ now, titles: titlesOn(env), wk: jstWeek(now), today: jstDay(now), sea: seaN(now), season });
async function recordResult(st, key, result, inTx) {
  const save = async tx => {
    const prev = await tx.get(key);
    if (prev?.done || prev?.w) return;
    const counts = await tx.get("matchCounts") || { ranked: 0, casual: 0 };
    counts[result.cs ? "casual" : "ranked"]++;
    await tx.put(key, result);
    await tx.put("matchCounts", counts);
  };
  return inTx ? save(st) : st.transaction(save);
}

// 結果の確定前に通常保存に混ぜないよう、画面からも保存時にも同じ判定を使う。
async function matchReward(st, m, id) {
  if (typeof m !== "string" || !/^[a-zA-Z0-9]{8,24}$/.test(m)) return { reward: 0 };
  const x = await st.get("dqx:" + m);
  if (x) {
    if (x.bad || ![...x.A, ...x.B].includes(id)) return { reward: 0 };
    if (!x.done) return { wait: 1 };
    if (x.lv) return x.B.includes(id) ? { reward: 1, win: 1 } : { reward: 0 };
    if (!x.one && x.rp[id] == null) return { wait: 1 };
    const win = Number(x.winners ? x.winners.includes(id) : x.d?.[id] > 0);
    return x.rp[id] === win ? { reward: 1, win } : { reward: 0 };
  }
  const r = await st.get("rd:" + m) || await st.get("rf:" + m);
  if (!r) {
    const pending = await st.get("rm:" + m);
    return pending && (pending.id === id || pending.op === id) ? { wait: 1 } : { reward: 0 };
  }
  if (r.v) return { reward: 0 };
  if (!r.w) return { wait: 1 };
  if (r.w === id) return { reward: 1, win: 1 };
  return r.both && r.l === id ? { reward: 1, win: 0 } : { reward: 0 };
}

const SQ_FAR_WAIT = 6;   // 国がちがう人と組むまでに待つ秒数（カジュアル。ランク戦は sqCfg の fw）
// ランク戦で組んでよいレート差（12/22）。探し始めは b0、1秒ごとに s ずつ広げ、cap より離れた相手とは組まない（前は25秒で誰とでも組んでいた）。
// 2人とも top 以上なら上限なし（上の人は人数が少ないので、待つほど広げ続ける）。any が 1 以上なら、その秒数で誰とでも組む（前の動きに戻す時に使う）。
// 様子を見ながら変えられるように、持ち主の道具 osqb で入れた値（sqCfg）があればそちらを使う。サーバーを入れ替えずに変わる。
// カジュアルはレートが動かないので、今までどおり早く組む。シングルスもダブルス（チームの平均）も同じ
// fw＝ランク戦で国がちがう相手と組むまでに待つ秒数（12/30）。前はカジュアルと同じ6秒。ランク戦はレートの近い相手を探すので、6秒たつと国ちがいと組むことが多く、
// 遅れの大きい試合（100ms以上）がカジュアルの約2倍だった（12/30 15時〜：ランク戦12%・カジュアル5%、回線だけでも10%対4%）。近い相手を長めに待つ
const SQ_DEF = { b0: 120, s: 10, cap: 400, top: 1700, any: 0, fw: 15 }, SQ_OLD = { b0: 120, s: 40, cap: 0, top: 0, any: 25, fw: SQ_FAR_WAIT }, SQ_LIM = { b0: [50, 2000], s: [1, 200], cap: [0, 3000], top: [0, 5000], any: [0, 600], fw: [0, 600] };
const SQCF = new WeakMap();   // 入れ物ごとに1回だけ読む
const sqCfg = async st => { let c = SQCF.get(st); if (!c) { c = { ...SQ_DEF, ...((await st.get("sqCfg")) || {}) }; SQCF.set(st, c); } return c; };
const rtBand = (w, cs, lo, c) => { if (cs) return w < 12 ? 120 + 80 * w : Infinity; if (c.any && w >= c.any) return Infinity; const x = c.b0 + c.s * w; return !c.cap || (c.top && lo >= c.top) ? x : Math.min(c.cap, x); };   // lo＝2人（2チーム）の低い方のレート
// ランク戦の組み合わせの様子（人数だけ。12/22）：待った秒数（w）・レート差（d）・組まれる前にやめた人が待った秒数（q）。s＝シングルス、t＝シングルスで2人とも top 以上、d＝ダブルス。書き込みは1分に1回まで
const SQ_WB = [5, 10, 20, 30, 60, 120, Infinity], SQ_DB = [50, 100, 200, 300, 400, 600, Infinity];
const SQSTM = new WeakMap(), sqstNew = day => ({ day, at: 0, o: {} });
const sqstCell = (o, g) => o[g] ||= { n: 0, w: SQ_WB.map(() => 0), d: SQ_DB.map(() => 0), q: SQ_WB.map(() => 0) };
const sqstAdd = (a, b) => { for (const [g, y] of Object.entries(b || {})) { const x = sqstCell(a, g); x.n += y.n; for (const k of ["w", "d", "q"]) y[k].forEach((v, i) => x[k][i] += v); } return a; };
async function sqstPut(...x) { try { await sqstPut0(...x); } catch (e) {} }   // 記録で失敗しても、相手探しは止めない
async function sqstPut0(st, now, g, waits, diff) {   // diff が null なら、やめた人の記録
  const day = jstDay(now); let m = SQSTM.get(st);
  const flush = async () => { const o = m.o, k = "sqst:" + m.day; m.o = {}; m.at = now; await st.transaction(async tx => { await tx.put(k, sqstAdd((await tx.get(k)) || {}, o)); }); };
  if (m && m.day !== day) { const old = m; if (Object.keys(old.o).length) await flush(); m = null; }
  if (!m) { m = sqstNew(day); m.at = now; SQSTM.set(st, m); }
  const x = sqstCell(m.o, g), wi = w => SQ_WB.findIndex(v => w < v);
  if (diff == null) for (const w of waits) x.q[wi(w)]++;
  else { x.n++; for (const w of waits) x.w[wi(w)]++; x.d[SQ_DB.findIndex(v => diff <= v)]++; }
  if (now - m.at >= 60) await flush();
}
const SQ = new Map(), SQM = new Map(), SQT = new Map();   // シングルスのランダムマッチの列：待っている人、決まった組み合わせ、待ち始めた時刻（メモリだけ）
// 同じ人を2つの試合に組まない（12/19）：前は組まれた後も「組まれた」を覚えず、別のタブ・古い版の2本目の探す流れ・すぐの探し直しで、試合中の人がまた別の人と組まれていた。
// SQB＝組まれた時刻（6秒は別の人と組まない。「やめる」だけでは解除しない）。SQP＝対戦中（試合の始めの登録・本人の鍵つきの合図の時刻。15秒は組まない。結果が決まったら消す）
const SQB = new Map(), SQP = new Map(), SQE = new Map();   // SQE：結果が決まった試合（番号 → 時刻）。後から届く合図・始めの登録で「対戦中」の印を付け直さない（12/19）
let SQEt = 0;
const sqBusy = (id, now) => { const t = SQB.get(id); if (t && now - t < 6) return true; const p = SQP.get(id); return !!p && now - p.t <= 15; };
const sqPlay = (id, m, now) => { if (SQP.size > 4000) { for (const [k, v] of SQP) if (now - v.t > 60) SQP.delete(k); } SQP.set(id, { m, t: now }); SQ.delete(id); SQT.delete(id); };
const sqDone = (m, ids, now) => { for (const id of ids) { const p = SQP.get(id); if (p && p.m === m) SQP.delete(id); } if (now - SQEt > 60) { SQEt = now; for (const [k, t] of SQE) if (now - t > 3600) SQE.delete(k); } SQE.set(m, now); };
const DQ = new Map(), DQM = new Map();   // ダブルスのランダムマッチ：待っている人と、決まった組み合わせ（メモリだけ）   // オンライン表示・預かりの有無（メモリだけ）
// 減点を止めるには勝ち側の鍵つきの点数が必要。途中抜けの申し出があれば
// その時点の合図と控えに固定し、後から届いた点数や勝ち側の sc は使わない。
async function leadGuard(st, day, m, losers, winners, route, rf, leaveSnapshot) {
  if (!winners.length) return false;
  const hb = rf?.h ?? RHB.get(m);
  const missing = [...winners, ...losers].some(id => !hb?.[id]?.s);
  const hs = rf?.h ? rf.hBackup : missing ? await st.get("hs:" + m) : null;
  const record = id => hb?.[id]?.s ? hb[id] : hs?.[id];
  const lead = winners.some(id => {
    const current = record(id);
    if (current?.verified && current.s?.[1] > current.s?.[0]) return true;
    // 途中抜けの初回の合図だけで差を確認。通常の結果に申し出の記録が残っていても許さない。
    if (!leaveSnapshot?.h) return false;
    const first = i => leaveSnapshot.h[i] ?? leaveSnapshot.hBackup?.[i];
    const w = first(id);
    if (!w?.verified || !Array.isArray(w.s)) return false;
    const [winnerPts, loserPts] = w.s;
    if (loserPts > winnerPts) return true;
    return losers.some(other => {
      const sc = first(other)?.s;
      return Array.isArray(sc) && sc[0] === loserPts && sc[0] > sc[1] && winnerPts - sc[1] <= 2;
    });
  });
  if (!lead) return false;
  const key = "ffs:" + day, f = (await st.get(key)) || {}, name = "guard_" + route;
  f[name] = (f[name] | 0) + 1;
  await st.put(key, f);
  return true;
}
const guarded = { d: 0, prot: 1, why: "score" };
// rate・rate2・dqff の答え用（12/21）：view の prot（ランク保護の残り {s,d}）を数字で上書きしない。1.0.6 は prot===1 を「ランク保護中」と出してしまうため
const guardedR = { d: 0, why: "score", lg: 1 };
const doublesResult = (x, id) => x.g && x.p.includes(id) ? guardedR : { d: (x.d || {})[id] | 0 };
// シングルスの結果の答え：点数で守った負け（g）は guarded、それ以外は実際の増減（ランク保護で守った負けは 0）と保護の印
const singlesResult = (r, id) => r.g && r.l === id ? guardedR : { d: singlesDelta(r, id), pg: pgOf(r, id) };

const jstDay = now => new Date(now * 1000 + 9 * 3600e3).toISOString().slice(0, 10);
// Xキャンペーンのコード（アカウントごとに決まる）
const xCode = id => { let h = 2166136261; for (const c of "ssx:" + id) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } let o = ""; for (let i = 0; i < 5; i++) { o += CODE_A[h % 32]; h = (Math.floor(h / 32) ^ Math.imul(h, 2654435761)) >>> 0; } return "SS" + o; };
const jstMon = now => jstDay(now).slice(0, 7);
// ランキング（レート）。シーズン＝日本時間で2か月（2026年12月からシーズン1）。
// ---- 保存のまとめ（根絶の第1段階）：届いた保存が古くても、進み（レベル・試合数・持ち物・フレンド・バトルパス）は減らさない ----
// 古いかどうかは試合数（増えるだけ）で決める。古ければ今のサーバーの中身を土台に、届いた側にしか無い持ち物とフレンドだけ足す
function ssMerge(oldP, incP) {
  const P_ = (v, d) => { try { const x = JSON.parse(v); return x == null ? d : x; } catch (e) { return d; } };
  if (!oldP || typeof oldP !== "object") return { p: incP, older: 0 };
  const o = P_(oldP["ss-prof"], null), n = P_(incP["ss-prof"], null);
  const lvx = x => (x.lv | 0) * 1e7 + (x.xp | 0);
  const older = !!(o && n && ((n.games | 0) < (o.games | 0) || ((n.games | 0) === (o.games | 0) && lvx(n) < lvx(o))));
  const out = older ? Object.assign({}, incP, oldP) : Object.assign({}, incP);
  if (o && n) {
    const B = JSON.parse(JSON.stringify(older ? o : n)), X = older ? n : o;
    if (lvx(X) > lvx(B)) { B.lv = X.lv; B.xp = X.xp; }
    for (const k of ["games", "wins", "msN"]) if ((X[k] | 0) > (B[k] | 0)) B[k] = X[k];
    if (/^\d{8}$/.test(String(o.fid || ""))) B.fid = o.fid;   // フレンドIDは変えない
    const un = (b, x) => { if (!x || typeof x !== "object" || !x.own || typeof x.own !== "object") return b; if (!b || typeof b !== "object" || !b.own) return JSON.parse(JSON.stringify(x)); b.own = Object.assign({}, x.own, b.own); return b; };
    B.rk = un(B.rk, X.rk); B.ch = un(B.ch, X.ch);
    if (X.gr && typeof X.gr === "object") { if (!B.gr || typeof B.gr !== "object") B.gr = {}; for (const k of Object.keys(X.gr)) if (k !== "st") B.gr[k] = un(B.gr[k], X.gr[k]); }
    if (X.bp && typeof X.bp === "object") {
      if (B.bp && typeof B.bp === "object" && X.bp.s === B.bp.s) { if ((X.bp.p | 0) > (B.bp.p | 0)) B.bp.p = X.bp.p; B.bp.cf = Object.assign({}, X.bp.cf || {}, B.bp.cf || {}); B.bp.cp = Object.assign({}, X.bp.cp || {}, B.bp.cp || {}); }
      else if (!B.bp || (X.bp.s | 0) > (B.bp.s | 0)) B.bp = X.bp;
    }
    // 土台のない古い保存で、まだ読み込んでいない開封分を消さない。
    if (o.lxNo && o.lxNo !== n.lxNo) {
      B.lxNo = o.lxNo; B.coin = o.coin;
    }
    out["ss-prof"] = JSON.stringify(B);
  } else if (o && !n) out["ss-prof"] = oldP["ss-prof"];   // 届いた保存にプロフィールが無い・壊れている：サーバー側のプロフィールを消さずに残す
  // フレンド：両方を合わせる（外した人 ss-frdel は除く）。申請中の印は、どちらかで承認ずみなら承認ずみ
  const arr = v => { const x = P_(v, []); return Array.isArray(x) ? x : []; };
  const del = new Set([...arr(incP["ss-frdel"]), ...arr(oldP["ss-frdel"])].map(String));
  if (del.size) out["ss-frdel"] = JSON.stringify([...del].slice(-300));
  const F = new Map();
  for (const f of [...arr(incP["ss-friends"]), ...arr(oldP["ss-friends"])]) { if (!f || !/^\d{8}$/.test(String(f.id)) || del.has(String(f.id))) continue; const g = F.get(f.id); if (!g) F.set(f.id, Object.assign({}, f)); else if (g.p && !f.p) { delete g.p; if (f.n) g.n = f.n; } }
  if (F.size || incP["ss-friends"] != null) out["ss-friends"] = JSON.stringify([...F.values()].slice(0, 300));
  const Q = new Map(); for (const q of [...arr(incP["ss-frq"]), ...arr(oldP["ss-frq"])]) if (q && /^\d{8}$/.test(String(q.id)) && !F.has(q.id) && !del.has(String(q.id))) Q.set(q.id, q);
  if (Q.size || incP["ss-frq"] != null) out["ss-frq"] = JSON.stringify([...Q.values()].slice(-30));
  return { p: out, older: older ? 1 : 0 };
}
// ---- 保存のまとめ（第2段階・12/13）：端末が「前にサーバーとそろえた中身」（土台）を一緒に送ってくる時は、
// 断ったり、どちらかを捨てたりせずに、土台からこの端末で増えた分（減った分）を、今のサーバーの中身に足す。
// 2台で遊んでも、両方の端末で増えたコイン・試合数・経験値・持ち物が残る（前は、あとから保存した側に負けた方の分が消えていた）
const xpTot = (lv, xp) => { const n = Math.max(0, Math.min(500, (lv | 0) - 1)); return 100 * n + 20 * n * (n + 1) + Math.max(0, xp | 0); };   // ゲームの xpNeed(l)=100+40l と同じ
// 保存 x のプロフィールが y より進んでいるか（試合数・経験値・同じシーズンのパスのポイントのどれかが多い）。土台えらびに使う
function pAhead(x, y) {
  const P_ = v => { try { const o = JSON.parse((v && v["ss-prof"]) || "null"); return o && typeof o === "object" ? o : null; } catch (e) { return null; } };
  const a = P_(x), b = P_(y); if (!a) return false; if (!b) return true;
  if ((a.games | 0) > (b.games | 0) || xpTot(a.lv || 1, a.xp) > xpTot(b.lv || 1, b.xp)) return true;
  return !!(a.bp && b.bp && a.bp.s === b.bp.s && (a.bp.p | 0) > (b.bp.p | 0));
}
// 2つのタブの不具合で増えすぎた分の見積もり：記録（lg）の保存1件で、1分に1試合より多く増えた所（30試合より多く、前の3割より多い）を「増えすぎ」とし、
// 1分に1試合ぶんを本当の進みとして残して、ほかの数（勝ち・経験値・ランクのポイント・パス・コイン）も同じ割合で引く
const DFL_T0 = 1797127920;   // 2026-12-13 11:12 JST（土台を送って足し合わせる仕組みを入れた時）
function dflPlan(pr, L, done) {   // done：前に引いた時刻（それまでの記録は2回引かない）
  // 1分に1試合より30試合以上多く増えた保存（増えすぎ）を探し、最初の増えすぎの前の試合数から、そのあとの保存ごとに「その端末の前の保存から1分に1試合」までを本当の進みとして足し直す。
  // 記録に残らなかった増え方（まとめられて抜けた所）も、この足し直しなら入らない。ほかの数（勝ち・経験値・ランクのポイント・パス・コイン）は試合数と同じ割合で減らす
  const last = {}, items = []; let real = null, n = 0;
  for (const e of (L && L.e) || []) {
    if (!e || e.a !== "save") continue; const dv = e.dv || "", prev = last[dv]; last[dv] = e.t | 0;
    if (!e.s || !e.s.g || e.s.g[0] == null || (e.t | 0) <= (done | 0) || (e.t | 0) < DFL_T0 || prev == null) continue;   // 足し合わせ（12/13 11:12）より前と、その端末の最初の保存（引き継いだ時など）は見ない
    const g0 = e.s.g[0] | 0, dg = (e.s.g[1] | 0) - g0, r = Math.ceil(Math.max(60, (e.t | 0) - prev) / 60);
    const bad = dg - r > 30; if (bad) { n++; items.push({ t: e.t, t0: e.t0 || 0, dv, dg, r }); if (real == null) real = g0; }
    if (real != null && dg > 0) real += Math.min(dg, r);
  }
  const P = JSON.parse(JSON.stringify(pr)), before = { g: P.games | 0, w: P.wins | 0, lv: P.lv | 0, lp: P.lp | 0, bp: (P.bp && P.bp.p) | 0, c: P.coin | 0 };
  if (!n || real == null || real >= before.g) return { n: 0, ex: {}, before, after: before, items: [], prof: P };
  const k = real / Math.max(1, before.g), sc = v => Math.max(0, Math.round((+v || 0) * k)), t0 = xpTot(P.lv || 1, P.xp);
  P.games = real; P.wins = Math.min(P.games, sc(P.wins)); { const [lv, xp] = xpLv(sc(t0)); P.lv = lv; P.xp = xp; }
  if (typeof P.lp === "number") P.lp = sc(P.lp);
  if (P.bp && typeof P.bp === "object") P.bp.p = sc(P.bp.p);
  if (typeof P.coin === "number") P.coin = sc(P.coin);
  const after = { g: P.games, w: P.wins, lv: P.lv, lp: P.lp | 0, bp: (P.bp && P.bp.p) | 0, c: P.coin | 0 };
  const ex = { g: before.g - after.g, w: before.w - after.w, xp: t0 - xpTot(P.lv, P.xp), lp: before.lp - after.lp, bp: before.bp - after.bp, c: before.c - after.c };
  return { n, ex, before, after, items, prof: P };
}
// 持ち主がサーバーの中身を減らした・控えに戻した時は、端末ごとの top（送った中でいちばん進んだ中身）を消す（古い top のせいで、その後の進みが足されなくなるのを防ぐ）
async function dlTopClear(st, id) { const m = await st.list({ prefix: "dl:" + id + ":", limit: 200 }); for (const [k, v] of m) if (v && v.top) { delete v.top; await st.put(k, v); } }
// ---- ありえない増え方を止める（12/16「対策もして」：手元のデータを書きかえて、勝ち510万・Lv588 などを保存した人がいた）----
// 保存1回で増えた分（サーバーの今の中身との差）を、アカウントごとの「使える分」までにする。使える分は時間でたまる（試合は1分に1つ。端末が何台でも同じ1人の分）。
// 試合が使える分より多い時は、試合数を使える分までにし、勝ち・経験値・ランクのポイント・パスのポイント・コインの増えた分も同じ割合で減らす。
// そのうえで、勝ちの増えは試合の増え以下。経験値は1試合120まで＋ミッション・パスの段の分、ランクのポイントは1試合25＋少し、パスのポイントは1試合12＋ミッションの分、
// コインは1試合30＋ガチャのかぶり・ログインボーナスなどの分まで（どれも、ふつうに遊んでいて届かない量にしてある）。Lv500 より上は無い。
// 減らした時は a.gdl に残し（記録 olg に cap として出る）、日ごとの数 mgs の cap と、まとめ gdlog（最新200件、持ち主の ogd で見る）にも残す。
// 端末は返事の mg=1 でサーバーの中身を読み込み直すので、手元の増えすぎた数もサーバーの数に戻る
const GD = { g: [1, 60, 600], x: [2, 3000, 5000], l: [0.2, 100, 300], b: [1, 1200, 2000], c: [3, 15000, 15000] };   // [1分にたまる量, はじめの量, 上限]。パスは今週のミッション10個（1つ60）をまとめて受け取れる分、経験値・コインはパスの段をまとめて受け取れる分（x8 では少なすぎて、今週のミッションをまとめて受け取った人のパスが止まった）
const GD_V = 11;   // GD を変えたら進める（前の数でためた分を持ち越さない。x8 の少なすぎた分が x9 に残っていた）
const GD_FIRST = { g: 1000, x: 20000, l: 1000, b: 3000, c: 50000 };   // サーバーにまだプロフィールが無い（作ったばかりのアカウントの最初の保存）：前から手元で遊んでいた分は、ここまで受け取る
// コインのたまり方（x11）：1分に3（毎日のミッション・ログインボーナス・広告・今週のミッション 2000/週の分）、はじめと上限 15000（パスの段のコインをまとめて受け取る分 約11000）。
// ガチャのかぶりのコインは、サーバーでガチャを引いた時に 1回280 ずつ足す（gacha）。x8〜x10 は1分に30で、コインを書きかえた人が1日4万まで増やせた
const GD_PER = { x: 120, l: 25, b: 12, c: 30 };   // 1試合で増えうる量（経験値 20＋点×2＋勝ち30、ランクのポイントはランダム対戦の勝ち25、パスは勝ち12、コインは勝ち30）
// ---- 形のおかしいプロフィールは受け取らない（12/19）----
// 数のはずの項目（試合数・コインなど）に配列やオブジェクトを入れた保存を送ると、足し合わせや増えすぎ止めの計算が途中で止まる（例外）。
// 前は、止まった時は確かめを飛ばしてそのまま保存していたので、こういう値を1つまぜるだけで、増えすぎ止めをまるごと素通りできた
// （例：games に {"toString":0} を入れてコインを +90000 → 全部保存された）。
// ・保存の入口で、こういう形のプロフィール（と土台）は断る（ゲームが作る保存には出てこない形）
// ・サーバーにもう残っている物は、その項目を 0 に直してから使う
// ・それでも確かめの途中で止まった時は、保存を受け取らない（何も書かない）。端末の中身はそのままなので、直した後の保存で届く
const PROF_NUM = ["games", "wins", "msN", "lv", "xp", "lp", "coin", "xmCoin", "fid", "lxNo"], BP_NUM = ["s", "p"];
const isObj = v => v !== null && typeof v === "object";
function profBad(str) {   // 届いた ss-prof（文字列）の形。0＝よい（無い・読めない時も 0：今までどおり「プロフィールなし」として扱う）／1＝断る
  if (typeof str !== "string" || str === "") return 0;
  let o; try { o = JSON.parse(str); } catch (e) { return 0; }
  if (o === null) return 0;
  if (!isObj(o) || Array.isArray(o)) return 1;   // 配列・数・文字だけのプロフィール
  for (const k of PROF_NUM) if (isObj(o[k])) return 1;
  if (isObj(o.bp)) { if (Array.isArray(o.bp)) return 1; for (const k of BP_NUM) if (isObj(o.bp[k])) return 1; }
  return 0;
}
function profFix(P) {   // サーバーに残っている中身 {キー: 文字列} の ss-prof を、上の形に合うように直す（直したら true）
  if (!P || typeof P["ss-prof"] !== "string" || !profBad(P["ss-prof"])) return false;
  let o = null; try { o = JSON.parse(P["ss-prof"]); } catch (e) {}
  if (!isObj(o) || Array.isArray(o)) o = {};
  for (const k of PROF_NUM) if (isObj(o[k])) o[k] = 0;
  if (Array.isArray(o.bp)) delete o.bp; else if (isObj(o.bp)) for (const k of BP_NUM) if (isObj(o.bp[k])) o.bp[k] = 0;
  P["ss-prof"] = JSON.stringify(o); return true;
}
// ---- 受け取りの印で確かめられる報酬は、使える分が無くても止めない（12/19）----
// コインの使える分が空になった人は、パスの段・毎日のミッション・今週のミッションの本物の報酬まで止まり、「受け取りずみ」の印だけが残っていた
// （ゲーム内の報告：ミッションの報酬を受け取った後に「合わせました」と出てコインが減る／パスをアップグレードして段をまとめて受け取った人）。
// この保存で新しく付いた印の分は、使える分とは別に通す。
// 段はサーバーの今のシーズンだけ・止めた後のパスのポイントで届いている所まで・有料の列はアップグレードした人だけ。
// 通した段はサーバーが覚える（gd.pr = { s: シーズン, f: [無料の列で通した段], p: [有料の列で通した段] }）。プロフィールの印（cf・cp）は端末が
// 0 に書きかえて付け直せる（足し合わせは端末の値で上書きする）ので、印だけを見ると同じ段を何度でも通せた。覚えている段は、印を付け直しても二度と通さない。
// ミッションは下の数まで（gd.md・gd.mw で数える）なので、印を付け直しても増やせない
const BP_SP = new Set([3, 8, 12, 13, 17, 22, 23, 28, 30, 33, 37, 38, 42, 43, 47, 48, 50]);   // 有料の列で、コインでも経験値でもない段（ギア・レアのラケット・引換券・チケット・50段）
const bpRowC = (row, t) => row === "f" ? (t % 5 === 0 ? 300 : 100) : BP_SP.has(t) ? (t === 17 || t === 33 ? 500 : 0) : t % 5 === 0 ? 150 : t % 2 ? 200 : 0;   // 段のコイン（ゲームの rew と同じ表。17・33段はレアのラケットを全部持っている時の 500）
const bpRowX = (row, t) => row === "f" ? (t !== 50 && t % 7 === 0 ? 50 : 0) : BP_SP.has(t) || t % 5 === 0 || t % 2 ? 0 : 100;   // 段の経験値
const MS_R = { perf: 60, smp: 60, mt: 40, win: 80, r10: 50, js: 50, pts: 50 };   // 毎日のミッションのコイン（ゲームの MPOOL と同じ表）
const WK_R = 200, GD_MS_DAY = 480, GD_WK_N = 10;   // 今週のミッション1つのコイン／1日に通す毎日のミッションの分（端末の日付の変わり目がずれていても2日分まで）／1週間に通す今週のミッションの数
const jstWeek = now => { const d = Math.floor((now + 9 * 3600) / 86400); return d - (d + 3) % 7; };   // その週の月曜（日本時間）の通し日
function gdExtra(S, N, gd, now, pts, paid) {   // 返事 { c, x, pr, md, mw }：c・x＝この保存で通す分、pr＝このシーズンに通した段、md・mw＝今日・今週もう通した分（どれも次に持ち越す）
  const s = S || {}, obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : null, ex = { c: 0, x: 0 };
  const nb = obj(N.bp), sn = seaN(now);
  const pr0 = gd && obj(gd.pr) && gd.pr.s === sn ? gd.pr : null, rows = a => new Set((Array.isArray(a) ? a : []).filter(t => Number.isInteger(t) && t >= 1 && t <= 50));
  const done = { f: rows(pr0 && pr0.f), p: rows(pr0 && pr0.p) };   // このシーズンに、もう通した段
  const sb = obj(s.bp) && s.bp.s === sn ? s.bp : {}, COLS = [["f", "cf"], ["p", "cp"]];
  for (const [row, key] of COLS) { const sf = obj(sb[key]) || {}; for (let t = 1; t <= 50; t++) if (sf[t]) done[row].add(t); }   // サーバーにもう印がある段（この仕組みの前に受け取った分も）は、通した段として覚える
  if (nb && nb.s === sn) {
    const tier = Math.min(50, Math.floor((pts | 0) / 150));
    for (const [row, key] of COLS) {
      if (row === "p" && !paid) continue;
      const nf = obj(nb[key]) || {};
      for (let t = 1; t <= tier; t++) if (nf[t] && !done[row].has(t)) { ex.c += bpRowC(row, t); ex.x += bpRowX(row, t); done[row].add(t); }
    }
  }
  if (done.f.size || done.p.size) ex.pr = { s: sn, f: [...done.f].sort((x, y) => x - y), p: [...done.p].sort((x, y) => x - y) };
  const day = jstDay(now), wk = jstWeek(now);
  let md = gd && Array.isArray(gd.md) && gd.md[0] === day ? Math.max(0, +gd.md[1] || 0) : 0, mw = gd && Array.isArray(gd.mw) && gd.mw[0] === wk ? Math.max(0, gd.mw[1] | 0) : 0;
  const nm = obj(N.ms), nl = nm && Array.isArray(nm.list) ? nm.list.slice(0, 6) : [];
  if (nl.length) {   // 毎日のミッション：同じ日の一覧で、前は受け取っていなかった物
    const sm = obj(s.ms), sl = sm && sm.d === nm.d && Array.isArray(sm.list) ? sm.list : [];
    let c = 0; for (const m of nl) if (m && m.c && typeof m.id === "string" && Object.hasOwn(MS_R, m.id) && !sl.some(x => x && x.id === m.id && x.c)) c += MS_R[m.id];   // id は文字だけ（物を入れると、表を引く所で止まった）
    c = Math.min(c, Math.max(0, GD_MS_DAY - md)); ex.c += c; md += c;
  }
  const nw = obj(N.wk), wl = nw && Array.isArray(nw.list) ? nw.list.slice(0, 12) : [];
  if (wl.length) {   // 今週のミッション
    const sw = obj(s.wk), sl = sw && sw.w === nw.w && Array.isArray(sw.list) ? sw.list : [];
    let n = 0; for (const m of wl) if (m && m.c && typeof m.id === "string" && !sl.some(x => x && x.id === m.id && x.c)) n++;
    n = Math.min(n, Math.max(0, GD_WK_N - mw)); ex.c += n * WK_R; mw += n;
  }
  if (md > 0) ex.md = [day, md]; if (mw > 0) ex.mw = [wk, mw];
  return ex;
}
// サーバーが数えた報酬（広告のコイン・ログインボーナスなど）の分を、保存の使える分に足す（時間ではたまらない分。ガチャのかぶりと同じ置き場）
const gdCredit = (a, n) => { if (a && a.gd && a.gd.v === GD_V && n > 0) a.gd.gc = Math.min(60000, (+a.gd.gc || 0) + n); };
function gdCheck(S, N, gd, now, t0, paid) {   // S＝サーバーの今のプロフィール（無ければ null）、N＝保存する予定のプロフィール、paid＝今のシーズンのパスをアップグレードした人。返事 { N, gd, w }（w＝減らした所。無ければ null）
  const first = !S, s = S || {}, run = gd && gd.t && gd.v === GD_V ? 1 : 0, el = Math.max(0, now - (run ? gd.t : (t0 || now))) / 60, bk = {};
  for (const k of Object.keys(GD)) { const [r, s0, mx] = GD[k]; bk[k] = Math.min(mx, (run ? Math.max(0, +gd[k] || 0) : s0) + r * el); if (first) bk[k] = Math.max(bk[k], GD_FIRST[k]); }
  const sxp = first ? 0 : xpTot(s.lv || 1, s.xp), nxp = xpTot(N.lv || 1, N.xp);
  const nb = N.bp && typeof N.bp === "object" ? N.bp : null, sb = nb && s.bp && typeof s.bp === "object" && s.bp.s === nb.s ? s.bp : null;
  const inc = { g: Math.max(0, (N.games | 0) - (s.games | 0)), w: Math.max(0, (N.wins | 0) - (s.wins | 0)), x: Math.max(0, nxp - sxp), l: Math.max(0, (+N.lp || 0) - (+s.lp || 0)),
    b: nb ? Math.max(0, (nb.p | 0) - (sb ? sb.p | 0 : 0)) : 0, c: Math.max(0, (+N.coin || 0) - (+s.coin || 0)) };
  const gc = run ? Math.max(0, +gd.gc || 0) : 0;   // ガチャのかぶりの分（gacha で足す。時間ではたまらない）
  const g = Math.min(inc.g, Math.floor(bk.g)), k = inc.g > g ? g / inc.g : 1, sc = v => Math.floor(v * k);
  const ok = { g, w: Math.min(sc(inc.w), Math.max(g, (s.games | 0) + g - (s.wins | 0))) };   // 勝ちは試合数をこえない（負けがあとで勝ちに直ることがあるので、その保存の試合の増えより多いのはよい。x13 まではそこで止めていた）
  ok.b = Math.min(sc(inc.b), g * GD_PER.b + Math.floor(bk.b));
  let ex = { c: 0, x: 0 }; try { ex = gdExtra(S, N, run ? gd : null, now, (sb ? sb.p | 0 : 0) + ok.b, paid); } catch (e) { ex = { c: 0, x: 0 }; }   // 受け取りの印で確かめられる分（12/19）。途中で止まった時は別枠を出さず、使える分だけで確かめる
  for (const q of ["x", "l", "c"]) ok[q] = Math.min(sc(inc[q]), g * GD_PER[q] + Math.floor(bk[q] + (q === "c" ? gc : 0)) + (ex[q] || 0));
  const r2 = v => Math.round(v * 100) / 100, ngd = { v: GD_V, t: now, g: r2(Math.min(GD.g[2], bk.g - g)) };   // 最初の保存で多めに受け取った分は、次に持ち越さない（上限まで）
  let uc = Math.max(0, ok.c - g * GD_PER.c - ex.c); const fromGc = Math.min(gc, uc); uc -= fromGc; if (gc - fromGc > 0) ngd.gc = r2(gc - fromGc);   // 使う順：試合の分 → 受け取りの印の分 → サーバーが数えた分（gc）→ 時間でたまる分
  for (const q of ["x", "l", "b", "c"]) ngd[q] = r2(Math.min(GD[q][2], bk[q] - (q === "c" ? uc : Math.max(0, ok[q] - g * GD_PER[q] - (ex[q] || 0)))));
  if (ex.pr) ngd.pr = ex.pr; if (ex.md) ngd.md = ex.md; if (ex.mw) ngd.mw = ex.mw;
  const w = {}; let cut = false; for (const q of Object.keys(inc)) if (ok[q] < inc[q]) { w[q] = [inc[q], ok[q]]; cut = true; }
  if ((N.lv | 0) > 500) { w.lv = [N.lv | 0, 0]; cut = true; }
  if (!cut) return { N, gd: ngd, w: null };
  const R = Object.assign({}, N);
  if (w.g) R.games = (s.games | 0) + ok.g;
  if (w.w) R.wins = (s.wins | 0) + ok.w;
  if (w.x || w.lv) { const [lv, xp] = xpLv(sxp + ok.x); R.lv = lv; R.xp = xp; if (w.lv) w.lv[1] = lv; }
  if (w.l) R.lp = Math.max(0, Math.round((+s.lp || 0) + ok.l));
  if (w.c) R.coin = Math.max(0, Math.round((+s.coin || 0) + ok.c));
  if (w.b && nb) R.bp = Object.assign({}, nb, { p: (sb ? sb.p | 0 : 0) + ok.b });
  return { N: R, gd: ngd, w };
}
async function gdApply(st, a, pOut, now) {   // pOut（保存する予定の中身 {キー: 文字列}）の ss-prof を確かめ、減らしたら書きかえる。a.gd を進める。減らした所を返す
  let N = null; try { N = JSON.parse(pOut["ss-prof"] || "null"); } catch (e) { N = null; } if (!N || typeof N !== "object" || Array.isArray(N)) return null;
  const r = gdCheck(Xmas.initialCoins(a) ? null : lgProf(a.p), N, a.gd, now, a.pt || a.t || now, a.bpu === seaN(now)); a.gd = r.gd;
  try { rkSave(a, lgProf(a.p), r.N); } catch (e) {}   // 称号で数えるラケットを、コインの減りと照らして認める（12/28、rackets.js）
  if (!r.w) return null;
  pOut["ss-prof"] = JSON.stringify(r.N); a.gdl = { t: now, w: r.w };
  try { const fk = "mgs:" + jstDay(now), f = (await st.get(fk)) || {}; f.cap = (f.cap | 0) + 1; await st.put(fk, f); } catch (e) {}
  try { const G = (await st.get("gdlog")) || []; G.push(Object.assign({ t: now, id: a.id, nm: a.nm || "", w: r.w }, a.warnT ? { warn: 1 } : {})); await st.put("gdlog", G.slice(-200)); } catch (e) {}
  return r.w;
}
// 確かめの途中で止まった保存は断る（呼ぶ側が 400 を返す。アカウントには何も書かない）。日ごとの数（mgs の gerr）と止めた記録（gdlog）にだけ残す
async function gdFail(st, a, now) {
  try { const fk = "mgs:" + jstDay(now), f = (await st.get(fk)) || {}; f.gerr = (f.gerr | 0) + 1; await st.put(fk, f); } catch (e) {}
  try { const G = (await st.get("gdlog")) || []; G.push({ t: now, id: a.id, nm: a.nm || "", w: { err: [1, 0] } }); await st.put("gdlog", G.slice(-200)); } catch (e) {}
}
// ---- ミッションの受け取りをサーバーが覚える（12/20）----
// 受け取りずみの印は端末の保存（プロフィールの ms.list[].c・wk.list[].c）にしか無く、足し合わせは「この端末で変えた一覧」をまるごと採っていた。
// iPhone と iPad で同じアカウントを使うと、片方で受け取った後に、もう片方の古い一覧（印なし）で印が消え、同じミッションをもう片方でまた受け取れた
// （コイン・経験値・パスのポイントは増えた分として足されるので、受け取るたびに増えた）。
// サーバーが「どの日（週）の、どのミッションを受け取ったか」を a.mcl・a.wcl に覚え、
// ・保存した中身の一覧に、覚えている印をいつも付け直す（端末が読み込み直すと「済」になる）
// ・土台のある保存で、この端末が新しく受け取ったミッションが、もう受け取りずみだった時は、その報酬の分を足し合わせの結果から引く
//   （引くのは、この保存でサーバーの中身から増えた分まで。正しく1回受け取った分は消さない）
const MC_R = { perf: 60, smp: 60, mt: 40, win: 80, r10: 50, js: 50, pts: 50 };   // 毎日のミッションのコイン＝経験値（ゲームの MPOOL と同じ表）
const MC_WC = 200, MC_WP = 60;   // 今週のミッション1つのコインとパスのポイント（ゲームの WR・WP）
const mcKey = v => typeof v === "string" && v.length <= 12 && /^[0-9-]+$/.test(v) ? v : null;   // 日・週の名前（ゲームの jstDs・weekKey：2026-12-20 の形）
const mcId = v => typeof v === "string" && /^[a-z0-9]{1,12}$/.test(v) ? v : null;
function mcGet(rec, k) { const e = Array.isArray(rec) ? rec.find(x => Array.isArray(x) && x[0] === k) : null; return new Set(e && Array.isArray(e[1]) ? e[1].filter(mcId) : []); }
function mcPut(rec, k, set, keep) { const R = (Array.isArray(rec) ? rec : []).filter(x => Array.isArray(x) && x[0] !== k); if (set.size) R.push([k, [...set].slice(0, 20)]); return R.slice(-keep); }
// a＝アカウント（a.p はまだ前のサーバーの中身）、pOut＝保存する予定の中身 {キー: 文字列}、lP・bP＝届いた保存とその土台（土台が無い時は null）
// 受け付ける日（週）：サーバーの時計（日本時間）で前・今・次の日（週）だけ（日付の変わり目と、端末の時計の少しのずれの分）
const mcDs = t => { const d = new Date(t * 1000 + 9 * 3600e3); return d.getUTCFullYear() + "-" + (d.getUTCMonth() + 1) + "-" + d.getUTCDate(); };   // ゲームの jstDs と同じ形
const mcWs = t => { const d = new Date(t * 1000 + 9 * 3600e3), w = (d.getUTCDay() + 6) % 7; return mcDs(t - w * 86400); };   // ゲームの weekKey（その週の月曜）
function mcOk(key, k, now) { const st = key === "ms" ? 86400 : 7 * 86400, f = key === "ms" ? mcDs : mcWs; return [now - st, now, now + st].some(t => f(t) === k); }
function mcFix(a, pOut, lP, bP, now) {
  const P_ = v => { try { const x = JSON.parse(v || "null"); return x && typeof x === "object" && !Array.isArray(x) ? x : null; } catch (e) { return null; } };
  const R = P_(pOut && pOut["ss-prof"]); if (!R) return null;
  const S = P_(a.p && a.p["ss-prof"]) || {}, L = P_(lP && lP["ss-prof"]), B = bP ? P_(bP["ss-prof"]) : null;
  const obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : null;
  let dupC = 0, dupX = 0, dupP = 0, dupN = 0, chg = false; const hit = { d: [], w: [] };
  for (const [key, dk, recK, keep] of [["ms", "d", "mcl", 4], ["wk", "w", "wcl", 4]]) {
    const r = obj(R[key]), k = r && mcKey(r[dk]); if (!k || !Array.isArray(r.list)) continue;
    if (!mcOk(key, k, now)) {   // サーバーの日付から外れた日（週）の一覧：覚えていた日を追い出して受け取り直す道になるので、新しく受け取った分は足さず、覚えもしない
      if (B && L) { const l = obj(L[key]), b = obj(B[key]); if (l && l[dk] === k && Array.isArray(l.list)) for (const m of l.list) if (m && m.c && mcId(m.id) && !(b && b[dk] === k && Array.isArray(b.list) && b.list.some(x => x && x.id === m.id && x.c))) {
        if (key === "ms") { if (Object.hasOwn(MC_R, m.id)) { dupC += MC_R[m.id]; dupX += MC_R[m.id]; dupN++; hit.d.push(m.id); } } else { dupC += MC_WC; dupP += MC_WP; hit.w.push(m.id); } } }
      continue;
    }
    const had = mcGet(a[recK], k);   // サーバーが覚えている、受け取りずみ
    const s = obj(S[key]); if (s && s[dk] === k && Array.isArray(s.list)) for (const m of s.list) if (m && m.c && mcId(m.id)) had.add(m.id);   // 前のサーバーの中身にあった印（この仕組みの前に受け取った分）
    const l = obj(L && L[key]), b = obj(B && B[key]);
    const lc = new Set(l && l[dk] === k && Array.isArray(l.list) ? l.list.filter(m => m && m.c && mcId(m.id)).map(m => m.id) : []);
    const bc = new Set(b && b[dk] === k && Array.isArray(b.list) ? b.list.filter(m => m && m.c && mcId(m.id)).map(m => m.id) : []);
    if (B) for (const id of lc) if (!bc.has(id) && had.has(id)) {   // この端末で新しく受け取った・でも、もう受け取りずみ
      if (key === "ms") { if (!Object.hasOwn(MC_R, id)) continue; dupC += MC_R[id]; dupX += MC_R[id]; dupN++; hit.d.push(id); }
      else { dupC += MC_WC; dupP += MC_WP; hit.w.push(id); }
    }
    const got = new Set(had); for (const m of r.list) if (m && m.c && mcId(m.id)) got.add(m.id);
    for (const m of r.list) if (m && typeof m === "object" && mcId(m.id) && got.has(m.id) && !m.c) { m.c = 1; chg = true; }   // 覚えている印を付け直す
    // 12/26：進みも減らさない。一覧は端末ごとにまるごと採るので、別の端末で進めた（受け取った）後に、古い端末が今週の一覧を作り直して保存すると、
    // 進みが 0 に戻り「済なのに 0/5」や、受け取る前の進みが消える形になっていた（たかな漬けさん）。同じ日（週）のサーバーの一覧の進みが大きければ、そちらを残す
    if (s && s[dk] === k && Array.isArray(s.list)) for (const m of r.list) { if (!m || typeof m !== "object" || !mcId(m.id)) continue; const x = s.list.find(y => y && y.id === m.id), sp = x ? Math.max(0, Math.min(1e6, +x.p || 0)) : 0; if (sp > (+m.p || 0)) { m.p = sp; chg = true; } }
    a[recK] = mcPut(a[recK], k, got, keep);
  }
  if (B && L && (dupC || dupX || dupP || dupN)) {   // 二度目の受け取りの分を除いて、足し合わせ（prof3）をやり直す。同じ保存でコインを使っていても、使った分はそのまま引く（純増までで止めない）
    const back = (L.games | 0) < (B.games | 0) || xpTot(L.lv || 1, L.xp) < xpTot(B.lv || 1, B.xp), lx = !!(S.lxNo && L.lxNo !== B.lxNo);   // prof3 と同じ条件（lx＝サーバーの残高・経験値にそろえた保存）
    if (dupC && !lx) { let d = (+L.coin || 0) - (+B.coin || 0) - dupC; if (back) d = Math.max(0, d); R.coin = Math.min(+R.coin || 0, Math.max(0, Math.round((+S.coin || 0) + d))); }
    if (dupX && !lx) { const t = xpTot(S.lv || 1, S.xp) + Math.max(0, xpTot(L.lv || 1, L.xp) - xpTot(B.lv || 1, B.xp) - dupX); if (t < xpTot(R.lv || 1, R.xp)) { const [lv, xp] = xpLv(t); R.lv = lv; R.xp = xp; } }
    if (dupN && R.msN != null) R.msN = Math.min(R.msN | 0, (S.msN | 0) + Math.max(0, (L.msN | 0) - (B.msN | 0) - dupN));
    const rb = obj(R.bp), sb = obj(S.bp), lb = obj(L.bp), bb = obj(B.bp);
    if (dupP && rb && sb && lb && sb.s === rb.s && lb.s === rb.s) rb.p = Math.min(rb.p | 0, (sb.p | 0) + Math.max(0, (lb.p | 0) - (bb && bb.s === rb.s ? bb.p | 0 : 0) - dupP));
    chg = true;
  }
  if (chg) pOut["ss-prof"] = JSON.stringify(R);
  return hit.d.length || hit.w.length ? hit : null;
}
const xpLv = t => { let lv = 1; t = Math.max(0, Math.floor(t)); while (lv < 500 && t >= 100 + 40 * lv) { t -= 100 + 40 * lv; lv++; } return [lv, t]; };
const sjs = x => JSON.stringify(x === undefined ? null : x);
const cp_ = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
// ふつうの項目：この端末で変えていなければ（土台と同じなら）サーバーの値、変えていればこの端末の値
function fld3(S, L, B) {
  const R = {};
  for (const k of new Set([...Object.keys(S || {}), ...Object.keys(L || {})])) {
    const s = S ? S[k] : undefined, l = L ? L[k] : undefined, b = B ? B[k] : undefined;
    if (l === undefined) { if (b === undefined && s !== undefined) R[k] = cp_(s); continue; }   // この端末で消した項目は消す。どちらにも無かったらサーバーのまま
    R[k] = s !== undefined && sjs(l) === sjs(b) ? cp_(s) : cp_(l);
  }
  return R;
}
// 持ち物（own）：なくさない。両方を合わせ、この端末で増えた個数だけ足す
function own3(s, l, b) {
  const ob = x => x && x.own && typeof x.own === "object" ? x.own : {};
  const so = ob(s), lo = ob(l), bo = ob(b), o = Object.assign({}, so);
  for (const id of Object.keys(lo)) { if (o[id] == null) { o[id] = lo[id]; continue; } const dn = (+lo[id] || 0) - (+bo[id] || 0); if (dn > 0 && typeof o[id] === "number") o[id] += dn; }
  return o;
}
function inv3(s, l, b) {   // {own, eq, …}
  if (!l || typeof l !== "object") return s && typeof s === "object" ? cp_(s) : l;
  if (!s || typeof s !== "object") return cp_(l);
  const R = fld3(s, l, b && typeof b === "object" ? b : {}); R.own = own3(s, l, b); return R;
}
function prof3(S, L, B) {
  const R = fld3(S, L, B);
  const back = (L.games | 0) < (B.games | 0) || xpTot(L.lv || 1, L.xp) < xpTot(B.lv || 1, B.xp);   // 手元が土台より戻っている（消えた・壊れた）：減った分は引かない
  for (const k of ["coin", "lp"]) { if (typeof S[k] !== "number" && typeof L[k] !== "number") continue; let d = (+L[k] || 0) - (+B[k] || 0); if (back) d = Math.max(0, d); R[k] = Math.max(0, Math.round((+S[k] || 0) + d)); }
  for (const k of ["games", "wins", "msN"]) if (S[k] != null || L[k] != null) R[k] = (S[k] | 0) + Math.max(0, (L[k] | 0) - (B[k] | 0));
  { const [lv, xp] = xpLv(xpTot(S.lv || 1, S.xp) + Math.max(0, xpTot(L.lv || 1, L.xp) - xpTot(B.lv || 1, B.xp))); R.lv = lv; R.xp = xp; }
  // 同じ端末の別タブが開封し、手元と土台の片方だけに報酬が入っていると
  // 差額にその報酬が混ざる。不一致のときは保存済みの残高に再同期する。
  if (S.lxNo) {
    if (L.lxNo !== B.lxNo) { R.coin = S.coin; R.lv = S.lv; R.xp = S.xp; }
    R.lxNo = S.lxNo;
  }
  if (/^\d{8}$/.test(String(S.fid || ""))) R.fid = S.fid;   // フレンドIDは変えない
  R.rk = inv3(S.rk, L.rk, B.rk); R.ch = inv3(S.ch, L.ch, B.ch);
  if (S.gr && typeof S.gr === "object" && L.gr && typeof L.gr === "object") { const bg = B.gr && typeof B.gr === "object" ? B.gr : {}; R.gr = fld3(S.gr, L.gr, bg); for (const k of Object.keys(L.gr)) if (k !== "st" && L.gr[k] && typeof L.gr[k] === "object" && !Array.isArray(L.gr[k])) R.gr[k] = inv3(S.gr[k], L.gr[k], bg[k]); }
  for (const k of ["rk", "ch", "gr"]) if (R[k] === undefined) delete R[k];
  const s = S.bp, l = L.bp, b = B.bp;   // バトルパス：同じシーズンなら、この端末で増えたポイントを足す。受け取った印は両方を合わせる
  if (l && typeof l === "object" && s && typeof s === "object") {
    if (s.s === l.s) { const bb = b && typeof b === "object" && b.s === l.s ? b : { p: 0 }; R.bp = fld3(s, l, bb); R.bp.p = (s.p | 0) + Math.max(0, (l.p | 0) - (bb.p | 0)); R.bp.cf = Object.assign({}, s.cf || {}, l.cf || {}); R.bp.cp = Object.assign({}, s.cp || {}, l.cp || {}); }
    else R.bp = cp_((l.s | 0) > (s.s | 0) ? l : s);
  }
  return R;
}
function frJoin(out, sP, lP, bP, full) {   // フレンド：両方を合わせる（外した人 ss-frdel は除く）。申請中の印は、どちらかで承認ずみなら承認ずみ
  const P_ = v => { try { const x = JSON.parse(v); return Array.isArray(x) ? x : []; } catch (e) { return []; } };
  const ids = L => L.map(x => String(x && typeof x === "object" ? x.id : x));
  const sD = ids(P_(sP["ss-frdel"])), lD = ids(P_(lP["ss-frdel"])), del = new Set([...lD, ...sD]);
  // 2026-12-16：外した人を足し直すと、サーバーの「外した人」に残っているせいで保存のたびに消され、「ほかの端末のデータと合わせました」が出ていた。
  // 土台（bP）と比べて、この端末で「外した人」から抜いた人（＝足し直した人）は、サーバーの一覧に残っていても外さない。
  // full（新しい版の端末）：この端末が土台から持っているだけの古い印（ほかの端末で足し直された人）も外さない（前の版の端末は、読み込んだ時に手元の印と合わせ直すので、くり返しを防ぐため入れない）
  let gone = new Set(), lQs = new Set(ids(P_(lP["ss-frq"]))), bQ = new Set();
  if (bP) {
    const bD = new Set(ids(P_(bP["ss-frdel"]))), lDs = new Set(lD), sDs = new Set(sD), lF = new Set(ids(P_(lP["ss-friends"])));
    for (const id of bD) if (!lDs.has(id) && lF.has(id)) del.delete(id);
    if (full) for (const id of lD) if (bD.has(id) && !sDs.has(id)) del.delete(id);
    bQ = new Set(ids(P_(bP["ss-frq"]))); gone = new Set([...bQ].filter(id => !lQs.has(id)));   // この端末で断った・承認した申請
  }
  if (del.size || sP["ss-frdel"] != null || lP["ss-frdel"] != null) out["ss-frdel"] = JSON.stringify([...del].slice(-300));
  const F = new Map();
  for (const f of [...P_(lP["ss-friends"]), ...P_(sP["ss-friends"])]) { if (!f || !/^\d{8}$/.test(String(f.id)) || del.has(String(f.id))) continue; const g = F.get(f.id); if (!g) F.set(f.id, Object.assign({}, f)); else if (g.p && !f.p) { delete g.p; if (f.n) g.n = f.n; } }
  if (F.size || lP["ss-friends"] != null || sP["ss-friends"] != null) out["ss-friends"] = JSON.stringify([...F.values()].slice(0, 300));
  // 申請：この端末で断った申請は、サーバーの一覧に残っていても戻さない（前は断るたびに戻り、「合わせました」が出ていた）。full の時は、土台から持っているだけの古い申請も戻さない
  const sQs = new Set(ids(P_(sP["ss-frq"]))), Q = new Map();
  for (const q of [...P_(lP["ss-frq"]), ...P_(sP["ss-frq"])]) { if (!q || !/^\d{8}$/.test(String(q.id)) || F.has(q.id) || del.has(String(q.id)) || gone.has(String(q.id))) continue; if (full && bQ.has(String(q.id)) && lQs.has(String(q.id)) && !sQs.has(String(q.id))) continue; if (!Q.has(q.id)) Q.set(q.id, q); }
  if (Q.size || lP["ss-frq"] != null || sP["ss-frq"] != null) out["ss-frq"] = JSON.stringify([...Q.values()].slice(-30));
}
function ssMerge3(sP, lP, bP, full, gift) {   // sP＝今のサーバー、lP＝届いた保存、bP＝その端末の土台。どれも {キー: 文字列}。full＝フレンドの印を土台と比べて合わせる新しい版の端末
  sP = sP && typeof sP === "object" ? sP : {}; bP = bP && typeof bP === "object" ? bP : {};
  const out = fld3(sP, lP, bP);
  const P_ = v => { try { const x = JSON.parse(v); return x && typeof x === "object" ? x : null; } catch (e) { return null; } };
  const S = P_(sP["ss-prof"]), L = P_(lP["ss-prof"]), B = P_(bP["ss-prof"]);
  // 2台が同じ初回特典を反映しても、その1本を持ち物の増分として再加算しない。
  if (gift && B && S?.rk?.own?.[gift.id] >= gift.count && L?.rk?.own?.[gift.id] >= gift.count) {
    const base = B.rk?.own || {};
    B.rk = { ...B.rk, own: { ...base, [gift.id]: Math.max(base[gift.id] | 0, gift.count) } };
  }
  if (S && L && B) out["ss-prof"] = JSON.stringify(prof3(S, L, B));
  else if (S && L) out["ss-prof"] = ssMerge({ "ss-prof": sP["ss-prof"] }, { "ss-prof": lP["ss-prof"] }).p["ss-prof"];   // 土台にプロフィールが無い：前のまとめ方
  else if (S && !L) out["ss-prof"] = sP["ss-prof"];   // 届いた保存にプロフィールが無い・壊れている：サーバー側を残す
  frJoin(out, sP, lP, bP, full);
  return out;
}
// 端末が最後に保存した時（pt）の中身を、残してある控え（pv・pw・hd）から探す。見つからなければ null
async function verAt(st, id, pt, dv) {
  const ok = v => v && v.p && typeof v.p === "object" && (v.pt | 0) === (pt | 0) && (v.pd || "") === dv;
  const pv = await st.get("pv:" + id); if (ok(pv)) return pv.p;
  for (const pf of ["pw:" + id + ":", "hd:" + id + ":"]) { const m = await st.list({ prefix: pf, limit: 50 }); for (const v of m.values()) if (ok(v)) return v.p; }
  return null;
}
const seaN = now => { const m = jstMon(now); return Math.floor(((+m.slice(0, 4) - 2026) * 12 + (+m.slice(5, 7) - 12)) / 2) + 1; };
const seaEnd = n => { const k = 12 + n * 2, y = 2026 + Math.floor((k - 1) / 12), mo = ((k - 1) % 12) + 1; return Date.UTC(y, mo - 1, 1) / 1000 - 9 * 3600; };
//変わり目に 1000 との差を半分にし、レート帯でジェム
// ---- クラン戦：土曜0:00〜月曜0:00（日本時間）。wk はその週の土曜の日付。st は始まりの時刻（秒）----
const CW_CAP = 10, CW_GEM = 10, CW_MIN = 2;
const cwInfo = now => { const d = Math.floor((now + 9 * 3600) / 86400), sat = d - ((d + 4) % 7 + 1) % 7; return { wk: new Date(sat * 86400e3).toISOString().slice(0, 10), st: sat * 86400 - 9 * 3600, on: d - sat < 2 }; };
// 組み合わせ：その週に初めて必要になったとき、スコア順に上から2つずつ組む（メンバー2人以上のクランだけ）
// あとから条件を満たしたクランも、10分おきにまだ相手のいないクラン同士で組む（すでに組んだ相手は変えない）
async function cwPair(st, wk, now, on) {
  let P = await st.get("cwp:" + wk);
  if (P && (!on || now - (P._t | 0) < 600)) return P;
  P = P || {};
  const I = (await st.get("clidx")) || {};
  // 人数の多い順（同じ人数ならスコア順）に並べて、となり同士を組む → 人数もスコアも近い相手になる
  const L = Object.entries(I).filter(([id, v]) => !P[id] && (v[1] | 0) >= CW_MIN).sort((x, y) => (y[1][1] | 0) - (x[1][1] | 0) || (y[1][4] | 0) - (x[1][4] | 0) || (x[0] < y[0] ? -1 : 1));
  for (let i = 0; i + 1 < L.length; i += 2) { const p = L[i], q = L[i + 1]; P[p[0]] = [q[0], q[1][0], q[1][3], q[1][4] | 0]; P[q[0]] = [p[0], p[1][0], p[1][3], p[1][4] | 0]; }
  P._t = now; await st.put("cwp:" + wk, P); return P;
}
const cwTally = async (st, wk, cid) => (await st.get("cws:" + wk + ":" + cid)) || {};
const cwSum = T => Object.values(T).reduce((t, x) => t + (x | 0), 0);
const cwCnt = T => Object.values(T).filter(x => (x | 0) > 0).length;   // 1勝以上した人数（同点のときの決め手）
const cwRes = (T, O) => Math.sign(cwSum(T) - cwSum(O)) || Math.sign(cwCnt(T) - cwCnt(O));   // 1 勝ち／0 引き分け／-1 負け
// ランダム対戦で勝った人を数える（最初に勝ったときのクランに、1人10勝まで）
// ---- 名前の名簿：pn:<そろえた名前>\u0001<アカウント> → {id,nm,fid}。名前で人をさがす・同じ名前を作らせない ----
const fzN = s => String(s || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "").replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const pnNorm = s => String(s || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "").slice(0, 12);
const PN_NO = new Set(["", "noname", "ソーセージ", "sausage", "フレンド"]);   // 名簿にのせない名前（最初の名前のまま）
async function pnTaken(st, a, nm) { const n = pnNorm(nm); if (PN_NO.has(n)) return n !== ""; const m = await st.list({ prefix: "pn:" + n + "\u0001", limit: 3 }); for (const v of m.values()) if (v.id !== a.id) return true; return false; }
async function pnReg(st, a, nm, fid) {
  const n = pnNorm(nm), f = String(fid || "").replace(/\D/g, "").slice(0, 8);
  if (f.length !== 8 || PN_NO.has(n)) { if (a.pn) { await st.delete(a.pn); delete a.pn; delete a.pf; return true; } return false; }
  const k = "pn:" + n + "\u0001" + a.id; if (a.pn === k && a.pf === f) return false;
  if (a.pn && a.pn !== k) await st.delete(a.pn);
  await st.put(k, { id: a.id, nm: String(nm).slice(0, 12), fid: f }); a.pn = k; a.pf = f; return true;
}
const clWkId = now => Math.floor((now + 9 * 3600 - 4 * 86400) / (7 * 86400));   // 月曜0:00（日本時間）で切り替わる週
async function clWk(st, x, now) { if (!x.cl) return; const k = "clk:" + clWkId(now) + ":" + x.cl, T = (await st.get(k)) || {}; T[x.id] = (T[x.id] | 0) + 1; await st.put(k, T); }
// 見張り：同じ人が同じ相手に1日に何度も勝っている組み合わせを記録する（サブ端末でのレート上げの疑い。止めはしない）
async function susNote(st, day, W_, L_, n, now) {
  if (n < SUS_N) return;
  const k = "sus:" + day, m = (await st.get(k)) || {};
  m[W_.id + ">" + L_.id] = { n, w: W_.nm || "", l: L_.nm || "", wr: W_.rt | 0, lr: L_.rt | 0, t: now };
  const ks = Object.keys(m); if (ks.length > 300) ks.sort((p, q) => m[p].n - m[q].n).slice(0, ks.length - 300).forEach(x => delete m[x]);
  await st.put(k, m);
}
async function cwWin(st, x, now) {
  await clWk(st, x, now);
  const W = cwInfo(now); if (!W.on || !x.cl) return;
  if (x.cww && x.cww.wk !== W.wk) await cwClaim(st, x, now);   // 前の週の報酬をまだ受け取っていなければ、記録が今週の分で置きかわる前に渡す（開きっぱなしの人が取りそこねないように）
  if (!x.cww || x.cww.wk !== W.wk) { const P = await cwPair(st, W.wk, now, 1); if (!P[x.cl]) return; x.cww = { wk: W.wk, cid: x.cl, n: 0 }; }
  if (x.cww.cid !== x.cl || x.cww.n >= CW_CAP) return;
  // クラン戦の期間中に入った人の勝ちは数えない（10勝した人を外して別の人を入れ、勝ち数をいくらでも積めた）
  { const c = await st.get("cl:" + x.cl), m = c && c.mem.find(v => v.id === x.id); if (!m || (m.t | 0) >= W.st) return; }
  x.cww.n++; const k = "cws:" + W.wk + ":" + x.cl, T = (await st.get(k)) || {}; T[x.id] = x.cww.n; await st.put(k, T);
}
// 終わったクラン戦の報酬：勝った（引き分けを含む）クランで1勝以上した人にジェム
async function cwClaim(st, a, now) {
  const c = a.cww; if (!c || a.cwr === c.wk || !(c.n > 0)) return 0;
  const W = cwInfo(now); if (W.wk === c.wk && W.on) return 0;
  a.cwr = c.wk;
  const op = ((await st.get("cwp:" + c.wk)) || {})[c.cid]; if (!op) return 0;
  if (cwRes(await cwTally(st, c.wk, c.cid), await cwTally(st, c.wk, op[0])) < 0) return 0;
  a.gem = (a.gem | 0) + CW_GEM; return CW_GEM;
}
// 調整の公開時刻。日本時間の Date.parse("YYYY-MM-DDTHH:mm:ss+09:00") / 1000 を設定。0 は無効。
const PROTECT_FROM = 1797865200, PROTECT_N = 5;   // 2026-12-22 0:00（日本時間）：1.0.6 の調整
/* 12/20：ランダム対戦（sq・dq）に入れる調整の版（bv）の下限。0＝古い版も入れる。1.0.6 を公開する時に 1 にして、調整前の古い版（bv を送らない）はランダム対戦に入れない。
   古い版のアプリは APP_VER を上げると止まり、開きっぱなしのウェブ版は SS_VER を上げると「新しい版があります」が出る */
const SQ_MIN_BV = 1;
// 審判（ss-v1-ref）で試合を決めるか。12/21：まだ本番で動かしたことがなく、ランク保護・カジュアル・利用状況の記録にも対応していないので止めておく。
// 止めている間は、審判に対応したアプリ（1.0.6 ビルド60）でも、ふつうの決め方（rate / rff）で組む。動かす時は Worker の環境変数 SS_REF に "1" を入れる
const REF_ON = env => env?.SS_REF === "1";
// 12/21：ランク保護は、調整より前からあるアカウント（a.t＝作った時刻）だけ。調整の後に作ったアカウントは慣れ直す必要がなく、
// わざと負けて別のアカウントのレートを上げる使い方ができてしまうため（t のない古いアカウントは前からあるものとして扱う）
const protectable = (a, from) => (a?.t || 0) < from;
function protectionLeft(a, from, now) {
  if (!(from > 0 && now > from) || !protectable(a, from)) return { s: 0, d: 0 };
  const used = a.rateGuard?.from === from ? a.rateGuard : null;
  return { s: PROTECT_N - (used?.s || 0), d: PROTECT_N - (used?.d || 0) };
}
// 決着を初めて記録する時だけ、勝者・敗者それぞれの枠を使う。次の調整では数え直す。
function useProtection(a, kind, started, from) {
  if (!(from > 0 && started > from) || !protectable(a, from)) return false;
  if (a.rateGuard?.from !== from) a.rateGuard = { from, s: 0, d: 0 };
  if (a.rateGuard[kind] >= PROTECT_N) return false;
  a.rateGuard[kind]++;
  return true;
}
// ダブルス再戦は結果の受付時に試合記録を作るため、開始報告・最初の合図を先に調べる。
async function rematchStart(st, m, base, now) {
  const lunch = await st.get("lunchMatch:" + m);
  const beats = await st.get("hs:" + m);
  const times = [...base.A, ...base.B].map(id => beats?.[id]?.first ?? beats?.[id]?.t);   // 12/21：古い形の合図（first なし）は t を使う（入れかえの前から続いている再戦を、保護の対象にしない）
  if (lunch?.mode === "dq") times.push(lunch.start);
  return Math.min(now, ...times.filter(t => t >= base.t));
}
function singlesDelta(r, id) {
  if (r.w === id) return r.d;
  if (r.l) return r.l === id ? (r.loss ?? -r.d) : 0;
  // 旧版の切断記録には敗者の番号と減少量がなく、減少を免れた人だけ p に残る。
  return r.p === id ? 0 : -r.d;
}
async function doublesRating(st, match, account, delta, now, from) {
  if (!account) return;
  const guarded = useProtection(account, "d", match.t, from);
  const before = account.drt || RT0;
  if (delta > 0) {
    account.drt = before + delta;
    peak(account);
    account.drw = (account.drw | 0) + 1;
    await cwWin(st, account, now);
  } else {
    account.drt = guarded ? before : Math.max(0, before + delta);
    if (guarded) (match.pg ||= {})[account.id] = 1;   // ランク保護で守った負け（ゲームの結果画面に出す）
    account.drl = (account.drl | 0) + 1;
  }
  // 補正時に戻し過ぎないよう、保護と下限を適用した実際の増減を記録する。
  match.d[account.id] = account.drt - before;
}

const RT0 = 1000, RK = 32, PAIR_MAX = Infinity, SUS_N = 5;   // レートは毎回動かす（上限なし）。同じ人が同じ相手に1日 SUS_N 回以上勝ったら、見張りの一覧（sus）に記録する
const RBAND = [[1600, 100], [1400, 50], [1200, 20], [1100, 10]];
// シーズンの最高レート（rtx＝シングルス、drtx＝ダブルス）。レートが上がった所で呼ぶ。シーズンが変わったら、始まりのレートから数え直す
function peak(a) { const r = a.rt || RT0, d = a.drt || RT0; if (!(a.rtx >= r)) a.rtx = r; if (!(a.drtx >= d)) a.drtx = d; return a; }
const peakOf = (a, k) => Math.max(a[k + "x"] | 0, a[k] || RT0);
function season(a, now) {
  const s = seaN(now); if (a.rs === s) return false;
  if (a.rs && (a.rw | 0) + (a.rl | 0) > 0) {
    const rt = a.rt || RT0, g = (RBAND.find(x => rt >= x[0]) || [0, 0])[1];
    if (g) a.gem = (a.gem | 0) + g;
    a.rrew = { s: a.rs, rt, g, w: a.rw | 0, l: a.rl | 0 };
    a.rt = Math.round(RT0 + (rt - RT0) / 2);
  }
  if (a.rs && (a.drw | 0) + (a.drl | 0) > 0) {   // ダブルス専用のレートも同じ決まり
    const rt = a.drt || RT0, g = (RBAND.find(x => rt >= x[0]) || [0, 0])[1];
    if (g) a.gem = (a.gem | 0) + g;
    a.drrew = { s: a.rs, rt, g, w: a.drw | 0, l: a.drl | 0 };
    a.drt = Math.round(RT0 + (rt - RT0) / 2);
  }
  a.rs = s; a.rw = 0; a.rl = 0; a.drw = 0; a.drl = 0; a.rtx = a.rt || RT0; a.drtx = a.drt || RT0; return true;
}

// Google でのログイン：ID トークン（JWT）を Google の公開鍵で確かめて、Google アカウントの番号（sub）だけを取り出す。メールや名前は使わない
const OMAIL_TI = "データが前の状態に戻る不具合について";
const OMAIL_BO = "いつもSausage Smashで遊んでいただき、ありがとうございます。\n\n複数の端末（スマホとパソコンなど）で同じアカウントを使っているとき、古い端末のデータで新しいデータが上書きされ、コインや装備が前の状態に戻ってしまう不具合がありました。ご迷惑をおかけして申し訳ありません。\n\n【直したこと】\n・古い端末のデータで上書きされないように修正しました\n・「Googleでログイン」を追加しました。「引き継ぎ・連携」から押すだけで、どの端末でも同じデータで遊べます\n\nデータが戻ってしまった方は、公式DiscordかInstagramのDMで、フレンド番号を教えてください。元のデータに戻します。";
// 調整の投票（5つまとめて賛成・反対）。締め切り：2026-12-31 23:59（日本時間）
// ---- サーバーから出す帯（お知らせ・リンク・投票）。ゲームやアプリを更新しなくても、ホームの帯が変わる（2026-12-15〜）----
// 12/27〜：ふだんの足し引きは banners.js（保存するデータ。サーバーの入れ替えなし・持ち主の合言葉で bnset / bndel / bnlist）。ここ（BNS・BNT）は最初からある分だけ
// 1件の形：{ id, t0, t1（秒。この間だけ出る）, c:[上の色,下の色], t:帯の大きい文字, s:帯の小さい文字, h:窓の見出し, b:[窓の本文の行…],
//           u:リンク先, ul:リンクのボタンの文字, p:{ max:1人が選べる数, show:途中の票数を見せるなら1, o:[[鍵,名前,説明], …] }（p があれば投票） }
// 投票の票は bnc:<id> に鍵ごとの数、アカウントの a.bn[<id>] に自分が選んだ鍵。締め切りまで変えられる。id は英数字で、使い回さない。
export const BNS = [
  { id: "ny1227", t0: Date.UTC(2026, 11, 27, 0, 0) / 1000, t1: Date.UTC(2027, 0, 14, 15, 0) / 1000, c: ["#e0453a", "#a3182b"],   // 〜1/14 23:59（日本時間。おみくじと同じ終わり）：お正月おみくじと 1.0.9 のお知らせ
    t: "お正月おみくじ開催中！", s: "1.0.9の新しいこと", h: "1.0.9 アップデートのお知らせ",
    b: ["お正月おみくじが始まりました（1月14日まで）。1日1回、無料で引けます。", "大吉と大大吉では、お正月だけの衣装が出ます（全部で4着）。", "ランダム対戦で小判がもらえます。屋台で、おみくじの札や限定ラケット「初日の出」と交換できます。", "友だち招待ができました。はじめて遊ぶ友だちが招待コードを入れて、ランダム対戦を5試合遊ぶと、2人ともギアガチャ10連券がもらえます。", "ほぼ真横にはじくと、指と反対の向きに飛ぶ不具合を直しました。", "アプリの方は、App Storeで1.0.9に更新してください。"] },
  { id: "nc1223", t0: Date.UTC(2026, 11, 22, 15, 0) / 1000, t1: Date.UTC(2026, 11, 30, 14, 59) / 1000, c: ["#ff8a3d", "#d9352b"],   // 〜12/30 23:59（日本時間）：新キャラ投票の結果
    t: "新キャラが決定！", s: "投票の結果を発表", h: "新キャラは「ホットドッグ」に決定！",
    b: ["決勝投票の結果（217人が投票）", "1位　ホットドッグ　93票", "2位　ウインニャー　71票", "3位　たこさんウィンナー　53票", "投票してくださったみなさん、ありがとうございました。ホットドッグは、これから制作します。登場をお楽しみに！"] },
  { id: "dc1224", t0: Date.UTC(2026, 11, 24, 0, 0) / 1000, t1: Date.UTC(2027, 5, 30, 14, 59) / 1000, c: ["#6f7cff", "#4752c4"],   // 公式Discordの入り口。前は新キャラ募集の帯が兼ねていて、募集が終わった時に一緒に消えていた
    t: "公式Discordに参加する", s: "お知らせ・交流・要望", h: "Sausage Smash 公式Discord",
    b: ["アップデートのお知らせや、新キャラの投票をしています。雑談もできます。", "不具合の報告や要望も、公式Discordで受け付けています。"],
    u: "https://discord.gg/AusxzphP3Z", ul: "公式Discordに参加する" },
  { id: "ig1220", t0: Date.UTC(2026, 11, 20, 0, 0) / 1000, t1: Date.UTC(2027, 0, 31, 14, 59) / 1000, c: ["#e1306c", "#833ab4"],
    t: "公式インスタ", s: "フォローしてね", h: "Sausage Smash 公式Instagram",
    b: ["新キャラやイベントのお知らせ、トップランカー紹介を投稿しています。", "ランキング10位以内の人は、試合の動画を送るとインスタで紹介されるかも！"],
    u: "https://www.instagram.com/sausagesmash/", ul: "インスタをひらく" },
];
// 帯の訳：id → 言語 → [帯の大きい文字, 小さい文字, 窓の見出し, 本文の行, リンクのボタン]。帯を足す・変える時は、ここも6言語そろえる（12/24）。
// 言語は端末から届く Accept-Language で決める（ゲームと同じ分け方。更新していないアプリにも効く）。訳が無ければ日本語のまま
export const BNT = {
  ny1227: {
    "en": ["New Year Fortune is on!", "What's new in 1.0.9", "Update 1.0.9", ["New Year Fortune is here (until January 14). One free draw a day.", "Great Luck and Supreme Luck give New Year outfits (4 in total).", "Earn koban in random matches and trade them at the stall for Tickets (1 draw) or the limited racket \"First Sunrise\".", "Friend invites are here. When a new player enters your invite code and plays 5 random matches, you both get a Gear Gacha 10× ticket.", "Fixed almost sideways flicks sending the shot the opposite way from your finger.", "On the app, please update to 1.0.9 on the App Store."]],
    "id": ["Ramalan Tahun Baru dimulai!", "Yang baru di 1.0.9", "Pembaruan 1.0.9", ["Ramalan Tahun Baru telah hadir (sampai 14 Januari). Gratis satu kali setiap hari.", "Mujur Besar dan Mujur Agung memberi kostum khusus Tahun Baru (total 4).", "Dapatkan koban di laga acak, lalu tukar di kedai dengan tiket (1 tarikan) atau raket terbatas \"Mentari Pertama\".", "Undang teman sudah hadir. Jika pemain baru memasukkan kode undanganmu dan bermain 5 laga acak, kalian berdua dapat tiket Gacha Gear 10×.", "Memperbaiki flick hampir menyamping yang membuat bola pergi berlawanan arah dengan jari.", "Pengguna aplikasi, perbarui ke 1.0.9 di App Store."]],
    "ko": ["새해 운세 뽑기 진행 중!", "1.0.9의 새로운 점", "1.0.9 업데이트 안내", ["새해 운세 뽑기가 시작됐습니다(1월 14일까지). 하루에 한 번 무료로 뽑을 수 있습니다.", "대길과 대대길에서는 새해 한정 의상이 나옵니다(총 4벌).", "랜덤 대전에서 금화를 받을 수 있습니다. 노점에서 부적(1회 뽑기)이나 한정 라켓 「새해 첫 해돋이」와 교환할 수 있습니다.", "친구 초대가 생겼습니다. 처음 하는 친구가 초대 코드를 넣고 랜덤 대전을 5경기 하면, 두 사람 모두 기어 가챠 10연속 티켓을 받습니다.", "거의 옆으로 튕기면 손가락과 반대 방향으로 날아가던 문제를 고쳤습니다.", "앱을 쓰시는 분은 App Store에서 1.0.9로 업데이트해 주세요."]],
    "th": ["เซียมซีปีใหม่มาแล้ว!", "มีอะไรใหม่ใน 1.0.9", "อัปเดต 1.0.9", ["เซียมซีปีใหม่เริ่มแล้ว (ถึง 14 มกราคม) จับฟรีวันละ 1 ครั้ง", "มหาโชคและมหาโชคสูงสุดจะได้ชุดพิเศษปีใหม่ (ทั้งหมด 4 ชุด)", "รับโคบังจากแมตช์สุ่ม แล้วนำไปแลกตั๋ว (สุ่ม 1 ครั้ง) หรือไม้แบดลิมิเต็ด \"ตะวันแรกแห่งปี\" ที่ร้านแผงได้", "ชวนเพื่อนได้แล้ว เมื่อเพื่อนที่เพิ่งเริ่มเล่นใส่โค้ดเชิญและเล่นแมตช์สุ่ม 5 แมตช์ ทั้งสองคนจะได้ตั๋วกาชาเกียร์ 10 ครั้ง", "แก้ปัญหาปัดเกือบเป็นแนวนอนแล้วลูกไปทิศตรงข้ามกับนิ้ว", "ผู้ใช้แอป โปรดอัปเดตเป็น 1.0.9 ใน App Store"]],
    "vi": ["Quẻ bói Năm mới!", "Có gì mới ở 1.0.9", "Cập nhật 1.0.9", ["Quẻ bói Năm mới đã bắt đầu (đến ngày 14/1). Mỗi ngày rút miễn phí 1 lần.", "Đại Cát và Đại Đại Cát cho trang phục riêng của năm mới (tổng cộng 4 bộ).", "Nhận koban trong trận ngẫu nhiên, rồi đổi lấy thẻ (1 lượt rút) hoặc vợt giới hạn \"Bình minh đầu năm\" tại gian hàng.", "Đã có mời bạn bè. Khi người chơi mới nhập mã mời của bạn và chơi 5 trận ngẫu nhiên, cả hai đều nhận vé Gacha Trang bị 10 lần.", "Đã sửa lỗi vuốt gần như ngang khiến cầu bay ngược hướng ngón tay.", "Nếu dùng ứng dụng, hãy cập nhật lên 1.0.9 trên App Store."]],
    "zh-TW": ["新年神籤活動中！", "1.0.9 的新內容", "1.0.9 更新通知", ["新年神籤開始了（到1月14日）。每天可以免費抽1次。", "抽到大吉和大大吉會獲得新年限定服裝（共4套）。", "隨機對戰可以獲得小判，在攤位兌換籤牌（抽1次）或限定球拍「元旦日出」。", "新增邀請好友。第一次玩的好友輸入邀請碼並完成5場隨機對戰後，兩人都能獲得裝備轉蛋10連抽券。", "修正了幾乎水平滑動時，球會飛往手指反方向的問題。", "使用App的玩家，請在App Store更新到1.0.9。"]] },
  nc1223: {
    "en": ["New character decided!", "Vote results", "The new character is Hot Dog!", ["Final vote results (217 votes)", "1st: Hot Dog - 93 votes", "2nd: Winnyaa (cat wiener) - 71 votes", "3rd: Octopus Wiener - 53 votes", "Thank you to everyone who voted. We will now start making Hot Dog. Look forward to it!"]],
    "id": ["Karakter baru terpilih!", "Hasil voting", "Karakter barunya adalah Hot Dog!", ["Hasil voting final (217 suara)", "1. Hot Dog - 93 suara", "2. Winnyaa (sosis kucing) - 71 suara", "3. Sosis Gurita - 53 suara", "Terima kasih untuk semua yang memilih. Hot Dog akan segera dibuat. Nantikan ya!"]],
    "ko": ["새 캐릭터 결정!", "투표 결과 발표", "새 캐릭터는 '핫도그'로 결정!", ["결선 투표 결과(217명 투표)", "1위 핫도그 93표", "2위 윈냐(고양이 비엔나) 71표", "3위 문어 비엔나 53표", "투표해 주신 여러분, 감사합니다. 핫도그는 이제부터 제작합니다. 기대해 주세요!"]],
    "th": ["ได้ตัวละครใหม่แล้ว!", "ประกาศผลโหวต", "ตัวละครใหม่คือฮอตดอก!", ["ผลโหวตรอบชิง (217 คน)", "อันดับ 1 ฮอตดอก 93 คะแนน", "อันดับ 2 วินเนียว (ไส้กรอกแมว) 71 คะแนน", "อันดับ 3 ไส้กรอกปลาหมึก 53 คะแนน", "ขอบคุณทุกคนที่ร่วมโหวต เราจะเริ่มสร้างฮอตดอกต่อจากนี้ รอติดตามนะ!"]],
    "vi": ["Đã chọn nhân vật mới!", "Kết quả bình chọn", "Nhân vật mới là Hot Dog!", ["Kết quả vòng cuối (217 người bình chọn)", "Hạng 1: Hot Dog - 93 phiếu", "Hạng 2: Winnyaa (xúc xích mèo) - 71 phiếu", "Hạng 3: Xúc xích bạch tuộc - 53 phiếu", "Cảm ơn mọi người đã bình chọn. Hot Dog sẽ được bắt đầu thực hiện. Hãy đón chờ nhé!"]],
    "zh-TW": ["新角色決定！", "公布投票結果", "新角色是「熱狗」！", ["決選投票結果（217人投票）", "第1名　熱狗　93票", "第2名　貓咪維也納腸　71票", "第3名　章魚維也納腸　53票", "感謝所有投票的玩家。熱狗接下來會開始製作，敬請期待！"]] },
  dc1224: {
    "en": ["Join our Discord", "News, chat, requests", "Sausage Smash Official Discord", ["We post update news and hold votes for new characters. You can chat too.", "Bug reports and requests are also welcome on the official Discord."], "Join our Discord"],
    "id": ["Gabung Discord resmi", "Info, ngobrol, saran", "Discord Resmi Sausage Smash", ["Kami membagikan info pembaruan dan voting karakter baru. Bisa ngobrol juga.", "Laporan bug dan saran juga diterima di Discord resmi."], "Gabung Discord resmi"],
    "ko": ["공식 Discord 참가하기", "소식·교류·건의", "Sausage Smash 공식 Discord", ["업데이트 소식과 새 캐릭터 투표를 진행합니다. 잡담도 할 수 있습니다.", "버그 제보와 건의도 공식 Discord에서 받고 있습니다."], "공식 Discord 참가하기"],
    "th": ["เข้าร่วม Discord ทางการ", "ข่าว พูดคุย ข้อเสนอ", "Discord ทางการของ Sausage Smash", ["แจ้งข่าวอัปเดตและโหวตตัวละครใหม่ พูดคุยกันได้ด้วย", "แจ้งบั๊กและส่งข้อเสนอได้ที่ Discord ทางการเช่นกัน"], "เข้าร่วม Discord ทางการ"],
    "vi": ["Tham gia Discord", "Tin tức, trò chuyện, góp ý", "Discord chính thức của Sausage Smash", ["Đăng tin cập nhật và bình chọn nhân vật mới. Bạn cũng có thể trò chuyện.", "Báo lỗi và góp ý cũng được tiếp nhận trên Discord chính thức."], "Tham gia Discord"],
    "zh-TW": ["加入官方Discord", "公告・交流・建議", "Sausage Smash 官方Discord", ["發布更新消息，並舉辦新角色投票，也可以閒聊。", "問題回報與建議也歡迎到官方Discord提出。"], "加入官方Discord"] },
  ig1220: {
    "en": ["Official Instagram", "Follow us", "Sausage Smash Official Instagram", ["We post news about new characters and events, and introduce top players.", "If you are in the top 10 of the ranking, send us a match video and you may be featured!"], "Open Instagram"],
    "id": ["Instagram resmi", "Ikuti kami", "Instagram Resmi Sausage Smash", ["Kami membagikan info karakter baru, event, dan profil pemain top.", "Kalau kamu masuk 10 besar peringkat, kirim video pertandinganmu dan mungkin akan ditampilkan!"], "Buka Instagram"],
    "ko": ["공식 인스타", "팔로우해 주세요", "Sausage Smash 공식 Instagram", ["새 캐릭터와 이벤트 소식, 톱 랭커 소개를 올리고 있습니다.", "랭킹 10위 안이라면 경기 영상을 보내 주세요. 인스타에 소개될지도 몰라요!"], "인스타 열기"],
    "th": ["Instagram ทางการ", "ติดตามเรา", "Instagram ทางการของ Sausage Smash", ["โพสต์ข่าวตัวละครใหม่ อีเวนต์ และแนะนำผู้เล่นอันดับต้น", "ถ้าคุณอยู่ใน 10 อันดับแรก ส่งวิดีโอการแข่งมา อาจได้ลงใน Instagram!"], "เปิด Instagram"],
    "vi": ["Instagram chính thức", "Theo dõi nhé", "Instagram chính thức của Sausage Smash", ["Đăng tin về nhân vật mới, sự kiện và giới thiệu người chơi hàng đầu.", "Nếu bạn nằm trong top 10 xếp hạng, hãy gửi video trận đấu, có thể bạn sẽ được giới thiệu!"], "Mở Instagram"],
    "zh-TW": ["官方Instagram", "追蹤我們", "Sausage Smash 官方Instagram", ["發布新角色與活動消息，並介紹頂尖玩家。", "排行榜前10名的玩家，寄來比賽影片就有機會被介紹！"], "開啟Instagram"] }
};
export const bnLang = al => { const n = String(al || "ja").trim().toLowerCase(); return !n || n.startsWith("ja") || n.startsWith("*") ? "ja" : n.startsWith("id") || n.startsWith("in") ? "id" : n.startsWith("zh") ? "zh-TW" : n.startsWith("ko") ? "ko" : n.startsWith("th") ? "th" : n.startsWith("vi") ? "vi" : "en"; };
export const bnTr = (L, lang) => lang === "ja" ? L : L.map(x => { const v = Bn.trOf(x.id, lang) || (BNT[x.id] && BNT[x.id][lang]); return v ? { ...x, t: v[0], s: v[1], h: v[2], b: v[3], ul: x.ul ? v[4] || x.ul : x.ul } : x; });
const CL_FIX_MSG = "クラン名が利用の決まりに合わなかったため、運営が仮の名前に変えました。リーダーの方は、設定から新しい名前を付けてください。";
const bnAct = now => Bn.merge(BNS).filter(x => x && x.id && now >= (x.t0 | 0) && now < (x.t1 | 0));
const bnView = (a, now) => bnAct(now).map(x => ({ id: x.id, e: x.t1 | 0, c: x.c || null, t: x.t || "", s: x.s || "", h: x.h || x.t || "", b: x.b || [], u: x.u || "", ul: x.ul || "",
  p: x.p ? { max: x.p.max | 0 || 1, show: x.p.show ? 1 : 0, o: x.p.o || [] } : null, my: x.p ? ((a.bn && a.bn[x.id]) || []) : null }));
const VT_START = Date.UTC(2026, 11, 11, 8, 40) / 1000, VT_END = Date.UTC(2026, 11, 12, 14, 30) / 1000;   // 2026-12-12 賛成が9割をこえて結果がはっきりしたので、12月31日を待たずに締め切った
const V2_END = Date.UTC(2026, 11, 15, 14, 59) / 1000;   // 2つ目の投票（いつ調整するか：1=なるべく早く／2=シーズンの終わりを待つ）。12月15日 23:59（日本時間）まで
const GCID = "468117021162-36727fupsucv55kqbqg986pcr9pr3u37.apps.googleusercontent.com"; let GJWK = null, GJWKT = 0;
const GCID_IOS = "468117021162-0mta02t26ns6cev3ceencd8n7enkvs4q.apps.googleusercontent.com";   // iPhone アプリ用のクライアントID（Google Cloud の「iOS」の種類）
// アプリの Google ログイン：安全な窓で Google が返した合図（code）を、Google に問い合わせて証明（id_token）に換える（秘密の鍵は使わない形＝PKCE）
async function gCode(code, ver) {
  try {
    if (!GCID_IOS || !code || !ver || String(code).length > 600 || String(ver).length > 200) return null;
    const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: GCID_IOS, code: String(code), code_verifier: String(ver), grant_type: "authorization_code", redirect_uri: "com.googleusercontent.apps." + GCID_IOS.replace(".apps.googleusercontent.com", "") + ":/oauth2redirect" }) });
    const j = await r.json(); return (j && j.id_token) || null;
  } catch (e) { return null; }
}
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
async function gSub(cred) {
  try {
    const [h, p, sg] = String(cred || "").split("."); if (!h || !p || !sg) return null;
    const hd = JSON.parse(new TextDecoder().decode(b64u(h))), pl = JSON.parse(new TextDecoder().decode(b64u(p)));
    if (hd.alg !== "RS256" || !(pl.aud === GCID || (GCID_IOS && pl.aud === GCID_IOS)) || !["accounts.google.com", "https://accounts.google.com"].includes(pl.iss) || !(pl.exp > Date.now() / 1000) || !pl.sub) return null;
    if (!GJWK || Date.now() - GJWKT > 3600e3) { GJWK = (await (await fetch("https://www.googleapis.com/oauth2/v3/certs")).json()).keys || []; GJWKT = Date.now(); }
    const k = GJWK.find(x => x.kid === hd.kid); if (!k) return null;
    const key = await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(sg), new TextEncoder().encode(h + "." + p));
    return ok ? String(pl.sub) : null;
  } catch (e) { return null; }
}
// Appleでサインイン：Apple が出した証明（identityToken）を Apple の公開鍵で確かめ、その人の番号（sub）を返す。
// aud＝アプリ（com.sausagesmash.game）か、ブラウザ用のサービスID（com.sausagesmash.web）。
const APL_AUD = ["com.sausagesmash.game", "com.sausagesmash.web"]; let AJWK = null, AJWKT = 0;
async function apSub(cred) {
  try {
    const [h, p, sg] = String(cred || "").split("."); if (!h || !p || !sg || cred.length > 6000) return null;
    const hd = JSON.parse(new TextDecoder().decode(b64u(h))), pl = JSON.parse(new TextDecoder().decode(b64u(p)));
    if (hd.alg !== "RS256" || !APL_AUD.includes(pl.aud) || pl.iss !== "https://appleid.apple.com" || !(pl.exp > Date.now() / 1000) || !pl.sub) return null;
    if (!AJWK || Date.now() - AJWKT > 3600e3 || !AJWK.find(x => x.kid === hd.kid)) { AJWK = (await (await fetch("https://appleid.apple.com/auth/keys")).json()).keys || []; AJWKT = Date.now(); }
    const k = AJWK.find(x => x.kid === hd.kid); if (!k) return null;
    const key = await crypto.subtle.importKey("jwk", { kty: k.kty, n: k.n, e: k.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(sg), new TextEncoder().encode(h + "." + p));
    return ok ? String(pl.sub) : null;
  } catch (e) { return null; }
}
// 途中で抜けて負けになった試合の控え（a.lq）：抜けた人は結果の画面を見ていないので、ランク（LP、端末の中）が減っていない。
// 次にゲームを開いた時に端末が lqa で受け取り、負け1回ぶんを引く。30日・20件まで。
// 控えるのは、その人の端末がこの仕組みを知っている版（合図に q:1）の時だけ：古い版は結果の画面で引いたことをサーバーに知らせないので、あとで新しい版にした時に二重に引いてしまう
// 結果の答えに付ける：その人の負けがランク保護で守られたか（12/20。ゲームの結果画面で「ランク保護中」を出し、ランクも減らさないため）
const pgOf = (r, id) => r && r.l === id && (r.d | 0) > 0 && r.loss === 0 && !r.p && !r.g ? 1 : 0;   // loss が無い記録（12/20-ref までの本番で決まった試合）は保護ではない
function lqAdd(o, m, now) { if (!o || !m) return; const q = (Array.isArray(o.lq) ? o.lq : []).filter(x => x && x.m && now - x.t < 30 * 86400 && x.m !== m); q.push({ m, t: now }); o.lq = q.slice(-20); }
// 停止（BAN）：データを書きかえた人に「もう一度やったら停止」と伝えた上で、またやった時に持ち主が oban で付ける（12/16 ひろとさん）。ゲームは今のところ何も出さない（保存などがエラーになるだけ）
const BAN_NO = new Set(["lunchStart", "lunchPlay", "lunchEnd", "lunchOpen", "link", "save", "rstart", "rate", "rff", "daily", "mission", "rank", "tvc", "mclaim", "bpc", "srack", "gacha", "cosga", "nyga", "nybuy", "xclaim", "xshare", "ivset", "ivclaim", "iapchk"]);   // iapchk（12/28）：停止中はアプリの課金を始めさせない（買っても使えない）
// 利用権 (pass) と請求の有無 (passSubs) は別。利用期限を過ぎても未払いの再試行や更新通知の遅れがある。
const ended = p => p.st === "canceled" || p.st === "incomplete_expired";
const mayBill = p => !ended(p) && !(p.cancel === true && ["active", "trialing"].includes(p.st));
// 解約予約の期日を過ぎて終了通知も届かない時は、古い予約だけを頼りにしない。
const needsCheck = (p, now) => mayBill(p) || (!ended(p) && !(p.end > now));
function subscriptions(a) {
  const bySub = new Map();
  for (const h of a.payHold || []) if (h.sub) bySub.set(h.sub, { sub: h.sub });
  if (a.pass?.sub) bySub.set(a.pass.sub, a.pass);
  for (const p of a.passSubs || []) bySub.set(p.sub, p);
  return [...bySub.values()];
}

// 状態通知の逆順・再送に対応する。終了は確定。同じ秒の矛盾は請求が残る側に倒す。
function passChange(old, p) {
  if (old && ended(old)) return old;
  if (old && !ended(p)) {
    if ((p.changed || 0) < (old.changed || 0)) return old;
    if (p.changed && p.changed === old.changed && mayBill(old) && !mayBill(p)) return old;
  }
  return { ...old, ...p, end: p.end || old?.end || 0 };
}
async function rememberSub(tx, a, sub) {
  const owner = await tx.get("s:" + sub);
  if (owner && owner !== a.id) throw Error("subscription owner mismatch");
  const all = subscriptions(a);
  let p = all.find(x => x.sub === sub);
  if (!p) { p = { sub }; all.push(p); }
  const early = await tx.get("subEvent:" + sub);
  if (early) {
    Object.assign(p, passChange(p, early));
    await tx.delete("subEvent:" + sub);
  }
  a.passSubs = all;
  if (!owner) await tx.put("s:" + sub, a.id);
  return p;
}
async function updateSub(st, pass) {
  return st.transaction(async tx => {
    const id = await tx.get("s:" + pass.sub);
    if (!id) {
      // 状態変更が購入通知や以前の保留記録の読み込みより先に届く場合。契約状態だけを控える。
      const key = "subEvent:" + pass.sub;
      await tx.put(key, passChange(await tx.get(key), pass));
      return "";
    }
    const a = await tx.get("a:" + id);
    if (a) {
      const p = await rememberSub(tx, a, pass.sub);
      Object.assign(p, passChange(p, pass));
      if (a.pass?.sub === p.sub) a.pass = { ...a.pass, ...p };
      await tx.put("a:" + id, a);
    }
    return id;
  });
}

// 旧版でカード照合を待っている間は、決済側だけが契約番号を知っている。
async function pendingSubs(env, id) {
  try {
    const pay = env.TOPIC.get(env.TOPIC.idFromName("bocch-v1-pay"));
    const r = await pay.fetch(new Request("https://relay/bocch-v1-pay/pendingSubs", {
      method: "POST", headers: { "X-In": env.STRIPE_WEBHOOK_SECRET }, body: JSON.stringify({ id })
    }));
    if (!r.ok) return null;
    const { subs } = await r.json();
    return Array.isArray(subs) && subs.every(s => typeof s === "string" && s) ? subs : null;
  } catch { return null; }
}

// 旧版の契約は最後の1件しか pass にない。本人の削除確認時に一度だけ、以前の契約番号と保留分も拾う。
async function loadSubs(tx, a, pending) {
  if (a.subsIndexed) return;
  const ids = new Set([...pending, ...subscriptions(a).map(p => p.sub)]);
  for (const prefix of ["s:", "payhold:"]) {
    let startAfter;
    for (;;) {
      const rows = await tx.list({ prefix, startAfter, limit: 128 });
      for (const [k, v] of rows) {
        if (prefix === "s:" && v === a.id) ids.add(k.slice(2));
        if (v?.id === a.id && v.sub) ids.add(v.sub);
        startAfter = k;
      }
      if (rows.size < 128) break;
    }
  }
  for (const h of await tx.get("seahold") || []) if (h.id === a.id && h.sub) ids.add(h.sub);
  for (const sub of ids) await rememberSub(tx, a, sub);
  a.subsIndexed = 1;
  await tx.put("a:" + a.id, a);
}

// 読み取り用の鍵がある時は、解約予約の取り消しなど未着の通知にも備えて最新状態を照合する。
// 失敗・不明なら削除しない。外部通信は保存の取引の外で行う。
async function canDelete(env, list, now) {
  let signal;
  for (const p of list) {
    if (ended(p)) continue;
    if (!env.STRIPE_SECRET) {
      if (needsCheck(p, now)) return false;
      continue;
    }
    try {
      signal ||= AbortSignal.timeout(5000);
      const r = await fetch("https://api.stripe.com/v1/subscriptions/" + encodeURIComponent(p.sub), {
        headers: { Authorization: "Bearer " + env.STRIPE_SECRET }, signal, redirect: "error"
      });
      if (!r.ok) return false;
      const v = await r.json();
      if (v.id !== p.sub || mayBill({ st: v.status, cancel: v.cancel_at_period_end === true })) return false;
    } catch { return false; }
  }
  return true;
}

// ランチボックス。端末の保存とは別の台帳。日付で戻すのは獲得枠だけ。
function lunchView(l, now) {
  const day = jstDay(now);
  return { day, points: l?.points || 0, today: l?.day === day ? l.today : 0,
    count: (l?.earned || 0) - (l?.opened || 0), opened: l?.opened || 0, rev: l?.rev || 0 };
}
function lunchRainbow(a) {
  // 衣装ガチャ導入時、ここで a の所持キャラと排出対象の衣装を照合する。
  return { color: "rainbow", kind: "gem", amount: 50 };
}
function lunchRoll(a) {
  // 200 通り。端数を捨て、銀の内訳も同じ乱数で決める。
  let r;
  do { r = crypto.getRandomValues(new Uint8Array(1))[0]; } while (r >= 200);
  if (r < 90) return { color: "brown", kind: "coin", amount: 100 };
  if (r < 126) return { color: "silver", kind: "coin", amount: 250 };
  if (r < 162) return { color: "silver", kind: "xp", amount: 200 };
  if (r < 188) return { color: "gold", kind: "gtk", amount: 1 };
  if (r < 198) return { color: "purple", kind: "gem", amount: 20 };
  return lunchRainbow(a);
}
async function lunchOpen(tx, a, no, now, titles) {
  const k = "lunch:" + a.id, l = await tx.get(k), lunch = lunchView(l, now);
  if (!Number.isSafeInteger(no) || no < 1 || no > lunch.opened + 1) return { err: "number", lunch };
  const key = "lunchGift:" + a.id + ":" + no;
  let gift = await tx.get(key);
  if (!gift) {
    if (!lunch.count || no !== lunch.opened + 1) return { err: "empty", lunch };
    const p = lgProf(a.p);
    if (!p || Array.isArray(p)) return { err: "save", lunch };
    gift = { no, ...lunchRoll(a), t: now };
    if (gift.kind === "gem" || gift.kind === "gtk") a[gift.kind] = (a[gift.kind] | 0) + gift.amount;
    else {
      // 端末が次に送る差分の土台にも反映する。応答を失っても保存の写しには残る。
      if (gift.kind === "xp") [p.lv, p.xp] = xpLv(xpTot(p.lv || 1, p.xp) + gift.amount);
      else p.coin = (p.coin | 0) + gift.amount;
      p.lxNo = no;   // 土台を照合する印だけ。開封の可否は上の台帳で決める。
      a.p["ss-prof"] = JSON.stringify(p);
      a.pt = Math.max(now, (a.pt | 0) + 1); a.pd = "srv";
    }
    l.opened = no; l.rev++;
    if (titles) Titles.boxes(a,no);
    const counts = (await tx.get("lunchStats")) || { all: {}, today: {} };
    if (counts.day !== lunch.day) { counts.day = lunch.day; counts.today = {}; }
    for (const c of [counts.all, counts.today]) c[gift.color] = (c[gift.color] || 0) + 1;
    await tx.put("lunchStats", counts);
    await tx.put("a:" + a.id, a);
    await tx.put(k, l);
    await tx.put(key, gift);
  }
  // 同じ番号の再送は記録済みの中身と最新の残高を返すだけ。
  const p = lgProf(a.p);
  return { gift, lunch: lunchView(l, now), gem: a.gem | 0, gtk: a.gtk | 0,
    prof: p && { coin: p.coin | 0, lv: p.lv || 1, xp: p.xp | 0, ...(p.xmCoin ? { xmCoin: p.xmCoin } : {}), lxNo: p.lxNo } };
}

const lunchSeats = mask => [0, 1, 2, 3].filter(i => mask & (1 << i));
async function lunchStart(tx, id, b, now) {
  // mask の偶数席と奇数席が対戦。空席は CPU、両陣営に人が必要。
  const { mode, mask, seat } = b;
  if (![3, 7, 9, 11, 13, 15].includes(mask) || !lunchSeats(mask).includes(seat)) return { err: "seat" };
  const peer = mode === "friend" || (mode === "pair" && mask === 15);
  const issue = peer && seat === 0 && !b.m;
  const m = issue ? rnd(24, ID_A) : b.m;
  if (typeof m !== "string" || !(peer ? /^[a-z0-9]{24}$/.test(m) :
    mode === "rand" ? mask === 3 && (/^[a-z0-9]{12}$/.test(m) ||
      (m.startsWith("s") && matchPattern.test(m) && (await tx.get("refRoom:" + m.slice(0, 10)))?.teams[seat]?.[0] === id)) :
    mode === "dq" && mask === 15 && /^q[a-z0-9]{9}(r([1-9]|[12]\d|30))?$/.test(m))) return { err: "match" };
  const key = "lunchMatch:" + m, prev = await tx.get(key);
  if (peer && !prev && !issue) return { err: "match" };
  const x = prev || { mode, mask, start: now, players: {} };
  if (x.done || x.mode !== mode || x.mask !== mask || now - x.start > 60) return { err: "match" };
  if (x.players[seat]?.id === id) return { m };
  if (x.end || x.players[seat] || Object.values(x.players).some(p => p.id === id)) return { err: "seat" };
  const active = "lunchPlay:" + id, last = await tx.get(active);
  if (last && now - last.t < 5) return { err: "wait" };
  if (last && last.m !== m) {
    // 次の試合を始めたら、成立しなかった試合の途中経過は不要。
    // ただし最後まで遊んで結果を送った人がいる試合は残す（12/20：全員の結果がそろう前に次の試合へ進むと、前の試合の箱が数えられなかった）。
    // 自分が結果を送っていれば、待たずにここで自分の分を数える。
    const old = "lunchMatch:" + last.m, ox = await tx.get(old);
    if (ox && !ox.done) {
      if (Object.values(ox.players || {}).some(p => p.end)) await lunchSelf(tx, last.m, ox, id, now, true);
      else if (ox.aw && Object.keys(ox.aw).length) await tx.put(old, { done: true, awards: ox.aw });   // 12/29：レートの確定で箱だけ足した試合（rated）は、加点の印を残して閉じる（消すと同じ番号で登録し直して二重に足せた）
      else await tx.delete(old);
    }
  }
  x.players[seat] = { id, t: now };
  await tx.put(active, { m, t: now });
  await tx.put(key, x);
  return { m };
}
function lunchScore(s) {
  return Array.isArray(s) && s.length === 2 && s.every(v => Number.isInteger(v) && v >= 0 && v <= 15);
}
async function lunchResult(tx, id, b, now, mid, titles) {
  const { m, seat, sc } = b;
  if (typeof m !== "string" || !/^[a-z0-9]{10,24}$/.test(m) || ![0, 1, 2, 3].includes(seat)) return { err: "match" };
  const key = "lunchMatch:" + m, x = await tx.get(key);
  if (x?.done) return !mid && x.awards?.[id] != null ? { added: x.awards[id] } : { err: "closed" };
  if (!mid && x?.aw?.[id] != null && !(x.rated && !x.players?.[seat]?.end)) return { added: x.aw[id] };   // rated：レートの確定で箱だけ先に足した試合。自分の結果がまだなら受け取って称号を判定する
  const p = x?.players[seat];
  if (!p || p.id !== id || now - x.start > 3600 || !lunchScore(sc)) return { err: "match" };
  const hi = Math.max(...sc), lo = Math.min(...sc), live = hi < 15 && (hi < 11 || hi - lo <= 1);
  if (mid) {
    if (!live || hi + lo < 2 || now - p.t < 2 || p.end) return { err: "score" };
    if (!p.mid) { p.mid = sc; p.at = now; await tx.put(key, x); }
    return { ok: 1 };
  }
  // 11点先取、延長は2点差か15点まで。ラケット破損の決着も全員の一致が必要。
  const valid = hi === 11 ? lo <= 9 : hi > 11 && (hi - lo === 2 || (hi === 15 && lo === 14));
  if (!p.mid || now - p.t < 15 || now <= p.at || sc.some((v, i) => v < p.mid[i]) ||
      typeof b.win !== "boolean" || (b.broken != null && typeof b.broken !== "boolean") || (b.broken === true ? !live : !valid || b.win !== (sc[0] > sc[1]))) return { err: "score" };
  const winner = (seat & 1) ^ (b.win ? 0 : 1);
  const end = [sc[seat & 1], sc[1 - (seat & 1)], winner, +!!b.broken].join("/");
  if (x.end && x.end !== end) {
    await tx.put(key, { done: true, awards: x.aw || {} }); return { err: "mismatch" };
  }
  if (!p.end && titles && (x.mode === "friend" || x.mode === "pair")) p.ts = Titles.stats(b.ts);
  if (!p.end) { p.end = now; p.win = !!b.win; x.end = end; x.winner = winner; await tx.put(key, x); }
  const r = await lunchAward(tx, m, x, id, now, titles);
  if (!r.wait && !["rate", "inactive"].includes(r.err)) return r;
  // 12/20（持ち主の判断）：相手の報告が欠けた・確認が間に合わない時も、自分の結果が届いていれば少し待ってから自分の分を数える。
  // 箱は1日5箱までなので甘めにする。レートの判定は変えない。
  const s = await lunchSelf(tx, m, x, id, now, false);
  return s || r;
}
// 自分の結果だけで数える。条件：全員の開始登録（ランダム・ダブルスはレートの試合の記録でもよい）、途中と最後の点数、
// 結果を送ってから LUNCH_GRACE 秒（force＝次の試合を始めた時は待たない）。抜けた・切断で決まった・勝敗が食い違う試合は数えない。
const LUNCH_GRACE = 8;
async function lunchSelf(tx, m, x, id, now, force) {
  const seat = lunchSeats(x.mask).find(i => x.players[i]?.id === id);
  if (seat == null) return null;
  const p = x.players[seat], key = "lunchMatch:" + m;
  if (x.aw?.[id] != null) return { added: x.aw[id] };
  if (!p.end || !p.mid || typeof p.win !== "boolean" || (!force && now - p.end < LUNCH_GRACE)) return null;
  let joined = lunchSeats(x.mask).every(i => x.players[i]);
  if (x.mode === "rand") {
    const f = await tx.get("rf:" + m), r = await tx.get("rd:" + m);
    if (f && (f.w || f.v)) return null;   // 途中抜けの申し出で決まった試合
    if (f?.b && (f.a === id || f.b === id)) joined = true;
    if (r && r.t >= x.start && (p.win ? r.w : r.l) !== id) return null;   // レートの結果と勝敗が逆
  } else if (x.mode === "dq") {
    const r = await tx.get("dqx:" + m);
    if (r && (r.bad || r.lv)) return null;
    if (r && [...(r.A || []), ...(r.B || [])].includes(id) && (seat & 1 ? r.B : r.A)?.[seat >> 1] === id) joined = true;
    if (r?.done && r.d && r.d[id] != null && (r.d[id] > 0) !== p.win) return null;
  }
  if (!joined) return null;
  const a = await tx.get("a:" + id);
  if (!a || a.ban) return null;
  const k = "lunch:" + id, l = (await tx.get(k)) || { points: 0, earned: 0, opened: 0, rev: 0 }, day = jstDay(now);
  if (l.day !== day) { l.day = day; l.today = 0; }
  const add = l.today >= 5 ? 0 : p.win ? 2 : 1;
  if (add) {
    l.points += add; l.rev++;
    if (l.points >= 10) { l.points -= 10; l.today++; l.earned++; }
    await tx.put(k, l);
  }
  x.aw = { ...(x.aw || {}), [id]: add };
  await tx.put(key, x);
  return { added: add };
}
// 結果報告が先に全員分届いたときは、レート確定時に処理。画面を閉じても再送に頼らない。
async function lunchRated(st, m, id, now, wl, titles) {
  try {
    await st.transaction(async tx => {
      const x = await tx.get("lunchMatch:" + m);
      if (x?.done) return;
      if (x?.end && (x.mode === "rand" || x.mode === "dq")) { const r = await lunchAward(tx, m, x, id, now, titles); if (r && !r.err && !r.wait) return; }
      // 両方の結果がそろって決まったランダム対戦は、相手が古い版（箱の数え方を知らない）でも、ここで2人に加点する。
      // 12/29：まだ届いていない lunchEnd があるうちは試合を閉じない（閉じると、後から届いた点数で決まる称号＝完封・1点差・大逆転・
      // ラケットクラッシャーの判定が飛んでいた）。加点した印（aw）だけ残すので、箱は二重に足さない。
      if (wl) await lunchAwardRated(tx, m, wl, now, 1, x && !x.done && x.players && (x.mode === "rand" || x.mode === "dq") ? x : null);
    });
  } catch {}   // 箱の記録で通常の対戦を止めない。端末の再確認でも同じ判定をする。
}
async function forfeitRewards(st, m, winners, now, env) {
  await st.transaction(async tx => {
    if (!(await tx.get("lunchMatch:" + m))?.done) await lunchAwardRated(tx, m, winners, now, winners.length);
  });
  await evRated(st, m, winners, [], now, env);
}
// wl は勝者を先に並べる（ふつうは [勝った人, 負けた人]。途中抜けは残った勝者だけ）。加点の決まりは lunchAward と同じ（勝ち2・負け1、10で1箱、1日5箱まで）。
// もう加点した人（甘めに数えた分 aw）は二重に足さない
async function lunchAwardRated(tx, m, wl, now, winCount = 1, open = null) {   // open：閉じずに残す試合の記録（lunchRated から）
  const awards = { ...((await tx.get("lunchMatch:" + m))?.aw || {}) }, day = jstDay(now);
  for (let i = 0; i < wl.length; i++) {
    const uid = wl[i], a = uid && await tx.get("a:" + uid);
    if (!a || a.ban || awards[uid] != null) continue;
    const k = "lunch:" + uid, l = (await tx.get(k)) || { points: 0, earned: 0, opened: 0, rev: 0 };
    if (l.day !== day) { l.day = day; l.today = 0; }
    awards[uid] = l.today >= 5 ? 0 : i < winCount ? 2 : 1;
    if (!awards[uid]) continue;
    l.points += awards[uid]; l.rev++;
    if (l.points >= 10) { l.points -= 10; l.today++; l.earned++; }
    await tx.put(k, l);
  }
  if (open) { await tx.put("lunchMatch:" + m, { ...open, aw: awards, rated: 1 }); return; }
  await tx.put("lunchMatch:" + m, { done: true, awards });
}
async function lunchAward(tx, m, x, id, now, titles) {
  const winner = x.winner, key = "lunchMatch:" + m;
  const seats = lunchSeats(x.mask), ids = seats.map(i => x.players[i]?.id);
  if (!seats.every(i => x.players[i]?.end)) return { wait: 1 };
  // レート戦はさらに通常決着と照合。単独申告・途中抜け・無効は対象外。
  if (x.mode === "rand") {
    const r = await tx.get("rd:" + m);
    if (!r) return { wait: 1 };
    if (r.ttScore) titles = false;
    if (!r.both || r.t < x.start || r.w !== ids[winner] || r.l !== ids[1 - winner]) return { err: "rate" };
  } else if (x.mode === "dq") {
    const r = await tx.get("dqx:" + m);
    if (!r?.done) return { wait: 1 };
    if (r.ttScore) titles = false;
    if (r.bad || r.one || r.lv || !r.d || seats.some(i => (i & 1 ? r.B : r.A)[i >> 1] !== ids[i] ||
        (r.winners ? r.winners.includes(ids[i]) : r.d[ids[i]] > 0) !== ((i & 1) === winner))) return { err: "rate" };
  }
  const players = {};
  for (const uid of ids) {
    const a = await tx.get("a:" + uid);
    if (!a || a.ban || (await tx.get("lunchPlay:" + uid))?.m !== m) return { err: "inactive" };
    players[uid] = a;
  }
  if (titles && !x.test && (x.mask === 3 || x.mask === 15)) {
    const peer = x.mode === "friend" || x.mode === "pair";
    const team = side => seats.filter(i => (i & 1) === side).map(i => x.players[i].id);
    const W = team(winner), L = team(1-winner);
    if (peer) Titles.match(players,W,L,now,{ friend:true, profile:lgProf,
      reports:Object.fromEntries(seats.map(i => [x.players[i].id,x.players[i].ts])) });
    const sc = x.end.split("/").map(Number);
    for (const i of seats) {
      const player = x.players[i], a = players[player.id];
      // 大逆転（12/29）：途中の点数（mid）は最初の2点の時の1回だけなので、相手のマッチポイントは合図（rhb）の点数で見る。
      // 自分の合図で「相手のマッチポイントで負けていた」、負けた側の合図で「自分がマッチポイントで勝っていた」の両方がそろった時だけ
      const come = !sc[3] && (x.cb?.[player.id] & 1) && seats.some(j => (j & 1) !== (i & 1) && (x.cb?.[x.players[j].id] & 2));
      if (player.win && (sc[3] || sc[1-winner] === 0 || sc[winner]-sc[1-winner] === 1 || player.mid[1] >= 10 || come)) {
        Titles.result(a,sc[winner],sc[1-winner],sc[3],come ? true : player.mid);
        await tx.put("a:"+a.id,a);
      } else if (peer) await tx.put("a:"+a.id,a);
    }
  }
  const awards = { ...(x.aw || {}) }, day = jstDay(now);
  for (const i of seats) {
    const uid = x.players[i].id, k = "lunch:" + uid;
    if (awards[uid] != null) continue;   // 先に自分の結果だけで数えた人
    const l = (await tx.get(k)) || { points: 0, earned: 0, opened: 0, rev: 0 };
    if (l.day !== day) { l.day = day; l.today = 0; }
    awards[uid] = l.today >= 5 ? 0 : (i & 1) === winner ? 2 : 1;
    if (!awards[uid]) continue;
    l.points += awards[uid]; l.rev++;
    if (l.points >= 10) { l.points -= 10; l.today++; l.earned++; }
    await tx.put(k, l);
  }
  // 全員への加点と消し込みは一括。日付変更・再起動後の再送でも加点しない。
  await tx.put(key, { done: true, awards });
  return { added: awards[id] };
}

function accountView(a, now, cc, env) {
  const pass = !!(a.pass && a.pass.end > now && ["active", "trialing", "past_due"].includes(a.pass.st || "active"));
  const day = jstDay(now);
  return {
    ...Xmas.info(a, now, env, GEAR_DIRECT_END), ...NewYear.info(a, now, env, CH_SOON),
    // gp＝持っているジェムのうち有償の個数（ゲームで有償・無償を分けて見せる）
    id: a.id, gem: a.gem | 0, gp: paidInit(a).gp | 0, spent: a.spent | 0, mon: (a.mon && a.mon[jstMon(now)]) | 0, age: a.age || "",
    pass, passRenewing: subscriptions(a).some(p => needsCheck(p, now)), passEnd: (a.pass && a.pass.end) | 0, passCancel: !!(a.pass && a.pass.cancel),
    soon: CH_SOON, chars: a.chars || [], cos: cosOf(a, now), cgp: a.cgp | 0, gear: a.gear || {}, sr: a.spent >= SR_LINE && !a.srGot ? 1 : 0,
    srGift: a.srGift, srNotice: a.srGift && !a.srSeen ? 1 : 0,
    daily: a.dDay === day ? 1 : 0, streak: a.streak | 0, mission: a.mDay === day ? 1 : 0, rank: a.rank | 0,
    code: a.code ? 1 : 0, of: offers(day), p: saveFields(a.p), pt: a.pt | 0, pd: a.pd || "", links: Object.keys(SS_LINKS).length && !NO_SELL.includes(cc) ? 1 : 0,
    xc: xCode(a.id), xg: a.xg ? 1 : 0, xs: a.xsDay === day ? 1 : 0,
    svy: 1, g: a.g ? 1 : 0, ap: a.ap ? 1 : 0, vt: a.vt == null ? -1 : a.vt, vte: VT_END, v2: a.v2 | 0, v2e: V2_END, rt: a.rt || RT0, rtx: peakOf(a, "rt"), drtx: peakOf(a, "drt"), rw: a.rw | 0, rl: a.rl | 0, rs: seaN(now), rend: seaEnd(seaN(now)), bpu: a.bpu === seaN(now) ? 1 : 0, cht: a.cht | 0, gtk: a.gtk | 0, gtk10: Invite.tenCount(a), iv: Invite.view(a, now), bpc: a.bpc && a.bpc.s === seaN(now) ? a.bpc : null, rrew: a.rrew || null, drt: a.drt || RT0, drw: a.drw | 0, drl: a.drl | 0, drrew: a.drrew || null,
    rg: seaOn(cc) ? "sea" : "", cc, rfn: a.rfn | 0, lq: Array.isArray(a.lq) ? a.lq.length : 0,
    ad: Math.max(0, AD_DAY - (a.ad && a.ad.d === day ? a.ad.n | 0 : 0)),   // 今日あと何回、広告でジェムをもらえるか（アプリだけ）
    tv: { n: a.tv && a.tv.d === day ? Math.max(0, a.tv.n | 0) : 0, max: TV_DAY },   // 「広告を見てコイン」を今日もう何回受け取ったか（サーバーの日付で数える。12/19）
    tnow: now,   // サーバーの今の時刻（秒）。ゲームはこれに時計を合わせて、日付で決まる物（ミッションの入れ替え・パスのシーズン）を端末の日付に左右されないようにする（12/19）
    bn: bnView(a, now),   // サーバーから出す帯（お知らせ・投票）
    m3: 1,   // 保存の足し合わせ（第2段階）に対応したサーバー。ゲームは、これがある時だけ新しい保存の仕方にする
  };
}

// 不具合の報告の一覧：bug:<id>。はじめ rp:<id> に入れていた分も読む（rp:<日付>:… はレートの対戦回数の記録なので除く）
async function bugList(st) { const a = [...(await slowList(st, { prefix: "bug:", reverse: true, limit: 500 })).values()], b = [...(await slowList(st, { start: "rp:a", end: "rp:{", reverse: true, limit: 500 })).values()].filter(r => r && typeof r === "object" && r.txt); return a.concat(b).sort((x, y) => y.t - x.t); }
// ---- 記録：アカウントごとに「いつ・何が増減したか」と保存のたびの中身、控えの世代を残す（申告に頼らず確かめるため）----
// lg:<id> = { day, days:[日ごとの控えの日付], pw:上書き前の控えの通し番号, e:[{ t, a:受け口, ... }] }（直近 LG_MAX 件）
// hd:<id>:<日付> = その日の最初の保存の直前の中身（LG_DAYS 日分）／ pw:<id>:<0〜4> = 別の端末・持ち主の操作で置きかわる直前の中身（5世代）
const LG_MAX = 400, LG_DAYS = 3, LG_PW = 2;   // 12/25 置き場の上限のため 7日・5世代 → 3日・2世代（ひろとさんの「はい」）
const LG_ACT = new Set(["lunchOpen", "credit", "vote2", "rfn", "me", "mclaim", "gauth", "aauth", "glink", "take", "save", "buy", "daily", "mission", "rank", "tvc", "gacha", "cosga", "nyga", "nybuy", "xclaim", "xshare", "bpc", "srack", "link", "iap", "adel", "olv", "ogear", "oadj", "obk", "odfl", "ogd", "oban"]);
const lgProf = p => { try { const x = JSON.parse((p || {})["ss-prof"] || "null"); return x && typeof x === "object" ? x : null; } catch (e) { return null; } };
const lgOwn = f => { const o = []; if (!f) return o; const ad = (k, x) => { if (x && x.own && typeof x.own === "object") for (const i of Object.keys(x.own)) o.push(k + ":" + i); }; ad("rk", f.rk); ad("ch", f.ch); if (f.gr && typeof f.gr === "object") for (const k of Object.keys(f.gr)) if (k !== "st") ad(k, f.gr[k]); return o; };
const lgSum = p => { const f = lgProf(p); if (!f) return null; let fr = 0; try { const L = JSON.parse((p || {})["ss-friends"] || "[]"); fr = Array.isArray(L) ? L.length : 0; } catch (e) {} return { g: f.games | 0, w: f.wins | 0, lv: f.lv | 0, c: f.coin | 0, lp: f.lp | 0, bp: (f.bp && f.bp.p) | 0, own: lgOwn(f).length, fr }; };
const lgSet = a => { const o = []; for (const c of (a && a.chars) || []) o.push("ch:" + c); for (const c of (a && a.cos) || []) o.push("cos:" + c); for (const k of Object.keys((a && a.gear) || {})) for (const i of a.gear[k] || []) o.push(k + ":" + i); return o; };
function lgDiff(action, b, B, A_) {   // B＝前、A_＝後。変わった所だけを1件にまとめる（何も変わっていなければ null）
  const e = {}; let any = false;
  for (const k of ["gem", "gtk", "gtk10", "cht", "spent"]) if ((B[k] | 0) !== (A_[k] | 0)) { e[k] = [B[k] | 0, A_[k] | 0]; any = true; }
  if (action[0] === "o" && (B.rt || 0) !== (A_.rt || 0)) { e.rt = [B.rt || 0, A_.rt || 0]; any = true; }
  if ((B.bpu || 0) !== (A_.bpu || 0)) { e.bpu = A_.bpu || 0; any = true; }
  { const x = B.pass || {}, y = A_.pass || {}; if ((x.st || "") !== (y.st || "") || (x.end | 0) !== (y.end | 0)) { e.pass = [y.st || "", y.end | 0]; any = true; } }
  { const x = new Set(lgSet(B)), y = new Set(lgSet(A_)), add = [...y].filter(i => !x.has(i)), del = [...x].filter(i => !y.has(i)); if (add.length) { e.add = add.slice(0, 40); any = true; } if (del.length) { e.del = del.slice(0, 40); any = true; } }
  if ((B.pt | 0) !== (A_.pt | 0) || (B.pd || "") !== (A_.pd || "")) {   // 端末から預かっている中身が変わった
    const x = lgSum(B.p), y = lgSum(A_.p), fx = new Set(lgOwn(lgProf(B.p))), fy = new Set(lgOwn(lgProf(A_.p)));
    const add = [...fy].filter(i => !fx.has(i)), del = [...fx].filter(i => !fy.has(i)), s = {}; let ch = false, lost = del.length > 0;
    if (x && y) for (const k of Object.keys(y)) if (x[k] !== y[k]) { s[k] = [x[k], y[k]]; ch = true; if (y[k] < x[k] && k !== "c" && k !== "lp" && k !== "own") lost = true; }
    if (x && !y) { lost = true; ch = true; s.gone = 1; }
    if (!x && y) { for (const k of Object.keys(y)) s[k] = [null, y[k]]; ch = true; }
    if (ch || add.length || del.length || (B.pd || "") !== (A_.pd || "")) { e.dv = A_.pd || ""; if ((B.pd || "") !== (A_.pd || "")) e.dv0 = B.pd || ""; if (ch) e.s = s; if (add.length) e.pa = add.slice(0, 40); if (del.length) e.pl = del.slice(0, 40); if (lost) e.lost = 1; any = true; }
  }
  if (action === "credit" && b && b.pack) e.pack = String(b.pack).slice(0, 20);
  if (action === "cosga" && b) { e.ch = String(b.ch || "").slice(0, 8); e.n = b.n === 10 ? 10 : 1; }
  if (action === "gacha" && b) { e.kind = String(b.kind || "").slice(0, 4); e.n = b.n === 10 ? 10 : 1; }
  if (action === "tvc" && ((A_.tv && A_.tv.tot) | 0) !== ((B.tv && B.tv.tot) | 0)) { e.tv = (A_.tv.n | 0); any = true; }   // 広告のコインを数えた（今日の何回目か。12/19：コインが増えた元を記録で追えるように）
  if (action[0] === "o" && b && b.why) e.why = String(b.why).slice(0, 60);
  if (action === "obk" && b && b.restore) e.restore = String(b.restore).slice(0, 8);
  if (A_.gdl && (A_.gdl.t | 0) !== ((B.gdl && B.gdl.t) | 0)) { e.cap = A_.gdl.w; any = true; }   // 保存の増えすぎを止めた（12/16）
  return any ? e : null;
}
async function lgNote(st, id, action, b, B, now) {
  const A_ = await st.get("a:" + id);
  if (!A_) { if (action === "adel") { await st.delete("lg:" + id); for (const pf of ["hd:" + id + ":", "pw:" + id + ":", "dl:" + id + ":"]) { const m = await st.list({ prefix: pf, limit: 50 }); for (const k of m.keys()) await st.delete(k); } } return; }   // 本人が消したアカウントは、記録と控えも消す
  if (dbFull(st)) return;   // 置き場がいっぱい近い時は、新しい記録と控えを書かない（消したアカウントの片づけは上で先にする。12/28）
  const e = lgDiff(action, b, B, A_); if (!e) return;
  const L = (await st.get("lg:" + id)) || { day: "", days: [], pw: 0, e: [] };
  if (B.p && (B.pt | 0) !== (A_.pt | 0)) {   // 控えの世代
    const day = jstDay(now);
    if (L.day !== day) { await st.put("hd:" + id + ":" + day, { p: saveFields(B.p), pt: B.pt | 0, pd: B.pd || "", t: now }); L.day = day; L.days = [...(L.days || []), day]; while (L.days.length > LG_DAYS) await st.delete("hd:" + id + ":" + L.days.shift()); }
    if ((B.pd || "") !== (A_.pd || "")) { await st.put("pw:" + id + ":" + ((L.pw | 0) % LG_PW), { p: saveFields(B.p), pt: B.pt | 0, pd: B.pd || "", t: now, by: action }); L.pw = (L.pw | 0) + 1; }
  }
  e.t = now; e.a = action;
  const last = L.e[L.e.length - 1], plain = x => x && x.a === "save" && !x.lost && !x.dv0 && !x.pl && Object.keys(x).every(k => ["t", "a", "dv", "s", "pa", "t0"].includes(k));
  if (plain(e) && plain(last) && last.dv === e.dv && now - (last.t0 || last.t) < 600) {   // 同じ端末の続けての保存は1件にまとめる（減ったときはまとめない）
    last.t0 = last.t0 || last.t; last.t = now; last.s = last.s || {}; for (const k of Object.keys(e.s || {})) last.s[k] = [last.s[k] ? last.s[k][0] : e.s[k][0], e.s[k][1]];
    if (e.pa) last.pa = [...new Set([...(last.pa || []), ...e.pa])].slice(0, 40);
  } else L.e.push(e);
  if (L.e.length > LG_MAX) L.e = L.e.slice(-LG_MAX);
  await st.put("lg:" + id, L);
}
// ---- 引き継ぎ（peek・take）の入力を照らす ----
// 12/15：本番の記録では、合わなかった入力417種類のうち本物のコードは10種類だけで、10回に達して止まった22種類は全部「どのコードとも違う文字列」だった
// （コードの欄に合言葉を入れた・欄が逆・全角・1文字ぬけ・読み間違い）。その数えは入れた文字列ごとで、同じ文字列を入れた人どうしで共有していたので、自分は数回でも止まった。
// ・止める（10回で1時間）のは、今あるコードに対して合言葉が合わなかった時だけ。どのコードとも違う入力は数えない（当たりようがないので、守る物がない）
// ・全角の英数字は半角に直す。コードと合言葉を逆の欄に入れていたら、入れかえて照らす
// ・合言葉は、入れたまま／全角半角を直したもの／先頭の大文字小文字を入れかえたもの（iPhone は先頭を自動で大文字にする）で照らす
// 返事：合った → { c, code }／合わない → { res: [中身, 状態] }。why＝shape（コードの形でない）／nocode（形は合っているが、そのコードは無い）／pw（コードは合っていて合言葉が違う。left＝あと何回）
const hkNorm = s => String(s || "").normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "");
const hkShape = q => q.length === 10 && [...q].every(ch => CODE_A.includes(ch));
const hkPwN = s => String(s || "").normalize("NFKC");
function hkPwVars(pw) {
  const a = String(pw || ""), n = hkPwN(a), flip = x => x ? (x[0] === x[0].toUpperCase() ? x[0].toLowerCase() : x[0].toUpperCase()) + x.slice(1) : x;
  const full = x => x.replace(/[!-~]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0));
  return [...new Set([a, n, flip(n), flip(a), full(n), full(flip(n))])];
}
async function hkCheck(st, b, now) {
  const hit = async (code, pw, c) => { for (const v of hkPwVars(pw)) if (c.ph === await sha(code + ":" + v)) return true; return false; };
  let code = hkNorm(b.code).slice(0, 64), pw = String(b.pw || "").slice(0, 200), c = code ? await st.get("c:" + code) : null;
  if (!c) { const code2 = hkNorm(b.pw); const c2 = hkShape(code2) ? await st.get("c:" + code2) : null; if (c2) { c = c2; pw = String(b.code || "").trim().slice(0, 200); code = code2; } }   // 欄が逆
  if (!c) {
    try { const k = "cx:" + code, x = (await st.get(k)) || { n: 0 }; await st.put(k, { n: Math.min(999, (x.n | 0) + 1), t: now }); } catch (e) {}   // 様子を見るための数だけ残す（止めるのには使わない。持ち主の道具 oct の x:1 で見る）
    await new Promise(r => setTimeout(r, 600));
    // 12/27：1回使って消したコード（cu:）なら「もう使った」と返す。前は「見つかりません・打ち間違い」と出て、覚えていたコードで戻していた人が理由を知らずに戻せなくなっていた
    let used = null; try { for (const q of [code, hkNorm(b.pw).slice(0, 64)]) { if (!hkShape(q)) continue; const u = await st.get("cu:" + q); if (u && now - (u.t | 0) < 30 * 86400) { used = u; break; } } } catch (e) {}
    if (used) return { res: [{ err: "wrong", why: "used", ut: used.t | 0 }, 401] };
    return { res: [{ err: "wrong", why: hkShape(code) ? "nocode" : "shape", len: code.length }, 401] };
  }
  const tries = (await st.get("ct:" + code)) || { n: 0, t: now };
  if (tries.n >= 10 && now - tries.t < 3600) return { res: [{ err: "wait", left: 3600 - (now - tries.t) }, 429] };
  if (!(await hit(code, pw, c))) { const n = (now - tries.t < 3600 ? tries.n : 0) + 1; await st.put("ct:" + code, { n, t: now }); await new Promise(r => setTimeout(r, 600)); return { res: [{ err: "wrong", why: "pw", left: Math.max(0, 10 - n) }, 401] }; }
  return { c, code };
}
// 課金と本人確認。通信・署名の検証は先に済ませ、ここでは保存先だけを読み書きする。
const signedIn = (a, hh) => !!a && (a.sh === hh || (a.shs || []).includes(hh));
const ageKnown = band => typeof band === "string" && Object.hasOwn(LIMIT, band);
const paidBP = (a, sn) => a.bpu === sn || (a.log || []).some(x => x?.pack === "bp960" && !x.rf && !x.held && Number.isFinite(x.t) && seaN(x.t) === sn);

const bpKey = (id, sn) => "bpPaid:" + id + ":" + sn;
const hasBP = async (st, a, sn) => paidBP(a, sn) || !!await st.get(bpKey(a.id, sn));

// 購入前に本人のアカウント専用の UUID を返す。端末の変更や引き継ぎでも同じ値を使う。
async function iapToken(st, id) {
  const key = "iapToken:" + id;
  return st.transaction(async tx => {
    const prev = await tx.get(key);
    if (prev) return prev;
    const token = crypto.randomUUID();
    await tx.put(key, token);
    return token;
  });
}

// 購入と同じ保存で1本を確定する。通常の一覧にはパス限定のラケットを含めない。
function awardSR(a) {
  if (!(a.spent >= SR_LINE) || a.srGot) return;
  const gear = a.gear ||= {}, rackets = gear.rk ||= [], have = new Set(rackets.map(String));
  const own = lgProf(a.p)?.rk?.own || {};
  const pool = Object.keys(SS_GEAR.rk).filter(id => SS_GEAR.rk[id] === "SR");
  const missing = pool.filter(id => !have.has(id) && !own[id]);
  const choices = missing.length ? missing : pool;
  const id = choices[crypto.getRandomValues(new Uint32Array(1))[0] % choices.length];
  a.srGift = { id, count: Math.max(have.has(id) ? 1 : 0, own[id] | 0) + 1 };
  if (!have.has(id)) rackets.push(id);
  a.srGot = 1;
}

// 履歴から押し出した取引と、古い保存で付与ごと消えた取引を区別する。
// 残高が減っていても、使ったジェムまで再送で補充しない。
async function appendPurchase(tx, a, item) {
  const log = a.log || [];
  if (log.length >= 100 && log[0].iap) {
    const key = "e:iap:" + log[0].iap, receipt = await tx.get(key);
    if (receipt?.id === a.id) await tx.put(key, { ...receipt, archived: 1 });
  }
  a.log = [...log.slice(-99), item];
}

// 購入の合図と、付与先・商品・実際に付けた内容を同時に残す。途中で失敗したら全部を取り消す。
// 同じ購入の再送は、月をまたいでも元の結果を使う。保留は付与済みと区別し、再送で解除しない。
export { iapOld as iapOldForTest };
export async function settle(st, now, order) {
  const { id, key, pack, tid, sb = false, sea = false, pass, live, hh } = order;
  const P = SS_PACKS[pack], yen = sea ? Math.round(P.yen / 2) : P.yen;
  const ek = "e:" + key, hk = "payhold:" + key;
  return st.transaction(async tx => {
    const a = await tx.get("a:" + id);
    if (!a) return { err: tid ? "gone" : "no account", status: 404 };
    if (tid && !signedIn(a, hh)) return { err: "auth", status: 401 };
    // Apple の署名に含まれる値だけを照合。トークンのない旧版の取引は従来の照合を続ける。
    if (tid && order.appAccountToken !== undefined) {
      const token = order.appAccountToken;
      if (typeof token !== "string" || token.toLowerCase() !== await tx.get("iapToken:" + id)) {
        return { err: "account", status: 409 };
      }
    }
    const prev = await tx.get(ek);
    // 旧版のウェブ購入は時刻だけ。契約開始の旧通知は通知番号でも記録していた。
    if (!tid && (typeof prev === "number" || (!prev && order.oldKey && await tx.get("e:" + order.oldKey)))) return { dup: 1 };
    if (prev && prev.id !== id) return { err: "account", status: 409 };
    if (prev && prev.pack && (prev.pack !== pack || !!prev.sb !== sb || prev.yen !== yen || prev.sub !== pass?.sub ||
        prev.gem !== P.gem || prev.bpu !== (P.bpu ? seaN(prev.t) : 0))) {
      return { err: "mismatch", status: 409 };
    }
    if (prev && !tid) return { dup: 1 };
    const held = await tx.get(hk);
    if (held && held.id !== id) return { err: "account", status: 409 };
    const rejected = why => ({ err: why, held: 1, status: why === "limit" ? 403 : 409 });
    if (held) return rejected(held.why);

    const log = a.log || [], entry = tid && log.find(x => x.iap === tid);
    if (entry && (entry.pack !== pack || !!entry.sb !== sb || entry.yen !== yen || (prev && prev.t !== entry.t))) {
      return { err: "mismatch", status: 409 };
    }
    const at = prev?.t || entry?.t || now, sn = seaN(at);
    // 初回の通知が翌月にずれたら、月の上限だけは署名で確認した決済日時で判定する。
    // 既存の取引は元の計上月を維持する。旧記録は付与日時が計上日時。
    const paidAt = Number.isSafeInteger(order.paidAt) && order.paidAt > 0 && order.paidAt <= now ? order.paidAt : now;
    const month = prev?.month || entry?.month || jstMon(prev || entry ? at : paidAt);
    const hold = async why => {
      const item = { t: now, id, key, pack, yen, why, month, sn, sb: +sb, live: !!live, sub: pass?.sub };
      await tx.put(hk, item);
      if (pass) await rememberSub(tx, a, pass.sub);
      a.payHold = [...(a.payHold || []), item].slice(-30);
      await tx.put("a:" + id, a);
      return rejected(why);
    };
    const receipt = { live: !!live, id, t: at, month, pack, yen, gem: P.gem, bpu: P.bpu ? sn : 0, sb: +sb, sub: pass?.sub };
    if (entry && !prev?.pack) await tx.put(ek, receipt);
    const counted = entry || prev?.archived;
    if (P.bpu && sn !== seaN(now)) {
      if (!counted) return hold("expired");
      return { a, dup: 1 };   // 期限を過ぎた権利を今季に移さない
    }
    if (counted) {
      if (P.bpu && a.bpu !== sn) {
        a.bpu = sn;
        await tx.put("a:" + id, a);
      }
      return { a, dup: 1 };
    }
    // 旧記録は {t,id} のみ。履歴が一周して判定できないものは手動照合に残す。
    if (prev && !prev.pack && log.length >= 100 && log.some(x => x.t >= at)) {
      if (P.bpu && a.bpu === sn) return { a, dup: 1 };
      return hold("review");
    }
    if (P.bpu) {
      const owner = await tx.get(bpKey(id, sn));
      // 付与記録と今季の索引がともにこの取引を指す。履歴が消えても使用額を再加算しない。
      if (tid && owner === key && prev?.pack) {
        if (a.bpu !== sn) { a.bpu = sn; await tx.put("a:" + id, a); }
        return { a, dup: 1 };
      }
      if ((owner && owner !== key) || paidBP(a, sn)) return hold("already");
    }
    if (P.one) {   // 1人1回。2回目の支払いは渡さずに保留（持ち主が確かめて返金する）
      const owner = await tx.get(stKey(id));
      if (tid && owner === key && prev?.pack) return { a, dup: 1 };
      if ((owner && owner !== key) || a.st1) return hold("already");
    }
    if (pass && a.pass?.sub === pass.sub) return { dup: 1 };
    const used = (a.mon && a.mon[month]) || 0;
    if (!sb) {
      if (!ageKnown(a.age)) return hold("age");
      if (used + yen > LIMIT[a.age]) return hold("limit");
      a.spent = (a.spent || 0) + yen;
      a.mon = { ...a.mon, [month]: used + yen };
    }
    if (pass) {
      const p = await rememberSub(tx, a, pass.sub);
      if (!p.st) Object.assign(p, { st: pass.st || "active", cancel: !!pass.cancel });
      if (!ended(p) && !p.end) p.end = pass.end || now + 31 * 86400;
      a.pass = { ...p, sea };
    } else {
      paidInit(a);   // 今回の買い物を記録に足す前に、前からの有償の残高を出しておく
      a.gem = (a.gem | 0) + P.gem;
      if (P.gem && live && !sb) paidAdd(a, P.gem, yen);
      if (P.bpu) {
        a.bpu = sn;
        await tx.put(bpKey(id, sn), key);
      }
      if (P.cht) a.cht = (a.cht | 0) + P.cht;
      if (P.one) { a.st1 = at; await tx.put(stKey(id), key); }
      const source = tid ? { iap: tid, sb: +sb } : { sea: +sea, ev: key };
      await appendPurchase(tx, a, { t: at, month, pack, yen, ...source, live: !!live });
    }
    awardSR(a);
    await tx.put(ek, receipt);
    await tx.put("a:" + id, a);
    return { a, repaired: !!prev, receipt };
  });
}

// 課金の一覧（iaplog）は新しい500件だけなので、あふれた分の件数と金額を月ごとに iapold に足す（12/25：売れたのに「これまで」が減って見えた）。
// 初めて呼ばれた時は、購入の控え（e:iap:）のうち一覧より古い物から作る。値段の無い古い控えは u に件数だけ数える
function iapOldAdd(o, t, yen) { const k = jstMon(t), m = o.m[k] || (o.m[k] = [0, 0]); m[0]++; m[1] += yen | 0; o.n++; o.yen += yen | 0; }
async function iapOld(st) {
  const have = await st.get("iapold"); if (have) return have;
  const o = { n: 0, yen: 0, u: 0, m: {} }, rows = []; let after = "e:iap:";
  for (;;) { const p = await st.list({ prefix: "e:iap:", startAfter: after, limit: 500 }); for (const [k, v] of p) { after = k; if (v && !v.sb && v.live !== false) rows.push([v.t, v.yen]); } if (p.size < 500) break; }
  return st.transaction(async tx => {   // 数えている間に売れても二重にならないように、一覧は最後に読む
    const now = await tx.get("iapold"); if (now) return now;
    const L = (await tx.get("iaplog")) || []; if (L.length < 500) return { n: 0, yen: 0, u: 0, m: {} };
    for (const [t, yen] of rows) if (t < L[0].t) { if (yen > 0) iapOldAdd(o, t, yen); else o.u++; }
    await tx.put("iapold", o); return o;
  });
}

// アプリの WebView の送信元で判定する。同じアカウントでもブラウザから利用できる。
export function isAppRequest(req) {
  const origin = req.headers.get("Origin") || req.headers.get("Referer") || "";
  return /^(capacitor|ionic):\/\//i.test(origin);
}

// 試合の結果（rate）が届いたか・どう返したかの控え（メモリだけ、最新4000件）。「勝ったのにレートが入らない」を、届いていないのか・断ったのかで分けるため（12/17）。持ち主の orl で見る
const RTLOG = [];
// 処理ごとのかかった時間（メモリだけ・遊び方は変わらない）：サーバーが数秒止まる時に、どの処理が長いか・止まりの前に何が走っていたかを持ち主の orl で見る
// 入れ物（ss-v1-acct・ss-v1-fr）ごとに持つ（同じメモリの置き場に2つが入ると、片方の処理でもう片方の止まりが見えなくなるため。12/18）
// ACTS：処理ごとの数と時間／SLOW：止まりの記録／RUN：いま走っている処理／LASTA＝最後に始まった処理、LASTF＝最後に終わった処理
const monOf = obj => obj.ssMon || (obj.ssMon = { ACTS: new Map(), SLOW: [], RUN: new Map(), RUNN: 0, LASTT: 0, LASTA: "", LASTF: "", LFT: 0, tk: 0, tkMax: 0, tkI: 0 });
// 止まりの見分け（12/18）：入れ物の中で0.25秒ごとに時計を見る。問い合わせが2秒以上来なかった間も時計が0.25秒ごとに進んでいれば「入れ物は動いていて、問い合わせが届いていない」、
// 時計も止まっていれば「入れ物そのものが止まっていた」。60秒だれも来なければ止める（来たらまた始める）
// サーバーが止まっていた時間の合計（12/20、ミリ秒・増えるだけ）：12/20 20:31〜20:33 に ss-v1-acct が数秒ずつ止まり（時計の間 最大5.3秒・問い合わせの空き 最大7.2秒）、
// 端末は5秒おきに合図（rhb）を送っていたのに、届いた間が11〜12秒をこえて「合図がとぎれた／止まった」になり、通信の正常な人が切断負けになった（2-1 でリードしていた人も）。
// 合図の間（now - x.t）から、その間にサーバーが止まっていた時間を引いて判定する。x.st＝その合図が届いた時の GT.S。
// 数えるのは、時計（0.25秒ごと）が1秒以上止まった分だけ（同じ置き場の入れ物で1回だけ数える）。
// 問い合わせが来なかっただけの間は数えない（時計が動いていれば、人が減った・端末の通信が切れた、とも区別できないため。Codex の指摘）
// 止まりは端末からは起こせない（サーバーの中で測る）。ストレージの控え（hs:）には st が無いので、今までどおり引かない
const GT = { S: 0, tk: 0, n: 0 };   // n＝動いている時計の数（どれも動いていない間は数えない）
function gtTick(t) { if (!GT.n) return; const d = t - GT.tk; if (d <= 0) return; GT.tk = t; if (d >= 1000 && d < 600000) GT.S += d - 250; }
export function stallNoteForTest(ms) { GT.S += ms; }
const hbEl = (x, now) => now - x.t - (x.st != null && GT.S > x.st ? (GT.S - x.st) / 1000 : 0);   // 合図の間から、サーバーが止まっていた時間を引いたもの（秒）
function monTick(M) {
  if (M.tkI) return;
  M.tk = Date.now(); M.tkMax = 0; if (!GT.n) GT.tk = M.tk; GT.n++;
  M.tkI = setInterval(() => {
    try { const t = Date.now(), d = t - M.tk; M.tk = t; if (d > M.tkMax) M.tkMax = d; gtTick(t);
      if (d >= 1500) { M.SLOW.push({ t: Math.floor(t / 1000), tick: d }); if (M.SLOW.length > 600) M.SLOW.splice(0, M.SLOW.length - 600); }
      if (t - M.LASTT > 60000) { clearInterval(M.tkI); M.tkI = 0; GT.n = Math.max(0, GT.n - 1); } } catch (e) {}
  }, 250);
}
// 同じメモリの置き場（isolate）で動いているほかの入れ物の処理（どの入れ物が何回）。止まった間にほかの入れ物が動いていたか、を見る手がかり（12/18）
const ISO = { born: 0, T: new Float64Array(8192), G: new Array(8192), i: 0, C: new Map() };
export function isoNote(tag) {
  try { tag = String(tag || "?").slice(0, 24); const n = ISO.i++ & 8191, t = Date.now(); if (!ISO.born) ISO.born = t; ISO.T[n] = t; ISO.G[n] = tag; if (ISO.C.size > 60 && !ISO.C.has(tag)) tag = "etc"; ISO.C.set(tag, (ISO.C.get(tag) | 0) + 1); } catch (e) {}
}
function isoSince(t0, t1) {   // t0 より後・t1 より前に始まったほかの処理の数（入れ物ごと）
  const o = {}; for (let k = 0; k < 8192 && k < ISO.i; k++) { const n = (ISO.i - 1 - k) & 8191, t = ISO.T[n]; if (t <= t0) break; if (t < t1) o[ISO.G[n]] = (o[ISO.G[n]] | 0) + 1; } return o;
}
// 大会のジェムを必ず台帳と合わせてから始める操作（起動・大会・ジェムを使うもの）。ほかは、大会のジェムが動いてから5分間だけ合わせる
// 着けている衣装の鍵。端末の控えにあっても、サーバーで持っていない物・別のキャラの物は出さない（ランキングとプロフィールの絵に使う。12/23）
function costumeOf(a, now) {
  const pr = lgProf(a.p) || {}, ch = profileChar(pr.ch?.eq), key = pr.cos?.eq?.[ch];
  return typeof key === "string" && key.startsWith(ch + "_") && cosOf(a, now).includes(key) ? key : "";
}
const tnDeps = env => ({
  ...(titlesOn(env) && { titles: Titles.tournament }),
  profile: lgProf, profileChar, cosOf, beats: RHB, bad: ngBad, safe: ngSafe, day: jstDay, base: RT0, season, sea: seaN,
  random: n => rnd(n, ID_A), hash: sha, ...ssPaid
});
export const ssTournamentAlarm = (st, now, env) => tournamentAlarm(st, now, tnDeps(env));
const tnRoom = m => /^tn[a-z0-9]{9}$/.test(String(m || "").replace(/[^A-Za-z0-9]/g, ""));

// フレンド番号の索引を書く。番号が別のアカウントへ移った時は、前のアカウントを fxh:番号 に残す（12/23、75138326 の件。
// 端末の保存が消えて同じ人に別のアカウントができた時に、元のアカウントをすぐ見つけて戻せるように。otr の fh で見る）
async function fxPut(st, fid, id, now) {
  const old = await st.get("fx:" + fid);
  if (old && old !== id) {
    const L = (await st.get("fxh:" + fid)) || [];
    await st.put("fxh:" + fid, [...(Array.isArray(L) ? L : []), { id: old, to: id, t: now }].slice(-12));
  }
  if (old !== id) await st.put("fx:" + fid, id);
}
// 12/29：停止の抜け道ふさぎ。停止したアカウントのフレンド番号（banf:番号）と Google／Apple の連携（banx:g:・banx:ap:）を覚え、
// 同じ番号で保存した・同じ連携をつないだ別のアカウントにも同じ停止を付ける（停止の後にアカウントを消して、端末に残ったデータで作り直すと、停止の付かないアカウントになっていた）
const banKeys = t => { const k = []; let fid = String(t.fidx || ""); if (!/^\d{8}$/.test(fid)) { try { fid = String((lgProf(t.p) || {}).fid || ""); } catch (e) {} }
  if (/^\d{8}$/.test(fid)) k.push("banf:" + fid); if (t.g) k.push("banx:g:" + t.g); if (t.ap) k.push("banx:ap:" + t.ap); return k; };
async function banMark(st, t, on, now) {
  for (const k of banKeys(t)) { if (on) await st.put(k, { id: t.id, t: now, msg: (t.ban && t.ban.msg) || "" }); else { const v = await st.get(k); if (v && v.id === t.id) await st.delete(k); } }
}
async function banLb(st, id, now) {
  { const lb = await lbGet(st, "lb:" + seaN(now)); if (lb[id]) { delete lb[id]; lbDirty(st); await lbFlush(st); } }
  { const lk = "lbd:" + seaN(now), lb = await st.get(lk); if (lb && lb[id]) { delete lb[id]; await st.put(lk, lb); } }
}
async function banCarry(st, a, key, now) {   // key の印が別のアカウントの停止なら、a にも付ける。付けたら true
  if (a.ban) return false;
  const bf = await st.get(key); if (!bf || bf.id === a.id) return false;
  a.ban = { t: now, why: (key + " ← " + bf.id).slice(0, 60), msg: String(bf.msg || "") };
  a.adj = [...(a.adj || []), { t: now, ban: 1, why: key.slice(0, 60) }].slice(-30);
  await banLb(st, a.id, now); return true;
}
async function fidLink(st, a, fid, now) {
  if (!/^\d{8}$/.test(fid)) return;
  if (a.fidx !== fid) { await fxPut(st, fid, a.id, now); a.fidx = fid; }
  await banCarry(st, a, "banf:" + fid, now);
}
// 12/29：動きの記録（ob:番号）から、怪しい数字の人を自動で一覧（obf）に入れる。処分はしない（持ち主が oobf で見て決める）。
// 2試合以上たまった人の平均で見る。上位10人（12/29）の動き出し mvm は 0.24〜0.48 秒・PERFECT は 42〜66%、停止した Vex は 0.10 秒・99%
const OBF = { k: 2, mvm: 0.17, mvn: 20, pf: 0.9, n: 30 };
async function obsFlag(st, id, L, now) {
  if (L.length < OBF.k) return;
  const av = k => { let s = 0, c = 0; for (const e of L) { const x = e && e.o && e.o[k]; if (Number.isFinite(x)) { s += x; c++; } } return c ? s / c : null; };
  const mvm = av("mvm"), mvn = av("mvn"), pf = av("pf"), n = av("n"), why = [];
  if (mvm != null && mvn >= OBF.mvn && mvm < OBF.mvm) why.push("mv");
  if (pf != null && n >= OBF.n && pf >= OBF.pf) why.push("pf");
  const F = (await st.get("obf")) || {};
  if (!why.length) { if (F[id]) { delete F[id]; await st.put("obf", F); } return; }
  F[id] = { t: now, k: L.length, why, mvm: Math.round(mvm * 1000) / 1000, pf: pf == null ? null : Math.round(pf * 1000) / 1000 };
  const ks = Object.keys(F); if (ks.length > 300) for (const k of ks.sort((x, y) => F[x].t - F[y].t).slice(0, ks.length - 300)) delete F[k];
  await st.put("obf", F);
}
// 1/1：はっきりした改造の印（rjs＝スマッシュでない打球に付いたジャンプスマッシュの印。直した版の相手の画面だけが数える）が何試合も続いた人を、自動の候補に記録する（今は記録だけ。だれも外さない）。
// 印は相手の端末の申告なので、うその申告で無実の人が入らないよう：①その試合が本当にこの2人の試合としてサーバーに残っている（rd:／rf:）②申告した人が停止中でない ③ちがう相手 ACF.by 人以上から ④ACF.days 日以内に ACF.min 試合以上。rzn・rpath はふつうの人にも出るので使わない
export const ACF = { k: "rjs", x: 3, min: 3, by: 3, days: 7, mode: "log" };
async function acfMatch(st, m, a, b) {
  if (!m) return false; let r = null;
  try { r = await st.get("rd:" + m); } catch (e) {}
  if (r && ((r.w === a && r.l === b) || (r.w === b && r.l === a))) return true;
  try { r = await st.get("rf:" + m); } catch (e) { r = null; }
  return !!(r && ((r.a === a && r.op === b) || (r.a === b && r.op === a)));
}
async function acfFlag(st, id, L, now) {
  const hits = [], bys = new Set(), badBy = new Map();
  for (const e of L) {
    if (!e || now - e.t > ACF.days * 86400) continue;
    const v = e.x && e.x[ACF.k]; if (!(v >= ACF.x) || !e.by || e.by === id) continue;
    if (!badBy.has(e.by)) { const r = await st.get("a:" + e.by).catch(() => null); badBy.set(e.by, !r || !!r.ban); }
    if (badBy.get(e.by)) continue;
    if (!(await acfMatch(st, e.m, id, e.by))) continue;
    hits.push({ t: e.t, by: e.by, m: e.m, v }); bys.add(e.by);
  }
  const F = (await st.get("acf")) || {}, on = hits.length >= ACF.min && bys.size >= ACF.by;
  if (!on) { if (F[id] && !F[id].keep) { delete F[id]; await st.put("acf", F); } return; }
  const o = F[id] || { t0: now };
  F[id] = { ...o, t: now, n: hits.length, by: bys.size, sum: hits.reduce((s, h) => s + h.v, 0), hit: hits.slice(-10) };
  const ks = Object.keys(F); if (ks.length > 300) for (const k of ks.sort((x, y) => F[x].t - F[y].t).slice(0, ks.length - 300)) delete F[k];
  await st.put("acf", F);
}
const HV_ACTS = new Set(["rhget", "rhput"]), HV_MAX = 2, HV_BYTES = 6000000, HV = { n: 0, shed: 0, bytes: 0 };
const GATE_MAX = 1e9, GATE_Q = 3000, GATE = { run: 0, q: [] }, GATE_FREE = new Set(["v2res", "orl", "osz", "sus", "rate", "rate2", "dqff", "rff"]);   // 結果の送り（rate など）は相手の結果を最大4秒待つので、列で順番を取らない（待つ間に席をふさがない）
export const gateForTest = () => GATE;
export const hvForTest = () => HV;
// ---- 置き場の大きさの見張りと安全弁（12/28）----
// 12/25・12/28 に、置き場が入れ物1つの上限（10GiB）に届いて書き込みが失敗し、入れ物が作り直され続けて全員が落ちた。
// 30秒に1回だけ大きさを読み（sql.databaseSize。中身は読まない）、v2res の db に割合を出す（見回りが 0.85 をこえたら知らせる）。
// DB_STOP をこえたら、なくても遊べる書き込み（セーブの控え hd:/pw:/pv:・読み込む前の控え bk:・保存の記録 lg:）を止めて、
// アカウント・セーブ・試合の結果の書き込みのための空きを残す。片づけも速める。下がれば自動で元に戻る。
export const DB_CAP = 10737418240, DB_WARN = 0.85, DB_STOP = 0.97, DB_EVERY = 30000;
const DBW = new WeakMap();
export const dbStateForTest = st => DBW.get(st);
function dbTick(st) {
  let w = DBW.get(st); if (!w) { w = { t: 0, size: null, f: 0, full: 0, skip: 0 }; DBW.set(st, w); }
  const t = Date.now(); if (t - w.t < DB_EVERY) return w;
  w.t = t;
  try { const z = st.sql ? st.sql.databaseSize : null; if (typeof z === "number" && z >= 0) { w.size = z; w.f = z / DB_CAP; w.full = w.f >= DB_STOP ? 1 : 0; } } catch (e) {}
  return w;
}
const dbFull = st => { const w = DBW.get(st); if (w && w.full) { w.skip++; return true; } return false; };
// ---- 自動の片づけ（12/25 ひろとさん「消して自動掃除も入れる」）----
// 置き場が入れ物1つの上限（10GiB）に届いて止まったため、古い控え・記録を、ふだんの処理の合間に少しずつ消す。
// 消す物：セーブの控え hd:（日付が3日より前）・pw:（中の t が3日より前）、試合の記録 rd:/rf:/rm:/dqx: と大会の記録 tnLog:・使った引き継ぎコードの印 cu:（時刻が30日より前）。
// 口座（a:）・今のセーブ・レート・ランキング・バトル履歴（rh:）は消さない。端末の結果の送り直しは最大10分なので、30日前の試合の記録は二重数えに使われない。
// 1歩＝1種類を最大 PR_N 件読むだけ。前の歩みが終わってから PR_GAP ms あける。処理中の問い合わせが PR_BUSY 件以上の時や、
// 1歩が PR_SLOW ms をこえた時は、しばらく休む。止める：持ち主の oprune {off:1}（入れ物が作り直されると、置き場の prn:off を見て止まったまま）
const PR_GAP = 1000, PR_BUSY = 24, PR_SLOW = 250, PR_REST = 30000, PR_DAY = 86400;
const PR_KINDS = [
  { p: "hd:", n: 20, old: (k, v, now) => k.slice(k.lastIndexOf(":") + 1) < jstDay(now - 3 * PR_DAY) },
  { p: "pw:", n: 20, old: (k, v, now) => prT(v, "t") > 0 && prT(v, "t") < now - 3 * PR_DAY },
  { p: "rd:", n: 100, old: (k, v, now) => prT(v, "t") > 0 && prT(v, "t") < now - 30 * PR_DAY },
  { p: "rf:", n: 100, old: (k, v, now) => { const t = prT(v, "e") || prT(v, "t"); return t > 0 && t < now - 30 * PR_DAY; } },
  { p: "rm:", n: 100, old: (k, v, now) => prT(v, "t") > 0 && prT(v, "t") < now - 30 * PR_DAY },
  { p: "dqx:", n: 100, old: (k, v, now) => prT(v, "t") > 0 && prT(v, "t") < now - 30 * PR_DAY },
  { p: "tnLog:", n: 100, old: (k, v, now) => prT(v, "t") > 0 && prT(v, "t") < now - 30 * PR_DAY },
  { p: "cu:", n: 100, old: (k, v, now) => prT(v, "t") > 0 && prT(v, "t") < now - 30 * PR_DAY },   // 使った引き継ぎコードの印（12/27、30日で役目を終える）
];
export const __PR = () => PR;   // 試験用
const prT = (v, f) => v && typeof v === "object" ? (+v[f] || 0) : 0;
const PR = { busy: 0, next: 0, ki: 0, cur: "", off: null, steps: 0, seen: 0, del: 0, bytes: 0, rounds: 0, rest: 0, ms: 0, maxMs: 0, err: "", errN: 0 };
function prKick(st, now, running) {
  const t = Date.now();
  if (PR.busy || PR.off === 1 || t < PR.next) return;
  if (running >= PR_BUSY) { PR.rest++; PR.next = t + 5000; return; }
  PR.busy = 1;
  prStep(st, now).catch(e => { PR.err = String(e && e.message || e).slice(0, 80); PR.errN++; PR.next = Date.now() + PR_REST; })
    .finally(() => { PR.busy = 0; });
}
async function prStep(st, now) {
  const t1 = Date.now();
  if (PR.off === null) { PR.off = (await st.get("prn:off")) ? 1 : 0; if (PR.off) return; }
  const K = PR_KINDS[PR.ki % PR_KINDS.length], start = PR.cur && PR.cur.startsWith(K.p) ? PR.cur : "";
  const m = await st.list({ prefix: K.p, ...(start && { start }), limit: K.n + (start ? 1 : 0) }), gone = [];
  let last = "", got = 0;
  for (const [k, v] of m) {
    if (k === start) continue;
    last = k; got++;
    if (!K.old(k, v, now)) continue;
    gone.push(k); try { PR.bytes += k.length + JSON.stringify(v ?? null).length; } catch (e) {}
  }
  if (gone.length) await st.delete(gone);
  PR.seen += got; PR.del += gone.length; PR.steps++;
  if (got < K.n || !last) { PR.cur = ""; PR.ki = (PR.ki + 1) % PR_KINDS.length; if (!PR.ki) PR.rounds++; }   // この種類は最後まで見た→次の種類へ
  else PR.cur = last;
  const dt = Date.now() - t1; PR.ms += dt; if (dt > PR.maxMs) PR.maxMs = dt;
  PR.next = Date.now() + (dt > PR_SLOW ? PR_REST : (DBW.get(st) || {}).full ? 250 : PR_GAP);   // 置き場がいっぱい近い時は速める（12/28）
}
export async function ssAcct(obj, req, h, action, now) {
  const M = monOf(obj), t0 = Date.now(), me = ++M.RUNN; let ok = 0, err = "";
  try { dbTick(obj.ctx.storage); } catch (e) {}
  try {   // 止まりの合計（GT.S）：時計がまだ止まりを数えていなくても（止まりの後、時計より先に問い合わせが動いた時）ここで数える
    gtTick(t0);
  } catch (e) {}
  try {   // 前の処理が始まってから2秒以上だれも始まらなかった時は、その間に走っていた処理を残す（サーバー全体が止まっていた手がかり）
    // tk＝止まった間の時計の最大の間（0.25秒前後なら入れ物は動いていた）、lf＝最後に処理が終わってから今までの時間
    if (M.LASTT && t0 - M.LASTT >= 2000) { M.SLOW.push({ t: Math.floor(t0 / 1000), gap: t0 - M.LASTT, run: [...M.RUN.values()].slice(0, 8), last: M.LASTA, fin: M.LASTF, oth: isoSince(M.LASTT, t0), tk: M.tkI ? Math.max(M.tkMax, t0 - M.tk) : -1, lf: M.LFT ? t0 - M.LFT : -1 }); if (M.SLOW.length > 600) M.SLOW.splice(0, M.SLOW.length - 600); }
    M.tkMax = 0; monTick(M);
    M.LASTT = t0; M.LASTA = String(action || "").slice(0, 16); M.RUN.set(me, M.LASTA); if (M.RUN.size > 500) M.RUN.clear();
  } catch (e) {}
  // 大きい物（バトル履歴、最大125万字）の出し入れは同時に HV_MAX 件まで。こえた分はすぐ「混んでいる」（503）を返し、中身を読まない（12/25）。
  // 12/25 16:39〜 入れ物が起動して数秒で落ちる（例外の文なし）のをくり返した。開き直した人の履歴の読み込み（rhget）が一斉に来ると、
  // 1件で数MBずつメモリを使い、上限（128MB）に届く見込み。端末は失敗しても次に開いた時にまた同期する（遊び方は変わらない）
  // あわせて、処理中の問い合わせの中身（送られてきた文字の量）の合計を HV_BYTES までにする。大きい中身（10万字以上）だけを断る
  const hv = HV_ACTS.has(action), len = Math.max(0, +(req.headers.get("Content-Length") || 0) || 0), big = len >= 100000 ? len : 0;
  if ((hv && HV.n >= HV_MAX) || (big && HV.bytes + big > HV_BYTES)) { HV.shed++; ok = 1; return new Response('{"err":"busy"}', { status: 503, headers: { ...h, "Content-Type": "application/json", "Retry-After": "60" } }); }
  if (hv) HV.n++; HV.bytes += big;
  // 同時に中まで進める問い合わせは GATE_MAX 件まで。こえた分は順番に待つ（断らない）。待つ数が GATE_Q をこえたら「混んでいる」（12/25-cg2）。
  // 起動直後は保存の読み込みが遅く、数百件が同時にアカウントや保存の中身を持ったまま待つ。その合計がメモリの上限（128MB）をこえて、入れ物が数秒ごとに作り直されていた
  let gated = 0;
  if (!GATE_FREE.has(action)) {
    if (GATE.run >= GATE_MAX) {
      if (GATE.q.length >= GATE_Q) { HV.shed++; if (hv) HV.n--; HV.bytes -= big; ok = 1; return new Response('{"err":"busy"}', { status: 503, headers: { ...h, "Content-Type": "application/json", "Retry-After": "10" } }); }
      await new Promise(r => GATE.q.push(r));   // 前の人が終わった時に、ここで run を1つ受け取る
    } else GATE.run++;
    gated = 1;
  }
  try { const r = await ssAcct1(obj, req, h, action, now); ok = 1; return r; }
  catch (e) { err = String(e && e.message || e).slice(0, 80); throw e; }
  finally {
    try {
      const dt = Date.now() - t0, k = String(action || "").slice(0, 16);
      let x = M.ACTS.get(k); if (!x) { if (M.ACTS.size > 300) M.ACTS.clear(); x = [0, 0, 0, 0, 0]; M.ACTS.set(k, x); }
      x[0]++; x[1] += dt; if (dt > x[2]) x[2] = dt; if (dt >= 3000) x[3]++; if (!ok) x[4]++;
      if (dt >= 3000 || !ok) { M.SLOW.push({ t: Math.floor(t0 / 1000), a: k, ms: dt, e: err || undefined }); if (M.SLOW.length > 600) M.SLOW.splice(0, M.SLOW.length - 600); }
      M.RUN.delete(me); M.LASTF = k; M.LFT = Date.now();
      try { prKick(obj.ctx.storage, now, M.RUN.size); } catch (e) {} if (hv) HV.n = Math.max(0, HV.n - 1); HV.bytes = Math.max(0, HV.bytes - big); if (gated) { const nx = GATE.q.shift(); if (nx) nx(); else GATE.run = Math.max(0, GATE.run - 1); }
    } catch (e) {}
  }
}
async function ssAcct1(obj, req, h, action, now) {
  let id = "", b = null, B = null, pre = null;
  // 記録を残す処理は、本文をここで1回だけ読んで、読んだ中身を本来の処理（ssAcct0）にも渡す（前は複製して2回読み、保存では最大70KBを2回解いていた。12/18）
  if (req.method === "POST" && LG_ACT.has(action)) { try { const t = await req.text(); pre = { t }; if (t.length <= 70000) { const x = JSON.parse(t || "{}"); pre.b = x; b = x && { pack: x.pack, ch: x.ch, n: x.n, kind: x.kind, why: x.why, restore: x.restore }; id = String((x && x.id) || "").slice(0, 20); if (id) B = await obj.ctx.storage.get("a:" + id); } } catch (e) {} }
  if (action === "rate" && req.method === "POST") {
    let q = {}; try { q = JSON.parse((await req.clone().text()) || "{}") || {}; } catch (e) {}
    const row = { t: now, a: String(q.id || "").slice(0, 20), m: String(q.m || "").slice(0, 24), op: String(q.op || "").slice(0, 20), w: q.win ? 1 : 0, so: q.solo ? 1 : 0, app: isAppRequest(req) ? 1 : 0 };
    let res; try { res = await ssAcct0(obj, req, h, action, now); } catch (e) { row.x = String(e && e.message || e).slice(0, 80); RTLOG.push(row); if (RTLOG.length > 4000) RTLOG.splice(0, RTLOG.length - 4000); throw e; }
    row.s = res.status; try { const j = await res.clone().json(); row.r = j.err || (j.wait ? "wait" : j.cap ? "cap" : "d" + (j.d | 0)); } catch (e) {}
    RTLOG.push(row); if (RTLOG.length > 4000) RTLOG.splice(0, RTLOG.length - 4000);
    return res;
  }
  if (action === "orl") {   // 持ち主：rate の控え（since 秒より後）
    let q = {}; try { q = JSON.parse((await req.clone().text()) || "{}") || {}; } catch (e) {}
    const r0 = await ssAcct0(obj, new Request(req.url, { method: "POST", headers: req.headers, body: JSON.stringify({ code: q.code }) }), h, "orlchk", now);
    if (r0.status !== 200) return r0;
    const M = monOf(obj), since = +q.since || 0, acts = {}; for (const [k, v] of M.ACTS) acts[k] = v;
    const iso = { born: Math.floor(ISO.born / 1000), c: Object.fromEntries(ISO.C) };   // この置き場で動いた入れ物ごとの処理の数（起きてから）
    return new Response(JSON.stringify({ n: RTLOG.length, list: RTLOG.filter(x => x.t > since), acts, slow: M.SLOW.filter(x => x.t > since), iso }), { headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  const res = await ssAcct0(obj, req, h, action, now, pre);
  if (B) { try { await lgNote(obj.ctx.storage, id, action, b, B, now); } catch (e) {} }   // 記録に失敗しても、本来の返事はそのまま返す
  return res;
}
// ---- 調整のための集計（bst）：人どうしのシングルスの「球の種類・場所・その後」の数だけを、版・日・レートの帯ごとに足し合わせる。誰が送ったかは残さない ----
const BST_CAT = ["net", "lift", "smash", "block", "drop", "push", "clear", "drive", "kill", "short", "long", "unk", "none"];
function bstClean(b) {   // 受け取った表を、決まった形と大きさの数だけに直す（それ以外は捨てる）
  const N = (v, mx) => { v = +v; return Number.isFinite(v) && v > 0 ? Math.min(mx, Math.floor(v)) : 0; }, o = { g: 1, n: N(b.n, 4000), r: N(b.r, 200), T: {}, S: {}, L: {}, H: {}, E: {} };
  if (o.r < 6 || o.n < o.r) return null;
  for (const c of BST_CAT) { const t = b.T && b.T[c]; if (Array.isArray(t)) o.T[c] = [0, 1, 2, 3, 4, 5].map(i => N(t[i], 4000)); }
  let ks = 0; for (const k in (b.S || {})) { const p = String(k).split("|"); if (p.length !== 3 || !/^[012]$/.test(p[0]) || !BST_CAT.includes(p[1]) || !/^[12]$/.test(p[2])) continue; if (++ks > 90) break;
    const s = {}; for (const c of BST_CAT) { const e = b.S[k][c]; if (Array.isArray(e)) s[c] = [N(e[0], 4000), N(e[1], 4000)]; } o.S[k] = s; }
  for (const c of BST_CAT) { const l = b.L && b.L[c]; if (!l || typeof l !== "object") continue; const m = {}; for (const k in l) if (/^[0-3][SCX]$/.test(k)) m[k] = N(l[k], 4000); o.L[c] = m; }
  for (const k of ["1-3", "4-6", "7-10", "11-15", "16-25", "26+"]) o.H[k] = N(b.H && b.H[k], 200);
  for (const k of ["win", "out", "net"]) o.E[k] = N(b.E && b.E[k], 200);
  return o;
}
function bstAdd(D, o) {   // 足し合わせる
  D = D || { g: 0, n: 0, r: 0, T: {}, S: {}, L: {}, H: {}, E: {} }; D.g += 1; D.n += o.n; D.r += o.r;
  const av = (x, y) => { x = x || y.map(() => 0); for (let i = 0; i < y.length; i++) x[i] = (x[i] | 0) + y[i]; return x; };
  for (const c in o.T) D.T[c] = av(D.T[c], o.T[c]);
  for (const k in o.S) { const s = D.S[k] = D.S[k] || {}; for (const c in o.S[k]) s[c] = av(s[c], o.S[k][c]); }
  for (const c in o.L) { const l = D.L[c] = D.L[c] || {}; for (const k in o.L[c]) l[k] = (l[k] | 0) + o.L[c][k]; }
  for (const k in o.H) D.H[k] = (D.H[k] | 0) + o.H[k]; for (const k in o.E) D.E[k] = (D.E[k] | 0) + o.E[k];
  return D;
}
const bstBand = rt => { rt = rt | 0; return rt >= 1400 ? "s" : rt >= 1200 ? "a" : rt >= 1050 ? "b" : "c"; };   // レートの帯：1400以上・1200以上・1050以上・それ未満
async function ssAcct0(obj, req, h, action, now, pre = null) {   // pre：ssAcct1 で先に読んだ本文 { t：文字列, b：解いた中身（解けた時だけ） }
  const protectFrom = obj.env.SS_TEST_NOW === "1" && obj.env.SS_TEST_PROTECT_FROM != null
    ? Number(obj.env.SS_TEST_PROTECT_FROM) : PROTECT_FROM;
  const minBv = obj.env.SS_TEST_NOW === "1" && obj.env.SS_TEST_MIN_BV != null ? Number(obj.env.SS_TEST_MIN_BV) : SQ_MIN_BV;
  const view = (a, t, cc = "") => {
    const v = accountView(a, t, cc, obj.env);
    // rff の prot は従来の切断判定（数値）。旧版の画面が真偽値として読む。
    if (action === "rff") v.rateProt = protectionLeft(a, protectFrom, t);
    else v.prot = protectionLeft(a, protectFrom, t);
    v.st = stCan(a) && (app || (SS_LINKS.st480 && !NO_SELL.includes(cc))) ? 1 : 0;   // 初心者パックを見せてよいか
    if (app && !b?.xmUi) Xmas.notice(v);
    v.ac = obj.acfg || {};   // 12/29：チート対策の強さ（持ち主が oac で変える。ゲームは決まった幅の中だけ使う。空なら今までどおり）
    if (a.ban) v.ban = { t: a.ban.t | 0, m: a.ban.msg || "" };   // 停止のお知らせ（規約の第7条）。why は運営の控えなので本人には出さない。出すのは msg だけ（12/27）
    return v;
  };
  const st = obj.ctx.storage, env = obj.env;
  if (req.method !== "GET" && !action.startsWith("tn")) await Bn.load(st, now);
  if (req.method !== "GET" && !(now - (obj.acfgT | 0) < 60)) { obj.acfgT = now; try { obj.acfg = (await st.get("acfg")) || {}; } catch (e) {} }   // チート対策の強さ（60秒に1回だけ読む）   // 保存してある帯（60秒に1回だけ読む）。帯を返さない処理（大会・見張り）では読まない
  // オンラインの人・申請の受け取りの覚え：入れ物ごとに持つ（同じクラスの入れ物はメモリの置き場を共有することがあり、ss-v1-acct と ss-v1-fr で混ざらないように。12/18）
  // PRES：フレンドID → [最後の見張りの時刻, 状態]／FQH：申請が届いてまだ読んでいない人／FQC：この入れ物が起きてから一度読んだ人／PRS：写しを最後に送った時刻
  const { PRES, FQH, FQC, PRS } = obj.ssFr || (obj.ssFr = { PRES: new Map(), FQH: new Set(), FQC: new Set(), PRS: { t: 0 } });
  const ownerError = async (input, forbidden = false) => {
    const value = typeof input === "string" ? input.trim().toLowerCase() : "";
    const status = await checkPass(st, req, "owner", value, env.OWNER_HASH ?? MAIL_OWNH, "ss-owner:");
    if (status === 200) return null;
    if (status === 429) return J({ err: "wait" }, 429);
    await new Promise(r => setTimeout(r, 300));
    return forbidden ? J({ err: "forbidden" }, 403) : J({ err: "auth" }, 401);
  };
  const CC = String(req.headers.get("X-CC") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
  const app = req.headers.get("X-App") === "1" || isAppRequest(req);
  // 待ち・再照会も含め、判定に使った番号を返す。別の試合の結果画面に増減を出さないため。
  let resultMatch = "";
  const J = (o, s = 200) => {
    if (resultMatch) o = { ...o, m: resultMatch };
    if (app && o && typeof o === "object") {
      delete o.xc; delete o.xg; delete o.xs;
      if (o.p && typeof o.p === "object") { delete o.p["ss-xs"]; delete o.p["ss-xseen"]; }
    }
    if (o && Array.isArray(o.bn)) { const lg = bnLang(req.headers.get("Accept-Language")); if (lg !== "ja") o = { ...o, bn: bnTr(o.bn, lg) }; }   // 帯を遊ぶ人の言語にする
    return new Response(JSON.stringify(o), { status: s, headers: { ...h, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  };
  if (app && (action === "xclaim" || action === "xshare")) return J({ err: "forbidden" }, 403);
  // 持ち主：スマホからデータを控えに戻す画面（合言葉はこのページで入れ、サーバーで確かめる）
  if (req.method === "GET" && action === "omail") {   // 持ち主：ゲーム内のお知らせメールを全員に送るページ
    const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>お知らせを送る</title><style>body{font:16px system-ui;margin:16px;background:#151022;color:#fff}input,textarea,button{font:16px system-ui;padding:10px;border-radius:8px;border:1px solid #666;margin:4px 0;width:100%;box-sizing:border-box}textarea{height:330px}button{background:#ffd23f;color:#222;font-weight:700;border:0}</style>
<h2>お知らせメールを全員に送る</h2><input id=pw type=password placeholder="合言葉" autocomplete=off><input id=ti maxlength=40><textarea id=bo maxlength=600></textarea><button id=go>送る</button><p id=msg></p>
<script>const $=i=>document.getElementById(i),A=location.pathname.replace(/omail$/,'');
try{localStorage.removeItem('orpw');sessionStorage.removeItem('orpw');}catch(e){}
let password='';
function pass(){const input=$('pw');if(input.value){password=input.value;input.value='';}return password;}
addEventListener('pagehide',()=>{password='';$('pw').value='';});$('ti').value=${JSON.stringify(OMAIL_TI)};$('bo').value=${JSON.stringify(OMAIL_BO)};
let ok=0;$('go').onclick=async()=>{if(!ok){ok=1;$('go').textContent='もう一度押すと全員に送ります';setTimeout(()=>{ok=0;$('go').textContent='送る';},5000);return;}
$('go').disabled=true;$('msg').textContent='送っています…';try{const r=await fetch(A+'msend',{method:'POST',body:JSON.stringify({code:pass(),title:$('ti').value,body:$('bo').value})});const j=await r.json();$('msg').textContent=j.ok?'送りました':j.err==='auth'?'合言葉がちがいます':'送れませんでした（'+(j.err||r.status)+'）';}catch(e){$('msg').textContent='送れませんでした';}$('go').disabled=false;};</script>`;
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (req.method === "GET" && action === "omtp") {   // 持ち主：1人の最近の試合の記録を見るページ（「勝ったのにレートが上がらない」の問い合わせ用。見るだけで何も変えない）
    const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>試合の記録を見る</title><style>body{font:15px system-ui;margin:16px;background:#151022;color:#fff}input,button{font:16px system-ui;padding:10px;border-radius:8px;border:0;margin:4px 0;width:100%;box-sizing:border-box}button{background:#ffd23f;color:#170a2e;font-weight:700}.c button{background:#4a2a9a;color:#fff}pre{white-space:pre-wrap;word-break:break-all;background:#0c0816;padding:8px;border-radius:8px;font-size:12px}</style>
<h2>試合の記録を見る</h2><input id=pw type=password placeholder="合言葉" autocomplete=off><input id=q placeholder="名前かフレンド番号（8けた）"><input id=d type=number value=2 min=1 max=14 placeholder="何日前まで"><button id=go>探す</button><p id=msg></p><div id=out></div>
<script>const A=location.pathname.replace(/omtp$/,''),$=i=>document.getElementById(i);let password='';
function pass(){const i=$('pw');if(i.value){password=i.value;i.value='';}return password;}
addEventListener('pagehide',()=>{password='';$('pw').value='';});
const post=async(a,b)=>{const r=await fetch(A+a,{method:'POST',body:JSON.stringify(Object.assign({code:pass()},b))});const j=await r.json().catch(()=>({}));j._s=r.status;return j;};
const ft=t=>{const d=new Date(t*1000+9*3600000);return d.toISOString().slice(5,16).replace('T',' ');};
async function show(id,nm){const out=$('out');out.replaceChildren();const h=document.createElement('h3');h.textContent=(nm||'')+'（'+id+'）';out.append(h);
 const t0=Math.floor(Date.now()/1000)-86400*Math.max(1,Math.min(14,+$('d').value||2));
 for(const [sc,lb] of [['rd','ふつうに決まった試合'],['rf','途中で切れた試合'],['rm','片方の結果だけ届いた試合']]){
  const p=document.createElement('pre');p.textContent=lb+'：読んでいます…';out.append(p);let L=[],nx='';
  for(let i=0;i<40;i++){const j=await post('omt',{id,scan:sc,t0,start:nx});if(j._s!==200){p.textContent=lb+'：読めませんでした（'+(j.err||j._s)+'）';L=null;break;}L=L.concat(j.hit||[]);nx=j.next||'';if(!nx)break;}
  if(L)p.textContent=lb+'（'+L.length+'件）\\n'+L.map(x=>{const v=x.v||{};return (v.t?ft(v.t)+'  ':'')+x.k+'\\n  '+JSON.stringify(v);}).join('\\n')||lb+'：なし';}
}
$('go').onclick=async()=>{const q=$('q').value.trim();if(!q)return;$('msg').textContent='探しています…';const j=await post('obk',{fid:q});
 if(j._s===401||j._s===429){$('msg').textContent=j._s===429?'しばらく待ってからお試しください':'合言葉がちがいます';return;}
 $('msg').textContent='';if(j.cands){const out=$('out');out.replaceChildren();const c=document.createElement('div');c.className='c';for(const x of j.cands){const b=document.createElement('button');b.textContent=(x.nm||'')+'（'+(x.fid||x.id)+'）';b.onclick=()=>show(x.id,x.nm);c.append(b);}out.append(c);return;}
 if(!j.id){const dg=q.replace(/\\s/g,''),k=/^\\d{8}$/.test(dg)?'fwho':'ofind';let L=[],nx='',tot=0,er='';
  for(let i=0;i<400;i++){$('msg').textContent='全部のアカウントから探しています…（'+tot+'件見た）';let h={};
   try{const r=await fetch(A+k,{method:'POST',body:JSON.stringify({code:pass(),start:nx,...(k==='fwho'?{fid:dg}:{q})})});h=await r.json();}catch(e){er='通信がとぎれました';break;}
   if(h.err){er='エラー：'+h.err;break;}tot+=h.n|0;L=L.concat(h.hit||[]);nx=h.next||'';if(!nx||L.length>=40)break;}
  if(!L.length){$('msg').textContent=er||'見つかりません（'+tot+'件を全部見ました）';return;}
  $('msg').textContent=L.length+'件見つかりました。選んでください';j.cands=L.map(x=>({id:x.id,nm:x.nm,fid:x.fid}));}
 if(j.cands){const out=$('out');out.replaceChildren();const c=document.createElement('div');c.className='c';for(const x of j.cands){const b=document.createElement('button');b.textContent=(x.nm||'')+'（'+(x.fid||x.id)+'）';b.onclick=()=>show(x.id,x.nm);c.append(b);}out.append(c);return;}
 show(j.id,j.nm);};
</script>`;
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (req.method === "GET" && action === "ocl") {   // 持ち主：クランの名前を運営が変えるページ（不適切な名前の対応）
    const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>クランの名前を変える</title><style>body{font:15px system-ui;margin:14px;background:#151022;color:#fff}input,button{font:15px system-ui;padding:9px;border-radius:8px;border:1px solid #666;box-sizing:border-box}button{background:#ffd23f;color:#222;font-weight:700;border:0}.r{display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:8px 0;border-bottom:1px solid #3a3350}.n{flex:1 1 150px;font-weight:700;word-break:break-all}.s{font-size:12px;color:#b9b0d8}.ng{color:#ff8a8a}.w{background:#ff6b6b;color:#fff}</style>
<h2>クランの名前を変える</h2><p class=s>名前を変えると、クランの画面の上に「運営が仮の名前に変えました。リーダーは新しい名前を付けてください」と出ます。リーダーはすぐ付け直せます。新しい名前を空のままにすると「クラン＋数字」になります。</p>
<div class=r><input id=pw type=password placeholder="合言葉" autocomplete=off style="flex:1"><button id=go>一覧を読み込む</button></div>
<div class=r><input id=q placeholder="名前でしぼる" style="flex:1"><label class=s><input type=checkbox id=on> 禁止語に当たるものだけ</label></div><p id=msg class=s></p><div id=list></div>
<script>const $=i=>document.getElementById(i),A=location.pathname.replace(/ocl$/,'');let L=[];
try{localStorage.removeItem('orpw');sessionStorage.removeItem('orpw');}catch(e){}
let password='';
function pass(){const input=$('pw');if(input.value){password=input.value;input.value='';}return password;}
addEventListener('pagehide',()=>{password='';$('pw').value='';});
const post=async(a,b)=>{const r=await fetch(A+a,{method:'POST',body:JSON.stringify(Object.assign({code:pass()},b))});return r.json();};
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
function draw(){const q=$('q').value.trim().toLowerCase(),on=$('on').checked;const V=L.filter(x=>(!q||x.n.toLowerCase().includes(q))&&(!on||x.ng));
 $('msg').textContent='クラン '+L.length+' 件（表示 '+V.length+' 件、禁止語に当たるもの '+L.filter(x=>x.ng).length+' 件）';
 $('list').innerHTML=V.slice(0,400).map(x=>'<div class=r data-id="'+esc(x.id)+'"><div class=n>'+(x.ng?'<span class=ng>【禁止語】</span> ':'')+esc(x.n)+'<div class=s>'+x.c+'人'+(x.old?'　前の名前：'+esc(x.old):'')+'</div></div><input class=nn maxlength=12 placeholder="新しい名前（空でもよい）" style="flex:1 1 150px"><button class=b>名前を変える</button></div>').join('');}
async function load(){$('msg').textContent='読み込んでいます…';const j=await post('ocll',{});if(!j.list){$('msg').textContent=j.err==='auth'?'合言葉が違います':'読み込めませんでした';return;}L=j.list;draw();}
$('go').onclick=load;$('q').oninput=draw;$('on').onchange=draw;
$('list').onclick=async e=>{const b=e.target.closest('.b');if(!b)return;const row=b.closest('.r'),id=row.dataset.id,x=L.find(v=>v.id===id);
 if(!b.dataset.sure){b.dataset.sure='1';b.textContent='本当に変える（もう一度押す）';b.className='b w';setTimeout(()=>{if(b.isConnected){delete b.dataset.sure;b.textContent='名前を変える';b.className='b';}},5000);return;}
 b.disabled=true;const j=await post('ocln',{cid:id,name:row.querySelector('.nn').value});
 if(j.ok){x.old=x.n;x.n=j.n;x.ng=0;draw();$('msg').textContent='「'+x.old+'」を「'+j.n+'」に変えました';}
 else{b.disabled=false;$('msg').textContent=j.err==='taken'?'その名前はもう使われています':j.err==='name'?'その名前は使えません（2文字以上・禁止語なし）':j.err==='none'?'そのクランはもうありません':'変えられませんでした';}};
</script>`;
    return new Response(html, { headers: { ...h, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (req.method === "GET" && action === "orest") {
    const html = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>データを戻す</title><style>body{font:16px system-ui;margin:16px;background:#151022;color:#fff}input,button{font:16px system-ui;padding:10px;border-radius:8px;border:1px solid #666;margin:4px 0;width:100%;box-sizing:border-box}button{background:#ffd23f;color:#222;font-weight:700;border:0}.c{background:#241a3a;border-radius:10px;padding:10px;margin:10px 0}.s{opacity:.75;font-size:13px}</style>
<h2>データを控えに戻す</h2><input id=pw type=password placeholder="合言葉" autocomplete=off><input id=fid placeholder="フレンド番号（8けた）か名前"><button id=go>見る</button><p id=msg></p><div id=out></div><div class=c><b>まとめて直す</b><div class=s>1行に1人。合言葉を入れて「まとめて直す」を2回押すだけ。ジェムは前に送ってあれば送らない。レベル・バトルパスは今より上のときだけ上がる</div><textarea id=jb rows=5 style="width:100%;box-sizing:border-box;font:13px monospace;background:#151022;color:#fff;border:1px solid #666;border-radius:8px;padding:8px"></textarea><button id=jgo>まとめて直す</button><div id=jo class=s></div></div><div class=c><b>まとめて見る（データが消えた報告）</b><div class=s>1行に1人（フレンド番号）。今のデータと控えを並べ、控えの方が多いときだけ「戻す」ボタンが出ます。見るだけでは何も変わりません。戻すと今のデータは控えBに移ります</div><textarea id=ml rows=6 style="width:100%;box-sizing:border-box;font:13px monospace;background:#151022;color:#fff;border:1px solid #666;border-radius:8px;padding:8px"></textarea><button id=mgo>まとめて見る</button><div id=mo></div></div>
<script>const A=location.pathname.replace(/orest$/,''),$=i=>document.getElementById(i);try{localStorage.removeItem('orpw');sessionStorage.removeItem('orpw');}catch(e){}
let password='';
function pass(){const input=$('pw');if(input.value){password=input.value;input.value='';}return password;}
addEventListener('pagehide',()=>{password='';$('pw').value='';});
/* 報告ページ（sausagesmash.com/reports/）の中に開かれた時：そこから合言葉と、見たいフレンド番号を受け取る。見るだけで、何も変えない */
if(window.parent!==window){const RO='https://sausagesmash.com';window.addEventListener('message',e=>{if(e.origin!==RO||e.source!==window.parent||!e.data)return;const d=e.data;if(typeof d.pw==='string'&&d.pw)password=d.pw;if(d.fid){$('fid').value=String(d.fid).slice(0,20);show();}});window.parent.postMessage({orest:'ready'},RO);}
const post=async(b)=>{const r=await fetch(A+'obk',{method:'POST',body:JSON.stringify(Object.assign({code:pass()},b))});const j=await r.json().catch(()=>({}));j._s=r.status;return j;};
// 名前、理由、記録はすべて文字として表示する。ボタンには値を直接設定する。
function add(parent,tag,text,cls){
 const e=document.createElement(tag);
 if(text!=null)e.textContent=text;
 if(cls)e.className=cls;
 parent.append(e);return e;
}
// 管理項目は個別の値や識別子を表示せず、件数だけを確認する。
const panel=add(document.body,'div',null,'c');
add(panel,'b','保存に残った管理用の項目');
add(panel,'p','控えも含む記録単位の件数です。確認だけでは消しません。');
const check=add(panel,'button','残っている件数を確認'),erase=add(panel,'button','管理用の項目を削除'),summary=add(panel,'p');
erase.hidden=true;
async function clean(mode){
 if(mode==='erase'&&!confirm('保存と控えに残った管理用の項目を削除します。元には戻せません。続けますか？'))return;
 check.disabled=true;erase.hidden=true;summary.textContent='確認しています…';
 let next='';
 try{
  do{
   const r=await fetch(A+'oclean',{method:'POST',body:JSON.stringify({code:pass(),mode,next,confirm:mode==='erase'})});
   const j=await r.json();
   if(!j.ok){summary.textContent=r.status===429?'15分後にお試しください':r.status===401?'合言葉がちがいます':'中断しました。件数の確認からやり直してください';return;}
   next=j.next;
   summary.textContent=(next?'処理中':'完了')+'　調査 '+j.checked+' 件、該当 '+j.found+' 件、削除 '+j.removed+' 件';
   if(!next)erase.hidden=mode!=='check'||!j.found;
  }while(next);
 }catch(e){summary.textContent='通信がとぎれました。件数の確認からやり直してください';}
 finally{check.disabled=false;}
}
check.onclick=()=>clean('check');erase.onclick=()=>clean('erase');
function button(parent,label,data){
 const b=add(parent,'button',label);
 Object.assign(b.dataset,data);
 return b;
}
const ft=t=>t?new Date(t*1000).toLocaleString('ja-JP'):'—';
function card(label,x,key){
 const el=add($('out'),'div',null,'c');add(el,'b',label);
 if(!x){add(el,'div','なし');return;}
 add(el,'div','Lv '+x.lv+'・コイン '+x.coin+'・ギア '+x.gear+'個');
 add(el,'span','保存 '+ft(x.t||x.pt)+(x.why?'（'+x.why+'）':''),'s');
 if(key)button(el,'これに戻す',{r:key});
}
function choices(out,list,empty,fallback='',move=false){
 out.replaceChildren();
 if(!list.length){out.textContent=empty;return;}
 for(const c of list){
  const name=move?(c.pnm||c.nm):(c.nm||c.pnm);
  const row=add(out,'div',(name||'')+'（'+(c.fid||fallback)+'）'+(c.lv?' Lv '+(c.lv|0):''),'c');
  if(move){
   row.append('・コイン '+(c.coin|0),document.createElement('br'));
   add(row,'span','保存 '+ft(c.pt),'s');
   button(row,'このデータを移す',{m:c.id});
  }else button(row,'これを見る',{id:c.id});
 }
}
async function show(id){
 const out=$('out'),j=await post(id?{id}:{fid:$('fid').value});
 if(j._s===401||j._s===429){out.textContent=j._s===429?'しばらく待ってからお試しください':'合言葉がちがいます';return;}
 if(j.cands){choices(out,j.cands,'見つかりません');return;}
 if(!j.id){
  const v=$('fid').value.trim(),dg=v.replace(/\\s/g,''),k=/^\\d{8}$/.test(dg)?'fwho':'ofind';
  let L=[],nx='',tot=0,er='';
  for(let i=0;i<400;i++){
   out.textContent='全部のアカウントから探しています…（'+tot+'件見た）';
   let h={};
   try{const r=await fetch(A+k,{method:'POST',body:JSON.stringify({code:pass(),start:nx,...(k==='fwho'?{fid:dg}:{q:v})})});h=await r.json();}
   catch(e){er='通信がとぎれました（'+tot+'件まで見た）';break;}
   if(h.err){er='エラー：'+h.err;break;}
   tot+=h.n|0;L=L.concat(h.hit||[]);nx=h.next||'';if(!nx||L.length>=40)break;
  }
  choices(out,L,er||'見つかりません（'+tot+'件を全部見ました）',dg);return;
 }
 out.replaceChildren();out.dataset.id=j.id;
 add(out,'p',j.nm||'');card('今のデータ',j.cur);card('控えA（読み込み前の手元）',j.bk,'bk');card('控えB（上書き前）',j.pv,'pv');
 const section=label=>{const e=add(out,'div',null,'c');add(e,'b',label);return e;};
 const form=section('レベルを直す・ジェムを送る');
 for(const [key,hint] of [['lv2','直したいレベル（上げるときだけ）'],['gm2','送るジェムの数'],['gv2','渡すアイテム（例 rk:65 sh:18 hd:7 ch:frank）'],['bp2','バトルパスの段（1〜50。今より上のときだけ上がる）'],['rt2','レートの足し引き（例 20、-15）']]){
  const field=add(form,'input');field.id=key;field.type=key==='gv2'?'text':'number';field.placeholder=hint;
 }
 button(form,'これで直す',{l:'1'});
 const find=section('ほかのアカウントに分かれていないか探す');
 const query=add(find,'input');query.id='q2';query.placeholder='名前の一部';query.value=j.nm||'';
 button(find,'全部のアカウントから探す',{s:'1'});add(find,'div').id='o2';
 const log=section('記録（いつ何が増減したか）');
 button(log,'記録を見る',{g:'1'});add(log,'div',null,'s').id='o3';
}
async function scan(){const tg=$('out').dataset.id,v=$('q2').value.trim();if(!v)return;let L=[],nx='',tot=0,er='';for(let i=0;i<400;i++){$('o2').textContent='探しています…（'+tot+'件見た）';let h={};try{const r=await fetch(A+'ofind',{method:'POST',body:JSON.stringify({code:pass(),q:v,start:nx})});h=await r.json();}catch(e){er='通信がとぎれました';break;}if(h.err){er='エラー：'+h.err;break;}tot+=h.n|0;L=L.concat(h.hit||[]);nx=h.next||'';if(!nx||L.length>=40)break;}
 L=L.filter(c=>c.id!==tg).sort((a,b)=>(b.lv|0)-(a.lv|0)); if(er)$('o2').textContent=er;
 else choices($('o2'),L,'ほかには見つかりません（'+tot+'件を全部見ました）','',true);
}
const LN={gem:'ジェム',gtk:'ガチャ券',cht:'キャラ券',spent:'課金額',rt:'レート',g:'試合数',w:'勝ち',lv:'Lv',c:'コイン',lp:'ポイント',bp:'パス',own:'持ち物',fr:'フレンド'},AN={credit:'購入',vote2:'投票',rfn:'返金',me:'起動',mclaim:'メール',gauth:'Google',glink:'Google',take:'引き継ぎ',save:'保存',buy:'ジェムで買う',daily:'ログボ',mission:'ミッション',rank:'ランク報酬',gacha:'ガチャ',xclaim:'X',xshare:'X',bpc:'パス受取',srack:'SR',link:'連携',olv:'持ち主：直す',ogear:'持ち主：ギア',oadj:'持ち主：レート',obk:'持ち主：戻す'};
const pr=(o)=>Object.keys(o||{}).filter(k=>LN[k]).map(k=>LN[k]+' '+(o[k][0]==null?'—':o[k][0])+'→'+o[k][1]).join('・');
async function logs(){const id0=$('out').dataset.id;$('o3').textContent='読んでいます…';const r=await fetch(A+'olg',{method:'POST',body:JSON.stringify({code:pass(),id:id0})}),j=await r.json().catch(()=>({}));if(!j.id){$('o3').textContent='読めませんでした（'+(j.err||r.status)+'）';return;}
 const sm=x=>x?('Lv '+x.lv+'・'+x.g+'試合・コイン '+x.c+'・持ち物 '+x.own+'・フレンド '+x.fr):'中身なし';
 const box=$('o3');box.replaceChildren();
 add(box,'p','作った日 '+ft(j.made)+'・ジェム '+j.gem+'・課金額 '+j.spent+'円');
 add(box,'div','今：'+sm(j.cur));add(box,'b','控えの世代');
 if(!j.gens.length)add(box,'div','まだありません');
 for(const g of j.gens)add(box,'div',(g.k==='hd'?'日ごと '+g.n:'置きかえ前')+'：'+ft(g.t)+'　'+sm(g.s));
 add(box,'b','記録（新しい順）');
 if(!j.e.length)add(box,'div','まだありません（この仕組みを入れた後の分から残ります）');
 for(const x of j.e){
  const device=x.dv?'（端末 '+x.dv+(x.dv0!=null?' ← '+x.dv0:'')+'）':'';
  const info=[pr(x),pr(x.s),x.add?'＋'+x.add.join(' '):'',x.del?'－'+x.del.join(' '):'',x.pa?'手元＋'+x.pa.join(' '):'',x.pl?'手元－'+x.pl.join(' '):'',x.pack,x.kind?x.kind+'×'+x.n:'',x.restore,x.why,x.lost?'【減った】':''].filter(Boolean).join('　');
  const row=add(box,'div',ft(x.t)+'　'+(AN[x.a]||x.a)+device+'　'+info);
  if(x.lost)row.style.color='#ff8a7a';
 }
}
function mline(el,label,x){
 const row=add(el,'div',label+'：');
 if(!x){row.append('なし');return;}
 row.append('Lv '+x.lv+'・'+x.g+'試合・コイン '+x.coin+'・ラケット '+x.rk+'・ギア '+x.gear+'　');
 add(row,'span','保存 '+ft(x.t||x.pt),'s');
}

const mcmp=(c,x)=>{if(!x||!c)return null;const K=[['lv','Lv'],['g','試合'],['rk','ラケット'],['gear','ギア']],up=K.filter(k=>x[k[0]]>c[k[0]]),dn=K.filter(k=>x[k[0]]<c[k[0]]);return {up:up.map(k=>k[1]+' '+c[k[0]]+'→'+x[k[0]]).join('・'),dn:dn.map(k=>k[1]+' '+c[k[0]]+'→'+x[k[0]]).join('・'),coin:(x.coin|0)-(c.coin|0)};};
async function mrow(el,fid,note,id){
 el.textContent='見ています…';
 const j=await post(id?{id}:{fid});
 el.replaceChildren();add(el,'b',fid);el.append(' '+(j.nm||'')+'　');add(el,'span',note,'s');
 if(!j.id){add(el,'div',j._s===401?'合言葉がちがいます':j._s===429?'しばらく待ってからお試しください':'見つかりません（番号ちがい、または名前の登録なし）');return;}
 mline(el,'今',j.cur);
 for(const [k,t,x] of [['bk','控えA（読み込み前の手元）',j.bk],['pv','控えB（上書き前）',j.pv]]){
  mline(el,t,x);const d=mcmp(j.cur,x);if(!d)continue;
  if(d.up&&!d.dn){
   add(el,'div','→ 戻すと増える：'+d.up+(d.coin?'　コイン '+(d.coin>0?'+':'')+d.coin:'')).style.color='#7dff9a';
   button(el,t.slice(0,3)+'に戻す',{mr:k,mid:j.id,mf:fid,mn:note});
  }else if(d.up&&d.dn)add(el,'div','→ まざっている（増える：'+d.up+'／減る：'+d.dn+'）。戻さず、足りない分を足す方が安全').style.color='#ffd23f';
  else add(el,'div','→ 今より多くない。戻さない','s');
 }
 if(!j.bk&&!j.pv)add(el,'div','→ 控えなし'+((j.cur&&j.cur.lv<=2)?'。上の「全部のアカウントから探す」で前の名前を探してください':''),'s');
}
$('mgo').onclick=async()=>{const M=$('mo');M.replaceChildren();for(const ln of $('ml').value.split('\\n')){const t=ln.trim();if(!t)continue;const fid=t.slice(0,8),note=t.slice(8).trim();const el=document.createElement('div');el.className='c';M.appendChild(el);await mrow(el,fid,note);}};
$('mo').onclick=async e=>{const B=e.target,r=B.dataset.mr;if(!r)return;if(!B.dataset.ok){B.dataset.ok='1';B.textContent='もう一度押すと戻します';setTimeout(()=>{if(B.isConnected){delete B.dataset.ok;B.textContent=(r==='bk'?'控えA':'控えB')+'に戻す';}},5000);return;}
 B.disabled=true;const el=B.closest('.c'),id=B.dataset.mid,fid=B.dataset.mf,note=B.dataset.mn;const j=await post({id,restore:r});if(!j.ok){B.textContent='戻せませんでした（'+(j.err||j._s)+'）';return;}await mrow(el,fid,note+'　【'+(r==='bk'?'控えA':'控えB')+'に戻しました】',id);};
$('go').onclick=()=>show();$('out').onclick=async e=>{const B=e.target,r=B.dataset.r;if(B.dataset.id){show(B.dataset.id);return;}if(B.dataset.s){scan();return;}if(B.dataset.g){logs();return;}
 if(B.dataset.l){if(B.dataset.k!=='1'){B.dataset.k='1';B.textContent='もう一度押すと直します';return;}B.disabled=true;const id0=$('out').dataset.id,r2=await fetch(A+'olv',{method:'POST',body:JSON.stringify({code:pass(),id:id0,lv:+$('lv2').value||0,gem:+$('gm2').value||0,give:$('gv2').value,bp:+$('bp2').value||0,rt:+$('rt2').value||0,why:'データ消失の埋め合わせ'})}),j=await r2.json().catch(()=>({}));await show(id0);$('msg').textContent=j.ok?('直しました（Lv '+j.lv0+' → '+(j.lv||j.lv0)+'、ジェム '+j.gem+'個'+(j.give&&j.give.length?'、アイテム '+j.give.join(' '):'')+(j.bp?'、バトルパス '+j.bp0+'→'+j.bp+'段':'')+(j.rt!=null?'、レート '+j.rt0+'→'+j.rt:'')+'）。本人が次に開いたときに読み込まれます'):'失敗しました（'+(j.err||r2.status)+'）';return;}
 if(B.dataset.m){if(B.dataset.k!=='1'){B.dataset.k='1';B.textContent='もう一度押すと、上のアカウントにこのデータを移します';return;}B.disabled=true;const id0=$('out').dataset.id,j=await post({id:id0,restore:'acct',src:B.dataset.m});await show(id0);$('msg').textContent=j.ok?'移しました。本人が次に開いたときに読み込まれます（前のデータは控えBに残っています）':'失敗しました';return;}if(!r)return;if(B.dataset.k!=='1'){B.dataset.k='1';B.textContent='もう一度押すと戻します（今のデータは控えBに残ります）';return;}B.disabled=true;const id0=$('out').dataset.id,j=await post({id:id0,restore:r});await show(id0);$('msg').textContent=j.ok?'戻しました。本人が次に開いたときに読み込まれます':'失敗しました';};</script><script>(()=>{const B=$('jgo');B.onclick=async()=>{if(B.dataset.k!=='1'){B.dataset.k='1';B.textContent='もう一度押すと、まとめて直します';return;}B.disabled=true;const o=$('jo');o.replaceChildren();
for(const ln of $('jb').value.split('\\n')){const t=ln.replace(/#.*/,'').trim();if(!t)continue;const w=t.split(/\\s+/),fid=w[0].replace(/\\D/g,''),q={};for(const x of w.slice(1)){const m=/^(lv|gem|give|bp|rt)=(.+)$/.exec(x);if(m)q[m[1]]=m[1]==='give'?m[2].replace(/,/g,' '):+m[2];}
 const f=await post({fid});
 if(f._s===401||f._s===429){add(o,'div',f._s===429?'しばらく待ってからお試しください':'合言葉がちがいます');break;}
 if(!f.id){add(o,'div',fid+'：見つかりません');continue;}
 const r=await fetch(A+'olv',{method:'POST',body:JSON.stringify(Object.assign({code:pass(),id:f.id,gem1:1,why:'まとめて直す'},q))});const j=await r.json().catch(()=>({}));
 add(o,'div',(f.nm||fid)+'（'+fid+'）：'+(j.ok?('Lv '+(j.lv0!=null?j.lv0:'-')+'→'+(j.lv||'そのまま')+'・ジェム '+j.gem+(j.gemSkip?'（前に送ってあるので今回は送らず）':'')+(j.give&&j.give.length?'・アイテム '+j.give.join(' '):'')+(j.bp?'・バトルパス '+j.bp0+'→'+j.bp+'段':'')+(j.rt!=null?'・レート '+j.rt0+'→'+j.rt:'')):'失敗（'+(j.err||r.status)+'）'));}
 B.textContent='終わりました';};})();</script>`;
    return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  }
  // 公開してよい合計の数だけを返す（クランの数・クランの人数・𝕏感想キャンペーンの投稿数）。中身は一切返さない
  if (req.method === "GET" && action === "pubcnt") {
    const I = (await st.get("clidx")) || {}, V = Object.values(I);
    if (app) return J({ clans: V.length, clanMembers: V.reduce((s, v) => s + (v[1] | 0), 0), t: now });
    // 𝕏の投稿の数は、だれでも開けるページから呼ばれるので、10分に1回だけ数える（前は呼ばれるたびに最大4万件を読んでいた）
    if (!XSC.p || now - XSC.t > 600) { XSC.t = now; XSC.p = (async () => { let xs = 0, start; for (let g = 0; g < 40; g++) { const m = await slowList(st, { prefix: "xs:", startAfter: start, limit: 1000 }); if (!m.size) break; xs += m.size; start = [...m.keys()].pop(); if (m.size < 1000) break; } return xs; })(); XSC.p.catch(() => { XSC.t = 0; }); }
    const xs = await XSC.p;
    return J({ clans: V.length, clanMembers: V.reduce((s, v) => s + (v[1] | 0), 0), xPosts: xs, t: now });
  }
  // 調整のための集計を読む（数の表だけ。名前・番号は入っていない）：GET bstr?v=版（省くと全部の版の一覧）
  if (req.method === "GET" && action === "bstr") {
    const u = new URL(req.url), v = String(u.searchParams.get("v") || "").replace(/[^0-9a-z]/g, "").slice(0, 12), m = await slowList(st, { prefix: "bst:" + (v ? v + ":" : ""), limit: 400 }), o = {};
    for (const [k, d] of m) o[k.slice(4)] = v ? d : { g: d.g, n: d.n, r: d.r };
    return J({ bst: o, t: now });
  }
  // 試験版（t1）のテストプレイに誘う人＝シングルスのランキング上位10人。最初に読んだ瞬間の順位で固定し、順位・名前・レートだけ返す（ランキングの画面と同じ中身。番号は出さない）。
  // 誘いのメール（SYSM の lst: T1_LST）は、この固定した10人にだけ届ける
  if (req.method === "GET" && action === "t1top") {
    const L = await sysmList(st, { lst: T1_LST, top: 10 }, now);
    return J({ t: L.t, top: (L.top || []).map((x, i) => ({ i: i + 1, nm: ngSafe(x[1] || ""), rt: x[0] })) });
  }
  // 不具合の報告を読むだけの鍵（見回り用）：Authorization: Bearer と時間指定 h を使う。書きかえはできない。合言葉とは別
  // 監視専用の鍵（env.RP_MONITOR_HASH。入れていない間は無効）は、さらにせまい：Authorization: Bearer だけ・view=recent だけ・
  // 返すのは報告の番号と時刻だけ（本文・名前・全件の一覧は返さない）。まちがいの数えと締め出しは見回り用の鍵と同じ枠で1回だけ数える
  if (req.method === "GET" && action === "rpread") {
    const u = new URL(req.url), k = reportReadKey(req), mon = await monitorKey(req, env.RP_MONITOR_HASH);
    const T = (t, s = 200) => new Response(t, { status: s, headers: { ...h, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    const status = mon ? await checkPass(st, req, "reports", mon, env.RP_MONITOR_HASH, "ss-monitor:")
      : await checkPass(st, req, "reports", k, env.RPREAD_HASH ?? "8dfd6bd9dea13f3e3efac59939d166b8d1fb455a634300131d3db10fc5cd8c5c", "ss-rpread:");
    if (status === 401) await new Promise(r => setTimeout(r, 300));
    if (status !== 200) return T("auth\n", status);
    const hr = Math.max(0.1, Math.min(72, +u.searchParams.get("h") || 1.1)), since = now - hr * 3600;
    if (mon && u.searchParams.get("view") !== "recent") return T("view\n", 403);   // 監視専用の鍵では、全件を読む一覧（下）へ進ませない
    if (u.searchParams.get("view") === "recent") {
      const data = await recentReports(st, now, hr, !mon && u.searchParams.get("text") === "1");
      return new Response(JSON.stringify(data), { headers: { ...h, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
    }
    const all = await bugList(st), nw = all.filter(r => r.t >= since);
    const fmt = r => { let i = {}; try { i = JSON.parse(r.inf || "{}"); } catch (e) {} return "- " + new Date(r.t * 1000 + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ") + " ［" + (r.nm || "名前なし") + "］ " + (i.pc ? "PC" : "スマホ") + "・" + (i.lang || "") + (r.img ? "・スクショあり" : "") + "\n  " + String(r.txt || "").replace(/\s+/g, " ").slice(0, 300); };
    return T("直近" + hr + "時間の新しい報告：" + nw.length + "件／まだ対応していない報告：" + all.filter(r => r.s !== "done").length + "件\n" + nw.map(fmt).join("\n") + "\n");
  }
  // adssv：Google（AdMob）からの「広告を最後まで見た」の知らせ。署名が合い、本人が直前に adgo で受け取った合い札と同じ時だけジェムを足す。
  // 同じ知らせは 1 回だけ。1日の回数を超えた分は足さない。署名が合っていれば 200 を返す（足せない時も。Google が送り直さないように）
  if (action === "adssv") {   // 中身は URL の ? より後ろだけで決まる（Google の確認は GET 以外で来ることがあるので、送り方は問わない）
    const u = req.url, t = await adVerify(u.slice(u.indexOf("?") + 1), now);
    if (!t) return J({ err: "verify" }, 400);
    const tid = String(t.transaction_id || "").slice(0, 80), uid = String(t.user_id || "").slice(0, 20), nn = String(t.custom_data || "");
    if (!tid || !uid) return J({ ok: 1, skip: "test" });   // AdMob の画面の「URL を確認」の試し送り
    if (AD_UNITS.length && !AD_UNITS.includes(String(t.ad_unit || ""))) return J({ ok: 1, skip: "unit" });
    const ek = "e:ad:" + tid; if (await st.get(ek)) return J({ ok: 1, dup: 1 });
    const A = await st.get("a:" + uid); if (!A) return J({ ok: 1, skip: "gone" });
    const day = jstDay(now), n = A.ad && A.ad.d === day ? A.ad.n | 0 : 0;
    if (!A.adp || !nn || A.adp.n !== nn || now - (A.adp.t | 0) > 3600) return J({ ok: 1, skip: "nonce" });
    if (n >= AD_DAY) { delete A.adp; await st.put("a:" + A.id, A); return J({ ok: 1, skip: "limit" }); }
    A.gem = (A.gem | 0) + AD_GEM; A.ad = { d: day, n: n + 1, tot: ((A.ad && A.ad.tot) | 0) + 1, t: now }; delete A.adp;
    await st.put(ek, { t: now, id: A.id }); await st.put("a:" + A.id, A);
    try { const fk = "adg:" + day, f = (await st.get(fk)) || {}; f.n = (f.n | 0) + 1; await st.put(fk, f); } catch (e) {}   // 日ごとの回数（数だけ）
    return J({ ok: 1 });
  }
  if (req.method !== "POST") return J({ err: "method" }, 405);
  const txt = pre ? pre.t : await req.text();
  if (txt.length > (action === "save" ? 70000 : action === "rhput" || action === "pres_in" ? 1300000 : action === "rpt" ? 140000 : 40000)) return J({ err: "too large" }, 413);   // pres_in は最大3万人分（1人約20文字）   // rhput はバトル履歴（50試合を縮めたもの）   // 保存は土台（bs）も一緒に来るので大きめ
  let b; if (pre && pre.b !== undefined) b = pre.b; else try { b = JSON.parse(txt || "{}"); } catch (e) { return J({ err: "bad" }, 400); }
  if (action === "otnlog" || action === "otnsw" || (action === "tnstop" && b?.code)) {
    const denied = await ownerError(b?.code);
    if (denied) return denied;
    return J(await tournament(st, action, b, null, true, now, tnDeps(env)));
  }
  // 大会の部屋は成績や報酬の経路に入れない。合図も本人確認必須。
  if (tnRoom(b?.m) && (["rstart","rff","rate","save","mission","lunchStart","lunchPlay","lunchEnd","xmstart","xmplay","xmfinish"].includes(action) ||
      (action === "rhb" && (typeof b.sec !== "string" || !b.sec)))) return J({ err: "match" }, 400);
  if (tnRoom(b?.code) && ["rate2","dqff"].includes(action)) return J({ err: "match" }, 400);
  if (action === "matchReward" && tnRoom(b?.m)) return J({ reward: 0 });
  if (action === "ping") return J({ ok: 1 });   // 試合が止まっている間、ゲームが「自分はつながっているか」を確かめる（とぎれた側を決めるため）。何も読み書きしない
  if (action === "xstats") {
    const status = await obj.passStatus(req);
    return status === 200 ? J({ ...await Xmas.stats(st), ny: await NewYear.stats(st) }) : J({ err: "forbidden" }, status);
  }

  // ---- 中継（TURN）の一時パス：端末どうしが直接つながらないときに使う。Cloudflare Realtime TURN ----
  if (action === "turn") return J(await ssTurn(obj.env || {}, now));   // 12/25 から入口（worker.js）で返す。古い道（入れ物まで届いた時）も同じ中身を返す
  // ---- フレンド：申請・承認・さそいの預かり、オンライン表示（端末どうしの直接接続に頼らない）----
  if (action === "rhb") {   // 対戦中の合図（5秒おき）。届いた間隔が11秒を超えたら「途切れた」と記録する
    const m = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), id = String(b.id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
    if (m.length < 8 || !id) return J({ err: "bad" }, 400);
    if (matchPattern.test(m)) {
      const room = await st.get("refRoom:" + m.slice(0, 10));
      if (room && (!room.teams.flat().includes(id) || typeof b.sec !== "string" || !b.sec ||
          !(await st.get("refMatch:" + m))?.legacy)) return J({ err: "ref" }, 409);
    }
    let h = RHB.get(m); if (!h) { if (RHB.size > 4000) { for (const [k, v] of RHB) if (now - (v._t || 0) > 600) RHB.delete(k); } h = {}; RHB.set(m, h); }
    // 本人確認（12/13）：前は合図にだれの鍵も付いていなくて、にせの合図（相手の番号で「画面を離れている」や、にせの点数）を送ると、負けている側が勝ちにできた。
    // 新しい版は鍵（sec）を付けて送る。鍵つきの合図が一度でも来た人については、鍵なしの合図は使わない。古い版（鍵なし）の合図は、その人が新しい版になるまでは受け取る
    const sec = typeof b.sec === "string" ? b.sec.slice(0, 80) : "", x0 = h[id];
    if (sec && (!x0 || x0.au !== sec)) { const known = SQE.has(m) || RMD.has(m), [ac, fr, fd] = await Promise.all([st.get("a:" + id), known ? null : st.get("rf:" + m).catch(() => null), known ? null : st.get("rd:" + m).catch(() => null)]), hh = await sha(sec); if (!ac || (ac.sh !== hh && !(ac.shs || []).includes(hh))) return J({ err: "auth" }, 401);
      if ((fr && (fr.w || fr.v)) || fd) SQE.set(m, now);   // もう決まった試合か（サーバーが入れかわってメモリが空でも、記録で分かる）。本人の鍵を確かめる時（その試合で最初の合図）だけ読む
      // 「試合を始めた」登録（rstart）が届いていない側から、本人の鍵つきの合図が来た（12/19）：この人も本当にこの試合にいた証拠なので、登録の続き（b）を埋める。
      // 前は、片方の rstart だけが（通信の失敗などで）届かないと、途中で相手が切れても申し出（rff）が「試合が無い」になり、9-0 で勝っていた側のレートが動かなかった
      if (!x0 && !known && !fd) { try { const rk = "rf:" + m, rf = fr; if (rf && !rf.b && !rf.w && !rf.v && rf.op === id && rf.a !== id && now - rf.t <= 3600) { rf.b = id; rf.t = now; await st.put(rk, rf); } } catch (e) {} } }   // rf: は上で読んだもの（読み直さない）
    if (!sec && x0 && x0.au) return J({ ok: 1 });
    h._t = now; const x = h[id] || (Object.keys(h).length <= 4 ? (h[id] = { t: now, g: 0, st: GT.S }) : null);   // ダブルスは4人
    if (x && sec) { x.au = sec; if (!tnRoom(m) && !RMD.has(m) && !SQE.has(m)) sqPlay(id, m, now); }   // 本人の鍵つきの合図＝対戦中（12/19。鍵なしは、ほかの人が送れるので使わない）
    if (x) { if (hbEl(x, now) > 11) x.g = now; x.t = now; x.st = GT.S; if (Array.isArray(b.s) && b.s.length === 2) { x.s = [Math.max(0, Math.min(99, b.s[0] | 0)), Math.max(0, Math.min(99, b.s[1] | 0))]; x.sv = b.sv ? 1 : 0; x.verified = !!sec; } const aw = +b.aw || 0; if (aw >= 8000) x.aw = { t: now, d: Math.min(600000, aw) }; if (b.q) x.q = 1; if (b.fin && sec) x.fin = now; }   // q：あとでランクを引く仕組み（lqa）を知っている版   // aw：画面を離れている／画面が止まっている時間（ミリ秒）。8秒以上なら「いなかった」と記録する
    // 大逆転の手がかり（12/29）：本人の鍵つきの合図の点数（自分・相手の順）で、相手のマッチポイントで負けていた（1）・自分がマッチポイントで勝っていた（2）を
    // ランチボックスの試合の記録（lunchMatch）に残す。印が増えた時だけ書く（1試合に数回）。合図とランチボックスの処理が重ならないよう取引の中で書く
    if (x && sec && x.s) { const [me, op] = x.s, f = (op >= 10 && op > me ? 1 : 0) | (me >= 10 && me > op ? 2 : 0) | (me === 14 && op === 14 ? 3 : 0);
      if (f & ~(x.cbf | 0)) { x.cbf = (x.cbf | 0) | f; try { await st.transaction(async tx => { const lk = "lunchMatch:" + m, lx = await tx.get(lk);
        if (!lx || lx.done || !Object.values(lx.players || {}).some(p => p?.id === id) || ((lx.cb ||= {})[id] | 0 | f) === (lx.cb[id] | 0)) return;
        lx.cb[id] = (lx.cb[id] | 0) | f; await tx.put(lk, lx); }); } catch (e) {} } }
    // 点数が変わった時と、離れていたと分かった時だけ、ストレージにも残す（12/13）：前はメモリだけで、サーバーの入れかえ（公開のたび）で消え、
    // 片方だけ結果が届いた試合や、両方が「勝った」と送った試合のレートが決まらなかった。途中抜けの勝敗はメモリだけで決め、減点を止める時は控えも使う
    // 12/18：前は1点ごと（両方の人の合図のたびに）書いていて、混む時間はこれがいちばん多い書き込みだった。書くのは、最初・離れていたと分かった時・どちらかが9点以上（終わり近く）、
    // それ以外は同じ人について20秒に1回までにする（サーバーの入れかえで消えた時に使う控えなので、終わり近くの点数と「離れていた」が残れば決め方は変わらない）
    if (x) { const sig = JSON.stringify([x.s || null, x.sv | 0, x.verified, x.aw ? x.aw.t : 0]), awT = x.aw ? x.aw.t : 0;
      if (x._k !== sig && !(x._w && awT === (x._wa | 0) && !(x.s && Math.max(x.s[0], x.s[1]) >= 9) && now - x._w < 20)) { x._k = sig; x._w = now; x._wa = awT; try { const hk = "hs:" + m, o = (await st.get(hk)) || {}; o[id] = { first: o[id]?.first || o[id]?.t || now, s: x.s || null, verified: !!x.verified, sv: x.sv | 0, t: now, aw: x.aw || null }; if (Object.keys(o).length <= 4) await st.put(hk, o); } catch (e) {} } }
    return J({ ok: 1 });
  }
  // 入れ物 ss-v1-fr（フレンドの見張り・申請・オンラインの人数・接続失敗の数。12/18 から）で受けた問い合わせか。印は入口（worker.js）が付け、外から付けても入口で消える
  const isFr = req.headers.get("X-Fr") === "1", acctStub = () => env.TOPIC.get(env.TOPIC.idFromName("ss-v1-acct"));
  if (action === "pres_in") {   // ss-v1-fr から20秒ごとに届く「いまゲームを開いている人」の写し（クランの一覧の「オンライン」表示に使う）。入口は外からのこの処理を断る
    if (isFr || req.headers.get("X-In") !== String(env.STRIPE_WEBHOOK_SECRET || "")) return J({ err: "forbidden" }, 403);
    PRES.clear();
    for (const x of (Array.isArray(b.L) ? b.L : []).slice(0, 30000)) if (Array.isArray(x) && /^\d{8}$/.test(String(x[0]))) PRES.set(String(x[0]), [now - Math.max(0, Math.min(120, x[1] | 0)), String(x[2] || "on").replace(/[^a-z]/g, "").slice(0, 8) || "on"]);
    return J({ ok: 1 });
  }
  if (action === "online") { const c = { all: 0 }; for (const [, v] of PRES) if (now - v[0] < 75) { c.all++; c[v[1]] = (c[v[1]] | 0) + 1; } return J(c); }   // いまゲームを開いている人数（フレンドの見張りの知らせから数える）
  if (action === "flogr") { const o = {}; for (let i = 0; i < 2; i++) { const d = jstDay(now - i * 86400); o[d] = (await st.get("flog:" + d)) || {}; }
    if (isFr) { try { const m = await (await acctStub().fetch(new Request("https://relay/ss-v1-acct/flogr", { method: "POST", body: "{}" }))).json(); for (const d of Object.keys(o)) for (const [k, v] of Object.entries((m && m[d]) || {})) o[d][k] = (o[d][k] | 0) + (v | 0); } catch (e) {} }   // 分ける前に ss-v1-acct で数えた分も足す
    return J(o); }   // 接続失敗の数（中身は数だけ）
  if (action === "freq" || action === "fpull" || action === "fsync" || action === "flog") {
    const fid = v => /^\d{8}$/.test(String(v || "")) ? String(v) : "";
    const ip = req.headers.get("CF-Connecting-IP") || "x";
    if (action === "flog") {   // 直接接続が失敗した理由を数える（原因調べ用）
      const k = "flog:" + jstDay(now), o = (await st.get(k)) || {}, e = String(b.e || "?").replace(/[^a-z0-9_:\-]/gi, "").slice(0, 40);
      if (Object.keys(o).length < 200 || o[e]) { o[e] = (o[e] | 0) + 1; await st.put(k, o); }
      return J({ ok: 1 });
    }
    if (action === "freq") {
      const to = fid(b.to), fr = fid(b.from), nm = ngSafe(String(b.n || "").replace(/[\u0000-\u001f<>]/g, "").slice(0, 12));
      const k = b.k === "acc" ? "acc" : b.k === "inv" ? "inv" : "req";
      if (!to || !fr || to === fr) return J({ err: "bad" }, 400);
      const hk = "fr:" + ip + ":" + Math.floor(now / 3600), hn = (await st.get(hk)) | 0;
      if (hn >= 60) return J({ err: "limit" }, 429);
      await st.put(hk, hn + 1);
      let q = (await st.get("fq:" + to)) || [];
      q = q.filter(x => !(x.f === fr && (x.k || "req") === k)); q.push({ f: fr, n: nm, t: now, k }); if (q.length > 30) q = q.slice(-30);
      await st.put("fq:" + to, q); FQH.add(to);
      return J({ ok: 1 });
    }
    const me = fid(b.me); if (!me) return J({ err: "bad" }, 400);
    let q = [];
    if (FQH.has(me) || !FQC.has(me)) {
      const first = !FQC.has(me);
      FQC.add(me); if (FQC.size > 50000) FQC.clear();
      q = (await st.get("fq:" + me)) || [];
      if (q.length) await st.delete("fq:" + me);
      FQH.delete(me);
      // 入れ物を分ける前（12/18）に届いて、まだ受け取られていない申請・さそいは ss-v1-acct に残っている。その人の最初の見張りの時に引き取る（向こうで消してから返る）
      if (isFr && first && now < FQ_MOVE_END) { try { const j = await (await acctStub().fetch(new Request("https://relay/ss-v1-acct/fpull", { method: "POST", body: JSON.stringify({ me }) }))).json(); if (j && Array.isArray(j.q) && j.q.length) q = q.concat(j.q); } catch (e) { FQC.delete(me); } }
      q = q.filter(x => now - x.t < 30 * 86400 && (x.k !== "inv" || now - x.t < 90));
    }
    if (action === "fpull") return J({ q });
    const sv = String(b.s || "on").replace(/[^a-z]/g, "").slice(0, 8) || "on";
    PRES.set(me, [now, sv]); if (PRES.size > 30000) { for (const [k, v] of PRES) if (now - v[0] > 120) PRES.delete(k); }
    if (isFr && now - PRS.t >= 20) {   // クランの一覧の「オンライン」表示のために、ss-v1-acct へ写しを送る（待たない）
      PRS.t = now; const L = []; for (const [k, v] of PRES) if (now - v[0] < 75) L.push([k, now - v[0], v[1]]);   // [フレンドID, 何秒前, 状態]（本文を小さくするため時刻ではなく経過秒）
      const w = acctStub().fetch(new Request("https://relay/ss-v1-acct/pres_in", { method: "POST", headers: { "X-In": String(env.STRIPE_WEBHOOK_SECRET || "") }, body: JSON.stringify({ L }) })).catch(() => {});
      if (obj.ctx.waitUntil) obj.ctx.waitUntil(w);
    }
    const stt = {};
    for (const x of (Array.isArray(b.ids) ? b.ids : []).slice(0, 40)) { const id = fid(x); if (!id) continue; const v = PRES.get(id); stt[id] = v && now - v[0] < 75 ? v[1] : "off"; }
    return J({ q, st: stt, v: SS_VER, a: { v: APP_VER, m: APP_MIN, u: APP_URL } });
  }
  // ---- 新キャラ案の募集（sausagesmash.com/chara/ から）。送るのは誰でも、一覧・選ぶ・消すは持ち主の合言葉だけ ----
  // ---- メール（運営からのお知らせ）：持ち主が送る・一覧・消す ----
  if (action === "ocheck" || action === "oclean") {
    const denied = await ownerError(b.code); if (denied) return denied;
    if (action === "ocheck") return J({ ok: 1 });
    const result = await cleanAdminData(st, b);
    return J(result, result.err ? 400 : 200);
  }
  if (action === "sus") {   // 持ち主：見張りの一覧（今日ときのう）
    const denied = await ownerError(b.code); if (denied) return denied;
    const d0 = jstDay(now), d1 = jstDay(now - 86400), f = m => Object.entries(m || {}).map(([k, v]) => ({ k, ...v })).sort((x, y) => y.n - x.n);
    return J({ today: f(await st.get("sus:" + d0)), yday: f(await st.get("sus:" + d1)), ff: { today: (await st.get("ffs:" + d0)) || {}, yday: (await st.get("ffs:" + d1)) || {} }, sv: SRV_VER });
  }
  if (action === "ofind" || action === "ocode" || action === "oadj" || action === "olv" || action === "odfl" || action === "ogd" || action === "oban" || action === "ogear" || action === "obk" || action === "olg" || action === "obps" || action === "opaid" || action === "odqfix" || action === "oiv" || action === "rpl" || action === "rpimg" || action === "rpst" || action === "svyl") {   // 持ち主：アカウントを名前で探す／そのアカウントの引き継ぎコードを作る（本人確認はDMで持ち主がする）
    const denied = await ownerError(b.code); if (denied) return denied;
    if (action === "oban") {   // 持ち主：アカウントを停止する { id, on: 1, why（運営の控え）, msg（本人に見せる理由。無ければ決まった文） } ／ 解く { id, on: 0 }。停止の時はランキングからも外す
      const t = await st.get("a:" + String(b.id || "")); if (!t) return J({ err: "none" }, 404);
      if (b.on) { t.ban = { t: now, why: String(b.why || "").slice(0, 60), msg: String(b.msg || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 120) }; { const lb = await lbGet(st, "lb:" + seaN(now)); if (lb[t.id]) { delete lb[t.id]; lbDirty(st); await lbFlush(st); } }   /* 停止は次の試合で直らないので、すぐ書く */ { const lk = "lbd:" + seaN(now), lb = await st.get(lk); if (lb && lb[t.id]) { delete lb[t.id]; await st.put(lk, lb); } } }
      else delete t.ban;
      await banMark(st, t, b.on, now);   // 12/29：番号・連携で作り直しても停止が付くように覚える／解いたら消す
      if (b.on) { SQ.delete(t.id); SQM.delete(t.id); SQT.delete(t.id); DQ.delete(t.id); DQM.delete(t.id); }   // 1/1：列に並んでいる途中で止めた人も、すぐ列から外す
      t.adj = [...(t.adj || []), { t: now, ban: b.on ? 1 : 0, why: String(b.why || "").slice(0, 60) }].slice(-30); await st.put("a:" + t.id, t);
      return J({ ok: 1, id: t.id, nm: t.nm || "", ban: t.ban || null });
    }
    if (action === "ogd" && b.id && b.set && typeof b.set === "object") {   // 持ち主：書きかえた数字を決めた値にする { id, set: { c: 0 } }（今はコインだけ）。pv に控え、本人が次に読み込む
      const t = await st.get("a:" + String(b.id)); if (!t || !t.p) return J({ err: "none" }, 404);
      let pr = {}; try { pr = JSON.parse(t.p["ss-prof"] || "{}"); } catch (e) {} const before = lgSum(t.p);
      if (b.set.c != null) pr.coin = Math.max(0, Math.min(1000000, +b.set.c | 0));
      if (b.warn) t.warnT = now;   // 「もう一度やったら停止」と伝えた印。このあと保存の増えすぎで止まったら gdlog に warn:1 が付く
      await st.put("pv:" + t.id, { p: saveFields(t.p), pt: t.pt, pd: t.pd || "", t: now }); t.p = Object.assign({}, t.p, { "ss-prof": JSON.stringify(pr) }); t.pt = now; t.pd = "srv";
      t.adj = [...(t.adj || []), { t: now, gdset: b.set, why: String(b.why || "").slice(0, 60) }].slice(-30); await st.put("a:" + t.id, t); await dlTopClear(st, t.id);
      return J({ ok: 1, before, after: lgSum(t.p) });
    }
    if (action === "ogd" && b.id && b.add && typeof b.add === "object") {   // 持ち主：止めすぎた分を足して戻す { id, add: { g, w, x, l, b, c } }（試合・勝ち・経験値・ランクのポイント・パス・コイン）。本人が次に読み込む
      const t = await st.get("a:" + String(b.id)); if (!t || !t.p) return J({ err: "none" }, 404);
      let pr = {}; try { pr = JSON.parse(t.p["ss-prof"] || "{}"); } catch (e) {} const n = k => Math.max(0, Math.min(100000, +b.add[k] | 0)), before = lgSum(t.p);
      if (n("g")) pr.games = (pr.games | 0) + n("g"); if (n("w")) pr.wins = (pr.wins | 0) + n("w"); if (n("l")) pr.lp = (+pr.lp || 0) + n("l"); if (n("c")) pr.coin = (+pr.coin || 0) + n("c");
      if (n("x")) { const [lv, xp] = xpLv(xpTot(pr.lv || 1, pr.xp) + n("x")); pr.lv = lv; pr.xp = xp; }
      if (n("b") && pr.bp && typeof pr.bp === "object") pr.bp = Object.assign({}, pr.bp, { p: (pr.bp.p | 0) + n("b") });
      await st.put("pv:" + t.id, { p: saveFields(t.p), pt: t.pt, pd: t.pd || "", t: now }); t.p = Object.assign({}, t.p, { "ss-prof": JSON.stringify(pr) }); t.pt = now; t.pd = "srv";
      t.adj = [...(t.adj || []), { t: now, gd: b.add, why: String(b.why || "").slice(0, 60) }].slice(-30); await st.put("a:" + t.id, t); await dlTopClear(st, t.id);
      return J({ ok: 1, before, after: lgSum(t.p) });
    }
    if (action === "obps") {   // 持ち主：このシーズンにパスをアップグレードした人（買った記録 or bpu）の、有料の列の受け取りの様子を見る。見るだけ・何も変えない（start から2000件ずつ。next が空になるまで）
      const sn = seaN(now), SRVT = [3, 5, 8, 10, 12, 13, 15, 20, 22, 23, 25, 28, 30, 35, 37, 38, 40, 42, 43, 45, 47, 48, 50];   // 有料の列でサーバーに受け取りが残る段（ジェム・チケット・キャラ券・靴・ガット）
      const hit = []; let start = String(b.start || ""), n = 0, more = 0;
      for (let g = 0; g < 4; g++) {
        const m = await slowList(st, { prefix: "a:", startAfter: start || undefined, limit: 500 }); if (!m.size) break;
        for (const [k, v] of m) { start = k; n++; try {
          if (!v || !v.id) continue;
          const buys = (v.log || []).filter(x => x && x.pack === "bp960" && seaN(x.t) === sn), rf = (v.log || []).filter(x => x && x.rf && x.pack === "bp960");
          if (!buys.length && v.bpu !== sn && !rf.length) continue;
          const pr = lgProf(v.p) || {}, bp = pr.bp && typeof pr.bp === "object" && pr.bp.s === sn ? pr.bp : null, tier = bp ? Math.min(50, Math.floor((bp.p | 0) / 150)) : 0;
          const sp = v.bpc && v.bpc.s === sn ? (v.bpc.p || []).slice().sort((x, y) => x - y) : [], cp = bp && bp.cp ? Object.keys(bp.cp).filter(t => bp.cp[t]).map(Number).sort((x, y) => x - y) : [];
          const due = SRVT.filter(t => t <= tier), miss = due.filter(t => !sp.includes(t)), markNoSrv = miss.filter(t => cp.includes(t));
          hit.push({ id: v.id, nm: v.nm || pr.name || "", fid: pr.fid || "", bpu: v.bpu === sn ? 1 : 0, bpuRaw: v.bpu || 0, buys: buys.map(x => [x.t, x.iap ? "iap" : "web", x.sb ? 1 : 0]), rf: rf.map(x => [x.t, x.rf]),
            tier, p: bp ? bp.p | 0 : -1, sp, cpN: cp.length, cpMax: cp.length ? cp[cp.length - 1] : 0, miss, markNoSrv, fN: v.bpc && v.bpc.s === sn ? (v.bpc.f || []).length : 0, pt: v.pt | 0, dfl: v.dflT || 0, gdl: v.gdl || null, ban: v.ban ? 1 : 0 });
        } catch (e) {} }
        more = m.size === 500 ? 1 : 0; if (!more) break;
      }
      return J({ n, sn, hit, next: more ? start : "" });
    }
    if (action === "ogd") return J({ list: ((await st.get("gdlog")) || []).slice().reverse() });   // 持ち主：保存の増えすぎを止めた記録（新しい順、最新200件）。見るだけ
    if (action === "oiv") {   // 持ち主（12/29）：友だち招待の様子を1人分見る { id | fid | iv（招待コード） }。add を付けると招いた側に1人分を渡す { id, add: 招かれた人の id, why }（記録で渡したことになっている友だちは again:1 が要る）
      let id = String(b.id || "").slice(0, 20);
      if (!id && /^\d{8}$/.test(String(b.fid || ""))) id = String((await st.get("fx:" + b.fid)) || "");
      if (!id && b.iv) id = String((await st.get("ivc:" + String(b.iv).toUpperCase().replace(/[^A-Z0-9]/g, ""))) || "");
      if (!id) return J({ err: "none" }, 404);
      const sum = x => x && { id: x.id, nm: x.nm || "", made: x.t || 0, ban: x.ban ? 1 : 0, g: x.g ? 1 : 0, ap: x.ap ? 1 : 0, ivc: x.ivc || "", ivk: x.ivk | 0, ivu: x.ivu | 0, ivr: x.ivr || [], gtk10: Invite.tenCount(x), iv: x.iv ? { by: x.iv.by, t: x.iv.t | 0, n: x.iv.n | 0, got: x.iv.got | 0, lt: x.iv.lt | 0 } : null };
      if (b.add) {   // 渡す前に、招かれた人の受け取りと招いた人を確かめる。同じ友だちの分は2回渡さない
        const from = String(b.add).slice(0, 20);
        const r = await st.transaction(async tx => {
          const t = await tx.get("a:" + id), f = await tx.get("a:" + from);
          if (!t || !f) return { s: 404, j: { err: "none" } };
          if (!f.iv || f.iv.by !== id) return { s: 409, j: { err: "notby", by: f.iv ? f.iv.by : "" } };
          if (!f.iv.got) return { s: 409, j: { err: "notgot" } };
          const pk = "ivp:" + id, p = (await tx.get(pk)) || { ids: [] };
          if (p.ids.includes(from) || (t.ivr || []).includes(from)) return { j: { dup: 1, a: sum(t) } };
          if (await Invite.heal(tx, t)) await tx.put("a:" + id, t);   // 控えの分を先に戻してから上限を見る
          const log = (await tx.get("ivlog")) || [], given = log.filter(x => x && x.a === from && x.by === id && x.to);
          // 12/29 より前の受け取りは控えが無く、渡したまま残っているのか上書きで消えたのかをデータで見分けられない。記録で渡したことになっている時は、again:1（ひろとさんが戻すと決めた時）が無ければ断る
          if (given.length && !b.again) return { s: 409, j: { err: "given", log: given, a: sum(t) } };
          if ((t.ivk | 0) >= Invite.MAX) return { s: 409, j: { err: "max", a: sum(t) } };
          const before = sum(t);
          Invite.credit(t, from); p.ids = [...p.ids, from];
          (t.adj = t.adj || []).push({ t: now, iv: from, why: String(b.why || "").slice(0, 60) }); t.adj = t.adj.slice(-30);
          await tx.put("a:" + id, t); await tx.put(pk, p);
          log.push({ t: now, a: from, by: id, to: 1, own: 1, ...(given.length ? { again: 1 } : {}) }); await tx.put("ivlog", log.slice(-2000));
          return { j: { ok: 1, before, after: sum(t) } };
        });
        return J(r.j, r.s || 200);
      }
      const t = await st.get("a:" + id); if (!t) return J({ err: "none" }, 404);
      const codeId = t.ivc ? (await st.get("ivc:" + t.ivc)) || "" : "";
      const by = t.iv && t.iv.by ? await st.get("a:" + t.iv.by) : null;
      const L = (await st.get("ivlog")) || [], mine = L.filter(x => x && (x.a === id || x.by === id));
      const friends = [];   // この人が招いた側の記録ごとに、招かれた人の今の様子も見る
      for (const x of mine) if (x.by === id) { const f = await st.get("a:" + x.a); friends.push({ ...x, nm: f ? f.nm || "" : "", fby: f && f.iv ? f.iv.by : "", fgot: f && f.iv ? f.iv.got | 0 : 0 }); }
      return J({ a: sum(t), codeOk: t.ivc ? (codeId === id ? 1 : 0) : -1, codeId, ivp: (await st.get("ivp:" + id)) || null, by: sum(by), got: mine.filter(x => x.a === id), friends, logN: L.length, logT0: L.length ? L[0].t : 0 });
    }
    if (action === "olg") {   // 持ち主：1つのアカウントの記録（いつ何が増減したか・保存のたびの中身）と、控えの世代の一覧を見る。見るだけ
      const id = String(b.id || "").slice(0, 20), t = await st.get("a:" + id); if (!t) return J({ err: "none" }, 404);
      const L = (await st.get("lg:" + id)) || { e: [] }, gens = [];
      for (const pf of ["hd:" + id + ":", "pw:" + id + ":"]) { const m = await st.list({ prefix: pf, limit: 50 }); for (const [k, v] of m) gens.push({ k: k.slice(0, 2), n: k.slice(pf.length), t: v.t | 0, pt: v.pt | 0, pd: v.pd || "", by: v.by || "", s: lgSum(v.p) }); }
      gens.sort((x, y) => y.t - x.t);
      return J({ id, nm: t.nm || "", made: t.t || 0, gem: t.gem | 0, spent: t.spent | 0, buys: (t.log || []).slice(-30), held: t.payHold || [], glog: (t.glog || []).slice(-30), adj: t.adj || [], cur: lgSum(t.p), e: (L.e || []).slice().reverse(), gens });
    }
    if (action === "rpl") return J({ list: (await bugList(st)).slice(0, 300) });
    if (action === "svyl") { const m = await slowList(st, { prefix: "svy:", limit: 5000 }); return J({ list: [...m.values()].sort((x, y) => y.t - x.t) }); }   // 持ち主：アンケートの答え   // 持ち主：不具合の報告の一覧
    if (action === "rpimg") { const rid = String(b.rid || ""); return J({ img: reportImage((await st.get("bugi:" + rid)) || (await st.get("rpi:" + rid))) }); }
    if (action === "rpst") { const rid = String(b.rid || ""); let k = "bug:" + rid, r = await st.get(k); if (!r || typeof r !== "object" || !r.txt) { k = "rp:" + rid; r = await st.get(k); } if (!r || typeof r !== "object" || !r.txt) return J({ err: "none" }, 404); if (b.del) { await st.delete(k); await st.delete("bugi:" + r.id); await st.delete("rpi:" + r.id); return J({ ok: 1 }); } r.s = String(b.s || "new").slice(0, 10); r.memo = String(b.memo || r.memo || "").slice(0, 300); await st.put(k, r); return J({ ok: 1, r }); }
    if (action === "obk") {   // 持ち主：残しておいた控え（bk：読み込み前の手元／pv：上書き前）を見る。restore を付けると、その控えに戻す
      let id = String(b.id || ""); const raw = String(b.fid || "").trim(), fq = raw.replace(/\D/g, ""); if (!id && fq.length === 8 && fq === raw.replace(/\s/g, "")) id = (await st.get("fx:" + fq)) || "";   // フレンド番号からも探せる
      if (!id && fq.length === 8 && fq === raw.replace(/\s/g, "")) { let start; for (let g = 0; g < 60 && !id; g++) { const m = await slowList(st, { prefix: "pn:", startAfter: start, limit: 1000 }); if (!m.size) break; for (const [k, v] of m) { if (v && v.fid === fq) { id = v.id; break; } start = k; } if (m.size < 1000) break; } if (id) await st.put("fx:" + fq, id); }   // 索引になければ、名前の索引からフレンド番号で探す（見つかったら索引に足す）
      if (!id && raw && fq !== raw.replace(/\s/g, "")) { const m = await st.list({ prefix: "pn:" + pnNorm(raw) + "\u0001", limit: 20 }); const L = [...m.values()].map(v => ({ id: v.id, nm: v.nm, fid: v.fid })); if (L.length === 1) id = L[0].id; else if (L.length) return J({ cands: L }); }   // 名前で探す
      const t = await st.get("a:" + id); if (!t) return J({ err: "none" }, 404);
      const pf_ = x => { try { return JSON.parse((x.p || {})["ss-prof"] || "{}"); } catch (e) { return {}; } };
      const bk = await st.get("bk:" + id), pv = await st.get("pv:" + id), sum = x => { if (!x || !x.p) return null; const f = pf_(x), g = f.gr || {}; return { t: x.t, pt: x.pt, dv: x.dv || x.pd, coin: f.coin != null ? (f.coin | 0) : null, lv: f.lv | 0, g: f.games | 0, rk: Object.keys((f.rk && f.rk.own) || {}).length, nm: f.name || "", gear: ["sh", "gt", "hd"].reduce((s, k) => s + Object.keys((g[k] && g[k].own) || {}).length, 0), why: x.why || "", n: JSON.stringify(x.p).length }; };
      if (b.restore === "acct") { const x = await st.get("a:" + String(b.src || "")); if (!x || !x.p || x.id === id) return J({ err: "none" }, 404); await st.put("pv:" + id, { p: saveFields(t.p), pt: t.pt, pd: t.pd || "", t: now }); t.p = saveFields(x.p); t.pt = now; t.pd = "srv"; await st.put("a:" + id, t); await dlTopClear(st, id); return J({ ok: 1 }); }   // 持ち主：別のアカウントに分かれたデータを、このアカウントに移す（今のデータは控えBへ）
      if (b.restore === "bk" || b.restore === "pv") { const x = b.restore === "bk" ? bk : pv; if (!x || !x.p) return J({ err: "none" }, 404); await st.put("pv:" + id, { p: saveFields(t.p), pt: t.pt, pd: t.pd || "", t: now }); t.p = saveFields(x.p); t.pt = now; t.pd = "srv"; await st.put("a:" + id, t); await dlTopClear(st, id); return J({ ok: 1, restored: b.restore }); }
      if (b.addGear && /^(rk|sh|gt|hd)$/.test(b.addGear.k || "") && /^\d{1,4}$/.test(String(b.addGear.id))) {   // 持ち主：ギアを1つ足す（サーバーの記録に入れるので、次に開いた時に手元にも入る）
        const k = b.addGear.k, gid = String(b.addGear.id); t.gear = t.gear || {}; const L = t.gear[k] = t.gear[k] || []; const had = L.includes(gid); if (!had) L.push(gid);
        if (!b.addCoin) { await st.put("a:" + id, t); return J({ ok: 1, gear: { k, id: gid, had } }); }
      }
      if (b.addCoin) {   // 持ち主：端末の写しのコインを足す（なくなった分の補填）。次に開いた時に読み込ませる
        const n = Math.max(-100000, Math.min(100000, b.addCoin | 0)); let pf = {}; try { pf = JSON.parse((t.p || {})["ss-prof"] || "{}"); } catch (e) {}
        const before = pf.coin | 0; pf.coin = Math.max(0, before + n); t.p = Object.assign({}, t.p || {}, { "ss-prof": JSON.stringify(pf) }); t.pt = now; t.pd = "srv"; await st.put("a:" + id, t); return J({ ok: 1, coin: [before, pf.coin] });
      }
      let gOwn = {}; try { const pf = JSON.parse((t.p || {})["ss-prof"] || "{}"); for (const k of ["sh", "gt", "hd"]) gOwn[k] = Object.keys((pf.gr && pf.gr[k] && pf.gr[k].own) || {}).map(Number); } catch (e) {}
      return J({ id, nm: t.nm || "", pt: t.pt, pd: t.pd || "", gear: t.gear || {}, gOwn, cur: sum({ p: t.p, pt: t.pt, pd: t.pd }), bk: sum(bk), pv: sum(pv) });
    }
    if (action === "ogear") {   // 持ち主：1つのアカウントのギアを全部なくし（キャラはそのまま）、ジェムを決めた数にする。端末の写しも書きかえて、次に開いたときに読み込ませる
      const t = await st.get("a:" + String(b.id || "")); if (!t) return J({ err: "none" }, 404);
      const before = { gem: t.gem | 0, gear: Object.fromEntries(Object.entries(t.gear || {}).map(([k, v]) => [k, (v || []).length])) };
      t.gear = {}; if (b.gem != null) { t.gem = Math.max(0, Math.min(999999, b.gem | 0)); paidClamp(t); }
      if (t.p && t.p["ss-prof"]) { try { const pr = JSON.parse(t.p["ss-prof"]); pr.rk = { own: { 0: 1 }, eq: 0 }; if (pr.gr) for (const k of Object.keys(pr.gr)) pr.gr[k] = { own: { 0: 1 }, eq: 0 }; t.p["ss-prof"] = JSON.stringify(pr); } catch (e) {} }
      t.pt = now; t.pd = "srv"; (t.adj = t.adj || []).push({ t: now, gear: "clear", gem: t.gem, why: "owner test" }); t.adj = t.adj.slice(-20);
      await st.put("a:" + t.id, t);
      return J({ id: t.id, nm: t.nm || "", before, after: { gem: t.gem, gear: 0 }, chars: t.chars || [] });
    }
    if (action === "opaid") {   // 持ち主：有償ジェムの未使用残高を数える（資金決済法の基準日用）。start から2000件ずつ。全部足すと、全アカウントの合計。見るだけ（書きかえない）
      let start = String(b.start || ""), n = 0, gp = 0, gy = 0, users = 0, more = 0, all = 0;   // all＝配った分も含めたジェム全部の合計
      for (let g = 0; g < 4; g++) {
        const m = await slowList(st, { prefix: "a:", startAfter: start || undefined, limit: 500 }); if (!m.size) break;
        for (const [k, v] of m) { start = k; n++; if (!v) continue; all += Math.max(0, v.gem | 0); const c = paidInit({ gem: v.gem, log: v.log, gp: v.gp, gy: v.gy }); if (c.gp > 0) { users++; gp += c.gp; gy += c.gy; } }
        more = m.size === 500 ? 1 : 0; if (!more) break;
      }
      return J({ n, users, gp, yen: gy, all, next: more ? start : "" });
    }
    if (action === "odfl") {   // 持ち主：2つのタブの不具合（12/16）で増えすぎた分を引く。dry で見るだけ。scan で探す（start から2000件ずつ）
      const now0 = now, since = Math.max(0, +b.since || 0);
      if (b.scan) {
        const hit = []; let start = String(b.start || ""), n = 0, more = 0;
        for (let g = 0; g < 4; g++) {
          const m = await slowList(st, { prefix: "a:", startAfter: start || undefined, limit: 500 }); if (!m.size) break;
          for (const [k, v] of m) { start = k; n++; try {
            if (!v || !v.p || (v.pt | 0) < since) continue; const pr = lgProf(v.p); if (!pr || (pr.games | 0) < (+b.gmin || 40)) continue;
            const pl = dflPlan(pr, (await st.get("lg:" + v.id)) || { e: [] }, v.dflT); if (pl.n) hit.push({ id: v.id, nm: v.nm || pr.name || "", fid: pr.fid || "", n: pl.n, ex: pl.ex, before: pl.before, after: pl.after, cheat: (pr.wins | 0) > (pr.games | 0) ? 1 : 0 });
          } catch (e) {} }
          more = m.size === 500 ? 1 : 0; if (!more) break;
        }
        return J({ n, hit, next: more ? start : "" });
      }
      const t = await st.get("a:" + String(b.id || "")); if (!t) return J({ err: "none" }, 404);
      const pr = lgProf(t.p); if (!pr) return J({ err: "noprof" }, 400);
      let pl = dflPlan(pr, (await st.get("lg:" + t.id)) || { e: [] }, t.dflT);
      if (b.reset) {   // 改造した数字の人：試合数・勝ち・レベル・ランクのポイント・パスのポイント・コインを作ったばかりの状態にする（持ち物・レートはそのまま）
        const P = JSON.parse(JSON.stringify(pr)); P.games = 0; P.wins = 0; P.lv = 1; P.xp = 0; if ("lp" in P) P.lp = 0; if (P.bp && typeof P.bp === "object") P.bp.p = 0; if ("coin" in P) P.coin = 0;
        pl = { n: 1, ex: { reset: 1 }, before: pl.before, after: { g: 0, w: 0, lv: 1, lp: 0, bp: 0, c: 0 }, items: [], prof: P };
      }
      if (b.dry || !pl.n) return J({ id: t.id, nm: t.nm || "", dry: 1, n: pl.n, ex: pl.ex, before: pl.before, after: pl.after, items: pl.items });
      await st.put("pv:" + t.id, { p: saveFields(t.p), pt: t.pt, pd: t.pd || "", t: now0 });
      t.p = Object.assign({}, t.p, { "ss-prof": JSON.stringify(pl.prof) }); t.pt = now0; t.pd = "srv"; t.dflT = now0;   // 端末は次に開いた時に、減らした中身を読み込む（手元の分はその上に足す）
      (t.adj = t.adj || []).push({ t: now0, dfl: pl.ex, why: String(b.why || "2つのタブで増えすぎた分を引く").slice(0, 60) }); t.adj = t.adj.slice(-20);
      await st.put("a:" + t.id, t); await dlTopClear(st, t.id);
      return J({ ok: 1, id: t.id, nm: t.nm || "", n: pl.n, ex: pl.ex, before: pl.before, after: pl.after });
    }
    if (action === "olv") {   // 持ち主：レベルを直す・ジェムを送る（データが消えた人への埋め合わせ）。本人が次に開いたときに読み込まれる
      const t = await st.get("a:" + String(b.id || "")); if (!t) return J({ err: "none" }, 404);
      const lv = Math.max(0, Math.min(200, b.lv | 0)), gem = Math.max(0, Math.min(3000, b.gem | 0)), out = {};
      if (lv) { let pr = {}; try { pr = JSON.parse((t.p || {})["ss-prof"] || "{}"); } catch (e) {} out.lv0 = pr.lv | 0; if (lv > (pr.lv | 0)) { pr.lv = lv; pr.xp = 0; t.p = Object.assign({}, t.p || {}, { "ss-prof": JSON.stringify(pr) }); await st.put("pv:" + t.id, { p: saveFields((await st.get("a:" + t.id)).p), pt: t.pt, pd: t.pd || "", t: now }); t.pt = now; t.pd = "srv"; } }
      if (gem && b.gem1 && (t.adj || []).some(x => x && x.gem > 0)) out.gemSkip = 1; else if (gem) t.gem = (t.gem | 0) + gem;   // gem1：前にジェムを送ってあれば、もう送らない
      const bpT = Math.max(0, Math.min(50, b.bp | 0));   // バトルパスの段（今のシーズン）。今より上のときだけ上げる
      if (bpT) { let pr = {}; try { pr = JSON.parse((t.p || {})["ss-prof"] || "{}"); } catch (e) {} const sn = seaN(now), cur = pr.bp && pr.bp.s === sn ? pr.bp : { s: sn, p: 0, cf: {}, cp: {}, dn: { d: "", n: 0, a: 0 } }; out.bp0 = Math.floor((cur.p | 0) / 150);
        if (bpT * 150 > (cur.p | 0)) { cur.p = bpT * 150; pr.bp = cur; if (t.pd !== "srv" || t.pt !== now) await st.put("pv:" + t.id, { p: saveFields((await st.get("a:" + t.id)).p), pt: t.pt, pd: t.pd || "", t: now }); t.p = Object.assign({}, t.p || {}, { "ss-prof": JSON.stringify(pr) }); t.pt = now; t.pd = "srv"; out.bp = bpT; } }
      const rtD = Math.max(-500, Math.min(500, b.rt | 0));   // レートの足し引き（切断の判定まちがいの埋め合わせ）
      if (rtD) { season(t, now); out.rt0 = t.rt || RT0; t.rt = Math.max(0, out.rt0 + rtD); out.rt = t.rt; const lb = await lbGet(st, "lb:" + seaN(now)); lb[t.id] = [t.rt, t.nm || "", t.ch || "", t.rw | 0, t.rl | 0]; lbDirty(st); await lbFlush(st); }
      const give = String(b.give || "").trim(), gv = [];   // 例 "rk:65 sh:18 hd:7 ch:frank cos:sausage_santa ttl:shutout"（アイテム・称号を渡す）
      for (const w of give.split(/[\s,、]+/)) { const tm = /^ttl:([A-Za-z0-9]{2,20})$/.exec(w);   // ttl:shutout（12/29：取りこぼした称号を付け直す。新着にも出す）
        if (tm) { if (Object.hasOwn(Titles.catalog, tm[1]) && !(t.titles || []).includes(tm[1])) { await grantTitle(st, t, tm[1]); gv.push(w); } continue; }
        const m = /^(rk|sh|gt|hd|ch|cos):([a-z0-9_]+)$/.exec(w); if (!m) continue;
        if (m[1] === "cos") { if (!COS.includes(m[2])) continue; t.cos = t.cos || []; if (!t.cos.includes(m[2])) { t.cos.push(m[2]); gv.push(w); } continue; }
        if (m[1] === "ch") { t.chars = t.chars || []; if (!t.chars.includes(m[2])) { t.chars.push(m[2]); gv.push(w); } continue; }
        const n = +m[2]; if (!(n >= 0 && n < 500)) continue; t.gear = t.gear || {}; t.gear[m[1]] = t.gear[m[1]] || []; if (!t.gear[m[1]].includes(n)) { t.gear[m[1]].push(n); gv.push(w); } }
      out.give = gv;
      (t.adj = t.adj || []).push({ t: now, lv, gem: out.gemSkip ? 0 : gem, bp: bpT, rt: rtD, give: gv.join(" "), why: String(b.why || "").slice(0, 60) }); t.adj = t.adj.slice(-20);
      await st.put("a:" + t.id, t); return J({ ok: 1, id: t.id, lv0: out.lv0, lv, gem: t.gem, give: out.give, bp0: out.bp0, bp: out.bp, rt0: out.rt0, rt: out.rt, gemSkip: out.gemSkip });
    }
    if (action === "odqfix") {   // 持ち主（12/17）：ダブルスのランダムの「もう一度」（2試合目から）で、相手の2人が抜けていて相手の席がCPUだったのに、片方のチームの「負けた」だけで決まった試合のレートを戻す
      // dry:1＝見積もりだけ。mode "both"＝負けにされた側に戻し、抜けていた側に入った勝ちとレートも引く／"lose"＝負けにされた側だけ。ids を付けると、その人だけを動かす
      // 1回で dqx: を start のあとから300件まで読み、next で続ける。戻した人は試合の記録の rvd に印を付けて、2回は戻さない。このシーズンの試合だけ
      // 試合ごとに、その試合の記録・関係するアカウント・順位表を1回の put（複数キー＝まとめて保存される）で書く：途中で失敗しても、印だけ付いて戻らない人が出ない
      const mode = b.mode === "lose" ? "lose" : "both", dry = !!b.dry, only = Array.isArray(b.ids) ? new Set(b.ids.map(x => String(x).replace(/[^A-Za-z0-9]/g, "").slice(0, 20))) : null, sea = seaN(now);
      const m = await st.list({ prefix: "dqx:", startAfter: b.start ? String(b.start) : undefined, limit: 300 });   // 読んだ中身で書きかえるので、途中で一息つかない（間に別の補償が入ると同じ試合を二重に補償する。12/18）
      const adj = {}, todo = [], r0 = v => v == null ? RT0 : v;   // レート0の人は0のまま（未設定の時だけ初期値）
      let last = "";
      for (const [k, x] of m) {
        last = k;
        // 部屋の番号は「q＋9文字」の固定長。その後ろが「r数字」の時だけ2試合目から（番号の末尾がたまたま r数字 の1試合目を拾わない）
        const c = k.slice(4); if (c.length <= 10 || !/^r\d+$/.test(c.slice(10))) continue;
        if (!x || !x.done || !x.one || x.bad || x.void || !x.d || seaN(x.t) !== sea) continue;
        const sides = ["A", "B"].filter(sd => (x[sd] || []).some(i => x.rp && x.rp[i] != null)); if (sides.length !== 1) continue;
        const me = x[sides[0]], foe = sides[0] === "A" ? x.B : x.A; if (!me.some(i => (x.d[i] | 0) < 0)) continue;
        const rvd = x.rvd || {}, mv = [];
        for (const i of me) if ((x.d[i] | 0) < 0) mv.push([i, -x.d[i], 0, -1]);
        if (mode === "both") for (const i of foe) if ((x.d[i] | 0) > 0) mv.push([i, -x.d[i], -1, 0]);
        const go = mv.filter(([i]) => !rvd[i] && (!only || only.has(i))); if (!go.length) continue;
        todo.push([k, x, go]);
        for (const [i, dr, dw, dl] of go) { const o = adj[i] = adj[i] || { drt: 0, drw: 0, drl: 0 }; o.drt += dr; o.drw += dw; o.drl += dl; }
      }
      const out = {};
      if (!dry && todo.length) {
        const lk = "lbd:" + sea, lb = (await st.get(lk)) || {}, acc = {}, note = {};
        for (const [k, x, go] of todo) {
          const ent = {};
          for (const [i, dr, dw, dl] of go) {
            if (!(i in acc)) { const o = await st.get("a:" + i); acc[i] = o || null; if (o) { season(o, now); out[i] = { nm: o.nm || "", before: [r0(o.drt), o.drw | 0, o.drl | 0] }; } }
            const o = acc[i]; if (!o) continue;
            o.drt = Math.max(0, r0(o.drt) + dr); o.drw = Math.max(0, (o.drw | 0) + dw); o.drl = Math.max(0, (o.drl | 0) + dl);
            if (!note[i]) { note[i] = { t: now, drt: 0, drw: 0, drl: 0, why: "odqfix " + mode }; (o.adj = o.adj || []).push(note[i]); o.adj = o.adj.slice(-20); }   // 控えは1回の呼び出しで1人1行（ほかの控えを押し出さない）
            note[i].drt += dr; note[i].drw += dw; note[i].drl += dl;
            if (lb[i]) lb[i] = [o.drt, o.nm || "", o.ch || "", o.drw | 0, o.drl | 0];
            ent["a:" + i] = o; out[i].after = [o.drt, o.drw, o.drl];
          }
          x.rvd = x.rvd || {}; for (const [i] of go) x.rvd[i] = now;
          ent[k] = x; ent[lk] = lb; await st.put(ent);
        }
      }
      const sum = Object.values(adj).reduce((s0, v) => (s0.up += v.drt > 0 ? v.drt : 0, s0.down += v.drt < 0 ? -v.drt : 0, s0), { up: 0, down: 0 });
      return J({ n: m.size, games: todo.length, people: Object.keys(adj).length, sum, dry: dry ? 1 : 0, adj: dry ? adj : undefined, done: dry ? undefined : out, next: m.size === 300 ? last : "" });
    }
    if (action === "oadj") {   // 持ち主：レート・勝ち数・負け数を足し引きする（切断の判定まちがいの補填など）。ランキングの表にも反映
      const t = await st.get("a:" + String(b.id || "")); if (!t) return J({ err: "none" }, 404);
      season(t, now); const cl = (v, m) => Math.max(-m, Math.min(m, v | 0));
      // 12/23：d:1 ならダブルスのレート（drt・drw・drl、表は lbd:）。m に試合の番号を入れると、同じ試合・同じ種類の補填は2回目を入れない
      const dq = b.d === 1, mid = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24);
      const mk = mid ? (dq ? "d:" : "s:") + mid : "";   // 済んだ補填の番号は表示用の adj（20件まで）とは別の adjm に残す
      if (mk && ((t.adjm || []).includes(mk) || (t.adj || []).some(x => x.m === mid && !!x.d === dq))) return J({ id: t.id, nm: t.nm || "", dup: 1 });
      if (mk) t.adjm = [...(t.adjm || []), mk].slice(-500);
      if (dq) {
        const before = { rt: t.drt ?? RT0, rw: t.drw | 0, rl: t.drl | 0 };
        t.drt = Math.max(0, before.rt + cl(b.rt, 500)); t.drw = Math.max(0, before.rw + cl(b.rw, 50)); t.drl = Math.max(0, before.rl + cl(b.rl, 50)); peak(t);
        (t.adj = t.adj || []).push({ t: now, d: 1, rt: cl(b.rt, 500), rw: cl(b.rw, 50), rl: cl(b.rl, 50), ...(mid ? { m: mid } : {}), why: String(b.why || "").slice(0, 60) }); t.adj = t.adj.slice(-20);
        await st.put("a:" + t.id, t);
        { const lk = "lbd:" + seaN(now), lb = (await st.get(lk)) || {}; if (lb[t.id] || t.drw || t.drl) { lb[t.id] = [t.drt, t.nm || "", t.ch || "", t.drw | 0, t.drl | 0]; await st.put(lk, lb); } }
        return J({ id: t.id, nm: t.nm || "", d: 1, before, after: { rt: t.drt, rw: t.drw, rl: t.drl } });
      }
      const before = { rt: t.rt || RT0, rw: t.rw | 0, rl: t.rl | 0 };
      t.rt = Math.max(0, before.rt + cl(b.rt, 500)); t.rw = Math.max(0, before.rw + cl(b.rw, 50)); t.rl = Math.max(0, before.rl + cl(b.rl, 50));
      (t.adj = t.adj || []).push({ t: now, rt: cl(b.rt, 500), rw: cl(b.rw, 50), rl: cl(b.rl, 50), ...(mid ? { m: mid } : {}), why: String(b.why || "").slice(0, 60) }); t.adj = t.adj.slice(-20);
      await st.put("a:" + t.id, t);
      { const lb = await lbGet(st, "lb:" + seaN(now)); lb[t.id] = [t.rt, t.nm || "", t.ch || "", t.rw | 0, t.rl | 0]; lbDirty(st); await lbFlush(st); }
      return J({ id: t.id, nm: t.nm || "", before, after: { rt: t.rt, rw: t.rw, rl: t.rl } });
    }
    if (action === "ocode") {
      const t = await st.get("a:" + String(b.id || "")); if (!t) return J({ err: "none" }, 404);
      const pw = String(b.pw || ""); if (pw.length < 4 || pw.length > 32) return J({ err: "pw" }, 400);
      let code; do { code = rnd(10, CODE_A); } while (await st.get("c:" + code));
      const ph = await sha(code + ":" + hkPwN(pw)), current = await st.get("a:" + t.id);
      if (!current) return J({ err: "none" }, 404);
      if (current.code !== t.code || await st.get("c:" + code)) return J({ err: "changed" }, 409);
      if (current.code) await st.delete("c:" + current.code);
      await st.put("c:" + code, { id: current.id, ph, t: now });
      current.code = code; await st.put("a:" + current.id, current);
      return J({ code, id: t.id });
    }
    if (b.newd) {   // 持ち主：日ごと（日本時間）に作られたアカウントの数＝新しく来た人の数
      let start = "", n = 0; const by = {};
      for (let g = 0; g < 400; g++) { const m = await slowList(st, { prefix: "a:", startAfter: g ? start : undefined, limit: 500 }); if (!m.size) break;
        for (const [k, v] of m) { start = k; n++; const t = (v && v.t) | 0; if (!t) continue; const d = new Date((t + 9 * 3600) * 1000).toISOString().slice(0, 10); const x = by[d] = by[d] || [0, 0]; x[0]++; if ((v.rw | 0) + (v.rl | 0) > 0 || v.p) x[1]++; }
        if (m.size < 500) break; }
      return J({ n, by });
    }
    if (b.pay) {   // 持ち主：課金している人の数・合計・何を買ったか（全アカウントを一度だけ見る）
      let start = "", n = 0, payers = 0, sum = 0; const by = {}, tiers = { "~500": 0, "~1000": 0, "~3000": 0, "~10000": 0, "10000~": 0 }, top = [];
      for (let g = 0; g < 200; g++) { const m = await slowList(st, { prefix: "a:", startAfter: g ? start : undefined, limit: 500 }); if (!m.size) break;
        for (const [k, v] of m) { start = k; n++; const y = (v && v.spent) | 0; if (!y) continue; payers++; sum += y;
          tiers[y <= 500 ? "~500" : y <= 1000 ? "~1000" : y <= 3000 ? "~3000" : y <= 10000 ? "~10000" : "10000~"]++;
          for (const x of (v.buys || [])) { const kk = String(x[1] || "?"); by[kk] = by[kk] || { n: 0, yen: 0 }; by[kk].n++; by[kk].yen += x[2] | 0; }
          top.push([y, String(v.nm || ""), v.id]); } }
      top.sort((x, y) => y[0] - x[0]); return J({ n, payers, sum, tiers, by, top: top.slice(0, 10) });
    }
    const q = fzN(b.q), lvMin = Math.max(0, +b.lvmin || 0), ptMin = Math.max(0, +b.ptmin || 0); if (!q && !lvMin) return J({ err: "bad" }, 400);   // lvmin：名前が分からない時、レベル（と最後の保存 ptmin）で探す
    const hit = []; let start = String(b.start || ""), n = 0, more = 0;
    for (let g = 0; g < 4; g++) {   // 1回で読むのは2000件まで。続きは next で
      const m = await slowList(st, { prefix: "a:", startAfter: start || undefined, limit: 500 }); if (!m.size) break;
      for (const [k, v] of m) { start = k; n++; try {
        const pr = v && v.p && v.p["ss-prof"] ? JSON.parse(v.p["ss-prof"]) : null, nm = String(v.nm || ""), pn = String(pr && pr.name || "");
        if (q ? (fzN(nm).includes(q) || fzN(pn).includes(q)) : ((pr && pr.lv | 0) >= lvMin && (v.pt | 0) >= ptMin)) hit.push({ id: v.id, nm, pnm: pn, fid: pr && pr.fid || "", lv: pr && pr.lv || 0, coin: pr && pr.coin || 0, rt: v.rt, rw: v.rw | 0, rl: v.rl | 0, gem: v.gem | 0, spent: v.spent | 0, buys: (v.log || []).map(x => [x.t, x.pack, x.yen]), made: v.t || 0, pt: v.pt | 0, devs: (v.shs || []).length, cl: v.cl || "" });
      } catch (e) {} }
      more = m.size === 500 ? 1 : 0; if (!more) break;
    }
    for (const h of hit.slice(0, 40)) if (h.cl) { const t = await st.get("cl:" + h.cl); h.cln = t ? t.n : ""; }   // 本人確認に使うクラン名
    return J({ n, hit: hit.slice(0, 40), next: more ? start : "" });
  }
  if (action === "fwho") {   // 持ち主：フレンドID（8けた）から、そのアカウントを探す（預けたプロフィールの中のIDで探す）
    const denied = await ownerError(b.code); if (denied) return denied;
    const f = String(b.fid || "").replace(/\D/g, ""); if (f.length !== 8) return J({ err: "bad" }, 400);
    const hit = []; let start = String(b.start || ""), n = 0, more = 0;
    for (let g = 0; g < 4; g++) {
      const m = await slowList(st, { prefix: "a:", startAfter: start || undefined, limit: 500 }); if (!m.size) break;
      for (const [k, v] of m) { start = k; n++; try { const pr = v && v.p && v.p["ss-prof"] ? JSON.parse(v.p["ss-prof"]) : null; if (pr && String(pr.fid) === f) hit.push({ id: v.id, nm: v.nm || pr.name || "", pnm: pr.name || "", lv: pr.lv | 0, coin: pr.coin | 0, pt: v.pt | 0, rt: v.rt, rw: v.rw | 0, rl: v.rl | 0, ch: v.ch || "" }); } catch (e) {} }
      more = m.size === 500 ? 1 : 0; if (!more) break;
    }
    return J({ n, hit, next: more ? start : "" });
  }
  if (action === "osz") {   // 持ち主：置き場（SQLite）の大きさと、種類（キーの頭）ごとの件数・おおよその量を見る（見るだけ・何も変えない。12/25 容量の上限で止まった件）
    // pfx を付けるとその頭だけ、付けないと全部を start から順に。1回 2.5秒まで読み、続きは next を start に渡す
    const denied = await ownerError(b.code); if (denied) return denied;
    const t1 = Date.now(), pfx = typeof b.pfx === "string" ? b.pfx.slice(0, 40) : "", by = {};
    let start = typeof b.start === "string" ? b.start.slice(0, 200) : "", next = "", n = 0;
    // 12/25 17:51：rh:（バトル履歴、1件最大125万字）を500件ずつ値ごと読むのを数秒おきに繰り返して、入れ物がメモリの上限で落ち続けた。
    // 履歴は数えない・1回に読むのは25件ずつ・読んだ量が合わせて4MBをこえたら止める
    // sql:1 ＝値を読まずに、置き場の表から頭ごとの件数と量を SQL で数える（使えない時は err を返す）。履歴（rh:）もこれなら測れる
    // ほかの通信を長く止めないよう、1回 1000 件ずつ・合計 300ms まで。続きは next を start に（Codex・コーディネーターの指摘、12/25）
    if (b.sql && pfx) {
      try {
        const hi = pfx.slice(0, -1) + String.fromCharCode(pfx.charCodeAt(pfx.length - 1) + 1);
        let from = start && start > pfx ? start : pfx, cnt = 0, by2 = 0, mx = 0, last = "", done = 0;
        while (Date.now() - t1 < 300) {
          const rows = [...st.sql.exec("SELECT key, LENGTH(value) AS l FROM _cf_KV WHERE key > ? AND key < ? ORDER BY key LIMIT 1000", from, hi)];
          for (const r of rows) { cnt++; by2 += +r.l || 0; if (+r.l > mx) mx = +r.l; last = r.key; }
          if (rows.length < 1000) { done = 1; break; }
          from = last;
        }
        let size = null; try { size = st.sql.databaseSize; } catch (e) {}
        return J({ size, sql: 1, pfx, n: cnt, b: by2, max: mx, next: done ? "" : last, ms: Date.now() - t1 });
      } catch (e) { return J({ sql: 0, err: String(e && e.message || e).slice(0, 120) }); }
    }
    if (pfx.startsWith("rh:")) return J({ err: "big" }, 400);
    let seen = 0;
    while (Date.now() - t1 < 2500 && seen < 4000000) {
      if (!pfx && start >= "rh:" && start < "rh;") start = "rh;";   // 全部を見る時も履歴の所は飛ばす
      const end = !pfx && start < "rh:" ? "rh:" : "";
      const m = await st.list({ ...(pfx && { prefix: pfx }), ...(start && { start }), ...(end && { end }), limit: 25 });
      let last = "";
      for (const [k, v] of m) {
        if (k === start) continue;
        last = k; n++;
        const head = pfx || (k.includes(":") ? k.slice(0, k.indexOf(":") + 1) : "(なし)");
        const x = by[head] || (by[head] = { n: 0, b: 0, max: 0, mk: "", t0: 0, t1: 0 });
        let len = 0; try { len = k.length + (typeof v === "string" ? v.length : JSON.stringify(v ?? null).length); } catch (e) {}
        seen += len; x.n++; x.b += len; if (len > x.max) { x.max = len; x.mk = k.slice(0, 60); }
        const tt = v && typeof v === "object" ? (v.t | 0) : 0; if (tt) { if (!x.t0 || tt < x.t0) x.t0 = tt; if (tt > x.t1) x.t1 = tt; }
      }
      if (m.size < 25 && end) { start = next = "rh;"; continue; }   // 履歴の手前まで読み終えた：履歴の後ろから続ける
      if (!last) { next = ""; break; }
      start = last; next = last;
      if (m.size < 25) { next = ""; break; }
    }
    let size = null; try { size = st.sql ? st.sql.databaseSize : null; } catch (e) {}
    return J({ size, n, by, next, ms: Date.now() - t1 });
  }
  if (action === "oprune") {   // 持ち主：自動の片づけの様子を見る。off:1 で止める、on:1 で動かす（置き場の prn:off に覚える）
    const denied = await ownerError(b.code); if (denied) return denied;
    if (b.off) { await st.put("prn:off", { t: now }); PR.off = 1; }
    else if (b.on) { await st.delete("prn:off"); PR.off = 0; PR.next = 0; }
    return J({ ...PR, kind: PR_KINDS[PR.ki % PR_KINDS.length].p });
  }
  if (action === "osweep") {   // 持ち主：容量の上限（12/25）で、古い控え・記録だけを消す。dry:1 は数えるだけ。1回 2秒まで、続きは next を start に
    // hd:（1日1つのセーブの控え）は day より前の日付だけ。tnLog: は中の t が before より前だけ。口座（a:）・今の控え（pw:）・ランキングは消さない
    // 試合の記録（rd:/rf:/rm:/dqx:）は、同じ試合を二重に数えないための唯一の記録なので消さない（Codex の指摘、12/25）
    const denied = await ownerError(b.code); if (denied) return denied;
    // pw:（保存の控え5世代）は、中の t が before（3日より前まで）より前の物だけ（12/25 夜、容量がまた満杯に近づいたため）
    const KIND = { hd: "hd:", tnLog: "tnLog:", pw: "pw:", rh: "rht:" }, pfx = KIND[String(b.kind || "")];
    if (!pfx) return J({ err: "kind" }, 400);
    const day = String(b.day || "").replace(/[^0-9-]/g, "").slice(0, 10), before = +b.before || 0, dry = !!b.dry;
    if (pfx === "hd:" ? !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > jstDay(now - 3 * 86400) : !(before > 0 && before <= now - (pfx === "pw:" || pfx === "rht:" ? 3 : 7) * 86400)) return J({ err: "range" }, 400);   // 最近の分（hd は3日、ほかは7日）は消さない
    const t1 = Date.now(); let start = typeof b.start === "string" && b.start.startsWith(pfx) ? b.start.slice(0, 200) : "", next = "", seen = 0, del = 0, bytes = 0;
    // ms・lim（12/28）：満杯の時はほかの人の書き込みの失敗で入れ物がすぐ作り直されるので、1回を短く小さくして、途中で切られても消した分が残るようにする
    const msMax = Math.max(50, Math.min(2000, +b.ms || 2000)), lim = Math.max(10, Math.min(300, +b.lim || 300));
    while (Date.now() - t1 < msMax) {
      const m = await st.list({ prefix: pfx, ...(start && { start }), limit: lim }), gone = [];
      let last = "";
      for (const [k, v] of m) {
        if (k === start) continue;
        last = k; seen++;
        // rh（12/28 容量の上限）：預けたバトル履歴 rh:<id> は大きい（最大125万字）ので値を読まず、時刻だけの rht:<id> を見て、3日より前の物を rh: と rht: の両方消す
        const old = pfx === "hd:" ? k.slice(k.lastIndexOf(":") + 1) < day : pfx === "rht:" ? (+v || 0) > 0 && (+v || 0) < before : v && typeof v === "object" && (v.t | 0) > 0 && (v.t | 0) < before;
        if (!old) continue;
        gone.push(k); if (pfx === "rht:") gone.push("rh:" + k.slice(4));
        try { bytes += k.length + JSON.stringify(v ?? null).length; } catch (e) {}
      }
      del += gone.length;
      if (!dry) for (let i = 0; i < gone.length; i += 128) await st.delete(gone.slice(i, i + 128));
      if (!last || m.size < lim) { next = ""; break; }
      if (b.one) { start = last; next = last; break; }   // one:1＝1歩だけで返す
      start = last; next = last;
    }
    return J({ kind: pfx, dry: dry ? 1 : 0, seen, del, bytes, next, ms: Date.now() - t1 });
  }
  if (action === "otr") {   // 持ち主：1つのフレンド番号の跡を探す（見るだけ・何も変えない）。番号の索引、消した記録、控え、名前の名簿、ほかの人のフレンド一覧などに残っているか
    const denied = await ownerError(b.code); if (denied) return denied;
    const f = String(b.fid || "").replace(/\D/g, ""); if (f.length !== 8) return J({ err: "bad" }, 400);
    const PFX = { a: "a:", pn: "pn:", bk: "bk:", pv: "pv:", hd: "hd:", pw: "pw:", dl: "dl:", cl: "cl:", bug: "bug:", idea: "idea:", del: "del:", fq: "fq:", cli: "cli:" };
    const pfS = p => { const x = lgProf(p); return x ? { fid: String(x.fid || ""), nm: String(x.name || ""), lv: x.lv | 0, g: x.games | 0, coin: x.coin | 0 } : null; };
    const pfx = PFX[String(b.scan || "")];
    if (!pfx) {   // 索引から：この番号を最後に預けたアカウントと、そのアカウントが今もあるか・消した後に残っているもの
      const id = String(b.id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20) || (await st.get("fx:" + f)) || "", o = { fid: f, fx: id };
      if (id) {
        const t = await st.get("a:" + id);
        o.acct = t ? { id: t.id, nm: t.nm || "", made: t.t || 0, pt: t.pt | 0, pd: t.pd || "", g: t.g ? 1 : 0, devs: (t.shs || []).length, pn: t.pn || "", pf: t.pf || "", fidx: t.fidx || "", cl: t.cl || "", prof: pfS(t.p) } : null;
        const dl = await st.get("del:" + id); o.del = dl ? { t: dl.t | 0, made: dl.made | 0, spent: dl.spent | 0 } : null;
        o.left = {}; for (const k of ["lg:", "bk:", "pv:", "rh:", "rht:", "svy:"]) o.left[k] = (await st.get(k + id)) != null ? 1 : 0;
        for (const k of ["hd:", "pw:", "dl:"]) o.left[k] = (await st.list({ prefix: k + id + ":", limit: 50 })).size;
      }
      const fq = await st.get("fq:" + f), cli = await st.get("cli:" + f);
      o.fq = Array.isArray(fq) ? fq.map(x => ({ f: x.f, n: x.n, t: x.t, k: x.k })).slice(-10) : []; o.cli = Array.isArray(cli) ? cli.length : 0;
      o.fh = (await st.get("fxh:" + f)) || [];   // この番号を前に使っていたアカウント（古い順）
      return J(o);
    }
    const hit = []; let start = String(b.start || ""), n = 0, more = 0;   // 1回で読むのは2000件まで。続きは next で
    const mt0 = +b.mt0 || 0, mt1 = +b.mt1 || 0, byT = pfx === "a:" && mt0 > 0 && mt1 >= mt0;   // mt0〜mt1（秒）を付けると、番号ではなく「その間に作られたアカウント」を返す（消した直後に同じ端末でできた新しいアカウントを探す）
    const gone = pfx === "pn:" && !!b.gone;   // gone を付けると、名前の名簿に残っているのにアカウントが無い人（＝アカウントを削除した人）を返す
    for (let g = 0; g < 4; g++) {
      const m = await slowList(st, { prefix: pfx, startAfter: start || undefined, limit: 500 }); if (!m.size) break;
      for (const [k, v] of m) { start = k; n++; try {
        if (byT) { const t = (v && v.t) | 0; if (t < mt0 || t > mt1) continue; let frs = []; try { frs = JSON.parse((v.p || {})["ss-friends"] || "[]").map(x => String(x && x.id || "")).slice(0, 20); } catch (e) {}
          hit.push({ k, id: v.id, nm: v.nm || "", t, pt: v.pt | 0, pd: v.pd || "", g: v.g ? 1 : 0, devs: (v.shs || []).length, rw: v.rw | 0, rl: v.rl | 0, prof: pfS(v.p), frs }); continue; }
        if (gone) { if (!v || !v.id || await st.get("a:" + v.id)) continue; hit.push({ k, id: v.id, nm: v.nm || "", fid: v.fid || "" }); continue; }
        if (!v || typeof v !== "object") { if (String(v).includes(f) || k.includes(f)) hit.push({ k, v: String(v).slice(0, 80) }); continue; }
        const p = saveFields(v.p), inP = [];
        if (p) for (const kk of Object.keys(p)) if (typeof p[kk] === "string" && p[kk].includes(f)) inP.push(kk);
        const rest = Array.isArray(v) ? v : { ...v, p: undefined };
        if (pfx === "dl:") rest.top = saveFields(v.top);
        const rs = JSON.stringify(rest), inR = rs.includes(f) || k.includes(f);
        if (!inP.length && !inR) continue;
        const h = { k, in: inP, t: v.t || 0, pt: v.pt | 0, pd: v.pd || v.dv || "", id: v.id || "", nm: v.nm || "" };
        if (p) { h.prof = pfS(p); if (inP.includes("ss-friends")) { try { const e = JSON.parse(p["ss-friends"]).find(x => x && String(x.id) === f); if (e) h.fr = { n: e.n || "", at: e.at || 0, p: e.p ? 1 : 0 }; } catch (e) {} } }
        if (inR) {
          h.rest = Array.isArray(rest) ? [] : Object.keys(rest).filter(kk => rest[kk] !== undefined && JSON.stringify(rest[kk]).includes(f));
          if (Array.isArray(rest)) h.rv = rest.filter(x => JSON.stringify(x).includes(f)).slice(-5);
          else if (Array.isArray(rest.mem)) { h.cl = { id: rest.id, n: rest.n }; h.mem = rest.mem.filter(x => x && x.fid === f).map(x => ({ id: x.id, nm: x.nm, r: x.r, t: x.t, ls: x.ls })); h.req = (rest.req || []).filter(x => x && x.fid === f).map(x => ({ id: x.id, nm: x.nm, t: x.t })); }
          else if (pfx !== "a:") h.rv = rs.slice(0, 300);
        }
        hit.push(h);
      } catch (e) {} }
      more = m.size === 500 ? 1 : 0; if (!more) break;
    }
    return J({ n, c: hit.length, hit: hit.slice(0, byT || gone ? 400 : 60), next: more ? start : "" });
  }
  if (action === "oct") {   // 持ち主：引き継ぎの「しばらくしてからお試しください」の数え（ct:＝入れたコードごとの、合わなかった回数と最後に合わなかった時刻）を見る（見るだけ・何も変えない）。コードそのものは返さない（長さと形だけ）
    const denied = await ownerError(b.code); if (denied) return denied;
    const cls = q => !q ? "empty" : q.length === 10 && [...q].every(ch => CODE_A.includes(ch)) ? "code" : /^\d{8}$/.test(q) ? "num8" : /^\d+$/.test(q) ? "num" : q.length === 10 ? "bad10" : "other";   // code＝コードの形／empty＝半角の英数字が1つも無い（全角など）／num8＝フレンド番号の形／bad10＝10文字だがコードに無い字（0・1・I・O）入り
    const own = async q => { const cc = q ? await st.get("c:" + q) : null; if (!cc) return { has: 0 }; const t = await st.get("a:" + cc.id), o = { has: 1, ct: cc.t | 0, id: cc.id }; if (t) { o.nm = t.nm || ""; o.made = t.t | 0; o.pt = t.pt | 0; o.devs = (t.shs || []).length; o.g = t.g ? 1 : 0; o.ap = t.ap ? 1 : 0; } else o.gone = 1; return o; };
    if (b.aid) {   // 1つのアカウント：今のコードがあるか、いつ出したか、そのコードの数え
      const t = await st.get("a:" + String(b.aid).replace(/[^A-Za-z0-9]/g, "").slice(0, 20)); if (!t) return J({ err: "none" }, 404);
      const cc = t.code ? await st.get("c:" + t.code) : null, tr = t.code ? await st.get("ct:" + t.code) : null;
      return J({ id: t.id, nm: t.nm || "", made: t.t | 0, pt: t.pt | 0, devs: (t.shs || []).length, g: t.g ? 1 : 0, ap: t.ap ? 1 : 0, code: t.code ? 1 : 0, ct: cc ? cc.t | 0 : 0, tries: tr ? { n: tr.n | 0, t: tr.t | 0 } : null, now });
    }
    const t0 = +b.t0 || 0, t1 = +b.t1 || 0, min = Math.max(1, b.min | 0), hit = [], hist = {}, kind = {}; let start = String(b.start || ""), n = 0, more = 0;   // min＝この回数以上だけ返す／t0〜t1（秒）＝最後に合わなかった時刻がその間のものだけ。1回で読むのは5000件まで、続きは next で
    for (let g = 0; g < 10; g++) {
      const m = await slowList(st, { prefix: b.x ? "cx:" : "ct:", startAfter: start || undefined, limit: 500 }); if (!m.size) break;   // x:1＝12/15 の直しの後の、どのコードとも違った入力（止めない・様子を見る数だけ）
      for (const [k, v] of m) { start = k; n++; const q = k.slice(3), tn = (v && v.n) | 0, tt = (v && v.t) | 0, cl = cls(q);
        const hk = tn >= 10 ? "10" : String(tn); hist[hk] = (hist[hk] | 0) + 1; kind[cl] = (kind[cl] | 0) + 1;
        if (tn < min || (t0 && tt < t0) || (t1 && tt > t1)) continue;
        if (hit.length < 300) hit.push(Object.assign({ cls: cl, len: q.length, n: tn, t: tt }, await own(q)));
      }
      more = m.size === 500 ? 1 : 0; if (!more) break;
    }
    return J({ n, hist, kind, c: hit.length, hit, next: more ? start : "", now });
  }
  if (action === "oacf") {   // 持ち主（1/1）：はっきりした改造の印が続いた人の自動の候補（今は記録だけ。だれも外さない）。{ del: id } で外す
    const denied = await ownerError(b.code); if (denied) return denied;
    const F = (await st.get("acf")) || {};
    if (b.del) { delete F[String(b.del)]; await st.put("acf", F); }
    const L = Object.entries(F).map(([id, v]) => ({ id, ...v })).sort((x, y) => y.t - x.t);
    for (const x of L) { const t = await st.get("a:" + x.id); x.nm = t ? t.nm || "" : "(なし)"; x.ban = t && t.ban ? 1 : 0; x.fid = t ? t.fidx || "" : ""; }
    return J({ n: L.length, list: L, rule: ACF });
  }
  if (action === "oobf") {   // 持ち主（12/29）：動きの記録から自動で見つけた「人の反応より速い・PERFECT がほぼ全部」の人の一覧（見るだけ。処分はしない）。{ del: id } で一覧から外す
    const denied = await ownerError(b.code); if (denied) return denied;
    const F = (await st.get("obf")) || {};
    if (b.del) { delete F[String(b.del)]; await st.put("obf", F); }
    const L = Object.entries(F).map(([id, v]) => ({ id, ...v })).sort((x, y) => y.t - x.t);
    for (const x of L) { const t = await st.get("a:" + x.id); x.nm = t ? t.nm || "" : "(なし)"; x.ban = t && t.ban ? 1 : 0; x.fid = t ? t.fidx || "" : ""; }
    return J({ n: L.length, list: L, rule: OBF });
  }
  if (action === "oac") {   // 持ち主（12/29）：チート対策の強さを見る・変える。{ set: { v: 180, sv: 1, dry: ["svm"] } } 変える項目だけ／{ clear: 1 } 始めの値に戻す／{ off: 1 } 確かめを全部止める（非常止め）。
    // 入れ物ごとに60秒ごとに読み直すので、全員に届くのは長くて1〜2分後（ゲームは次の me などで受け取る）。値の幅はゲームの側でも決めてある
    const denied = await ownerError(b.code); if (denied) return denied;
    const K = { v: [150, 250], r: [3.5, 8], ym: [4, 6], rt: [0.2, 0.6], old: [0.6, 3], s: [2.5, 6], k: [1, 2], svv: [120, 250], svlo: [0.3, 0.7], svhi: [1.05, 1.6], sva: [0, 15] };
    let c = b.clear ? {} : Object.assign({}, (await st.get("acfg")) || {});
    const set = b.set && typeof b.set === "object" ? b.set : {}; const bad = [];
    for (const [k, x] of Object.entries(set)) {
      if (K[k]) { const n = +x; if (x === null) delete c[k]; else if (Number.isFinite(n) && n >= K[k][0] && n <= K[k][1]) c[k] = n; else bad.push(k); }
      else if (k === "sv" || k === "off") { if (x) c[k] = 1; else delete c[k]; }
      else if (k === "dry") { if (Array.isArray(x)) { const L = x.filter(y => typeof y === "string" && /^[a-z]{2,6}$/.test(y)).slice(0, 30); if (L.length) c.dry = L; else delete c.dry; } else bad.push(k); }
      else bad.push(k);
    }
    if ("off" in b) { if (b.off) c.off = 1; else delete c.off; }
    if (bad.length) return J({ err: "bad", bad, range: K }, 400);
    if (b.set || b.clear || "off" in b) { await st.put("acfg", c); obj.acfg = c; obj.acfgT = now; c = Object.assign({}, c); const L = (await st.get("acfgl")) || []; await st.put("acfgl", [...L, { t: now, c }].slice(-30)); }
    return J({ ac: c, range: K, log: ((await st.get("acfgl")) || []).slice(-10) });
  }
  if (action === "omst") {   // 持ち主：動きの数字を見る（見るだけ）。{id} はその人について相手の画面が測った記録。{top:n} はランキング上位 n 人の平均（比べるため）
    const denied = await ownerError(b.code); if (denied) return denied;
    const avg = L => { const r = {}, c = {}; for (const e of L) for (const [k, v] of Object.entries((e && e.o) || {})) { r[k] = (r[k] || 0) + v; c[k] = (c[k] || 0) + 1; } for (const k in r) r[k] = Math.round(r[k] / c[k] * 1000) / 1000; return r; };
    if (b.top) { const n = Math.max(1, Math.min(50, b.top | 0)), lb = await lbGet(st, "lb:" + seaN(now)), ids = Object.entries(lb).sort((p, q) => q[1][0] - p[1][0]).slice(0, n);
      const out = []; for (const [id, v] of ids) { const L = (await st.get("ob:" + id)) || []; out.push({ id, rt: v[0], nm: v[1] || "", k: L.length, o: avg(L) }); } return J({ top: out }); }
    const id = String(b.id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20); if (id.length < 6) return J({ err: "bad" }, 400);
    const L = (await st.get("ob:" + id)) || []; return J({ id, k: L.length, avg: avg(L), list: L });
  }
  if (action === "omt") {   // 持ち主：1つのアカウントの試合の跡を探す（見るだけ・何も変えない）。「勝ったのにレートが上がらない」の問い合わせで、相手・結果・動いたレートを記録から確かめる
    const denied = await ownerError(b.code); if (denied) return denied;
    const id = String(b.id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20); if (id.length < 6) return J({ err: "bad" }, 400);
    // rd＝ふつうに決まった試合（勝った人・負けた人・動いたレート）／rf＝途中抜けで決まった試合と、決まらないまま残った試合／rm＝片方の結果だけ届いて待っているもの
    // rw＝その日に「だれがだれに何回勝ったか」（day を付ける。無ければ今日）／hs＝決まっていない試合の、最後の合図の点数／dqx＝ダブルスのランダムの試合
    const PFX = { rd: "rd:", rf: "rf:", rm: "rm:", rw: "rw:", hs: "hs:", dqx: "dqx:" }, sc = String(b.scan || ""), p0 = PFX[sc]; if (!p0) return J({ err: "bad" }, 400);
    const pfx = sc === "rw" ? "rw:" + (String(b.day || "").replace(/[^0-9-]/g, "").slice(0, 10) || jstDay(now)) + ":" : p0;
    const t0 = +b.t0 || 0, t1 = +b.t1 || 0, hit = []; let start = String(b.start || ""), n = 0, more = 0;   // t0〜t1（秒）を付けると、その間の記録だけ。1回で読むのは5000件まで、続きは next で
    for (let g = 0; g < 10; g++) {
      const m = await slowList(st, { prefix: pfx, startAfter: start || undefined, limit: 500 }); if (!m.size) break;
      for (const [k, v] of m) { start = k; n++; try {
        if (!k.includes(id) && !JSON.stringify(v).includes(id)) continue;
        const t = v && typeof v === "object" ? v.t | 0 : 0; if (t && ((t0 && t < t0) || (t1 && t > t1))) continue;
        hit.push({ k, v });
      } catch (e) {} }
      more = m.size === 500 ? 1 : 0; if (!more) break;
    }
    return J({ n, c: hit.length, hit: hit.slice(0, 300), next: more ? start : "" });
  }
  if (action === "bnlist" || action === "bnset" || action === "bndel") {   // 持ち主：ホームの帯の一覧・足す（同じ id なら入れ替え）・下げる。サーバーの入れ替えなしですぐ変わる（12/27）
    const denied = await ownerError(b.code); if (denied) return denied;
    const r = action === "bnset" ? await Bn.set(st, b.bn, BNS, now) : action === "bndel" ? await Bn.del(st, b.id, BNS, now) : { ok: 1 };
    return r.err ? J(r, 400) : J({ ...r, now, all: Bn.table(BNS, now) });
  }
  if (action === "msend" || action === "mlist" || action === "mdel" || action === "mtr") {
    const denied = await ownerError(b.code); if (denied) return denied;
    let ms = (await st.get("mails")) || [];
    if (action === "msend") {
      const cl = (v, n) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, "").trim().slice(0, n);
      const ti = cl(b.title, 40), bo = cl(b.body, 600); if (!ti || !bo) return J({ err: "bad" }, 400);
      const to = (Array.isArray(b.to) ? b.to : []).map(x => String(x).replace(/[^A-Za-z0-9]/g, "").slice(0, 20)).filter(Boolean).slice(0, 200);
      const m = { id: "m" + now.toString(36) + rnd(4, ID_A), t: now, ti, bo, g: Math.max(0, Math.min(1000, b.gem | 0)), bf: b.before ? 1 : 0 };
      if (to.length) m.to = to;
      const tr = mtrClean(b.tr); if (tr) m.tr = tr;
      ms.push(m); if (ms.length > 60) ms = ms.slice(-60); await st.put("mails", ms); MAILC.v = null;
      return J({ ok: 1, mail: m });
    }
    if (action === "mtr") { const m = ms.find(x => x.id === String(b.mid || "")); if (!m) return J({ err: "none" }, 404); const tr = mtrClean(b.tr); if (tr) m.tr = tr; else delete m.tr; await st.put("mails", ms); MAILC.v = null; return J({ ok: 1, mail: m }); }
    if (action === "mdel") { ms = ms.filter(m => m.id !== String(b.mid || "")); await st.put("mails", ms); MAILC.v = null; }
    return J({ mails: ms });
  }

  if (action === "idea" || action === "ileft" || action === "ifid" || action === "ideas" || action === "ipick" || action === "idel") {
    const clean = (v, n) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, "").trim().slice(0, n);
    const IDEA_END = Date.parse("2027-01-10T23:59:59+09:00") / 1000;   // 新キャラ案の締切。募集ページ（chara/）の END と同じ時刻
    const IDEA_R = 2, sentN = x => x.idr === IDEA_R ? x.idn | 0 : 0, roundOf = v => v.r | 0 || 1;   // 何回目の募集か。送れる数・件数・選んだ案は回ごとに分ける（1回目の案には r が無い）
    if (action === "ileft") {
      const hh = await sha(String(b.sec || "")), ac = await st.get("a:" + String(b.id || "").slice(0, 20));
      if (!signedIn(ac, hh)) return J({ err: "auth" }, 401);
      return J({ left: now > IDEA_END ? 0 : Math.max(0, 2 - sentN(ac)), fid: ac.ifid || "", closed: now > IDEA_END ? 1 : 0 });
    }
    if (action === "ifid") {   // 案を送った人のフレンドID（採用のプレゼントを届ける先）。あとからでも登録・変更できる
      const hh = await sha(String(b.sec || "")), ac = await st.get("a:" + String(b.id || "").slice(0, 20));
      if (!signedIn(ac, hh)) return J({ err: "auth" }, 401);
      const fid = String(b.fid || "").replace(/\D/g, ""); if (fid.length !== 8) return J({ err: "fid" }, 400);
      ac.ifid = fid; await st.put("a:" + ac.id, ac);
      if (ac.idn | 0) { const m = await st.list({ prefix: "idea:" }); /* 読んだ中身で書きかえるので、途中で一息つかない（間に消された案を古い中身で戻さない。12/18） */ for (const [k, v] of m) if (v.by === ac.id && v.fid !== fid) { v.fid = fid; await st.put(k, v); } }
      return J({ ok: 1, fid });
    }
    if (action === "idea") {
      if (now > IDEA_END) return J({ err: "closed" }, 410);   // 締切（12月14日 23:59 日本時間）を過ぎた案は受け付けない
      const nm = clean(b.nm, 20), look = clean(b.look, 200), ab = clean(b.ab, 900);
      if (!nm || !look || !ab) return J({ err: "empty" }, 400);
      const hh = await sha(String(b.sec || "")), ac = await st.get("a:" + String(b.id || "").slice(0, 20));
      if (!signedIn(ac, hh)) return J({ err: "auth" }, 401);
      if (ac.il && ac.il.nm === nm && now - ac.il.t < 300000) return J({ ok: 1, left: Math.max(0, 2 - sentN(ac)) });   // 同じ案の送り直し（返事が遅れて再送された）は1回分として扱う
      if (sentN(ac) >= 2) return J({ err: "max" }, 409);
      const ip = req.headers.get("CF-Connecting-IP") || "x", hk = "ir:" + ip + ":" + Math.floor(now / 3600), hn = (await st.get(hk)) | 0;
      if (hn >= 5) return J({ err: "limit" }, 429);
      const nk = "ideaN" + IDEA_R, n = (await st.get(nk)) | 0; if (n >= 5000) return J({ err: "full" }, 503);
      const id = (now.toString(36) + Math.random().toString(36).slice(2, 6));
      const fid = String(b.fid || "").replace(/\D/g, "").slice(0, 8); if (fid.length === 8) ac.ifid = fid;
      await st.put("idea:" + id, { id, r: IDEA_R, t: now, nm, look, ab, by: ac.id, fid: ac.ifid || "" }); await st.put(nk, n + 1); await st.put(hk, hn + 1);
      ac.idn = sentN(ac) + 1; ac.idr = IDEA_R; ac.il = { nm, t: now }; await st.put("a:" + ac.id, ac);
      return J({ ok: 1, left: 2 - ac.idn });
    }
    const denied = await ownerError(b.own, true); if (denied) return denied;
    const R = (b.r | 0) === 1 ? 1 : IDEA_R, pk = R === 1 ? "ipicks" : "ipicks" + R;   // r:1 … 1回目の案を見る（見るだけ。選び直しはできない）
    if (action === "ipick") { if (R !== IDEA_R) return J({ err: "old" }, 409); const ids = (Array.isArray(b.ids) ? b.ids : []).map(x => String(x).slice(0, 20)).slice(0, 10); await st.put(pk, ids); }
    if (action === "idel") { const id = String(b.id || "").slice(0, 20), x = await st.get("idea:" + id); if (x) { const nk = roundOf(x) === 1 ? "ideaN" : "ideaN" + roundOf(x); await st.delete("idea:" + id); await st.put(nk, Math.max(0, ((await st.get(nk)) | 0) - 1)); } }
    const m = await slowList(st, { prefix: "idea:" }), list = [...m.values()].filter(x => roundOf(x) === R).sort((x, y) => y.t - x.t);
    return J({ list, r: R, picks: (await st.get(pk)) || [] });
  }

  if (action === "nm_find") {   // 名前の前方一致で人をさがす。クランに入っているかも返す
    const q = pnNorm(b.q); if (q.length < 2) return J({ list: [] });
    const m = await st.list({ prefix: "pn:" + q, limit: 20 }), L = [];
    for (const v of m.values()) { const x = await st.get("a:" + v.id); if (!x) continue; let cl = null; if (x.cl) { const t = await st.get("cl:" + x.cl); if (t) cl = { id: t.id, n: t.n, em: t.em }; }
      L.push({ nm: v.nm, fid: v.fid, rt: x.rt || RT0, cl, ex: pnNorm(v.nm) === q ? 1 : 0 }); }
    L.sort((x, y) => y.ex - x.ex || y.rt - x.rt);
    return J({ list: L });
  }
  if (action === "new") {
    let id; do { id = rnd(10, ID_A); } while (await st.get("a:" + id));
    const sec = rnd(24, ID_A + "ABCDEFGHJKLMNPQRSTUVWXYZ");
    let a = { id, sh: await sha(sec), t: now, gem: WEL, spent: 0, wel: 1, subsIndexed: 1 };
    if (Xmas.active(now)) {
      a = await st.transaction(async tx => {
        const current = { ...a };
        await Xmas.daily(tx, current, now, env);
        await tx.put("a:" + id, current);
        return current;
      });
    } else await st.put("a:" + id, a);
    return J({ id, sec, ...view(a, now, CC), lunch: lunchView(null, now) });
  }
  if (action === "peek") {   // 引き継ぎの前に、つなぐ先のアカウントの中身（名前・レベル・レート）を見せる。新しい鍵は出さない
    const k = await hkCheck(st, b, now); if (k.res) return J(k.res[0], k.res[1]);
    const c = k.c;
    const t = await st.get("a:" + c.id); if (!t) return J({ err: "gone" }, 404);
    let pr = null; try { pr = t.p && t.p["ss-prof"] ? JSON.parse(t.p["ss-prof"]) : null; } catch (e) {}
    return J({ id: t.id, nm: t.nm || (pr && pr.name) || "", lv: (pr && pr.lv) | 0, rt: t.rt || RT0, gem: t.gem | 0, pt: t.pt | 0 });   // 12/15：レートの付いていないアカウントは、me と同じ最初の値で返す（0 で返すと、移す先の新しい端末（1000）の方が進んでいると見て「向きが逆になっていませんか？」が出ていた）
  }
  if (action === "v2res") { const c = (await st.get("v2c")) || { a: 0, b: 0 }, w = DBW.get(st); return J({ a: c.a, b: c.b, end: V2_END, done: now > V2_END ? 1 : 0, sv: SRV_VER, ...(w && w.size != null && { db: Math.round(w.f * 1000) / 1000, dbw: w.f >= DB_WARN ? 1 : 0, dbs: w.full ? 1 : 0 }) }); }   // db：置き場の大きさの割合（12/28、見回りが見る）
  if (action === "vtres") { const c = (await st.get("vtc")) || { y: 0, n: 0 }; return J({ y: c.y, n: c.n, end: VT_END, done: now > VT_END ? 1 : 0 }); }
  if (action === "gx") { const cred = await gCode(b.code, b.ver); return cred ? J({ cred }) : J({ err: "gbad" }, 401); }   // アプリの Google ログイン：合図を証明に換えて返す（つなぐのは gauth）
  if (action === "glogin") {
    const sub = await gSub(b.cred); if (!sub) return J({ err: "gbad" }, 401);
    const sec = rnd(24, ID_A + "ABCDEFGHJKLMNPQRSTUVWXYZ"), hash = await sha(sec);
    const id = await st.get("g:" + sub); if (!id) return J({ err: "none" }, 404);
    const a = await st.get("a:" + id); if (!a) return J({ err: "gone" }, 404);
    a.shs = [...(a.shs || []), hash].slice(-120); await st.put("a:" + a.id, a);
    return J({ id: a.id, sec, ...view(a, now, CC) });
  }
  if (action === "take") {
    const k = await hkCheck(st, b, now); if (k.res) return J(k.res[0], k.res[1]);
    const sec = rnd(24, ID_A + "ABCDEFGHJKLMNPQRSTUVWXYZ"), hash = await sha(sec);
    const code = k.code, c = await st.get("c:" + code);
    if (!c || c.id !== k.c.id || c.ph !== k.c.ph) return J({ err: "wrong" }, 401);
    const a = await st.get("a:" + c.id); if (!a) return J({ err: "gone" }, 404);
    a.shs = [...(a.shs || []), hash].slice(-120); if (a.code === code) delete a.code; await st.put("a:" + a.id, a);
    await st.delete("ct:" + code); await st.delete("c:" + code); await st.put("cu:" + code, { id: a.id, t: now });   // cu:＝使ったコードの印（30日だけ「もう使った」と答えるため。中身は持ち主の道具でだけ見る）   // 12/22：引き継ぎのコードは1回使ったら無効（前は合言葉を知っていれば何度でも、ほかの人の端末にも入れられた）。次に移す時は「コードを出す」で新しいコードになる
    return J({ id: a.id, sec, ...view(a, now, CC) });
  }
  if (action === "subwait") {   // 半額カードの照合待ちでも契約は開始済み。付与は従来どおり settle だけ。
    if (!env.STRIPE_WEBHOOK_SECRET || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
    if (!b.id || !b.sub) return J({ err: "bad" }, 400);
    const ok = await st.transaction(async tx => {
      const a = await tx.get("a:" + b.id);
      if (!a) return false;
      await rememberSub(tx, a, b.sub);
      await tx.put("a:" + a.id, a);
      return true;
    });
    return ok ? J({ ok: 1 }) : J({ err: "no account" }, 404);
  }
  if (action === "renew") {
    if (!env.STRIPE_WEBHOOK_SECRET || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
    const { sub, invoice, yen, paidAt } = b;
    if (!sub || !invoice || !Number.isSafeInteger(yen) || yen <= 0 || !Number.isSafeInteger(paidAt) || paidAt <= 0) return J({ err: "bad" }, 400);
    // 署名済みの請求書の実額を支払月（日本時間）に1回だけ加算。更新を上限で止めず、累計・特典・利用権は変更しない。
    const result = await st.transaction(async tx => {
      const id = await tx.get("s:" + sub);
      if (!id) return { skip: 1 };
      const key = "renew:" + invoice;
      if (await tx.get(key)) return { dup: 1 };
      const a = await tx.get("a:" + id);
      if (!a) return { skip: 1 };
      const month = jstMon(paidAt);
      a.mon = { ...a.mon, [month]: (a.mon?.[month] || 0) + yen };
      await tx.put(key, { sub, month, yen });
      await tx.put("a:" + id, a);
      return {};
    });
    return J({ ok: 1, ...result });
  }
  if (action === "credit") {
    // 中継の中（Stripe の知らせを確かめた側）からだけ。合図は知らせの署名の鍵
    if (!env.STRIPE_WEBHOOK_SECRET || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
    const id = String(b.id || ""), pass = b.pass;
    if (pass && !b.pay && !b.pack) {   // 契約の状態変更だけ。購入としては数えない
      if (!pass.sub) return J({ err: "bad" }, 400);
      if (await st.get("s:" + pass.sub) !== id) return J({ ok: 1, skip: 1 });
      await updateSub(st, pass);
      return J({ ok: 1 });
    }
    const pack = pass ? "pass" : b.pack;
    if (!b.ev || !Object.hasOwn(SS_PACKS, pack) || (pass ? !pass.sub || b.pack : SS_PACKS[pack].sub)) return J({ err: "bad" }, 400);
    const result = await settle(st, now, { id, key: b.ev, oldKey: b.oldEv, pack, pass, sea: !!b.sea, live: !!b.live, paidAt: b.paidAt });
    if (obj.biz && result.receipt) ingest(obj.biz.index, "e:" + b.ev, result.receipt);
    if (result.held) return J({ ok: 1, held: 1, why: result.err });   // 保留（上限・2回目のパスなど）は記録済み。Stripe に送り直させない（持ち主が確かめて返金する）
    if (result.err) return J(result, result.status);
    return J({ ok: 1, dup: result.dup });
  }
  if (action === "rfn") {   // 半額の値段を対象外の国のカードで払った → ジェムは渡さず保留。持ち主が確かめて返金する
    if (!env.STRIPE_WEBHOOK_SECRET || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
    const saved = await st.transaction(async tx => {
      const a = await tx.get("a:" + String(b.id || "")); if (!a) return false;
      const cc = String(b.cc || "?"), pack = String(b.pack || ""), ch = String(b.ch || "");
      const L = (await tx.get("seahold")) || [];
      if (ch && L.some(x => x.ch === ch && x.id === a.id)) return true;
      if (b.sub) await rememberSub(tx, a, b.sub);
      a.rfn = now;
      await appendPurchase(tx, a, { t: now, rf: cc, pack });
      await tx.put("a:" + a.id, a);
      L.push({ t: now, id: a.id, cc, pack, ch, sub: String(b.sub || ""), live: !!b.live });
      await tx.put("seahold", L.slice(-200));
      return true;
    });
    return saved ? J({ ok: 1 }) : J({ err: "no account" }, 404);
  }
  if (action === "ocll" || action === "ocln") {   // 持ち主：クランの一覧／クランの名前を運営が変える（不適切な名前の対応）
    const denied = await ownerError(b.code); if (denied) return denied;
    const I = (await st.get("clidx")) || {};
    if (action === "ocll") return J({ list: Object.entries(I).map(([id, v]) => ({ id, n: String(v[0] || ""), c: v[1] | 0, ng: ngBad(v[0]) ? 1 : 0 })).sort((x, y) => y.ng - x.ng || y.c - x.c) });
    const c = await st.get("cl:" + String(b.cid || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 12)); if (!c) return J({ err: "none" }, 404);
    const taken = n => Object.entries(I).some(([k, v]) => k !== c.id && String(v[0]).toLowerCase() === n.toLowerCase());
    let n = String(b.name || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 12);
    if (n) { if (n.length < 2 || ngBad(n)) return J({ err: "name" }, 400); if (taken(n)) return J({ err: "taken" }, 409); }
    else { do { n = "クラン" + rnd(4, "0123456789"); } while (taken(n)); }
    c.nfx = { t: now, old: c.n }; c.n = n; c.nt = 0; c.pin = { nm: "運営", m: CL_FIX_MSG, t: now };   // リーダーはすぐ付け直せる。クランの画面の上に運営からの知らせを出す
    await st.put("cl:" + c.id, c); if (I[c.id]) { I[c.id][0] = n; await st.put("clidx", I); }
    return J({ ok: 1, n });
  }
  if (action === "sqst") {   // ランク戦の組み合わせの様子（だれでも見られる。数だけ）：今日ときのう
    const o = {}; for (let i = 0; i < 2; i++) { const d = jstDay(now - i * 86400); o[d] = sqstAdd((await st.get("sqst:" + d)) || {}, SQSTM.get(st)?.day === d ? SQSTM.get(st).o : {}); }
    return J({ cfg: await sqCfg(st), wb: SQ_WB.slice(0, -1), db: SQ_DB.slice(0, -1), days: o });
  }
  if (action === "osqb") {   // 持ち主：ランク戦で組んでよいレート差を変える。{ set: { b0, s, cap, top, any, fw } } 変える項目だけ／{ old: 1 } 12/22 の前の動き／{ def: 1 } 始めの値。何もなければ見るだけ
    const denied = await ownerError(b.code); if (denied) return denied;
    let c = { ...await sqCfg(st) };
    if (b.old || b.def) c = { ...(b.old ? SQ_OLD : SQ_DEF) };
    else if (b.set) for (const [k, v] of Object.entries(b.set)) { const l = Object.hasOwn(SQ_LIM, k) && SQ_LIM[k]; if (!l || !Number.isInteger(v) || v < l[0] || v > l[1]) return J({ err: "bad" }, 400); c[k] = v; }
    if (b.old || b.def || b.set) { await st.put("sqCfg", c); SQCF.set(st, c); }
    return J({ ok: 1, cfg: c });
  }
  if (action === "orkc") {   // 持ち主（12/22）：今シーズンにランク戦をした人を、レート10ごとに数える（ランキングの部の線を決めるため）。見るだけ・何も書かない。数えた中身は人数だけで、名前や番号は入れない（next は続きを読むための目印）。{ start } から1000件ずつ。next が空になるまで呼び、足し合わせる
    const denied = await ownerError(b.code); if (denied) return denied;
    const sn = seaN(now), GM = [4, 9, 19, 49, 99, Infinity], one = () => ({ n: 0, act: 0, by: {}, byAct: {}, gm: GM.map(() => 0) }), o = { s: one(), d: one() };   // by＝全員、byAct＝直近7日に保存があった人、gm＝今シーズンの試合数（1〜4・5〜9・10〜19・20〜49・50〜99・100〜）
    let start = String(b.start || ""), read = 0, more = 0;
    for (let g = 0; g < 10; g++) {
      const m = await slowList(st, { prefix: "a:", startAfter: start || undefined, limit: 100 }); if (!m.size) { more = 0; break; }
      for (const [k, v] of m) { start = k; read++;
        if (!v || v.rs !== sn || v.ban) continue;
        for (const [K, rt, w, l] of [["s", v.rt, v.rw, v.rl], ["d", v.drt, v.drw, v.drl]]) {
          const c = (w | 0) + (l | 0); if (!c) continue;
          const x = o[K], q = Math.floor((+rt || RT0) / 10) * 10; x.n++; x.by[q] = (x.by[q] | 0) + 1; x.gm[GM.findIndex(y => c <= y)]++;
          if (now - (v.pt | 0) < 7 * 86400) { x.act++; x.byAct[q] = (x.byAct[q] | 0) + 1; }
        }
      }
      more = m.size === 100 ? 1 : 0; if (!more) break; await nap();
    }
    return J({ sea: sn, read, ...o, next: more ? start : "" });
  }
  if (action === "ocld") {   // 持ち主（12/21）：クランのリーダーを運営が付けかえる（まちがえて譲った時の戻し）。{ cid, fid（8けたのフレンド番号）, dry } dry なら見るだけ。前のリーダーは副リーダーにする
    const denied = await ownerError(b.code); if (denied) return denied;
    const c = await st.get("cl:" + String(b.cid || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 12)); if (!c || !Array.isArray(c.mem)) return J({ err: "none" }, 404);
    const mem = c.mem.map(x => ({ nm: x.nm, fid: x.fid, r: x.r, t: x.t })), ldl = c.ldl || [];
    const fid = String(b.fid || "").replace(/\D/g, ""), m = fid && c.mem.find(x => String(x.fid || "") === fid);
    if (b.dry || !fid) return J({ id: c.id, n: c.n, mem, ldl });
    if (!m) return J({ err: "notmem", mem }, 404);
    if (m.r === 2) return J({ ok: 1, same: 1, mem });
    const L0 = c.mem.filter(x => x.r === 2); for (const x of L0) x.r = 1; m.r = 2;
    (c.ldl = c.ldl || []).push({ t: now, f: L0[0] ? L0[0].id : "", to: m.id, own: 1 }); c.ldl = c.ldl.slice(-10);
    await st.put("cl:" + c.id, c);
    return J({ ok: 1, mem: c.mem.map(x => ({ nm: x.nm, fid: x.fid, r: x.r })) });
  }
  if (action === "obpu" || action === "odrs") {   // 持ち主（12/22）：obpu＝1人のパスの有料の状態を見る { id, dry }・このシーズンの有料にする { id, on: 1, why }／odrs＝消したアカウントの持ち物の控え（dela:）を、作り直したアカウントへ移す { from, to, dry, why }
    const denied = await ownerError(b.code); if (denied) return denied;
    const sn = seaN(now), clean = x => String(x || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20), ks = o => o && typeof o === "object" ? Object.keys(o).filter(k => o[k]).map(Number).sort((x, y) => x - y) : [];
    const look = t => { const pr = lgProf(t.p) || {}, bp = pr.bp && typeof pr.bp === "object" && pr.bp.s === sn ? pr.bp : null, tier = bp ? Math.min(50, Math.floor((bp.p | 0) / 150)) : 0, srv = t.bpc && t.bpc.s === sn ? { f: t.bpc.f || [], p: t.bpc.p || [] } : { f: [], p: [] }, cp = ks(bp && bp.cp);
      return { id: t.id, nm: t.nm || pr.name || "", fid: pr.fid || "", sn, bpu: t.bpu === sn ? 1 : 0, gem: t.gem | 0, tier, srv, cp, cf: ks(bp && bp.cf), canGem: [5, 10, 15, 20, 25, 30, 35, 40, 45].filter(x => x <= tier && !cp.includes(x) && !srv.p.includes(x)).length * 40 + (tier >= 50 && !cp.includes(50) && !srv.p.includes(50) ? 390 : 0) }; };   // canGem：有料にしたら、まだ受け取れる有料の列のジェム（端末の印かサーバーの印がある段は、画面で受け取れない）
    if (action === "obpu") {
      const id = clean(b.id);
      return st.transaction(async tx => {
        const t = await tx.get("a:" + id); if (!t) return J({ err: "none" }, 404);
        if (b.dry || !b.on) return J(look(t));
        if (t.bpu === sn) return J({ ok: 1, same: 1, ...look(t) });
        t.bpu = sn; (t.adj = t.adj || []).push({ t: now, bpu: sn, why: String(b.why || "").slice(0, 60) }); t.adj = t.adj.slice(-20);
        await tx.put("a:" + t.id, t); return J({ ok: 1, ...look(t) });
      });
    }
    const from = clean(b.from), to = clean(b.to);
    return st.transaction(async tx => {
      const d = await tx.get("dela:" + from); if (!d) return J({ err: "none" }, 404);
      const t = await tx.get("a:" + to); if (!t) return J({ err: "noto" }, 404);
      if (d.used) return J({ ok: 1, same: 1, used: d.used });
      const plan = { gem: d.gem | 0, gp: d.gp | 0, gy: d.gy | 0, ctk10: d.ctk10 | 0, bpu: d.bpu === sn && t.bpu !== sn ? 1 : 0, bpc: d.bpc && d.bpc.s === sn ? { f: d.bpc.f || [], p: d.bpc.p || [] } : null, gear: d.gear || {}, cos: d.cos || [], chars: d.chars || [], cht: d.cht | 0, gtk: d.gtk | 0, gtk10: d.gtk10 | 0, cgp: d.cgp | 0, titles: Array.isArray(d.titles) ? d.titles : [], spent: d.spent | 0, srGot: d.srGot ? 1 : 0, xg: d.xg ? 1 : 0 };
      if (b.dry) return J({ dry: 1, from: { t: d.t, nm: d.nm, fid: d.fid, spent: d.spent | 0, rest: d.rest || null }, plan, to: look(t) });   // rest（レート・月パスなど）は移さない。要る時は見て別の道具で
      paidInit(t); t.gem = (t.gem | 0) + plan.gem; if (plan.gp > 0) paidAdd(t, plan.gp, plan.gy); t.cht = (t.cht | 0) + plan.cht; t.gtk = (t.gtk | 0) + plan.gtk; t.gtk10 = (t.gtk10 | 0) + plan.gtk10; t.ctk10 = (t.ctk10 | 0) + plan.ctk10; t.cgp = Math.max(t.cgp | 0, plan.cgp); t.spent = (t.spent | 0) + plan.spent; if (plan.srGot) t.srGot = 1; if (plan.xg) t.xg = 1; for (const x of plan.titles) { try { await grantTitle(tx, t, x, titlesOn(env)); } catch (e) {} }   // cgp（衣装ガチャの天井）は大きい方。 有償の残りは先に今の分を数えてから足す（無償として数えられないように）
      if (plan.bpu) t.bpu = sn;
      if (plan.bpc) { if (!t.bpc || t.bpc.s !== sn) t.bpc = { s: sn, f: [], p: [] }; for (const r of ["f", "p"]) for (const x of plan.bpc[r]) if (!t.bpc[r].includes(x)) t.bpc[r].push(x); }   // 前に受け取った段は、受け取り済みにする（ジェムは gem に入っているので、二重にしない）
      t.gear = t.gear || {}; for (const [k, L] of Object.entries(plan.gear)) { if (!Array.isArray(L)) continue; const cur = Array.isArray(t.gear[k]) ? t.gear[k] : [], have = new Set(cur.map(String)); t.gear[k] = [...cur, ...L.filter(x => !have.has(String(x)))]; }
      t.cos = [...new Set([...(t.cos || []), ...plan.cos])]; t.chars = [...new Set([...(t.chars || []), ...plan.chars])];
      (t.adj = t.adj || []).push({ t: now, drs: from, gem: plan.gem, bpu: plan.bpu ? sn : 0, why: String(b.why || "").slice(0, 60) }); t.adj = t.adj.slice(-20);
      d.used = { t: now, to };
      await tx.put("a:" + t.id, t); await tx.put("dela:" + from, d);
      return J({ ok: 1, plan, to: look(t) });
    });
  }
  if (action === "clreps") {   // 持ち主：クランのチャットの通報の一覧
    const denied = await ownerError(b.code); if (denied) return denied;
    return J({ reps: (await st.get("clrep")) || [] });
  }
  if (action === "obusiness") {
    // 12/18 ひろとさん：経営分析は利用状況のパスワード（X-Pass）でも開ける。持ち主の合言葉（code）も今までどおり使える
    let denied;
    if (b?.code) denied = await ownerError(b.code);
    else { const s = await obj.passStatus(req); denied = s === 200 ? null : s === 429 ? J({ err: "wait" }, 429) : J({ err: "auth" }, 401); }
    return denied || business(obj, b, J, now);
  }
  if (action === "orlchk") { const denied = await ownerError(b.code); if (denied) return denied; return J({ ok: 1 }); }   // 持ち主の orl（rate の控え）の合言葉の確かめ
  if (action === "ort") {   // 持ち主：いくつものアカウントの今のレート・勝ち・負け・名前をまとめて見る（見るだけ・何も変えない。結果が届かなかった試合の補填の計算用）
    const denied = await ownerError(b.code); if (denied) return denied;
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(x => String(x || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20)).filter(Boolean).slice(0, 300), out = {};
    for (let i = 0; i < ids.length; i += 100) {
      const m = await st.get(ids.slice(i, i + 100).map(x => "a:" + x));
      for (const [k, t] of m) if (t) out[k.slice(2)] = [t.rt || RT0, t.rw | 0, t.rl | 0, t.nm || ""];
    }
    return J({ n: Object.keys(out).length, a: out });
  }
  if (action === "iaplist") {   // 持ち主：iPhone アプリの課金の一覧
    const denied = await ownerError(b.code); if (denied) return denied;
    return J({ list: (await st.get("iaplog")) || [], old: await iapOld(st), now });
  }
  if (action === "seaheld") {   // 持ち主：保留になった支払いの一覧
    const denied = await ownerError(b.code); if (denied) return denied;
    return J({ held: (await st.get("seahold")) || [] });
  }
  if (action === "bysub") {
    if (!env.STRIPE_WEBHOOK_SECRET || req.headers.get("X-In") !== env.STRIPE_WEBHOOK_SECRET) return J({ err: "forbidden" }, 403);
    if (b.pass && b.sub && b.pass.sub === b.sub) return J({ id: await updateSub(st, b.pass) });
    return J({ id: (await st.get("s:" + String(b.sub || ""))) || "" });
  }

  const tn = ["tnmk","tnls","tnget","tnjoin","tnleave","tnready","tnres","tnfix","tnstop","tnmine","tnwish"].includes(action);
  if (tn && (!b || typeof b !== "object")) return J({ err: "bad" }, 400);
  const official = action === "tnmk" && !!b.off;
  if (official) {
    const denied = await ownerError(b.code);
    if (denied) return denied;
  }
  // ここから下は本人（id と sec が合う）だけ
  const hh = await sha(String(b.sec || ""));   // 鍵の計算を先にする（アカウントを読んだ後に待ちが入ると、その間に別の処理が書いたレートなどを古い中身で上書きしてしまう）
  const accountKey = "a:" + String((tn && b.aid) || b.id || "").slice(0, 20);
  let a = await st.get(accountKey);
  // 外部の返事を待つ間に購入・連携解除・削除があり得る。保存前に本人確認もやり直す。
  const reloadAccount = async () => { a = await st.get(accountKey); return signedIn(a, hh); };
  // 旧アプリの adel は auth を削除成功として扱う。アカウントがない場合も端末のデータを残す。
  if (!signedIn(a, hh)) { await new Promise(r => setTimeout(r, 300)); return J({ err: action === "adel" ? "verify" : a && action === "me" && (a.outh || []).includes(hh) ? "out" : !a && action === "me" && (await st.get("dela:" + String(b.id || "").slice(0, 20)) || await st.get("del:" + String(b.id || "").slice(0, 20))) ? "gone" : "auth" }, 401); }   // gone（12/22）：このアカウントは削除ずみ（「別の端末に引き継がれました」と出さない）
  // 大会の賞金・預かりは台帳が正。ほかの処理の古い上書きで食い違っていたら、使う前にそろえる。ほかの操作の書き方は変えない。
  if (tn) {
    if (a.ban) return J({ err: "ban" }, 403);
    const result = await tournament(st, action, b, a, official, now, { ...tnDeps(env), minBv, valid: x => signedIn(x, hh) });
    return J(result, result.err ? 409 : 200);
  }
  if (a.ban && BAN_NO.has(action)) return J({ err: "ban" }, 403);   // 停止したアカウント（持ち主の oban）：保存・ランダム対戦のレート・ごほうびの受け取り・ガチャを受け付けない（読み込み・購入・アカウント削除はできる。削除の前に banMark で覚える）
  const put = async () => {
    await st.put("a:" + a.id, a);
    return J(view(a, now, CC));
  };
  const day = jstDay(now);

  if (now < GO_1219 && app && (b.av | 0) >= 7 && (action === "me" || action === "lunch")) {   // 審査用：12/19 より前にアプリ1.0.4で開いた人に、ランチボックスを1つだけ渡す（相手も1.0.4でないと箱がたまらないため。公開は 12/19 以降なので、審査する人だけ）
    const k = "lunch:" + a.id, l = (await st.get(k)) || { points: 0, earned: 0, opened: 0, rev: 0 };
    if (!l.rv) { l.rv = 1; l.earned = (l.earned | 0) + 1; l.rev = (l.rev | 0) + 1; await st.put(k, l); }
  }
  if (action === "lunch") return J({ lunch: lunchView(await st.get("lunch:" + a.id), now) });
  if (action === "cosga" && now < GO_1219 && env.SS_GO_EARLY !== "1" && !(app && (b.av | 0) >= 7)) return J({ err: "soon" }, 409);   // ランチボックスは 12/18 からブラウザ版でも使える（アプリ1.0.4と同じに。持ち主の判断）。衣装ガチャは 12/19 0:00 から   // アプリ1.0.4（版の番号7）からは、審査で確かめられるように先に使える（公開は 12/19 0:00 以降に手動で行う）   // 衣装ガチャとランチボックスは 12/19 0:00（日本時間）から。端末の時計を進めても先に使えないように
  if (["lunchStart", "lunchPlay", "lunchEnd", "lunchOpen"].includes(action)) {
    const result = await st.transaction(async tx => {
      const current = await tx.get(accountKey);
      if (!signedIn(current, hh) || current.ban) return { err: "auth" };
      if (action === "lunchOpen") {
        const result = await lunchOpen(tx, current, b.no, now, titlesOn(env));
        // 4色版は紫で演出が止まる。応答の表示色だけ、既存のジェム用の虹にする。
        if (result.gift?.color === "purple" && b.colors !== 5) result.gift = { ...result.gift, color: "rainbow" };
        return result;
      }
      if (action === "lunchStart") return lunchStart(tx, current.id, b, now);
      const r = await lunchResult(tx, current.id, b, now, action === "lunchPlay", titlesOn(env));
      if (action === "lunchEnd" && !r.wait) r.lunch = lunchView(await tx.get("lunch:" + current.id), now);
      return r;
    });
    return J(result, result.err ? 409 : 200);
  }
  if (action === "adel" || action === "passcheck") {
    if (action === "adel" && a.ban) { try { await banMark(st, a, 1, now); } catch (e) {} }   // 12/29：停止中でも消せる（規約・ストアの決まり）。消す前に番号・連携を覚えて、作り直しても停止が続くようにする
    const denied = () => J({ err: "pass", end: a.pass?.end | 0 }, 409);
    const pending = a.subsIndexed ? [] : await pendingSubs(env, a.id);
    if (!pending) return denied();
    const list = await st.transaction(async tx => {
      const current = await tx.get(accountKey);
      if (!signedIn(current, hh)) return null;
      await loadSubs(tx, current, pending);
      return subscriptions(current);
    });
    if (!list) return J({ err: "verify" }, 401);
    if (!await canDelete(env, list, now)) return denied();
    if (action === "passcheck") return J({ ok: 1 });

    // 確認中に他の端末で契約や再開がなかったか、本人と全契約を削除と同じ取引で再確認する。
    return st.transaction(async tx => {
      const a = await tx.get(accountKey);
      if (!signedIn(a, hh)) return J({ err: "verify" }, 401);
      if (JSON.stringify(subscriptions(a)) !== JSON.stringify(list)) return denied();
      if (a.cl) { const c = await tx.get("cl:" + a.cl); if (c && Array.isArray(c.mem)) { const me = c.mem.find(m => m.id === a.id); c.mem = c.mem.filter(m => m.id !== a.id);
        const I = (await tx.get("clidx")) || {};
        if (!c.mem.length) { await tx.delete("cl:" + c.id); await tx.delete("clc:" + c.id); delete I[c.id]; }
        else { if (me && me.r === 2) { const nx = c.mem.filter(m => m.r === 1).sort((x, y) => x.t - y.t)[0] || c.mem.slice().sort((x, y) => x.t - y.t)[0]; nx.r = 2; } await tx.put("cl:" + c.id, c); if (I[c.id]) I[c.id][1] = c.mem.length; }
        await tx.put("clidx", I); } }
      for (const k of ["lb:", "lbd:"]) { const lk = k + seaN(now), lb = await tx.get(lk); if (lb && lb[a.id]) { delete lb[a.id]; await tx.put(lk, lb); } }
      { const C = LBC.get(st); if (C && C.v && C.v[a.id]) { delete C.v[a.id]; lbDirty(st); } }   // メモリのランキングからも外す（あとで古い写しで書き戻さないように）
      if (a.titleKey) {
        await tx.delete("px:" + a.titleKey);
        await tx.delete("title:" + a.id);
      }
      const slot = "xm26:seat:" + a.id, room = await tx.get(slot);
      if (room) { await tx.delete("xm26:room:" + room); await tx.delete(slot); }
      if (a.code) await tx.delete("c:" + a.code);
      if ((a.spent | 0) > 0 || (a.log || []).length) await tx.put("del:" + a.id, { t: now, made: a.t || 0, spent: a.spent | 0, log: a.log || [] });
      { const pr = lgProf(a.p) || {};   // 12/22：持ち物の控えを30日だけ残す（本人が消すつもりでなかった時に、作り直したアカウントへ運営が odrs で移せるように）。名前と番号のほかは、ゲームの持ち物だけ
        await tx.put("dela:" + a.id, { t: now, nm: String(a.nm || pr.name || "").slice(0, 20), fid: String(pr.fid || ""), gem: a.gem | 0, gp: paidInit(a).gp | 0, gy: a.gy | 0, bpu: a.bpu || 0, bpc: a.bpc || null, gear: a.gear || null, cos: a.cos || [], chars: a.chars || [], cht: a.cht | 0, gtk: a.gtk | 0, gtk10: a.gtk10 | 0, ctk10: a.ctk10 | 0, cgp: a.cgp | 0, spent: a.spent | 0, titles: a.titles || [], srGot: a.srGot ? 1 : 0, xg: a.xg ? 1 : 0, rest: delaRest(a) });   // rest：上の項目以外の中身（鍵・引き継ぎコード・預けたプロフィールなどは除く）。odrs では自動で移さず、dry で見せて運営が判断する   // gp・gy：有償ジェムの残り（opaid の集計に使う）
        const cur = (await tx.get("delac")) || "", old = await tx.list({ prefix: "dela:", startAfter: cur || undefined, limit: 50 }); let last = "";   // 30日すぎた控えは、次の削除のついでに50件ずつ順に見て消す（見た位置 delac を覚えて、終わりまで来たら頭に戻る）
        for (const [k, v] of old) { last = k; if (k !== "dela:" + a.id && (!v || !(v.t > now - DELA_KEEP))) await tx.delete(k); }
        await tx.put("delac", old.size >= 50 ? last : ""); }
      if (a.g) await tx.delete("g:" + a.g);   // Google とのひもづけも消す
      if (a.ap) await tx.delete("ap:" + a.ap);   // Apple とのひもづけも消す
      for (const k of ["bk:", "pv:", "svy:", "rh:", "rht:", "lunch:", "lunchPlay:", "a:"]) await tx.delete(k + a.id);
      try { obj.ctx.waitUntil?.(rhStoreDel(obj.env, a.id).catch(() => {})); } catch (e) {}   // 新しい置き場のバトル履歴も消す（12/28）
      return J({ ok: 1 });
    });
  }

  // 試験環境でも日付を変えられるのは持ち主だけ。このアカウントのイベント時計に限定。
  if (action === "oxmas") {
    if (env.SS_TEST_NOW !== "1") return J({ err: "forbidden" }, 403);
    const denied = await ownerError(b.code, true);
    if (denied) return denied;
    const t = b.at;
    if (t !== null && (!Number.isInteger(t) || t < Xmas.START - 86400 || t > GEAR_DIRECT_END + 86400)) return J({ err: "bad" }, 400);
    return st.transaction(async tx => {
      const current = await tx.get(accountKey);
      if (!signedIn(current, hh)) return J({ err: "auth" }, 401);
      if (t === null) delete current.xmClock;
      else current.xmClock = { offset: t - now, until: now + 7200 };
      await tx.put(accountKey, current);
      return J({ ok: 1 });
    });
  }
  if (action === "xmstart" || action === "xmplay" || action === "xmfinish") {
    return st.transaction(async tx => {
      const current = await tx.get(accountKey);
      if (!signedIn(current, hh)) return J({ err: "auth" }, 401);
      if (current.ban) return J({ err: "ban" }, 403);
      const result = await Xmas.friend(tx, current, b, action, now, env);
      return J(result, result.err ? 409 : 200);
    });
  }

  // 最新の口座を取引の中で読み直して、必要な所だけ変える。読んでから書くまでの間に決まった試合・大会の結果を、古い写しで消さないため（12/23）
  const fresh = fn => st.transaction(async tx => {
    const cur = await tx.get(accountKey);
    if (!signedIn(cur, hh)) return null;
    if (await fn(cur, tx)) await tx.put(accountKey, cur);
    return cur;
  });
  if (!a.wel || season(a, now)) {
    a = await fresh(cur => {
      const first = !cur.wel;
      if (first) { cur.wel = 1; cur.gem = (cur.gem | 0) + WEL; }
      return season(cur, now) || first;
    });
    if (!a) return J({ err: "auth" }, 401);
  }
  const ranking = env.SS_RANK === "1", titles = titlesOn(env);
  const titleAction = () => Titles.manage(st,a.id,t => signedIn(t,hh),action,b,{
    now, sea:seaN(now), costumes:cosOf, roll:(tx,t) => Week.roll(tx,t,rankClock(now,env))
  });
  if (titles && Titles.actions.includes(action)) {
    const reply = await titleAction();
    return J(reply,reply.err === "auth" ? 403 : reply.err ? 400 : 200);
  }
  const rankApi = ranking && { profile: lgProf, gear: SS_GEAR, safe: ngSafe, char: profileChar, pk: pkOf, costume: a => costumeOf(a, now) };
  if (ranking && ["rk", "rkseen", "rkw"].includes(action)) {
    if (a.ban) return J({ err: "ban" }, 403);
    const data = await Week.read(st, action, b, a.id, rankClock(now,env), rankApi);
    return J(data, data.err === "none" ? 404 : data.err ? 400 : 200);
  }
  const checkBP = action === "me" || (action === "bpc" && b.row === "p") ||
    ((action === "iapchk" || action === "link") && String(b.pack || "") === "bp960");
  const sn = seaN(now);
  if ((checkBP && a.bpu !== sn && await hasBP(st, a, sn)) ||
      (action === "me" && a.spent >= SR_LINE && !a.srGot)) {
    // 復元時には本人と最新の購入記録を読み直す。残高・月の使用額・受取済みの段は変えない。
    a = await st.transaction(async tx => {
      const current = await tx.get(accountKey);
      if (!signedIn(current, hh)) return null;
      if (checkBP && await hasBP(tx, current, sn)) current.bpu = sn;
      if (action === "me") awardSR(current);
      await tx.put(accountKey, current);
      return current;
    });
    if (!a) return J({ err: "auth" }, 401);
  }
  // 12/18：パスの50段目をサーバーで受け取ったのに、端末で足す限定ラケットが写しに無い人がいた（端末側の受け取りが途中で止まった）。
  // サーバーが写し（ss-prof）に限定ラケットを足し、次に開いた時に端末に読み込ませる。シーズンごとに1回だけ
  if (action === "me" && a.bpu === sn && a.bpc && a.bpc.s === sn && (a.bpc.p || []).includes(50) && a.rkLim !== sn) {
    const r = await st.transaction(async tx => {
      const current = await tx.get(accountKey);
      if (!signedIn(current, hh)) return null;
      if (current.rkLim === sn) return current;
      let pr = null; try { pr = JSON.parse((current.p || {})["ss-prof"] || "null"); } catch (e) {}
      if (!pr || typeof pr !== "object") return current;   // 写しがまだ無い人は、写しが届いてから
      if (!pr.rk || typeof pr.rk !== "object") pr.rk = { own: { 0: 1 }, eq: 0 };
      if (!pr.rk.own || typeof pr.rk.own !== "object") pr.rk.own = { 0: 1 };
      if (!pr.rk.own[RK_LIM]) { pr.rk.own[RK_LIM] = 1; current.p = { ...current.p, "ss-prof": JSON.stringify(pr) }; current.pt = now; current.pd = "srv"; }
      current.rkLim = sn;
      await tx.put(accountKey, current);
      return current;
    });
    if (r) a = r;
  }
  if (action === "me") {
    // 旧アプリが別のアカウントを調べるだけの me（名前もフレンド番号もなし）は来場にしない。
    if ((!app || b.nm != null || b.fid != null) && Xmas.active(Xmas.clock(a, now, env))) {
      a = await st.transaction(async tx => {
        const current = await tx.get(accountKey);
        if (!signedIn(current, hh)) return null;
        if (await Xmas.daily(tx, current, now, env)) await tx.put(accountKey, current);
        return current;
      });
      if (!a) return J({ err: "auth" }, 401);
    }
    // 名前の登録・クラン戦の報酬：どちらも最新の口座に対して行う
    const regName = b.nm != null && !ngBad(String(b.nm)) ? String(b.nm).replace(/[<>&"'\n\r]/g, "").slice(0, 12) : null;
    let cg = 0;
    a = await fresh(async (cur, tx) => {
      const cr = cur.cwr; cg = await cwClaim(tx, cur, now);
      const named = regName != null && await pnReg(tx, cur, regName, b.fid);
      return cur.cwr !== cr || named;
    });
    if (!a) return J({ err: "auth" }, 401);
    const v = view(a, now, CC), c = CUR[CC]; v.lunch = lunchView(await st.get("lunch:" + a.id), now); if (cg) v.cwg = cg;
    { const f = String(b.fid || "").replace(/\D/g, "").slice(0, 8); if (f.length === 8) { const L = ((await st.get("cli:" + f)) || []).filter(x => now - x.t < 7 * 86400); if (L.length) v.cli = L.length; } }
    if (c && CC !== "JP") { const r = await fxGet(st, now); if (r && r[c]) v.fx = { c, r: r[c] }; }
    { const t = await st.get("rht:" + a.id); if (t && now - t < 30 * 86400) v.rht = t; }   // 預けたバトル履歴があれば、その時刻（ほかの端末が受け取る合図）
    if ((a.shs || []).length) v.md = 1;
    if (titles && !a.ban) {
      const info = await titleAction();
      if (info.err) return J(info,403);
      Object.assign(v,info);
    }   // 引き継ぎ・Googleログインで、ほかの端末にもつながったことがある（履歴を預ける合図）
    return J(v);
  }
  // ---- メール：自分あての一覧と、プレゼントの受け取り（1通につき1回）----
  if (action === "mail" || action === "mclaim") {
    if (!MAILC.v || now - MAILC.t > 60) { MAILC.v = (await st.get("mails")) || []; MAILC.t = now; }
    const fid = String(b.fid || "").replace(/\D/g, "").slice(0, 8);
    const mine0 = MAILC.v.filter(m => now - m.t < 30 * 86400 && (!m.bf || (a.t || 0) <= m.t) && (!m.to || m.to.includes(a.id) || (fid && m.to.includes(fid))));
    const sys = [];
    for (const m of SYSM) { if (m.t > now || now - m.t >= 30 * 86400) continue; if (m.fids && !(fid && m.fids.includes(fid))) continue; if (m.lst) { const L = await sysmList(st, m, now); if (!L || !L.ids.includes(a.id)) continue; } sys.push(m); }
    const mine = mine0.concat(sys).sort((x, y) => x.t - y.t);
    // 宛先の確認中に大会の預かり・返却・入賞があり得る。最新の残高と受取記録を一緒に更新する。
    const needsCorrection = x => fid && x.mc?.s_t1gem && !x.mcdx;
    if (action === "mclaim" || needsCorrection(a)) {
      const reply = await st.transaction(async tx => {
        const current = await tx.get(accountKey);
        if (!signedIn(current, hh)) return J({ err: "auth" }, 401);
        if (current.ban && BAN_NO.has(action)) return J({ err: "ban" }, 403);
        // お礼300ジェムの重複分は最初の口座を残し、ほかの口座で一度だけ引く。
        if (needsCorrection(current)) {
          const fk = "mcf2:s_t1gem", FM = (await tx.get(fk)) || {};
          if (!FM[fid]) { FM[fid] = current.id; await tx.put(fk, FM); }
          if (FM[fid] === current.id) current.mcdx = 1;
          else {
            const g0 = current.gem | 0;
            current.gem = Math.max(0, g0 - 300);
            paidClamp(current);
            current.mcdx = 2;
            current.adj = [...(current.adj || []), { t: now, gem: current.gem - g0, why: "お礼300ジェムの2回目の受け取りを引く" }].slice(-20);
          }
          await tx.put(accountKey, current);
        }
        if (action !== "mclaim") return;
        const m = mine.find(x => x.id === String(b.mid || ""));
        if (!m || !m.g) return J({ err: "none" }, 404);
        current.mc ||= {};
        const done = () => J({ err: "done", ...view(current, now, CC) }, 409);
        if (current.mc[m.id]) return done();
        current.mc[m.id] = 1;
        // フレンド番号あてのメールは同じ番号で1回だけ。
        if (m.fids) {
          const fk = "mcf2:" + m.id, FM = (await tx.get(fk)) || {};
          if (FM[fid] && FM[fid] !== current.id) {
            if (m.id === "s_t1gem") current.mcdx = 3;
            await tx.put(accountKey, current);
            return done();
          }
          FM[fid] = current.id;
          await tx.put(fk, FM);
        }
        current.gem = (current.gem | 0) + m.g;
        await tx.put(accountKey, current);
        return J({ ok: 1, got: m.g, ...view(current, now, CC) });
      });
      if (reply) return reply;
    }
    // 言語ごとの版があればそれを返す（その言語がなければ、日本語以外の人には英語版）
    const ln = String(b.ln || "ja").replace(/[^A-Za-z-]/g, "").slice(0, 8);
    const pk = m => { const t = m.tr && (m.tr[ln] || (ln !== "ja" && m.tr.en)); return t ? [t.ti, t.bo] : [m.ti, m.bo]; };
    return J({ mails: mine.slice(-30).reverse().map(m => { const [ti, bo] = pk(m); return { id: m.id, t: m.t, ti, bo, g: m.g | 0, got: (a.mc && a.mc[m.id]) ? 1 : 0 }; }) });
  }
  if (action === "vote2") {   // いつ調整するかの投票：1=なるべく早く、2=シーズンの終わりを待つ。締め切りまで変えられる
    if (now > V2_END) return J({ err: "done" }, 409);
    const games = (a.rw | 0) + (a.rl | 0) + (a.drw | 0) + (a.drl | 0), pr = (() => { try { return JSON.parse((a.p || {})["ss-prof"] || "{}"); } catch (e) { return {}; } })();
    if (!((a.t || now) < VT_START || games >= 5 || (pr.lv | 0) >= 5)) return J({ err: "new" }, 403);
    const v = (b.v | 0) === 2 ? 2 : 1, c = (await st.get("v2c")) || { a: 0, b: 0 };
    if (a.v2 === 1) c.a--; else if (a.v2 === 2) c.b--;
    if (v === 1) c.a++; else c.b++;
    let gift = 0; if (!a.v2g) { a.v2g = now; a.gem = (a.gem | 0) + 10; gift = 10; }   // 初めて投票した人にジェム10個（1人1回。票を変えてもふえない）
    a.v2 = v; await st.put("v2c", c); await st.put("a:" + a.id, a);
    return J({ ok: 1, a: c.a, b: c.b, v2: v, gift, gem: a.gem | 0 });
  }
  if (action === "bnv") {   // サーバーから出す帯の投票：v＝選んだ鍵の並び（1つ以上、max まで）。締め切りまで変えられる
    const x = bnAct(now).find(q => q.id === String(b.bid || "")); if (!x || !x.p) return J({ err: "done" }, 409);
    const games = (a.rw | 0) + (a.rl | 0) + (a.drw | 0) + (a.drl | 0), pr = (() => { try { return JSON.parse((a.p || {})["ss-prof"] || "{}"); } catch (e) { return {}; } })();
    if (!(games >= 5 || (pr.lv | 0) >= 5)) return J({ err: "new" }, 403);
    const keys = x.p.o.map(o => String(o[0])), max = x.p.max | 0 || 1;
    const v = [...new Set((Array.isArray(b.v) ? b.v : []).map(String))].filter(k => keys.includes(k));
    if (!v.length || v.length > max) return J({ err: "pick", max }, 400);
    const c = (await st.get("bnc:" + x.id)) || {}, old = (a.bn && a.bn[x.id]) || [];
    for (const k of old) if (c[k] > 0) c[k]--;
    for (const k of v) c[k] = (c[k] | 0) + 1;
    a.bn = Object.assign({}, a.bn || {}, { [x.id]: v }); await st.put("bnc:" + x.id, c); await st.put("a:" + a.id, a);
    return J({ ok: 1, my: v, c: x.p.show ? c : null });
  }
  if (action === "vote") {
    if (now > VT_END) return J({ err: "done" }, 409);
    const games = (a.rw | 0) + (a.rl | 0) + (a.drw | 0) + (a.drl | 0), pr = (() => { try { return JSON.parse((a.p || {})["ss-prof"] || "{}"); } catch (e) { return {}; } })();
    if (!((a.t || now) < VT_START || games >= 5 || (pr.lv | 0) >= 5)) return J({ err: "new" }, 403);
    const v = b.v ? 1 : 0, c = (await st.get("vtc")) || { y: 0, n: 0 };
    if (a.vt === 1) c.y--; else if (a.vt === 0) c.n--;
    if (v) c.y++; else c.n++;
    a.vt = v; await st.put("vtc", c); await st.put("a:" + a.id, a);
    return J({ ok: 1, y: c.y, n: c.n, vt: v });
  }
  if (action === "gauth" || action === "aauth") {   // Googleでログイン／Appleでサインイン（1つのボタン）：まだなら今のデータをつなぐ／ほかのデータがつながっていれば、それを渡す（force で今のデータにつなぎ直す）。どちらのデータも消さない
    const K = action === "aauth" ? "ap" : "g";
    const sub = K === "ap" ? await apSub(b.cred) : await gSub(b.cred); if (!sub) return J({ err: "gbad" }, 401);
    const sec = rnd(24, ID_A + "ABCDEFGHJKLMNPQRSTUVWXYZ"), hash = await sha(sec);
    if (!await reloadAccount()) return J({ err: "auth" }, 401);
    const cur = await st.get(K + ":" + sub);
    if (!cur || cur === a.id || b.force) {
      if (cur && cur !== a.id) { const o = await st.get("a:" + cur); if (o && o[K] === sub) { delete o[K]; await st.put("a:" + o.id, o); } }
      if (a[K] && a[K] !== sub) await st.delete(K + ":" + a[K]);
      await st.put(K + ":" + sub, a.id); a[K] = sub; await banCarry(st, a, "banx:" + K + ":" + sub, now); await st.put("a:" + a.id, a); return J({ linked: 1, same: cur === a.id ? 1 : 0, ...view(a, now, CC) });
    }
    const o = await st.get("a:" + cur); if (!o) { await st.put(K + ":" + sub, a.id); a[K] = sub; await banCarry(st, a, "banx:" + K + ":" + sub, now); await st.put("a:" + a.id, a); return J({ linked: 1, ...view(a, now, CC) }); }
    o.shs = [...(o.shs || []), hash].slice(-120); await st.put("a:" + o.id, o);
    return J({ load: 1, id: o.id, sec, ...view(o, now, CC) });
  }
  if (action === "glink") {
    const sub = await gSub(b.cred); if (!sub) return J({ err: "gbad" }, 401);
    if (!await reloadAccount()) return J({ err: "auth" }, 401);
    const cur = await st.get("g:" + sub); if (cur && cur !== a.id) return J({ err: "taken" }, 409);   // その Google アカウントは、ほかのデータにひもづいている
    if (a.g && a.g !== sub) await st.delete("g:" + a.g);
    await st.put("g:" + sub, a.id); a.g = sub; await banCarry(st, a, "banx:g:" + sub, now); await st.put("a:" + a.id, a); return J(view(a, now, CC));
  }
  // 試合ごとの保存済み印はアカウントと同じ取引で書く。別端末や再送で二重に加算しない。
  const rewardKey = typeof b.m === "string" && /^[a-zA-Z0-9]{8,24}$/.test(b.m) ? "matchSave:" + b.m + ":" + a.id : null;
  if (action === "matchReward") {
    if (!rewardKey || await st.get(rewardKey)) return J({ reward: 0 });
    return J(await matchReward(st, b.m, a.id));
  }
  if (action === "save") {
    if (b.m !== undefined) {
      const result = await matchReward(st, b.m, a.id);
      if (!result.reward) return J({ err: result.wait ? "wait" : "match" }, 409);
      if (await st.get(rewardKey)) return J({ ok: 1, mg: 1, pt: a.pt | 0 });
    }
    const saveAccount = async () => {
      return st.transaction(async tx => {
        if (rewardKey && await tx.get(rewardKey)) return J({ ok: 1, mg: 1 });
        // 初回・シーズンのジェムは保存前に記録済み。保存中の精算や報酬の受取印も
        // 残すため、最新の口座にプロフィール保存で更新する項目だけを反映する。
        const current = await tx.get(accountKey);
        if (!signedIn(current, hh)) return J({ err: "auth" }, 401);
        for (const key of ["p", "pt", "pd", "fidx", "gd", "gdl", "mcl", "wcl", "rkv", "rkc", "rkf"]) {   // rkv・rkc・rkf：称号で数えるラケットの控え（12/28）
          if (key in a) current[key] = a[key];
        }
        if (a.ban && !current.ban) { current.ban = a.ban; current.adj = a.adj; }   // 12/29：停止した人のフレンド番号で付いた停止（fidLink）
        await tx.put(accountKey, current);
        if (rewardKey) await tx.put(rewardKey, now);
      });
    };
    const p = saveFields(b.p); if (!p) return J({ err: "bad" }, 400);
    if (profBad(p["ss-prof"])) return J({ err: "bad" }, 400);   // 数の項目に配列・オブジェクトを入れたプロフィールは受け取らない（12/19。確かめを止めて増えすぎ止めを素通りできた）
    // 旧版の端末が送る土台や控えも同じ項目に限定する。
    if (a.p) { a.p = saveFields(a.p); profFix(a.p); }
    // 許可外の項目だけが届いたときに、空の保存で進行を消さない。
    if (!Object.keys(p).length) return J({ ok: 1, pt: a.pt | 0 });
    if (JSON.stringify(p).length > 32000) return J({ err: "too large" }, 413);
    const dv = String(b.dv || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16), bpt = +b.bpt || 0;
    // ---- 第2段階（12/13）：断らずに、増えた分を足し合わせる ----
    // 新しい版の端末は、土台（bs＝前にサーバーとそろえた中身）と番号（bq＝土台の番号、nq＝この保存の番号）を送ってくる。
    // 前の版の端末で「ほかの端末があとから保存していた」時は、サーバーに残っている控えから、その端末が最後に保存した中身を探して土台にする
    // （前は断っていた → その端末で増えたコインや持ち物が、ホームに戻って読み込み直した時に消えていた）
    const filteredBase = saveFields(b.bs);
    if (filteredBase && profBad(filteredBase["ss-prof"])) return J({ err: "bad" }, 400);
    const bs = filteredBase && JSON.stringify(filteredBase).length <= 32000 ? filteredBase : null, bq = Math.max(0, +b.bq || 0), nq = Math.max(0, +b.nq || 0);
    const isNew = !!(bs && nq && dv), behind = !!(dv && a.pt && a.pd && a.pd !== dv && !b.force && (!bpt || a.pt > bpt));
    let base = null, D = null; const dk = "dl:" + a.id + ":" + dv;
    if (isNew) {
      D = await st.get(dk);
      if (D?.p) D.p = saveFields(D.p);
      if (D?.top) D.top = saveFields(D.top);
      base = D && D.p && (D.s | 0) > bq ? D.p : bs; if (D && D.top && pAhead(D.top, base) && !pAhead(D.top, a.p)) base = D.top; }   // top がサーバーの今の中身より進んでいる（持ち主が減らした後など）時は使わない   // 前の保存の返事を端末が受け取れなかった（画面を閉じた時の保存など）：サーバーが受け取った方を土台にする（同じ分を2回足さない）
    // 2026-12-16：届いた土台が、この端末がもう送って足し終えた中身（top）より古い時は top を土台にする。同じ端末で2つのタブを開いたままだと、
    // 古いタブが古い中身を土台に書き、もう一方のタブの進みが保存のたびに足し直されて、試合数・レベル・パスのポイント・コインが何倍にもなっていた
    else if (behind && bpt) { try { base = saveFields(await verAt(st, a.id, bpt, dv)); } catch (e) { base = null; } }
    if (base) {
      let p3 = null; try { p3 = ssMerge3(a.p, p, base, (+b.fm | 0) >= 2, a.srGift); if (JSON.stringify(p3).length > 32000) p3 = null; } catch (e) { p3 = null; }
      if (p3) {
        let mc = null; try { mc = mcFix(a, p3, p, base, now); } catch (e) { mc = null; }   // ミッションの受け取りをサーバーが覚える・二度目の受け取りの分を引く（12/20）
        Xmas.reconcileCoins(a, p3, p, base);
        let cut = null; try { cut = await gdApply(st, a, p3, now); } catch (e) { await gdFail(st, a, now); return J({ err: "bad" }, 400); }   // ありえない増え方を止める（12/16）。確かめの途中で止まった時は、確かめていない中身を保存しない（12/19。前はそのまま保存していた）
        if (a.p && a.pd !== dv && !dbFull(st)) await st.put("pv:" + a.id, { p: a.p, pt: a.pt, pd: a.pd || "", t: now });   // 別の端末の保存と合わせる時は、1つ前を残す（戻せるように）
        try { const pr = JSON.parse(p3["ss-prof"] || "{}"); await fidLink(st, a, String(pr.fid || ""), now); } catch (e) {}
        a.p = p3; a.pt = now; a.pd = dv; const reply = await saveAccount(); if (reply) return reply;
        if (isNew) {   // top：この端末が送った中で、いちばん進んだ中身。ただしサーバーの中身（p3）に入りきっている物だけ（持ち主が減らした後の、増えたままの端末の中身は入れない）
          let top = D && D.top && !pAhead(D.top, p3) ? D.top : null; if (!pAhead(p, p3) && (!top || pAhead(p, top))) top = p;
          const nd = !D || (D.s | 0) < nq ? { s: nq, p, t: now } : Object.assign({}, D); if (top) nd.top = top; else delete nd.top;
          if (nd !== D) await st.put(dk, nd);
        }
        const nz = v => { try { return JSON.stringify(JSON.parse(v)); } catch (e) { return v; } };
        const mg = Object.keys(p3).some(k => p3[k] !== p[k] && nz(p3[k]) !== nz(p[k])) || Object.keys(p).some(k => p3[k] === undefined) ? 1 : 0;
        if (mg || !isNew) { try { const fk = "mgs:" + jstDay(now), f = (await st.get(fk)) || {}; if (isNew) f.m3 = (f.m3 | 0) + 1; else f.m3old = (f.m3old | 0) + 1; await st.put(fk, f); } catch (e) {} }   // 足し合わせた回数（日ごと）
        return J(Object.assign({ ok: 1, pt: now, mg, m3: 1 }, cut ? { cut } : {}, mc ? { mdup: mc } : {}));   // mdup：もう受け取りずみで引いたミッション {d: [毎日], w: [今週]}   // cut：増えすぎ止めで減らした所 {項目: [届いた増え, 通した増え]}（12/19。ゲームが「合わせました」ではなく本当の理由を出すため）
      }
    }
    // （土台が見つからなかった時だけ）ほかの端末が、この端末が最後に読み書きした後に保存していたら、古いデータでの上書きを断る（開きっぱなしのページが新しいデータを消していた）
    if (bpt && dv && a.pt && a.pt > bpt && a.pd && a.pd !== dv && !b.force) return J({ err: "stale", pt: a.pt }, 409);
    // 画面を閉じた瞬間の保存（古い版は bpt を送らない）が、別の端末の新しい保存を古いデータで上書きしていた：bpt なしで別の端末からの上書きは断る
    if (!bpt && a.pt && a.pd && a.pd !== dv && !b.force) return J({ err: "stale", pt: a.pt }, 409);
    // 別の端末のデータで上書きする時は、1つ前を残す（戻せるように）
    if (a.p && a.pd !== dv && !dbFull(st)) await st.put("pv:" + a.id, { p: a.p, pt: a.pt, pd: a.pd || "", t: now });
    try { const pr = JSON.parse(p["ss-prof"] || "{}"); await fidLink(st, a, String(pr.fid || ""), now); } catch (e) {}   // フレンドIDからプロフィールを開けるように
    if (a.p?.["ss-prof"] && !p["ss-prof"]) p["ss-prof"] = a.p["ss-prof"];
    let mg = { p, older: 0 }; try { mg = ssMerge(a.p, p); if (JSON.stringify(mg.p).length > 32000) mg = { p, older: 0 }; } catch (e) { mg = { p, older: 0 }; }   // 根絶の第1段階：古い保存でも進みは減らさない
    let cut = null; try { if (mg.p === p) mg = { p: Object.assign({}, p), older: mg.older }; try { mcFix(a, mg.p, p, null, now); } catch (e) {} Xmas.reconcileCoins(a, mg.p, p, null); cut = await gdApply(st, a, mg.p, now); } catch (e) { await gdFail(st, a, now); return J({ err: "bad" }, 400); }   // ありえない増え方を止める（12/16）。途中で止まった時は保存しない（12/19）
    if (mg.older) { try { const fk = "mgs:" + jstDay(now), f = (await st.get(fk)) || {}; f.older = (f.older | 0) + 1; await st.put(fk, f); } catch (e) {} }   // 古い保存が来て守った回数（日ごと）
    a.p = mg.p; a.pt = now; a.pd = dv; const reply = await saveAccount(); if (reply) return reply; const nz = v => { try { return JSON.stringify(JSON.parse(v)); } catch (e) { return v; } };   // 書き方のちがい（空白など）は同じとみなす
    return J(Object.assign({ ok: 1, pt: now, mg: Object.keys(mg.p).some(k => mg.p[k] !== p[k] && nz(mg.p[k]) !== nz(p[k])) ? 1 : 0 }, cut ? { cut } : {}));   // pd：どの端末が保存したか（自分の保存を読み込み直さないため）
  }
  if (action === "svy") {   // ゲーム内アンケート（現実のバドミントンとの違い）：1人1回
    return J({ err: "done" }, 409);   // 締め切り（2026-12-11）
    if (a.svy) return J({ err: "done" }, 409);
    const n5 = v => Math.max(0, Math.min(5, v | 0)), cl = (v, n) => String(v || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, n);
    const DIFF = ["front", "back", "recv", "foot", "shot", "reach", "serve", "none"];
    const r = { t: now, acc: a.id, nm: a.nm || "", rt: a.rt || RT0, g: (a.rw | 0) + (a.rl | 0), exp: Math.max(0, Math.min(3, b.exp | 0)), diff: (Array.isArray(b.diff) ? b.diff : []).filter(x => DIFF.includes(x)).slice(0, 8),
      rally: n5(b.rally), smash: n5(b.smash), front: n5(b.front), txt: cl(b.txt, 800), lang: cl(b.lang, 8), pc: b.pc ? 1 : 0 };
    await st.put("svy:" + a.id, r); a.svy = now; await st.put("a:" + a.id, a); return J({ ok: 1 });
  }
  if (action === "rpt") {   // 不具合の報告（ゲームの設定から）：アカウント・端末・版などを自動で付ける。1人1日3回まで
    const d = jstDay(now); if (!a.rpd || a.rpd.d !== d) a.rpd = { d, n: 0 }; if (a.rpd.n >= 3) return J({ err: "limit" }, 429);
    const txt = String(b.txt || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, 1000); if (txt.length < 2) return J({ err: "empty" }, 400);
    const inf = b.info && typeof b.info === "object" ? JSON.stringify(b.info).slice(0, 4000) : "";
    const img = reportImage(b.img);
    const id = now.toString(36) + Math.random().toString(36).slice(2, 6);
    if (img) await st.put("bugi:" + id, img);
    await st.put("bug:" + id, { id, t: now, acc: a.id, nm: a.nm || "", fid: String(b.fid || "").replace(/\D/g, "").slice(0, 8), txt, inf, img: img ? 1 : 0, s: "new" });
    a.rpd.n++; await st.put("a:" + a.id, a); return J({ ok: 1, left: 3 - a.rpd.n });
  }
  if (action === "prof") {   // ほかの人のプロフィール（フレンドID か プロフィールの鍵で）：名前・レベル・リーグ・レート・勝敗・キャラ・ビルド・クラン
    let id = titles && b.self === 1 ? a.id : "";
    if (/^\d{8}$/.test(String(b.fid || ""))) id = (await st.get("fx:" + b.fid)) || "";
    else if (/^[0-9a-f]{16}$/.test(String(b.pk || ""))) id = (await st.get("px:" + b.pk)) || "";
    const t = id ? await st.get("a:" + id) : null; if (!t) return J({ err: "none" }, 404);
    if (titles) season(t,now);
    let pr = {}; try { pr = JSON.parse((t.p && t.p["ss-prof"]) || "{}") || {}; } catch (e) {}
    // 標準品は 0。限定ラケット 100 は通常の抽選表に含めない。
    const gr = pr.gr || {};
    const eq = (kind, o) => {
      const id = typeof o?.eq === "string" || Number.isInteger(o?.eq) ? String(o.eq) : "";
      return Object.hasOwn(SS_GEAR[kind], id) || (kind === "rk" && (id === "100" || id === NewYear.RACKET)) ? id : "0";
    };
    const skill = Array.isArray(pr.tech) ? pr.tech[0] : "";
    let cl = null; if (t.cl) { const c = await st.get("cl:" + t.cl); if (c) cl = { n: c.n, em: c.em }; }
    const name = t.nm || pr.name;
    const base = { title: t.title || "", nm: ngSafe(typeof name === "string" ? name : ""), lv: pr.lv | 0, lp: pr.lp | 0, rt: t.rt || 0, rtx: peakOf(t, "rt"), drt: t.drt || RT0, drtx: peakOf(t, "drt"), rw: t.rw | 0, rl: t.rl | 0, ch: profileChar(pr.ch?.eq),
      rk: eq("rk", pr.rk), sh: eq("sh", gr.sh), gt: eq("gt", gr.gt), hd: eq("hd", gr.hd), tech: PROFILE_SKILLS.has(skill) ? skill : "", cl, me: t.id === a.id ? 1 : 0 };
    if (!titles) return J({ prof:base });
    const prof = { ...Titles.profile(t,base,jstWeek(now)), cs: costumeOf(t, now) };
    for (const k of ["s","d"]) {
      const board = k === "s" ? await lbGet(st,"lb:"+sn) : await st.get("lbd:"+sn);
      if (board?.[id]) prof.r[k].pos = Object.keys(board).sort((x,y) => board[y][0]-board[x][0]).indexOf(id)+1;
    }
    return J({ prof });
  }
  if (action === "urpt") {   // 対戦相手を通報する（試合の結果から）。1人1日10回まで。管理ページの「不具合の報告」に出す
    const d = jstDay(now); if (!a.urd || a.urd.d !== d) a.urd = { d, n: 0 }; if (a.urd.n >= 10) return J({ err: "limit" }, 429);
    const onm = String(b.onm || "").replace(/[\u0000-\u001f<>]/g, "").slice(0, 20), oid = String(b.oid || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20), why = String(b.why || "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, 300);
    if (!onm && !oid) return J({ err: "bad" }, 400);
    const rid = now.toString(36) + Math.random().toString(36).slice(2, 6);
    await st.put("bug:" + rid, { id: rid, t: now, acc: a.id, nm: a.nm || "", fid: "", txt: "【通報：対戦相手】「" + onm + "」" + (oid ? "（" + oid + "）" : "") + (why ? "：" + why : ""), inf: JSON.stringify({ kind: "op", oid, onm }), img: 0, s: "new" });
    a.urd.n++; await st.put("a:" + a.id, a); return J({ ok: 1 });
  }
  if (action === "bk") {   // ほかの端末のデータを読み込む前に、手元のデータを控えとして残す（あとで戻せるように）
    const p = saveFields(b.p); if (!p || !Object.keys(p).length || JSON.stringify(p).length > 32000) return J({ err: "bad" }, 400);
    if (dbFull(st)) return J({ err: "busy" }, 503);   // 置き場がいっぱい近い（12/28）
    await st.put("bk:" + a.id, { p, t: now, dv: String(b.dv || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16), why: String(b.why || "").slice(0, 20) }); return J({ ok: 1 });
  }
  // ---- バトル履歴の引き継ぎ：移す元の端末が、手元の履歴（最近50試合・gzipしてbase64）を預ける。同じアカウントのほかの端末が受け取って足す。30日で消える ----
  if (action === "rhput") {
    const d = String(b.d || ""); if (!d || d.length > 1250000 || !/^[A-Za-z0-9+/=]+$/.test(d)) return J({ err: "bad" }, 400);
    const t0 = (await st.get("rht:" + a.id)) || 0; if (now - t0 < 20) return J({ err: "wait" }, 429);
    const dv = String(b.dv || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16);
    // 12/28：中身は ss-v1-acct の外（ss-v1-rh:N、rhstore.js）に置く。ここには時刻 rht: だけ。前の置き場の分は消す（空きが戻る）
    try { await rhStorePut(obj.env, a.id, { t: now, d, n: Math.max(0, Math.min(60, b.n | 0)), dv }); } catch (e) { return J({ err: "busy" }, 503); }
    await st.put("rht:" + a.id, now); await st.delete("rh:" + a.id);
    return J({ ok: 1, t: now });
  }
  // 途中で抜けて負けになった試合の控えを受け取る（{} → 全部返して消す）／その試合はもう端末でランクを引いた（{m} → その1件を消す）
  if (action === "lqa") {
    const q = (Array.isArray(a.lq) ? a.lq : []).filter(x => x && x.m && now - x.t < 30 * 86400), mm = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24);
    if (mm) { const q2 = q.filter(x => x.m !== mm); if (q2.length !== (Array.isArray(a.lq) ? a.lq.length : 0)) { if (q2.length) a.lq = q2; else delete a.lq; await st.put("a:" + a.id, a); } return J({ ok: 1 }); }
    if (a.lq) { delete a.lq; await st.put("a:" + a.id, a); }
    return J({ ok: 1, q: q.map(x => x.m) });
  }
  if (action === "rhget") {
    let n = null; try { n = await rhStoreGet(obj.env, a.id); } catch (e) { return J({ err: "busy" }, 503); }
    if (n.res) return new Response(n.res.body, { headers: { ...h, "Content-Type": "application/json" } });   // 中身はここで解かずに流す
    const r = await st.get("rh:" + a.id); if (!r) return J({ none: 1 });   // 前の置き場（12/28 より前に預けた分）
    if (now - r.t > 30 * 86400) { await st.delete("rh:" + a.id); await st.delete("rht:" + a.id); return J({ none: 1 }); }
    return J({ t: r.t, d: r.d, n: r.n, dv: r.dv });
  }
  if (action === "code") {
    const pw = String(b.pw || ""); if (pw.length < 4 || pw.length > 32) return J({ err: "pw" }, 400);
    // 12/15：前は押すたびに新しいコードになり、前のコードは使えなくなった（メモした古いコードを入れて「違います」になる人がいた）。同じアカウントのコードは変えず、合言葉だけ新しくする
    const before = a.code, old = before ? await st.get("c:" + before) : null;
    let code = old && old.id === a.id ? before : "";
    if (!code) { do { code = rnd(10, CODE_A); } while (await st.get("c:" + code)); }
    const ph = await sha(code + ":" + hkPwN(pw));
    if (!await reloadAccount()) return J({ err: "auth" }, 401);
    const cur = await st.get("c:" + code);
    if (a.code !== before || (code === before ? cur?.id !== a.id || cur.ph !== old.ph : !!cur)) return J({ err: "changed" }, 409);
    await st.put("c:" + code, { id: a.id, ph, t: now, t0: cur?.t0 || cur?.t || now });
    await st.delete("ct:" + code);   // 本人が合言葉を決め直したら、合わなかった数も消す（忘れて止まった人が、決め直してすぐ進める）
    a.code = code; await st.put("a:" + a.id, a);
    return J({ code });
  }
  if (action === "lout") {   // 12/22：ほかの端末をすべてログアウトする（この端末の鍵だけ残す）。外した鍵で開くと me が err "out" を返し、その端末は手元のデータを消して初めからになる
    return st.transaction(async tx => {
      const cur = await tx.get(accountKey); if (!signedIn(cur, hh)) return J({ err: "auth" }, 401);
      const all = [...new Set([cur.sh, ...(cur.shs || [])].filter(Boolean))], gone = all.filter(x => x !== hh);
      cur.sh = hh; cur.shs = []; cur.outh = [...new Set([...(cur.outh || []), ...gone])].slice(-200); cur.loutT = now;
      if (cur.code) { await tx.delete("c:" + cur.code); await tx.delete("ct:" + cur.code); delete cur.code; }   // 出してあった引き継ぎコードも無効にする
      await tx.put(accountKey, cur); return J({ ok: 1, n: gone.length });
    });
  }
  if (action === "nm_set") {   // 名前を決める・変える：ほかの人が使っていたら断る
    const nm = String(b.nm || "").replace(/[<>&"'\n\r]/g, "").trim().slice(0, 12); if (!nm || ngBad(nm)) return J({ err: "name" }, 400);
    if (await pnTaken(st, a, nm)) return J({ err: "taken" }, 409);
    const done = await fresh(async (cur, tx) => { const ch = await pnReg(tx, cur, nm, b.fid); if (!ch && cur.nm === nm) return false; cur.nm = nm; return true; });
    if (!done) return J({ err: "auth" }, 401);
    return J({ ok: 1, nm });   // 名前も名簿も変わらない時は、アカウントを書き直さない（12/18）
  }
  if (action === "age") {
    if (a.age) return J(view(a, now, CC));
    if (!ageKnown(b.band)) return J({ err: "bad" }, 400);
    a.age = b.band; return put();
  }
  // adgo：広告を見る前に呼ぶ。今日の残りがあれば、この1回のための合い札（n）を渡す。見終わった知らせ（adssv）に同じ合い札が付いていた時だけ足す
  if (action === "adgo") {
    const n = a.ad && a.ad.d === day ? a.ad.n | 0 : 0;
    if (n >= AD_DAY) return J({ err: "limit", ...view(a, now, CC) }, 429);
    const r = crypto.getRandomValues(new Uint8Array(12)); a.adp = { n: [...r].map(x => x.toString(16).padStart(2, "0")).join(""), t: now };
    await st.put("a:" + a.id, a); return J({ ok: 1, n: a.adp.n, gem: a.gem | 0, ad: AD_DAY - n });
  }
  // ---- iPhone アプリの購入（Apple のアプリ内課金）----
  // iapchk：買う前に、年齢ごとの上限と「もう持っている」を確かめる（サイトの link と同じ決まり）
  if (action === "iapchk") {
    const pk = String(b.pack || ""), P = SS_PACKS[pk];
    if (!P || P.sub || !Object.values(SS_IAP).includes(pk)) return J({ err: "not ready" }, 503);
    if ((P.bpu && a.bpu === sn) || (P.one && !stCan(a))) return J({ err: "already" }, 409);
    if (!ageKnown(a.age)) return J({ err: "age" }, 400);
    const used = (a.mon && a.mon[jstMon(now)]) | 0;
    if (used + P.yen > LIMIT[a.age]) return J({ err: "limit", left: Math.max(0, LIMIT[a.age] - used) }, 403);
    return J({ ok: 1, appAccountToken: await iapToken(st, a.id) });
  }
  // iap：アプリから届いた購入の証明を確かめて、ジェム（またはパスのアップグレード）を付ける。同じ購入は 1 回だけ。足すだけで、ほかの中身は変えない
  if (action === "iap") {
    const t = await appleJws(b.jws, now);
    if (!t || t.bundleId !== IAP_BUNDLE) return J({ err: "verify" }, 400);
    const pk = SS_IAP[String(t.productId || "")], P = pk && SS_PACKS[pk], tid = String(t.transactionId || "");
    if (!P || !tid) return J({ err: "product" }, 400);
    if (t.revocationDate) return J({ err: "revoked" }, 400);
    if (t.environment !== "Production" && t.environment !== "Sandbox") return J({ err: "verify" }, 400);
    const sb = t.environment === "Sandbox";   // 審査・試し買いも付与し、印を残す。課金額には含めない
    const paidAt = Math.floor(t.purchaseDate / 1000);   // Apple が署名したミリ秒。端末からの申告は使わない。
    const result = await settle(st, now, { id: a.id, key: "iap:" + tid, pack: pk, tid, sb, live: !sb, hh, appAccountToken: t.appAccountToken, paidAt });
    if (obj.biz && result.receipt) ingest(obj.biz.index, "e:iap:" + tid, result.receipt);
    // 旧版は id があるだけで取引を終了する。別人・保留・照合失敗には付けない。
    if (result.err) return J(result, result.status);
    const A = result.a;
    if (result.dup || result.repaired) return J({ ...view(A, now, CC), iap: 1, dup: 1, repaired: result.repaired ? 1 : 0 });
    // 持ち主の「課金の一覧」ページ用の記録（新しい順ではなく、起きた順に足す。最新 500 件）。記録に失敗しても購入の処理には影響しない
    try {
      const L = (await st.get("iaplog")) || [];
      L.push({ t: now, pk, yen: P.yen, gem: P.gem, bpu: P.bpu ? 1 : 0, sb: sb ? 1 : 0, nm: String(A.nm || "").slice(0, 20), sf: String(t.storefront || "").slice(0, 3), pr: t.price != null ? +t.price || 0 : null, cur: String(t.currency || "").slice(0, 3) });
      const old = await st.get("iapold"), out = L.slice(0, -500);
      if (old && out.length) { for (const x of out) if (!x.sb) iapOldAdd(old, x.t, x.yen); await st.put("iapold", old); }
      await st.put("iaplog", L.slice(-500));
      // 持ち主のスマホへの通知（ntfy）。設定 IAP_NTFY_TOPIC がある時だけ。中身は品物と値段だけ（名前は載せない）
      if (env.IAP_NTFY_TOPIC) {
        const yen = n => "¥" + (n | 0).toLocaleString("en-US"), real = L.filter(x => !x.sb && jstMon(x.t) === jstMon(now)), om = old?.m?.[jstMon(now)] || [0, 0];
        const net = n => Math.floor(n * 0.85), msum = om[1] + real.reduce((v, x) => v + (x.yen | 0), 0);   // 手取りの目安：Apple の手数料 15%（App Store Small Business Program）を引いた額
        const w = fetch("https://ntfy.sh/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: String(env.IAP_NTFY_TOPIC).trim(),
          title: sb ? "テスト購入（お金は動いていません）" : "iPhone で課金がありました", tags: [sb ? "test_tube" : "moneybag"],
          message: (P.one ? "初心者パック" : P.bpu ? "バトルパスのアップグレード" : "ジェム" + P.gem + "個") + "　" + yen(P.yen) + (sb ? "" : "（手取り 約" + yen(net(P.yen)) + "）\n今月：" + (om[0] + real.length) + "件　" + yen(msum) + "（手取り 約" + yen(net(msum)) + "）"),
          click: "https://sausagesmash.com/sales/" }) }).catch(() => {});
        if (obj.ctx.waitUntil) obj.ctx.waitUntil(w);
      }
    } catch (e) {}
    return J({ ...view(A, now, CC), iap: 1 });
  }
  // ---- クラン：作る・探す・入る・一覧・チャット（クランの中身は cl:<番号>、一覧用の索引は clidx）----
  if (action.startsWith("cl_")) {
    const cs = (v, n) => String(v || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n);
    const nm = ngSafe(cs(b.nm, 12)) || "NONAME", myFid = String(b.fid || "").replace(/\D/g, "").slice(0, 8), ch = profileChar(b.ch);
    const emOk = e => { e = e || {}; const f = (v, n) => Math.abs(v | 0) % n; return { sh: f(e.sh, 6), pt: f(e.pt, 6), c1: f(e.c1, 12), c2: f(e.c2, 12), c3: e.c3 == null ? 9 : f(e.c3, 12), e: f(e.e, 24) }; };
    const CMAX = 30, COST = 30;
    const score = c => c.mem.map(m => m.rt | 0).sort((x, y) => y - x).slice(0, 10).reduce((t, x) => t + x, 0);
    const saveC = async c => {
      c.rs = score(c); await st.put("cl:" + c.id, c);
      const I = (await st.get("clidx")) || {}; I[c.id] = [c.n, c.mem.length, c.jm, c.em, c.rs, c.rq | 0]; await st.put("clidx", I);
    };
    const dropC = async c => { await st.delete("cl:" + c.id); await st.delete("clc:" + c.id); const I = (await st.get("clidx")) || {}; delete I[c.id]; await st.put("clidx", I); };
    // 12/15：不適切な名前のクラン（差別・下ネタ）を、運営が仮の名前に変える。1回だけ動く。名前がその時のままのクランだけ変える。
    // リーダーはすぐ付け直せる（nt を 0 にする）。クランの画面の上の「固定のお知らせ」に運営からの知らせを出す。
    const CL_FIX = { ziihytst: "ダウン症対策クラブ", utc5999f: "国枝の集い♿️", tm4a335b: "CFK|ショウガイズ", n93v9re4: "おっぱ部", ketmi7sd: "おっぱびー", "8tnpkrcd": "俺等ソーセージは勃ちあが", xbfdacfu: "Chimpのち◯こ", xmdqi3a8: "皆のおちん", "4soafu3e": "たくまのけつあな", "72b6uuem": "珍古", "2dqwbdvh": "MANMANのおまんまん", "32pfr6nr": "おまん国際空港", "9vstqbmi": "ガチイキゲーミング", "2e9fah39": "う⭕️こ", "8ktw8b3p": "よこちゅかチン棒軍", "3w5sq2zm": "長岡ポコチン", "5mk6vkyo": "小田原高校ポコチン部", fub6qpqe: "EDの一族", b2ipttnh: "tinzamu" };
    if (!(await st.get("clfix1"))) {
      await st.put("clfix1", now); const I = (await st.get("clidx")) || {}; let n9 = 0;
      for (const [id, old] of Object.entries(CL_FIX)) {
        const x = await st.get("cl:" + id); if (!x || x.n !== old) continue;
        let n; do { n = "クラン" + rnd(4, "0123456789"); } while (Object.values(I).some(v => v[0] === n));
        x.nfx = { t: now, old }; x.n = n; x.nt = 0; x.pin = { nm: "運営", m: CL_FIX_MSG, t: now };
        await st.put("cl:" + id, x); if (I[id]) I[id][0] = n; n9++;
      }
      if (n9) await st.put("clidx", I);
    }
    // 12/15：上の直しのうち2件は、不適切かどうかまだ決まっていないので元の名前に戻す。1回だけ動く。リーダーが自分で付け直した後なら触らない。
    if (!(await st.get("clfix2"))) {
      await st.put("clfix2", now); const I = (await st.get("clidx")) || {}; let n9 = 0;
      for (const [id, old] of Object.entries({ vvye9wu6: "ビッグバンペニバン", "7npkpo3s": "梅poisonトレポネー" })) {
        const x = await st.get("cl:" + id); if (!x || !x.nfx || x.nfx.old !== old || !/^クラン\d{4}$/.test(x.n)) continue;
        if (Object.entries(I).some(([k, v]) => k !== id && v[0] === old)) continue;
        x.n = old; delete x.nfx; if (x.pin && x.pin.nm === "運営" && x.pin.m === CL_FIX_MSG) delete x.pin;
        await st.put("cl:" + id, x); if (I[id]) I[id][0] = old; n9++;
      }
      if (n9) await st.put("clidx", I);
    }
    let c = a.cl ? await st.get("cl:" + a.cl) : null;
    if (a.cl && (!c || !c.mem.some(m => m.id === a.id))) { delete a.cl; c = null; await st.put("a:" + a.id, a); }
    const me = c ? c.mem.find(m => m.id === a.id) : null; let role = me ? me.r : -1;
    const out = (x, extra) => J({ ...(extra || {}), gem: a.gem | 0, clan: x ? {
      id: x.id, n: x.n, em: x.em, jm: x.jm, rs: x.rs | 0, ds: x.ds || "", ic: role >= 0.5 ? x.ic : "", r: role, rq: x.rq | 0, pin: x.pin || null,
      mem: x.mem.map(m => { const v = m.fid && PRES.get(m.fid); return { k: m.k, nm: m.nm, r: m.r, rt: m.rt | 0, ch: profileChar(m.ch), fid: m.fid || "", me: m.id === a.id ? 1 : 0, on: v && now - v[0] < 75 ? v[1] : "off", ls: m.id === a.id ? now : (m.ls | 0) || (m.t | 0) }; }),
      req: role >= 0.5 ? (x.req || []).map(q => ({ k: q.k, nm: q.nm, rt: q.rt | 0 })) : [],
    } : null });
    const mk = () => ({ id: a.id, k: rnd(6, ID_A), nm, r: 0, rt: a.rt || RT0, ch, fid: myFid, t: now });
    const invGet = async f => f.length === 8 ? ((await st.get("cli:" + f)) || []).filter(x => now - x.t < 7 * 86400) : [];
    // その人が本当にどこかのクランに入っているか（印 cl だけ残っていて名簿にいない時は、入っていない扱い）。cur＝いま手元にあるクラン（読み直さない）
    const inClan = async (t, cur) => { if (!t || !t.cl) return false; const oc = cur && cur.id === t.cl ? cur : await st.get("cl:" + t.cl); return !!oc && Array.isArray(oc.mem) && oc.mem.some(m => m.id === t.id); };
    // 前に出していた申請を、そのクランの申請の欄から外す（ほかのクランに入った・申請し直した時）。残っていると、承認を押しても入らず申請だけ消えていた
    const dropReq = async (cid, keep) => { if (!cid || cid === keep) return; const oc = await st.get("cl:" + cid); if (oc && (oc.req || []).some(q => q.id === a.id)) { oc.req = oc.req.filter(q => q.id !== a.id); await st.put("cl:" + oc.id, oc); } };
    if (action === "cl_me") {
      if (c && me && (me.nm !== nm || me.rt !== (a.rt || RT0) || me.ch !== ch || (myFid && me.fid !== myFid))) { me.nm = nm; me.rt = a.rt || RT0; me.ch = ch; if (myFid) me.fid = myFid; me.ls = now; await saveC(c); }
      else if (c && me && now - (me.ls | 0) > 900) { me.ls = now; await st.put("cl:" + c.id, c); }
      // 申請の欄の掃除（5分に1回まで）：もうほかのクランに入った人・アカウントを消した人・14日より前の申請を外す
      if (c && role >= 0.5 && (c.req || []).length && now - (c.rqT | 0) > 300) {
        const keep = []; for (const q of c.req) { if (now - q.t >= 14 * 86400) continue; const t = await st.get("a:" + q.id); if (!t || await inClan(t, c)) continue; keep.push(q); }
        c.rqT = now; c.req = keep; await st.put("cl:" + c.id, c);
      }
      let got = 0;
      { const cur = await fresh(async (x, tx) => { const cr = x.cwr; got = await cwClaim(tx, x, now); return x.cwr !== cr; }); if (!cur) return J({ err: "auth" }, 401); a = cur; }
      let war = null, wm = null, wk = null;
      if (c) {
        const WT = (await st.get("clk:" + clWkId(now) + ":" + c.id)) || {}; wk = {}; for (const m of c.mem) if (WT[m.id]) wk[m.k] = WT[m.id];
        const W = cwInfo(now); war = { nw: now, st: W.st, en: W.st + 2 * 86400, nx: W.st + 7 * 86400, on: W.on ? 1 : 0, cap: CW_CAP, gem: CW_GEM, min: CW_MIN };
        const P = W.on ? await cwPair(st, W.wk, now, 1) : ((await st.get("cwp:" + W.wk)) || {}), op = P[c.id];
        if (op) {
          const T = await cwTally(st, W.wk, c.id), O = await cwTally(st, W.wk, op[0]), oc = await st.get("cl:" + op[0]);
          war.op = { n: oc ? oc.n : op[1], em: oc ? oc.em : op[2], rs: oc ? oc.rs | 0 : op[3] }; war.s = cwSum(T); war.os = cwSum(O); war.p = cwCnt(T); war.op2 = cwCnt(O); war.w = cwRes(T, O);
          wm = {}; for (const m of c.mem) if (T[m.id]) wm[m.k] = T[m.id];
          war.my = a.cww && a.cww.wk === W.wk ? (a.cww.cid === c.id ? a.cww.n : -1) : 0;
          if (me && (me.t | 0) >= W.st) war.late = 1;   // 期間中に入ったので、今回の勝ちは数えられない（画面で知らせるための印）
        }
      }
      return out(c, { q: a.clq || "", war, wm, wk, cwg: got, inv: (await invGet(myFid)).filter(x => !c || x.cid !== c.id).map(x => ({ cid: x.cid, n: x.n, em: x.em, by: x.by, msg: x.msg || "" })) });
    }
    if (action === "cl_list") {
      const I = (await st.get("clidx")) || {}, q = cs(b.q, 12).toLowerCase();
      let L = Object.entries(I).map(([id, v]) => ({ id, n: v[0], c: v[1], jm: v[2], em: v[3], rs: v[4] | 0, rq: v[5] | 0 }));
      L.sort((x, y) => y.rs - x.rs || y.c - x.c);
      const my = c ? L.findIndex(x => x.id === c.id) + 1 : 0;
      if (b.rk) return J({ list: L.slice(0, 100).map((x, i) => ({ ...x, i: i + 1, me: c && x.id === c.id ? 1 : 0 })), n: L.length, my, mine: my > 100 ? { ...L[my - 1], i: my, me: 1 } : null });
      if (q) L = L.filter(x => x.n.toLowerCase().includes(q));
      return J({ list: L.slice(0, 50), n: L.length, my });
    }
    if (action === "cl_info") {   // クランの中身（入る前でも見られる）：紹介文・人数・スコア・順位・メンバー
      const t = await st.get("cl:" + String(b.cid || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 12)); if (!t) return J({ err: "none" }, 404);
      const I = (await st.get("clidx")) || {}, rk = Object.entries(I).sort((x, y) => (y[1][4] | 0) - (x[1][4] | 0) || (y[1][1] | 0) - (x[1][1] | 0)).findIndex(x => x[0] === t.id) + 1;
      return J({ info: { id: t.id, n: t.n, em: t.em, jm: t.jm, rs: t.rs | 0, ds: t.ds || "", rq: t.rq | 0, c: t.mem.length, rk, mine: c && c.id === t.id ? 1 : 0, t: t.t | 0,
        mem: (await Promise.all(t.mem.map(async m => ({ nm: m.nm, r: m.r, rt: m.rt | 0, ch: profileChar(m.ch), pk: m.id ? await pkOf(st, m.id) : "" })))).sort((x, y) => y.rt - x.rt) } });
    }
    if (action === "cl_new") {
      if (c) return J({ err: "in" }, 409);
      const n = cs(b.name, 12); if (n.length < 2 || ngBad(n) || /[◯○〇⭕]/.test(n)) return J({ err: "name" }, 400);   // 丸の伏せ字（ち◯こ など）は、クラン名では使えない
      const I = (await st.get("clidx")) || {}; if (Object.values(I).some(v => v[0].toLowerCase() === n.toLowerCase())) return J({ err: "taken" }, 409);
      if ((a.gem | 0) < COST) return J({ err: "gem", need: COST - (a.gem | 0) }, 402);
      let id; do { id = rnd(8, ID_A); } while (await st.get("cl:" + id));
      const m = mk(); m.r = 2;
      const ds = cs(b.ds, 100); if (ngBad(ds)) return J({ err: "ds" }, 400);
      c = { id, n, em: emOk(b.em), jm: Math.abs(b.jm | 0) % 3, ds, ic: rnd(6, CODE_A), mem: [m], req: [], t: now };
await dropReq(a.clq);
      a.gem -= COST; paidClamp(a); a.cl = id; delete a.clq; await st.put("a:" + a.id, a); await saveC(c);
      return J({ gem: a.gem | 0, clan: { id: c.id, n: c.n, em: c.em, jm: c.jm, rs: c.rs, ds: c.ds, ic: c.ic, r: 2, mem: [{ k: m.k, nm, r: 2, rt: m.rt, ch, fid: myFid, me: 1, on: "on" }], req: [] } });
    }
    if (action === "cl_join") {
      if (c && b.sw && b.inv && b.cid && String(b.cid) !== c.id) {   // 勧誘を受けて、いまのクランから移る
        const t0 = await st.get("cl:" + String(b.cid).slice(0, 12)); if (!t0) return J({ err: "none" }, 404);
        if (t0.mem.length >= CMAX) return J({ err: "full" }, 409);
        if (!(await invGet(myFid)).some(x => x.cid === t0.id)) return J({ err: "invite" }, 403);
        c.mem = c.mem.filter(m => m.id !== a.id); delete a.cl;
        if (!c.mem.length) await dropC(c); else { if (role === 2) { const nx = c.mem.filter(m => m.r === 1).sort((x, y) => x.t - y.t)[0] || c.mem.slice().sort((x, y) => x.t - y.t)[0]; nx.r = 2; } await saveC(c); }
        c = null;
      }
      if (c) return J({ err: "in" }, 409);
      let t = b.cid ? await st.get("cl:" + String(b.cid).slice(0, 12)) : null;
      const code = cs(b.ic, 8).toUpperCase();
      if (!t && code) { const I = (await st.get("clidx")) || {}; for (const id of Object.keys(I)) { const x = await st.get("cl:" + id); if (x && x.ic === code) { t = x; break; } } }
      if (!t) return J({ err: "none" }, 404);
      if (t.mem.some(m => m.id === a.id)) { await dropReq(a.clq, t.id); t.req = (t.req || []).filter(q => q.id !== a.id); a.cl = t.id; delete a.clq; await st.put("a:" + a.id, a); await saveC(t); c = t; return J({ ok: 1 }); }   // 名簿にはいるのに本人の印だけ消えていた時：そのまま入り直す
      if (t.mem.length >= CMAX) return J({ err: "full" }, 409);
      const IV = b.inv ? await invGet(myFid) : [], byInv = IV.some(x => x.cid === t.id);
      const byCode = (code && t.ic === code) || byInv;
      if (t.jm === 2 && !byCode) return J({ err: "invite" }, 403);
      if ((t.rq | 0) > (a.rt || RT0) && !byCode) return J({ err: "rq", rq: t.rq | 0 }, 403);
      if (t.jm === 1 && !byCode) {
        t.req = (t.req || []).filter(q => q.id !== a.id && now - q.t < 14 * 86400).slice(-29); t.req.push({ id: a.id, k: rnd(6, ID_A), nm, rt: a.rt || RT0, ch, fid: myFid, t: now });
        await dropReq(a.clq, t.id);   // 申請は1つだけ：前のクランへの申請は取り下げる
        await st.put("cl:" + t.id, t); a.clq = t.id; await st.put("a:" + a.id, a); return J({ req: 1 });
      }
await dropReq(a.clq, t.id);
      if (!t.mem.some(m => m.id === a.id)) t.mem.push(mk()); t.req = (t.req || []).filter(q => q.id !== a.id); a.cl = t.id; delete a.clq; await st.put("a:" + a.id, a); await saveC(t);
      if (myFid.length === 8) await st.delete("cli:" + myFid);
      c = t; return J({ ok: 1 });
    }
    if (action === "cl_invno") {   // 届いた招待を断る
      if (myFid.length !== 8) return J({ ok: 1 });
      const L = (await invGet(myFid)).filter(x => x.cid !== String(b.cid || "")); if (L.length) await st.put("cli:" + myFid, L); else await st.delete("cli:" + myFid);
      return J({ ok: 1 });
    }
    if (!c) return J({ err: "noclan" }, 404);
    if (action === "cl_inv") {   // フレンドIDあてに招待を送る（誰でも入れるクランは全員、そうでなければ幹部以上）
      if (c.jm !== 0 && role < 0.5) return J({ err: "role" }, 403);
      const to = String(b.to || "").replace(/\D/g, ""); if (to.length !== 8 || to === myFid) return J({ err: "fid" }, 400);
      if (c.mem.some(m => m.fid === to)) return J({ err: "in" }, 409);
      if (c.mem.length >= CMAX) return J({ err: "full" }, 409);
      if (a.civT && now - a.civT < 2) return J({ err: "fast" }, 429);
      a.civT = now; await st.put("a:" + a.id, a);
      const L = (await invGet(to)).filter(x => x.cid !== c.id).slice(-9); const msg = cs(b.msg, 60); L.push({ cid: c.id, n: c.n, em: c.em, by: nm, t: now, msg: ngBad(msg) ? "" : msg }); await st.put("cli:" + to, L);
      return J({ ok: 1 });
    }
    if (action === "cl_leave") {
      c.mem = c.mem.filter(m => m.id !== a.id); delete a.cl; await st.put("a:" + a.id, a);
      if (!c.mem.length) { await dropC(c); return J({ ok: 1 }); }
      if (role === 2) { const nx = c.mem.filter(m => m.r === 1).sort((x, y) => x.t - y.t)[0] || c.mem.slice().sort((x, y) => x.t - y.t)[0]; nx.r = 2; }
      await saveC(c); return J({ ok: 1 });
    }
    if (action === "cl_ok") {
      if (role < 0.5) return J({ err: "role" }, 403);
      const q = (c.req || []).find(x => x.k === String(b.k || "")); if (!q) return out(c);
      const t = await st.get("a:" + q.id), ghost = c.mem.some(m => m.id === q.id);   // ghost＝名簿にはいるのに、本人の印が消えている（入り直しの申請）
      // 承認できない理由を返す（前は何も言わずに申請だけ消えていた）：gone＝アカウントが無い／in＝もうほかのクランに入っている／full＝満員（申請は残す）
      let why = "";
      if (b.ok) { if (!t) why = "gone"; else if (!ghost && await inClan(t, c)) why = "in"; else if (!ghost && c.mem.length >= CMAX) why = "full"; }
      if (why === "full") return out(c, { why });
      c.req = c.req.filter(x => x !== q);
      if (b.ok && !why) { if (!ghost) c.mem.push({ id: q.id, k: q.k, nm: q.nm, r: 0, rt: q.rt, ch: q.ch, fid: q.fid, t: now }); t.cl = c.id; delete t.clq; await st.put("a:" + t.id, t); }
      else if (t && t.clq === c.id) { delete t.clq; await st.put("a:" + t.id, t); }
      await saveC(c); return out(c, why ? { why } : null);
    }
    if (action === "cl_kick" || action === "cl_role" || action === "cl_lead") {
      const m = c.mem.find(x => x.k === String(b.k || "")); if (!m || m.id === a.id) return out(c);
      if (action === "cl_lead") {   // リーダーを譲る：リーダーだけができる。譲った人は副リーダーになる
        if (role !== 2) return J({ err: "role" }, 403);
        m.r = 2; me.r = 1; role = 1;
        (c.ldl = c.ldl || []).push({ t: now, f: a.id, to: m.id }); c.ldl = c.ldl.slice(-10);   // 譲った記録（12/21）：まちがえて譲った人から頼まれた時に、いつ・だれからだれへかを確かめるため
        await saveC(c); return out(c);
      }
      if (action === "cl_kick") {
        if (role < 0.5 || m.r >= role) return J({ err: "role" }, 403);
        c.mem = c.mem.filter(x => x !== m); const t = await st.get("a:" + m.id); if (t && t.cl === c.id) { delete t.cl; await st.put("a:" + t.id, t); }
      } else {   // 役職：0 メンバー／0.5 幹部（5人まで）／1 副リーダー。副リーダーの任命と解任はリーダーだけ、幹部は副リーダー以上が決める
        const nr = +b.r === 1 ? 1 : +b.r === 0.5 ? 0.5 : 0;
        if (role < 1 || m.r >= role || nr >= role || ((nr === 1 || m.r === 1) && role !== 2)) return J({ err: "role" }, 403);
        if (nr === 0.5 && c.mem.filter(x => x !== m && x.r === 0.5).length >= 5) return J({ err: "kmax" }, 409);
        m.r = nr;
      }
      await saveC(c); return out(c);
    }
    if (action === "cl_set") {
      if (role !== 2) return J({ err: "role" }, 403);
      if (b.ds != null) { const ds = cs(b.ds, 100); if (ngBad(ds)) return J({ err: "ds" }, 400); c.ds = ds; }
      if (b.name != null && cs(b.name, 12) !== c.n) {   // クラン名を変える（リーダーだけ。名前の決まりは作るときと同じ。1日1回まで）
        const n = cs(b.name, 12); if (n.length < 2 || ngBad(n) || /[◯○〇⭕]/.test(n)) return J({ err: "name" }, 400);   // 丸の伏せ字（ち◯こ など）は、クラン名では使えない
        const I = (await st.get("clidx")) || {}; if (Object.entries(I).some(([k, v]) => k !== c.id && v[0].toLowerCase() === n.toLowerCase())) return J({ err: "taken" }, 409);
        if (c.nt && now - c.nt < 86400) return J({ err: "nwait", left: 86400 - (now - c.nt) }, 429);
        c.n = n; c.nt = now;
      }
      if (b.jm != null) c.jm = Math.abs(b.jm | 0) % 3; if (b.em) c.em = emOk(b.em);
      if (b.rq != null) c.rq = Math.max(0, Math.min(3000, Math.round((b.rq | 0) / 50) * 50));
      await saveC(c); return out(c);
    }
    if (action === "cl_say" || action === "cl_chat" || action === "cl_rep" || action === "cl_cx" || action === "cl_pin" || action === "cl_del") {
      let L = (await st.get("clc:" + c.id)) || [];
      if (action === "cl_say") {
        // 札：bs=シングルスの対戦、bd=ダブルスの対戦、pt=パーティ募集、st=定型文。押すと部屋・パーティに入れる
        let cd = null; const ck = b.c && String(b.c.k || "");
        if (ck === "bs" || ck === "bd") { const rm = String(b.c.rm || ""); if (!/^\d{4}$/.test(rm)) return J({ err: "bad" }, 400); cd = { k: ck, rm, f: myFid }; }
        else if (ck === "pt") { if (myFid.length !== 8) return J({ err: "fid" }, 400); cd = { k: "pt", f: myFid }; }
        else if (ck === "st") { const n = b.c.n | 0; if (n < 0 || n > 15) return J({ err: "bad" }, 400); cd = { k: "st", n }; }
        const t = cd ? "" : cs(b.m, 60); if (!cd && !t) return J({ err: "empty" }, 400);
        if (now - (a.cst | 0) < 2) return J({ err: "fast" }, 429);
        a.cst = now; await st.put("a:" + a.id, a);
        if (cd && cd.k !== "st") for (const x of L) if (x.k === me.k && x.c && x.c.k !== "st" && !x.c.x) x.c.x = 1;   // 前に出した札は閉じる
        const sq = Math.max(L.length ? L[L.length - 1].i : 0, (await st.get("clcn:" + c.id)) | 0) + 1; await st.put("clcn:" + c.id, sq);   // 消したあとも番号を使い回さない
        const e = { i: sq, t: now, k: me.k, nm, m: ngBad(t) ? "＊＊＊" : t }; if (cd) e.c = cd;
        L.push(e); L = L.slice(-100); await st.put("clc:" + c.id, L);
      }
      if (action === "cl_cx") {   // 自分の札を閉じる（試合が始まった・やめた）
        let ch = 0; for (const x of L) if (x.k === me.k && x.c && x.c.k !== "st" && !x.c.x) { x.c.x = b.go ? 2 : 1; ch = 1; }
        if (ch) await st.put("clc:" + c.id, L); return J({ ok: 1 });
      }
      if (action === "cl_del") {   // コメントを消す：自分のもの、または副リーダー以上
        const x = L.find(v => v.i === (b.i | 0)); if (!x) return J({ err: "none" }, 404);
        if (x.k !== me.k && role < 1) return J({ err: "role" }, 403);
        L = L.filter(v => v !== x); await st.put("clc:" + c.id, L);
        const D = ((await st.get("clcd:" + c.id)) || []).filter(v => now - v[1] < 1800).slice(-60); D.push([x.i, now]); await st.put("clcd:" + c.id, D);
        return J({ ok: 1 });
      }
      if (action === "cl_pin") {   // お知らせの固定（副リーダー以上）。i=0で外す
        if (role < 1) return J({ err: "role" }, 403);
        if (!(b.i | 0)) delete c.pin; else { const x = L.find(v => v.i === (b.i | 0)); if (!x || !x.m) return J({ err: "none" }, 404); c.pin = { nm: x.nm, m: x.m, t: now }; }
        await st.put("cl:" + c.id, c); return out(c);
      }
      if (action === "cl_rep") {
        const x = L.find(v => v.i === (b.i | 0)); if (!x) return J({ err: "none" }, 404);
        const R = (await st.get("clrep")) || []; R.push({ t: now, cid: c.id, cn: c.n, by: a.id, k: x.k, nm: x.nm, m: x.m, mt: x.t }); await st.put("clrep", R.slice(-300));
        const rid = now.toString(36) + Math.random().toString(36).slice(2, 6);   // 管理ページの「不具合の報告」にも出す（見回りで気づけるように）
        await st.put("bug:" + rid, { id: rid, t: now, acc: a.id, nm: a.nm || "", fid: "", txt: "【通報：クランのチャット】クラン「" + c.n + "」で「" + (x.nm || "") + "」が書いた：" + String(x.m || "（定型文・札）").slice(0, 200), inf: JSON.stringify({ kind: "chat", cid: c.id, k: x.k, i: x.i }), img: 0, s: "new" });
        return J({ ok: 1 });
      }
      const since = b.since | 0, DL = ((await st.get("clcd:" + c.id)) || []).filter(v => now - v[1] < 1800).map(v => v[0]);
      const NL = L.filter(x => x.i > since), UH = await Promise.all(NL.map(x => sha("u:" + x.k)));   // u＝書いた人の印（ブロック用。元の値は出さない）
      return J({ now, chat: NL.map((x, n) => ({ i: x.i, t: x.t, nm: x.nm, m: x.m, me: x.k === me.k ? 1 : 0, u: UH[n].slice(0, 12), ...(x.c ? { c: x.c } : {}) })), cx: L.filter(x => x.c && x.c.x && x.i <= since && now - x.t < 1200).map(x => [x.i, x.c.x]), del: DL });
    }
    return J({ err: "bad" }, 400);
  }
  // ---- ダブルスのランダムマッチ：1人でも2人組でも並べる。4人そろったら、レートの近い2チームで組む ----
  // ---- シングルスのランダムマッチ：サーバーの列に並び、サーバーが2人を組ませる（1.8秒ごとに呼ぶ） ----
  // レートの近い人を優先し、待つほど幅を広げる（12秒待ったら誰とでも）。組まれたら2人だけの部屋の番号を返す。先に知った側が部屋を作る
  // 回線の遅れを減らすため、同じ国の人を先に組む（12/19）。国がちがう人とは、どちらかが6秒待ってから組む。国はアクセス元から分かる分だけ（分からない人は今までどおり）
  if (["sq", "dq"].includes(action) && !b.x && !b.q) {
    const active = await st.get("refActive:" + a.id);
    if (active && now - active.t <= 10900) return J({ w: 0 });
  }
  if (action === "refFallback") {
    const m = b.m;
    if (typeof m !== "string" || !matchPattern.test(m)) return J({ err: "bad" }, 400);
    const room = await st.get("refRoom:" + m.slice(0, 10));
    if (!room?.teams.flat().includes(a.id) || a.ban) return J({ err: "ref" }, 403);
    if (now - room.t < 10) return J({ wait: 1 });
    const prior = await st.get("refMatch:" + m);
    if (prior?.result) return J(prior.legacy ? prior.result[a.id] : { legacy: false });
    const teams = await refJoin(st, m, a.id, b.sec, now);
    if (!teams) return J({ err: "ref" }, 409);
    const ref = env.TOPIC.get(env.TOPIC.idFromName("ss-v1-ref:" + m));
    if (!await ref.refFallback(m, teams)) return J({ legacy: false });
    const result = await refSettle(st, m, [0, 0], { legacy: true }, env, now);
    return J(result[a.id]);
  }
  if (["rstart", "rff", "rate", "rate2", "dqff"].includes(action)) {
    const dbl = action === "rate2" || action === "dqff";
    const rn = Math.max(0, Math.min(30, b.n | 0));
    const m = dbl ? String(b.code || "").replace(/[^a-z0-9]/g, "").slice(0, 12) + (rn ? "r" + rn : "")
      : String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24);
    const code = m.slice(0, 10);
    const room = /^[sq][a-z0-9]{9}$/.test(code) && await st.get("refRoom:" + code);
    if (room) {
      const ids = room.teams.flat();
      if (!(await st.get("refMatch:" + m))?.legacy || !ids.includes(a.id) || dbl !== (ids.length === 4) ||
          (!dbl && action !== "rff" && (b.solo || b.op !== ids.find(i => i !== a.id)))) return J({ err: "ref" }, 409);
    }
  }
  if (action === "sq") {
    if (b.x) { const q = SQ.get(a.id); SQ.delete(a.id); SQM.delete(a.id); if (q && !q.cs) { await sqstPut(st, now, "s", [now - q.t0], null); } return J({ ok: 1 }); }
    // 組まれた相手が、まだ知らせを受け取りに来ていないか（12/13）。部屋を作って待つ側が聞く。6秒たっても受け取りに来ない相手は、もういない（探すのをやめた・閉じた）ので、
    // 待つ側は20秒待たずに並び直せる。q＝組まれた時の番号
    if (b.q) { const qc = String(b.q).replace(/[^a-z0-9]/g, "").slice(0, 12); for (const [k, v] of SQM) if (v.code === qc) { if (now - v.t >= 6) { SQM.delete(k); return J({ gone: 1 }); } return J({ wait: 1 }); } return J({ ok: 1 }); }
    if (a.ban) { SQ.delete(a.id); SQM.delete(a.id); return J({ err: "ban" }, 403); }   // 1/1：停止中の人は列に並べない・組まない（前は BAN_NO に sq が無く、停止の後もランダム対戦に出られた。並ぶのをやめる b.x と、組まれた相手を聞く b.q は通す）
    if ((b.v | 0) < 2) return J({ err: "old" }, 426);   // 対戦中の合図と点数を送らない古い版は、新しい版と当てない（古い版どうしは今までの方法で当たる）
    if ((b.bv | 0) < minBv) return J({ err: "old" });   // 調整前の古い版はランダム対戦に入れない（SQ_MIN_BV）
    const cs = b.cs === 1;
    if (!cs && (b.bv | 0) > 0 && (lgProf(a.p)?.lv | 0) < 5) return J({ err: "lv" });   // 12/20：カジュアルを知らない古い版（bv を送らない）は、今までどおりレベルで断らない
    const cf = await sqCfg(st);   // 列に並ぶ前に読む（並んだ後に待つと、その間にほかの人と組まれて二重になる）
    for (const [k, v] of SQM) if (now - v.t > 60) SQM.delete(k);
    for (const [k, v] of SQT) if (now - v.t > 40) SQT.delete(k);
    const sbv = Math.max(0, Math.min(99, b.bv | 0));   // ゲームの調整の版（12/19〜。送らない古い版は 0）
    const got = SQM.get(a.id); if (got) SQM.delete(a.id);
    if (got && got.cs === cs && (got.bv | 0) === sbv) { SQB.set(a.id, now); return J({ m: { code: got.code, host: got.host, ref: got.ref } }); }   // 組まれた時と版・種類がちがうなら渡さない
    if (sqBusy(a.id, now)) { SQ.delete(a.id); return J({ w: waiting(SQ, cs) }); }   // 組まれた直後・対戦中の人は、列に並べず組まない（探している画面のまま待つ）
    for (const [k, v] of SQ) if (now - v.t > 8) SQ.delete(k);
    const prev = SQT.get(a.id), t0 = prev?.cs === cs ? prev.t0 : now; SQT.set(a.id, { t0, t: now, cs });
    const me = { id: a.id, ref: b.ref === 1, rt: a.rt || RT0, t: now, t0, cc: CC, cs, bv: sbv }; SQ.set(a.id, me);   // bv＝ゲームの調整の版。球の動きがちがう版どうしは組まない
    const cand = [];
    for (const v of SQ.values()) { if (v.id === a.id || v.cs !== cs || sqBusy(v.id, now)) continue; if (now - v.t > 5) continue; if ((v.bv | 0) !== me.bv) continue;   // 5秒より前から問い合わせの無い人（1.8秒おきに来るはず）は、もういない見込み：組ませない（12/13。前は8秒残っていて、いない人と組まれると20秒待たされた）
      const w = Math.max(now - me.t0, now - v.t0), d = Math.abs(v.rt - me.rt); if (d > rtBand(w, cs, Math.min(v.rt, me.rt), cf)) continue;
      const far = me.cc && v.cc && me.cc !== v.cc ? 1 : 0; if (far && w < (cs ? SQ_FAR_WAIT : cf.fw)) continue; cand.push([d, v, w, far]); }
    cand.sort((x, y) => x[3] - y[3] || x[0] - y[0]);
    const best = cand[0] || null;
    if (best) {
      const o = best[1], code = "s" + rnd(9, ID_A).toLowerCase();
      SQ.delete(a.id); SQ.delete(o.id); SQT.delete(a.id); SQT.delete(o.id);
      if (SQB.size > 4000) { for (const [k, t] of SQB) if (now - t > 60) SQB.delete(k); }
      SQB.set(a.id, now); SQB.set(o.id, now);
      const ref = REF_ON(env) && !cs && me.ref && o.ref ? 1 : undefined;   // カジュアルは審判を通さない（審判の決め方はランク戦のレート計算なので）
      if (ref) await st.put("refRoom:" + code, { teams: [[a.id], [o.id]], t: now });
      await st.transaction(async tx => {
        await tx.put("sqLast:" + a.id, { code, cs, t: now, op: o.id });
        await tx.put("sqLast:" + o.id, { code, cs, t: now, op: a.id });
      });
      SQM.set(o.id, { code, host: 0, t: now, cs, bv: me.bv, ref });
      if (!cs) await sqstPut(st, now, cf.top && Math.min(me.rt, o.rt) >= cf.top ? "t" : "s", [now - me.t0, now - o.t0], best[0]);
      // 12/30：国がちがう相手と組んだ数（sf＝ランク戦・cf＝カジュアル）とカジュアルの組んだ数（c）も数える。「ランク戦だけラグい」の声＝ランク戦はレート差の幅がせまく、6秒待つと国ちがいの相手と組むので、それが多いかを見る
      if (best[3]) await sqstPut(st, now, cs ? "cf" : "sf", [now - me.t0, now - o.t0], best[0]);
      if (cs) await sqstPut(st, now, "c", [now - me.t0, now - o.t0], best[0]);
      return J({ m: { code, host: 1, ref } });
    }
    return J({ w: waiting(SQ, cs) });
  }
  if (action === "dq") {
    const g = String(b.g || a.id).replace(/[^A-Za-z0-9]/g, "").slice(0, 20) || a.id, gn = b.gn === 2 ? 2 : 1;
    const nmq = ngSafe(String(b.nm || "").replace(/[<>&"'\n\r]/g, "").slice(0, 12)) || "NONAME";
    if (b.x) { DQ.delete(a.id); DQM.delete(a.id); return J({ ok: 1 }); }
    // 組まれた4人のうち、まだ知らせを受け取りに来ていない人がいるか（12/13）。6秒たっても来ない人がいれば、そろわないので、待たずに並び直せる
    if (b.q) { const qc = String(b.q).replace(/[^a-z0-9]/g, "").slice(0, 12); let n = 0, old = 0; for (const v of DQM.values()) if (v.code === qc) { n++; if (now - v.t >= 6) old++; } return J(old ? { gone: old } : n ? { wait: 1 } : { ok: 1 }); }
    if (a.ban) { DQ.delete(a.id); DQM.delete(a.id); return J({ err: "ban" }, 403); }   // 1/1：停止中の人はダブルスの列にも並べない・組まない
    if ((b.bv | 0) < minBv) return J({ err: "old" });   // 調整前の古い版はランダム対戦に入れない（SQ_MIN_BV）
    const cs = b.cs === 1;
    if (!cs && (b.bv | 0) > 0 && (lgProf(a.p)?.lv | 0) < 5) return J({ err: "lv" });   // 12/20：カジュアルを知らない古い版（bv を送らない）は、今までどおりレベルで断らない
    for (const [k, v] of DQM) if (now - v.t > 90) DQM.delete(k);
    const bv = Math.max(0, Math.min(99, b.bv | 0));   // ゲームの調整の版（12/19〜。送らない古い版は 0）。ちがう版どうしは同じ試合に入れない
    const cf = await sqCfg(st);   // 列に並ぶ前に読む
    const got = DQM.get(a.id); if (got) DQM.delete(a.id);
    if (got?.cs === cs && (got.bv | 0) === bv) { return J({ m: got.match }); }   // 組まれた時と版・種類がちがうなら渡さない
    for (const [k, v] of DQ) if (now - v.t > 8) DQ.delete(k);
    const prev = DQ.get(a.id);
    DQ.set(a.id, { id: a.id, ref: b.ref === 1, g, gn, bv, rt: a.drt || RT0, nm: nmq, t: now, cs, t0: prev?.cs === cs && prev.g === g ? prev.t0 : now });
    for (const v of DQ.values()) if (v.g === g && v.id !== a.id && now - v.t <= 5 && (v.bv | 0) !== bv) { DQ.delete(a.id); return J({ err: "ver" }); }   // 2人組の相方と版がちがう：待たせ続けず、更新して組み直してもらう
    for (const v of DQ.values()) if (v.g === g && v.id !== a.id && now - v.t <= 5 && v.cs !== cs) { DQ.delete(a.id); return J({ err: "cs" }); }   // 2人組の相方とランク戦／カジュアルがちがう：待たせ続けない
    const G = new Map(); for (const v of DQ.values()) { if (v.cs !== cs || now - v.t > 5) continue;   // 5秒より前から問い合わせの無い人（2秒おきに来るはず）は組ませない（12/13）
      if ((v.bv | 0) !== bv) continue; if (!G.has(v.g)) G.set(v.g, []); G.get(v.g).push(v); }
    const teams = [], solo = [];
    for (const L of G.values()) { const n = L[0].gn; if (L.length === n && L.every(x => x.gn === n)) { if (n === 2) teams.push(L); else solo.push(L[0]); } }
    solo.sort((x, y) => x.t0 - y.t0);
    for (let i = 0; i + 1 < solo.length; i += 2) teams.push([solo[i], solo[i + 1]]);
    const avg = T => (T[0].rt + T[1].rt) / 2;
    let best = null;
    for (let i = 0; i < teams.length; i++) for (let j = i + 1; j < teams.length; j++) { const d = Math.abs(avg(teams[i]) - avg(teams[j])), w = now - Math.min(...teams[i].map(x => x.t0), ...teams[j].map(x => x.t0)); if (d > rtBand(w, cs, Math.min(avg(teams[i]), avg(teams[j])), cf)) continue; if (!best || d < best[0]) best = [d, teams[i], teams[j]]; }
    if (best) {
      const [, A, B] = best, code = "q" + rnd(9, ID_A).toLowerCase(), seat = [[A[0], 0], [B[0], 1], [A[1], 2], [B[1], 3]], r = [null, null, null, null];
      for (const [x, q] of seat) r[q] = x.nm;
      const row = { cs, A: A.map(x => x.id), B: B.map(x => x.id), t: now, rp: {}, pt: [A[0].gn === 2 && A[0].g === A[1].g ? 1 : 0, B[0].gn === 2 && B[0].g === B[1].g ? 1 : 0] };
      const ref = REF_ON(env) && !cs && seat.every(([x]) => x.ref) ? 1 : undefined;   // カジュアルは審判を通さない
      for (const [x] of seat) DQ.delete(x.id);
      if (ref) await st.put("refRoom:" + code, { teams: [row.A, row.B], pt: row.pt, t: now });
      await st.put("dqx:" + code, row);
      for (const [x, q] of seat) { DQ.delete(x.id); DQM.set(x.id, { code, t: now, cs, bv, match: { code, seat: q, r, t: now, ref } }); }
      const me = DQM.get(a.id); if (me) DQM.delete(a.id);
      if (!cs) await sqstPut(st, now, "d", seat.map(([x]) => now - x.t0), best[0]);
      if (me) return J({ m: me.match });
    }
    return J({ w: waiting(DQ, cs) });
  }
  // ダブルスのランダムマッチの結果：両チームから1人ずつ、食い違わない結果が届いたら4人のレートを動かす
  const settleMatch = async run => (await Week.settle(st, ranking, async tx => {
    a = await tx.get(accountKey);
    return signedIn(a, hh) && !a.ban;
  }, run)) ?? J({ err: "auth" }, 401);
  const delta = r => ranking && r.week?.[a.id] ? { rkd: r.week[a.id] } : {};
  if (action === "rate2") return settleMatch(async st => {
    // 「もう一度」で続けた試合（12/13）：前は同じ番号を使い回していて、2試合目からは「もう決まった試合」としてレートが動かなかった。
    // n＝その部屋で何試合目か（0＝最初）。2試合目からは、前の試合に結果が1つでも届いていれば、同じ4人の新しい記録を作る（30試合まで）
    const code = String(b.code || "").replace(/[^a-z0-9]/g, "").slice(0, 12), rn = Math.max(0, Math.min(30, b.n | 0)), rk = rn ? code + "r" + rn : code;
    resultMatch = rk;
    let x = code && await st.get("dqx:" + rk);
    if (!x && code && rn) { const base = await st.get("dqx:" + code), pv = rn > 1 ? await st.get("dqx:" + code + "r" + (rn - 1)) : base;
      if (base && now - base.t <= 3 * 3600 && pv && (pv.done || Object.keys(pv.rp || {}).length)) x = { cs: !!base.cs, A: base.A, B: base.B, t: await rematchStart(st, rk, base, now), rp: {}, pt: base.pt }; }
    if (!x || now - x.t > 3 * 3600) return J({ err: "bad" }, 400);
    const side = x.A.includes(a.id) ? "A" : x.B.includes(a.id) ? "B" : ""; if (!side) return J({ err: "bad" }, 400);
    a.nm = ngSafe(String(b.nm || "").replace(/[<>&"'\n\r]/g, "").slice(0, 12)); if (b.ch) a.ch = profileChar(b.ch);
    // レートは両チームから1件ずつで確定する。結晶は4席とも本人の一致した報告が必要。
    const doublesReply = () => J({ ...view(a, now, CC), ...delta(x), ...doublesResult(x, a.id), cs: x.cs ? 1 : 0, pg: x.pg && x.pg[a.id] ? 1 : 0 });
    const snowDoubles = async st => {
      if (x.one || x.bad || x.lv || x.xmInvalid || !x.xmAt || now - x.xmAt > 120 || !evOn(now, env)) return;
      const w = x.rp[x.A[0]];
      if (w == null || !x.A.every(i => x.rp[i] === w) || !x.B.every(i => x.rp[i] === 1 - w)) return;
      await evRated(st, rk, w ? x.A : x.B, w ? x.B : x.A, now, env);
      a = await st.get(accountKey) || a;
    };
    const inviteDoubles = async st => {   // 友だち招待の試合数（4人とも一致した報告の試合だけ。12/26）
      if (x.one || x.bad || x.lv) return;
      const w = x.rp[x.A[0]];
      if (w == null || !x.A.every(i => x.rp[i] === w) || !x.B.every(i => x.rp[i] === 1 - w)) return;
      await Invite.rated(st, rk, [...x.A, ...x.B], now);
      a = await st.get(accountKey) || a;
    };
    if (x.done) {
      await st.put("a:" + a.id, a);
      if (!x.one && !x.lv && !x.bad && x.rp[a.id] == null && typeof b.win === "boolean") {
        x.rp[a.id] = b.win ? 1 : 0;
        if (titles && x.ttDone && x.ttDone-x.t >= 10 && x.winners?.includes(a.id) === b.win && now - x.ttDone <= 120 && b.ts) {
          Titles.techniques(a,Titles.stats(b.ts),b.win,x.ttDone);
          await st.put(accountKey,a);
        }
        await st.put("dqx:" + rk, x);
        return async st => {
          await snowDoubles(st); await inviteDoubles(st);
          try { await st.delete("hs:" + rk); } catch (e) {}
          return doublesReply();
        };
      }
      try { await st.delete("hs:" + rk); } catch (e) {}
      return doublesReply();   // 12/20：決まった後に聞きに来た人にも、種類と保護の印を返す
    }
    if (x.rp[a.id] == null) {
      if (typeof b.win !== "boolean") x.xmInvalid = true;
      if (titles && b.ts) (x.ts ||= {})[a.id] = Titles.stats(b.ts);
      x.rp[a.id] = b.win ? 1 : 0;
    }
    const ra = x.A.map(i => x.rp[i]).filter(v => v != null), rb = x.B.map(i => x.rp[i]).filter(v => v != null);
    let aw = ra.length ? ra[0] : null, bw = rb.length ? rb[0] : null;
    if (aw == null || bw == null) {
      // 片方のチームの結果しか届かない時（12/13）：負けた側が2人とも結果を送らずに閉じると、勝った側のレートがいつまでも決まらなかった。
      // 同じチームの人が20秒以上あとにもう一度聞いてきたら、そのチームの結果だけで決める。
      // ・「負けた」の申告は自分に不利なのでそのまま通す ・「勝った」の申告は、相手チームの端末が試合中に送っていた合図の点数（相手から見て、自分たちが上ではない）と合う時だけ
      x.ft = x.ft || {}; if (!x.ft[side]) x.ft[side] = now;
      const mine = side === "A" ? ra : rb; let okS = false;
      if (mine.length && mine.every(v => v === mine[0]) && now - x.ft[side] >= 20) {
        const foe = side === "A" ? x.B : x.A, has = (h, i) => !!(h && h[i] && Array.isArray(h[i].s));
        // 相手の合図：メモリ（RHB）に無い人は、ストレージ（hs:）の分を使う（サーバーの入れかえでメモリが空になっても見落とさない）
        const hb = { ...(RHB.get(rk) || {}) }; if (!foe.every(i => has(hb, i))) { try { const hs = (await st.get("hs:" + rk)) || {}; for (const i of foe) if (!has(hb, i) && has(hs, i)) hb[i] = hs[i]; } catch (e) {} }
        // 相手チームの2人とも、この試合の合図を一度も送っていない時（12/17）：相手は試合の前に抜けていて、「もう一度」でCPUと戦っていた。
        // 前は「負けた」の申告だけ通り、CPUに負けるとレートが減り（抜けた相手は勝ち扱い）、CPUに勝っても証拠が無いので決まらなかった。人どうしの試合ではないので、レートは動かさない
        // 決まった（done）にはしない：あとから相手の合図や結果が届けば、今までの道で決まる（「もう一度」が始まる前に、次の番号へ「負けた」を送って無効にしておく、をさせない）
        if (!foe.some(i => has(hb, i))) {
          if (!x.nf) { x.nf = now; try { const fk = "ffs:" + day, f = (await st.get(fk)) || {}; f.rate2_nofoe = (f.rate2_nofoe | 0) + 1; await st.put(fk, f); } catch (e) {} }
          await st.put("dqx:" + rk, x); await st.put("a:" + a.id, a);
          return J({ ...view(a, now, CC), void: 1 });
        }
        if (!mine[0]) okS = true;
        else {
          let yes = 0, no = 0; for (const i of foe) { const ho = hb[i]; if (!ho || !Array.isArray(ho.s)) continue; if (ho.t >= x.ft[side] - 30 && ho.s[1] >= ho.s[0] && ho.s[1] >= 3) yes++; else no++; }
          okS = yes > 0 && no === 0; }
      }
      if (!okS) { await st.put("dqx:" + rk, x); await st.put("a:" + a.id, a); return J({ ...view(a, now, CC), wait: 1 }); }
      if (side === "A") bw = mine[0] ? 0 : 1; else aw = mine[0] ? 0 : 1; x.one = 1;
      try { const fk = "ffs:" + day, f = (await st.get(fk)) || {}, w = mine[0] ? "rate2_single_win" : "rate2_single_lose"; f[w] = (f[w] | 0) + 1; await st.put(fk, f); } catch (e) {}
    }
    if (aw === bw || ra.some(v => v !== aw) || rb.some(v => v !== bw)) { x.done = 1; x.bad = 1; await st.put("dqx:" + rk, x); await st.put("a:" + a.id, a); return J({ err: "mismatch", ...view(a, now, CC) }, 409); }
    const W = aw ? x.A : x.B, L = aw ? x.B : x.A;
    x.winners = W;
    x.d = {};
    if (!x.cs || titles) {
      const acc = {};
      for (const i of [...x.A, ...x.B]) { const o = i === a.id ? a : await st.get("a:" + i); if (o) { if (o !== a) season(o, now); acc[i] = o; } }
      const tr = T => T.reduce((t, i) => t + ((acc[i] && acc[i].drt) || RT0), 0) / T.length;
      const run0 = titles && !x.test && !x.xmInvalid ? Object.fromEntries(L.map(i => [i, Titles.streak(acc[i])])) : null;   // 負けた側の連勝の控え（守った負けなら下で戻す）
      if (titles && !x.test && !x.xmInvalid) {
        if (Titles.match(acc,W,L,now,{ ranked:!x.cs, reports:!x.one && now-x.t >= 10 ? x.ts : undefined, gap:tr(L)-tr(W), profile:lgProf })) x.ttDone = now;
      }
      delete x.ts;
      if (x.cs) {
        for (const o of Object.values(acc)) await st.put("a:"+o.id,o);
      } else {
        const d = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (tr(L) - tr(W)) / 400)))));
        const lk = "lbd:" + seaN(now), lb = (await st.get(lk)) || {};
        const route = x.one ? (x.rp[a.id] ? "rate2_single_win" : "rate2_single_lose") : "rate2";
        if (await leadGuard(st, day, rk, L, W, route)) { x.g = 1; x.p = L; }   // 点数でリードしていた側が負けにされた：負けた側のレートも負け数も動かさない
        for (const i of W) await doublesRating(st, x, acc[i], d, now, protectFrom);
        for (const i of L) { if (x.g) { x.d[i] = 0; continue; } await doublesRating(st, x, acc[i], -d, now, protectFrom); }
        if (run0) for (const i of L) if (acc[i] && (x.g || (x.pg && x.pg[i]))) Titles.keepStreak(acc[i], run0[i]);   // レートが減らない負けは、連勝も途切れさせない（12/28）
        if (ranking) await Week.match(st, x, acc, W, L, !x.one, rankClock(now,x.test ? null : env));
        for (const o of Object.values(acc)) { lb[o.id] = [o.drt ?? RT0, o.nm || "", o.ch || "", o.drw | 0, o.drl | 0]; await st.put("a:" + o.id, o); }
        const ks = Object.keys(lb); if (ks.length > 1600) { ks.sort((p, q) => lb[q][0] - lb[p][0]).slice(1500).forEach(k => delete lb[k]); }
        // パーティで組んだ2人組の順位表（表示だけ）。相手がパーティでなければ、相手2人のレートの平均を相手の強さとみる
        await pairRating(st, x, W, L, aw, tr, acc, now);
        await st.put(lk, lb);
      }
    } else await st.put("a:" + a.id, a);
    if (evOn(now, env)) x.xmAt = now;
    x.done = 1; await recordResult(st, "dqx:" + rk, x, ranking); try { await st.delete("hs:" + rk); } catch (e) {}
    return async st => {
      await snowDoubles(st); await inviteDoubles(st);
      if (!x.one) await lunchRated(st, rk, a.id, now, undefined, titles);
      return doublesReply();
    };
  });
  // ダブルスのランダムで、部屋を作った人（席0＝A[0]）が試合の途中で抜けた時（12/13、ひろとさんの判断「抜けた人だけ負け」）。
  // 前は試合が無かったことになり、負けそうな時に部屋を作った人が抜ければレートが減らなかった。
  // 残った人が申し出る。部屋を作った人の合図が12秒より長く止まっていれば、その人だけ負け（レート減）、相手チームは勝ち、残された味方は動かさない。
  // 合図が続いている（つながりだけ切れた）時は決めない＝今までどおり無効。合図が一度も無い相手（古い版）は、味方と相手チームの両方から申し出があった時だけ決める
  if (action === "dqff") return settleMatch(async st => {
    const code = String(b.code || "").replace(/[^a-z0-9]/g, "").slice(0, 12), rn = Math.max(0, Math.min(30, b.n | 0)), rk = rn ? code + "r" + rn : code;
    let x = code && await st.get("dqx:" + rk);
    if (!x && code && rn) { const base = await st.get("dqx:" + code), pv = rn > 1 ? await st.get("dqx:" + code + "r" + (rn - 1)) : base;
      if (base && now - base.t <= 3 * 3600 && pv && (pv.done || Object.keys(pv.rp || {}).length)) x = { cs: !!base.cs, A: base.A, B: base.B, t: await rematchStart(st, rk, base, now), rp: {}, pt: base.pt }; }
    if (!x || now - x.t > 3 * 3600) return J({ err: "bad" }, 400);
    const host = x.A[0], mate = x.A[1], inA = x.A.includes(a.id), inB = x.B.includes(a.id);
    if ((!inA && !inB) || a.id === host) return J({ err: "bad" }, 400);
    if (x.done) return J({ ...view(a, now, CC), done: 1, lv: x.lv ? 1 : 0, mate: x.lv && a.id === mate ? 1 : 0, ...delta(x), ...doublesResult(x, a.id), ...(x.cs ? { cs: 1 } : {}), pg: x.pg && x.pg[a.id] ? 1 : 0 });
    if (Object.keys(x.rp || {}).length) return J({ ...view(a, now, CC), void: 1 });   // もう結果が届き始めている試合は、ふつうの決め方に任せる
    const hb = RHB.get(rk) || {}, me = hb[a.id], hh = hb[host];
    const meGap = !me || hbEl(me, now) > 12 || (me.g && now - me.g <= 25);   // 申し出た本人の合図が止まっていた＝本人の通信が切れていたのかもしれない
    if (!x.lf) {
      const ids = [...x.A, ...x.B], h = {};
      for (const id of ids) {
        const v = hb[id];
        if (v?.s) h[id] = { s: [...v.s], verified: !!v.verified };
      }
      if (ids.some(id => !h[id])) {
        const backup = await st.get("hs:" + rk);
        for (const id of ids) {
          const v = backup?.[id];
          if (!h[id] && v?.s) h[id] = { s: v.s, verified: !!v.verified };
        }
      }
      x.lf = { t: now, c: {}, h };
    }
    if (!meGap) x.lf.c[a.id] = now;
    const cl = Object.keys(x.lf.c), hostStale = hh ? hbEl(hh, now) > 12 : null;
    const leave = !meGap && (hostStale === true || (hostStale === null && cl.includes(mate) && cl.some(i => x.B.includes(i)) && now - x.lf.t >= 12));
    if (!leave) { await st.put("dqx:" + rk, x); return J(now - x.lf.t >= 24 ? { ...view(a, now, CC), void: 1 } : { wait: 1 }); }
    const acc = {};
    if (!x.cs || titles) for (const i of [host, ...x.B]) { const o = i === a.id ? a : await st.get("a:" + i); if (o) { if (o !== a) season(o, now); acc[i] = o; } }
    if (titles && !x.test) Titles.match(acc,x.B,[host],now,{ ranked:!x.cs, profile:lgProf,
      gap:(acc[host]?.drt ?? RT0) - x.B.reduce((sum,i) => sum + (acc[i]?.drt ?? RT0),0)/2 });
    if (x.cs) {
      if (titles) for (const o of Object.values(acc)) await st.put("a:"+o.id,o);
      Object.assign(x, { done: 1, lv: host, d: {} });
      await recordResult(st, "dqx:" + rk, x, ranking);
      await st.delete("hs:" + rk);
      return async st => {
        await forfeitRewards(st, rk, x.B, now, env);
        if (!await reloadAccount()) return J({ err: "auth" }, 401);
        return J({ ...view(a, now, CC), done: 1, lv: 1, mate: a.id === mate ? 1 : 0, d: 0, cs: 1 });
      };
    }
    const tr = T => T.reduce((t, i) => t + ((acc[i] && acc[i].drt) || RT0), 0) / T.length;
    const d = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (tr([host]) - tr(x.B)) / 400)))));
    x.d = {}; const lk = "lbd:" + seaN(now), lb = (await st.get(lk)) || {};
    for (const i of x.B) await doublesRating(st, x, acc[i], d, now, protectFrom);
    if (await leadGuard(st, day, rk, x.A, x.B, "dq_leave", null, x.lf)) { x.g = 1; x.p = [host]; x.d[host] = 0; }
    else { await doublesRating(st, x, acc[host], -d, now, protectFrom); if (hh?.q && !(x.pg && x.pg[host])) lqAdd(acc[host], rk, now); }   // 12/20：ランク保護で守った負けは、あとでランクも減らさない（シングルスと同じ）
    x.d[mate] = 0;
    if (ranking) await Week.match(st, x, acc, x.B, x.A, false, rankClock(now,x.test ? null : env));
    for (const o of Object.values(acc)) { lb[o.id] = [o.drt ?? RT0, o.nm || "", o.ch || "", o.drw | 0, o.drl | 0]; await st.put("a:" + o.id, o); }
    await st.put(lk, lb); x.done = 1; x.lv = host; await recordResult(st, "dqx:" + rk, x, ranking); try { await st.delete("hs:" + rk); } catch (e) {}
    try { const fk = "ffs:" + day, f = (await st.get(fk)) || {}; f.dq_leave = (f.dq_leave | 0) + 1; await st.put(fk, f); } catch (e) {}
    return J({ ...view(a, now, CC), done: 1, lv: 1, mate: a.id === mate ? 1 : 0, ...delta(x), ...doublesResult(x, a.id), pg: x.pg && x.pg[a.id] ? 1 : 0 });
  });
  if (action === "link") {
    const pk = String(b.pack || ""), P = SS_PACKS[pk];
    if (!P || !SS_LINKS[pk] || NO_SELL.includes(CC)) return J({ err: "not ready" }, 503);
    if ((P.bpu && a.bpu === sn) || (P.one && !stCan(a))) return J({ err: "already" }, 409);
    if (!ageKnown(a.age)) return J({ err: "age" }, 400);
    const sea = seaOn(CC) && SS_SEA[pk], yen = sea ? Math.round(P.yen / 2) : P.yen;
    const used = (a.mon && a.mon[jstMon(now)]) | 0;
    if (used + yen > LIMIT[a.age]) return J({ err: "limit", left: Math.max(0, LIMIT[a.age] - used) }, 403);
    if (P.sub && (subscriptions(a).some(p => needsCheck(p, now)) || (a.pass && a.pass.end > now && !ended(a.pass)))) return J({ err: "already" }, 409);
    return J({ url: (sea || SS_LINKS[pk]) + "?client_reference_id=" + a.id });
  }
  if (action === "buy") {
    const kind = String(b.kind || ""), k = String(b.k ?? "");
    let cost = 0;
    if (Xmas.saleItem(kind, k)) {
      return st.transaction(async tx => {
        const current = await tx.get(accountKey);
        if (!signedIn(current, hh)) return J({ err: "auth" }, 401);
        const t = Xmas.clock(current, now, env), sale = Xmas.active(t);
        // 古い画面のセール確認から通常価格で買わせない。旧アプリの通常購入も期間中は割引。
        if (t >= GEAR_DIRECT_END || (b.xmas && !sale)) return J({ err: "ended" }, 410);
        const price = sale ? Xmas.PRICE : GEAR_GEM.SR;
        if (current.gear?.[kind]?.includes(k) || lgProf(current.p)?.gr?.[kind]?.own?.[k]) return J({ err: "have" }, 409);
        if ((current.gem | 0) < price) return J({ err: "gem", need: price - (current.gem | 0) }, 402);
        current.gem -= price; paidClamp(current);
        ((current.gear ||= {})[kind] ||= []).push(k);
        if (sale) await Xmas.sold(tx, kind, k);
        await tx.put(accountKey, current);
        return J(view(current, now, CC));
      });
    }
    if (b.xmas) return J({ err: "bad" }, 400);
    if (kind === "of") { const o = offers(jstDay(now))[b.k | 0]; if (!o || o.cur !== "gem") return J({ err: "bad" }, 400);
      if (a.gear && a.gear[o.kind] && a.gear[o.kind].includes(o.id)) return J({ err: "have" }, 409);
      if ((a.gem | 0) < o.price) return J({ err: "gem", need: o.price - (a.gem | 0) }, 402);
      a.gem -= o.price; paidClamp(a); a.gear = a.gear || {}; (a.gear[o.kind] = a.gear[o.kind] || []).push(o.id); return put(); }
    if (kind === "ch") { if (!CHARS.includes(k)) return J({ err: "bad" }, 400); if (CH_SOON.includes(k)) return J({ err: "soon" }, 403); if ((a.chars || []).includes(k)) return J({ err: "have" }, 409); if (b.tk) { if ((a.cht | 0) < 1) return J({ err: "tk" }, 402); a.cht = (a.cht | 0) - 1; (a.chars = a.chars || []).push(k); return put(); } cost = CHAR_GEM; }   // キャラ引換券なら、ジェムを使わずに解放
    else if (Object.hasOwn(SS_GEAR, kind) && Object.hasOwn(SS_GEAR[kind], k)) { if (Xmas.clock(a, now, env) >= GEAR_DIRECT_END) return J({ err: "ended" }, 410); const r = SS_GEAR[kind][k]; if (!r) return J({ err: "bad" }, 400); if (a.gear && a.gear[kind] && a.gear[kind].includes(k)) return J({ err: "have" }, 409); cost = GEAR_GEM[r]; }
    else return J({ err: "bad" }, 400);
    if ((a.gem | 0) < cost) return J({ err: "gem", need: cost - (a.gem | 0) }, 402);
    a.gem -= cost; paidClamp(a);
    if (kind === "ch") (a.chars = a.chars || []).push(k);
    else { a.gear = a.gear || {}; (a.gear[kind] = a.gear[kind] || []).push(k); }
    return put();
  }
  if (action === "daily") {
    if (a.dDay === day) return J({ err: "done", ...view(a, now, CC) }, 409);
    const yest = jstDay(now - 86400);
    a.streak = a.dLast === yest ? ((a.streak | 0) % 7) + 1 : 1;
    let g = a.streak === 7 ? 10 : 0;
    const pass = a.pass && a.pass.end > now && ["active", "trialing", "past_due"].includes(a.pass.st || "active");
    if (pass) g += 10;
    if (pass) paidInit(a);
    a.gem = (a.gem | 0) + g;
    if (pass) paidAdd(a, 10, 10 * PASS_GEM_YEN); a.dDay = day; a.dLast = day;
    gdCredit(a, [0, 50, 60, 70, 80, 90, 100][a.streak] || 0);   // 1〜6日目のコイン（ゲーム側で足して保存で届く）は、増えすぎ止めの使える分とは別に通す（12/19）
    const v = await put(); const o = await v.json(); return J({ ...o, got: g });
  }
  // tvc：「広告を見てコイン」（1回 TV_COIN、1日 TV_DAY 回）の回数を、サーバーの日付で数える（12/19）。
  // コインはゲーム側で足して保存で届く（ログインボーナスと同じ）。数えた分は、増えすぎ止めの使える分とは別に通す。
  // q を付けると聞くだけ（残りの回数を出す・見る前に確かめる）。前の版のゲームは呼ばない（端末の数え方のまま。増えた分は増えすぎ止めの使える分まで）
  // k＝その1回の合い札（ゲームが作る）。返事が届かずに同じ分をもう一度頼まれた時は、数え直さずに同じ返事をする（1回見た広告で2回分を使わせない）
  if (action === "tvc") {
    const n = a.tv && a.tv.d === day ? Math.max(0, a.tv.n | 0) : 0;
    if (b.q) return J({ ok: 1, n, max: TV_DAY });
    const k = typeof b.k === "string" && /^[A-Za-z0-9]{6,24}$/.test(b.k) ? b.k : "", ks = a.tv && Array.isArray(a.tv.ks) ? a.tv.ks.filter(x => typeof x === "string").slice(-6) : [];
    if (k && ks.includes(k)) return J({ ok: 1, n, max: TV_DAY, coin: TV_COIN, dup: 1 });
    if (n >= TV_DAY) return J({ err: "done", n, max: TV_DAY }, 409);
    a.tv = { d: day, n: n + 1, tot: ((a.tv && a.tv.tot) | 0) + 1, ks: k ? [...ks, k].slice(-6) : ks };
    gdCredit(a, TV_COIN);
    await st.put("a:" + a.id, a); return J({ ok: 1, n: n + 1, max: TV_DAY, coin: TV_COIN });
  }
  if (action === "mission") {
    if (a.mDay === day) return J({ err: "done" }, 409);
    a.mDay = day; a.gem = (a.gem | 0) + 2; return put();
  }
  if (action === "mst") {   // 12/27：1対1のオンラインの試合で、相手の画面が測った動きの数字（自動操作かを数字で見るため。処分には使わない）。ob:相手の番号 に最新20件
    const op = String(b.op || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
    if (op.length < 6 || op === a.id) return J({ err: "bad" }, 400);
    const key = "ob:" + op, L0 = await st.get(key), L = Array.isArray(L0) ? L0 : [];
    if (L.some(x => x && x.by === a.id && now - x.t < 30)) return J({ ok: 0 });   // 同じ人からの続けての送り直し
    const sm = o => { const r = {}; if (!o || typeof o !== "object") return r; let k = 0;
      for (const [n, v] of Object.entries(o)) { if (k >= 40) break; if (!/^[a-z0-9]{1,6}$/.test(n)) continue; const x = +v; if (!Number.isFinite(x)) continue; r[n] = Math.round(Math.max(-1e6, Math.min(1e6, x)) * 1000) / 1000; k++; } return r; };
    L.push({ t: now, by: a.id, m: String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), o: sm(b.o), s: sm(b.s), x: sm(b.x) });
    while (L.length > 20) L.shift();   // 容量に気をつける（12/28 に ss-v1-acct が上限 10GiB に達した）。1件 約1KB×20件
    await st.put(key, L);
    try { await obsFlag(st, op, L, now); } catch (e) {}
    try { if (L.some(e => e && e.x && e.x[ACF.k] >= ACF.x)) await acfFlag(st, op, L, now); } catch (e) {}
    return J({ ok: 1 });
  }
  if (action === "rank") {
    // 端末が言うレベルは、サーバーに保存されたレベル（増えすぎ止めを通った数）までにする（12/27）
    const sl = (lgProf(a.p) || {}).lv;
    const lv = Math.min(200, Math.max(0, b.lv | 0), Math.max(0, Number.isFinite(+sl) ? Math.floor(+sl) : 0));
    if (!a.rank) { a.rank = lv; return put(); }          // 初めては今のランクを覚えるだけ（さかのぼって配らない）
    if (lv <= a.rank) return J(view(a, now, CC));
    const n = Math.min(lv - a.rank, 3); a.gem = (a.gem | 0) + 10 * n; a.rank = lv; return put();
  }
  if (action === "gacha") {
    const kind = String(b.kind || ""), n = b.n === 10 ? 10 : 1, cost = n === 10 ? 400 : 40, T = SS_GEAR[kind];
    if (!T) return J({ err: "bad" }, 400);
    const useT = n === 1 && b.tk && (a.gtk | 0) > 0;   // ガチャチケット（1回分）
    const useT10 = n === 10 && b.tk && Invite.tenCount(a) > 0;   // ギアガチャ10連券（友だち招待のごほうび。12/26）
    if (b.tk && !useT && !useT10) return J({ err: "tk" }, 402);   // 券で引くと言われた時は、券が無くてもジェムで引かない（別の端末で使った後など。12/17）
    if (!useT && !useT10 && (a.gem | 0) < cost) return J({ err: b.tk ? "tk" : "gem", need: cost - (a.gem | 0) }, 402);
    const by = { N: [], R: [], SR: [] }; for (const [id, r] of Object.entries(T)) if (by[r]) by[r].push(id);
    const rnd01 = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
    const roll = () => { const x = rnd01() * 100; return x < 75 ? "N" : x < 96 ? "R" : "SR"; };
    const got = [];
    for (let i = 0; i < n; i++) { let r = roll(); if (n === 10 && i === 9 && !got.some(g => g[1] !== "N") && r === "N") r = "R"; const L = by[r]; got.push([L[Math.floor(rnd01() * L.length)], r]); }
    if (useT) a.gtk--; else if (useT10) Invite.consumeTen(a); else { a.gem -= cost; paidClamp(a); } a.gear = a.gear || {}; const have = new Set(a.gear[kind] || []);
    for (const [id] of got) have.add(id); a.gear[kind] = [...have];
    (a.glog = a.glog || []).push({ t: now, kind, n, ...(useT10 && { tk: 1 }) }); a.glog = a.glog.slice(-50);
    if (a.gd && a.gd.v === GD_V) a.gd.gc = Math.min(60000, (+a.gd.gc || 0) + n * 280);   // かぶりのコイン（1回280まで）を、保存の使える分に足す（12/16）
    const v = await put(); if (v.status >= 400) return v; const o = await v.json(); return J({ ...o, got });
  }
  if (action === "nyga") {   // お正月のおみくじ：抽選・支払い・景品を1つのトランザクションで確定。rq は端末が1回ごとに作る番号（送り直しても二重に引かない）
    const rq = String(b.rq || "").replace(/[^0-9a-zA-Z_-]/g, "").slice(0, 40); if (!rq) return J({ err: "bad" }, 400);
    const rk = "nyrq:" + a.id + ":" + rq;
    const r = await st.transaction(async tx => {
      const cur = await tx.get(accountKey);
      if (!signedIn(cur, hh)) return { s: 401, err: "auth" };
      if (cur.ban) return { s: 403, err: "ban" };
      const done = await tx.get(rk); if (done) return { a: cur, got: done.got };
      const d = await NewYear.draw(tx, cur, b, now, env, { clamp: paidClamp, pool: NY_POOL, soon: CH_SOON }); if (d.err) return d;
      (cur.glog = cur.glog || []).push({ t: now, kind: "ny", n: d.got.length, pay: String(b.pay) }); cur.glog = cur.glog.slice(-50);
      await tx.put(accountKey, cur); await tx.put(rk, { t: now, got: d.got });
      return { a: cur, got: d.got };
    });
    if (r.err) return J({ err: r.err, need: r.need }, r.s);
    a = r.a; return J({ ...view(a, now, CC), got: r.got });
  }
  if (action === "nybuy") {   // お正月の小判のお店：支払いと品物を1つのトランザクションで確定。rq は端末が1回ごとに作る番号（送り直しても二重に買わない）
    const rq = String(b.rq || "").replace(/[^0-9a-zA-Z_-]/g, "").slice(0, 40), k = String(b.k || ""); if (!rq) return J({ err: "bad" }, 400);
    const rk = "nybq:" + a.id + ":" + rq;
    const r = await st.transaction(async tx => {
      const cur = await tx.get(accountKey);
      if (!signedIn(cur, hh)) return { s: 401, err: "auth" };
      if (cur.ban) return { s: 403, err: "ban" };
      if (await tx.get(rk)) return { a: cur };
      const d = await NewYear.buy(tx, cur, k, now, env); if (d.err) return d;
      (cur.glog = cur.glog || []).push({ t: now, kind: "nyb", n: 1, pay: k }); cur.glog = cur.glog.slice(-50);
      await tx.put(accountKey, cur); await tx.put(rk, { t: now });
      return { a: cur };
    });
    if (r.err) return J({ err: r.err, need: r.need }, r.s);
    a = r.a; return J({ ...view(a, now, CC), bought: k });
  }
  if (action === "ivme" || action === "ivset" || action === "ivclaim") {   // 友だち招待（12/26）：自分のコードを見る／招待コードを入れる／ごほうびを受け取る
    const r = await st.transaction(async tx => {
      const cur = await tx.get(accountKey);
      if (!signedIn(cur, hh)) return { s: 401, j: { err: "auth" } };
      if (cur.ban && action !== "ivme") return { s: 403, j: { err: "ban" } };
      let out = { ok: 1 };
      if (action === "ivme") { await Invite.myCode(tx, cur); const hn = await Invite.heal(tx, cur); if (hn) { out.fix = hn; (cur.adj = cur.adj || []).push({ t: now, ivfix: hn }); cur.adj = cur.adj.slice(-30); } if (b.seen && !hn) cur.ivu = 0; }   // heal（12/29）：受け取られたのに上書きで消えた招待の券を戻す（戻した時は「入りました」を出すため seen でも ivu を消さない）
      else if (action === "ivset") out = await Invite.enter(tx, cur, b.code, now);
      else out = await Invite.claim(tx, cur, now);
      if (out.err) return { s: 409, j: { err: out.err, ...view(cur, now, CC) } };
      await tx.put(accountKey, cur);
      return { a: cur, out };
    });
    if (r.s) return J(r.j, r.s);
    a = r.a; return J({ ...view(a, now, CC), ...r.out });
  }
  if (action === "cosga") {   // 衣装ガチャ：抽選・天井・支払い（ジェムか10連券）・衣装の記録を1つのトランザクションでサーバーが行う（端末から送られた結果や枚数では渡さない）
    const n = b.n === 10 ? 10 : 1, ch = String(b.ch || ""), useTk = n === 10 && !!b.tk;
    const rq = String(b.rq || "").replace(/[^0-9a-zA-Z_-]/g, "").slice(0, 40);   // 端末が1回ごとに作る番号。通信が切れて送り直しても二重に引かない
    // ノーマル・レアは5キャラ全部からまぜて出る。選んだキャラが効くのはスーパーレアだけ（ひろとさん 12/17）
    const by = { N: [], R: [], SR: [] }; let known = false;
    for (const [k, [c, r]] of Object.entries(SS_COS)) { if (c === ch) known = true; if (COSGA_OFF.has(k) || CH_SOON.includes(c)) continue; if (r !== "SR" || c === ch) by[r].push(k); }
    if (!known) return J({ err: "bad" }, 400);
    if (!by.SR.length) return J({ err: "soon" }, 409);   // スーパーレアがまだないキャラ（ボロニア）は準備中
    const rk = rq ? "cgrq:" + a.id + ":" + rq : "";
    const r = await st.transaction(async tx => {
      const cur = await tx.get(accountKey);
      if (!signedIn(cur, hh)) return { s: 401, j: { err: "auth" } };
      if (cur.ban) return { s: 403, j: { err: "ban" } };
      if (rk) { const done = await tx.get(rk); if (done) return { a: cur, got: done.got }; }
      if (useTk) { if (!Xmas.consumeCostumeTen(cur)) return { s: 402, j: { err: "tk" } }; }
      else { const cost = COSGA.c1 * n; if ((cur.gem | 0) < cost) return { s: 402, j: { err: "gem", need: cost - (cur.gem | 0) } }; cur.gem -= cost; paidClamp(cur); }
      const rnd01 = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
      const roll = () => { let x = rnd01() * 100; for (const [r, p] of COSGA.odds) { if (x < p) return r; x -= p; } return "N"; };
      const got = [], had = new Set(cosOf(cur, now)); let p = Math.max(0, cur.cgp | 0);
      for (let i = 0; i < n; i++) {
        let r = roll(); if (n === 10 && i === 9 && r === "N" && !got.some(g => g[1] !== "N")) r = "R";
        p++; if (p >= COSGA.ten) r = "SR"; if (r === "SR") p = 0;   // 天井
        const L = by[r], k = L[Math.floor(rnd01() * L.length)];
        got.push([k, r, had.has(k) ? 1 : 0]); had.add(k);   // 3つ目：引く前にサーバーで持っていたか、同じ回で先に出たか（かぶり）
      }
      cur.cgp = p; const have = new Set(cur.cos || []); for (const [k] of got) have.add(k); cur.cos = [...have];
      (cur.glog = cur.glog || []).push({ t: now, kind: "cos", ch, n, tk: useTk ? 1 : 0 }); cur.glog = cur.glog.slice(-50);
      // かぶりのコイン：端末のコインで買った衣装はサーバーが知らないので、どれがかぶっても足りる分を保存の使える分に足す
      if (cur.gd && cur.gd.v === GD_V) cur.gd.gc = Math.min(60000, (+cur.gd.gc || 0) + got.reduce((s, g) => s + COSGA.dupe[g[1]], 0));
      await tx.put(accountKey, cur);
      if (rk) await tx.put(rk, { t: now, got });
      return { a: cur, got };
    });
    if (r.s) return J(r.j, r.s);
    a = r.a; return J({ ...view(a, now, CC), got: r.got });
  }
  if (action === "xclaim") {
    if (a.xg) return J({ err: "done", ...view(a, now, CC) }, 409);
    if ((a.chars || []).includes("frank")) return J({ err: "have", ...view(a, now, CC) }, 409);
    const m = String(b.url || "").trim().match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,25})/);
    if (!m) return J({ err: "url" }, 400);
    const sid = m[2], sk = "xs:" + sid;
    if (await st.get(sk)) return J({ err: "used" }, 409);
    const tk = "xt:" + a.id, tr = (await st.get(tk)) || { n: 0, t: now };
    if (now - tr.t > 3600) { tr.n = 0; tr.t = now; }
    if (tr.n >= 12) return J({ err: "wait" }, 429);
    tr.n++; await st.put(tk, tr);
    let html = "";
    try {
      const r = await fetch("https://publish.twitter.com/oembed?omit_script=1&url=" + encodeURIComponent("https://twitter.com/" + m[1] + "/status/" + sid));
      if (r.status === 404 || r.status === 403) return J({ err: "notfound" }, 404);
      if (!r.ok) return J({ err: "xdown" }, 503);
      html = (await r.json()).html || "";
    } catch (e) { return J({ err: "xdown" }, 503); }
    const text = html.replace(/<[^>]+>/g, " ").toUpperCase();
    if (!text.includes(xCode(a.id))) return J({ err: "nocode" }, 400);
    if (!await reloadAccount()) return J({ err: "auth" }, 401);
    if (a.ban) return J({ err: "ban" }, 403);
    if (a.xg) return J({ err: "done", ...view(a, now, CC) }, 409);
    if ((a.chars || []).includes("frank")) return J({ err: "have", ...view(a, now, CC) }, 409);
    if (await st.get(sk)) return J({ err: "used" }, 409);
    await st.put(sk, { id: a.id, t: now });
    a.xg = 1; a.xurl = m[0]; (a.chars = a.chars || []).push("frank");
    return put();
  }
  if (action === "bst") {   // 調整のための集計：1試合ぶんの数の表を、版・日・レートの帯ごとの合計に足す。アカウントは1日40試合まで数える（誰が送ったかは残さない）
    const o = bstClean(b); if (!o) return J({ ok: 0 });
    const ck = "bstc:" + day + ":" + a.id, cn = (await st.get(ck)) | 0; if (cn >= 40) return J({ ok: 0, cap: 1 });
    const v = String(b.v || "").replace(/[^0-9a-z]/g, "").slice(0, 12) || "x", md = b.md === "rand" ? "r" : "f", k = "bst:" + v + ":" + day + ":" + md + bstBand(a.rt || 1000);
    await st.put(k, bstAdd(await st.get(k), o)); await st.put(ck, cn + 1);
    return J({ ok: 1 });
  }
  if (action === "xshare") {
    if (a.xsDay === day) return J({ err: "done", ...view(a, now, CC) }, 409);
    a.xsDay = day; a.gem = (a.gem | 0) + 5; return put();
  }
  if (action === "drrok") { if (a.drrew) { delete a.drrew; return put(); } return J(view(a, now, CC)); }
  if (action === "rrok") { if (a.rrew) { delete a.rrew; return put(); } return J(view(a, now, CC)); }
  // ---- 途中で抜けた相手に負けを付ける（シングルスのランダムマッチ） ----
  // 試合の始めに両方が rstart で同じ番号を届ける（本当にこの2人で試合していた証拠）。途中で相手が切れたら、残った側が rff で申し出る。
  // 12秒以内に両方から申し出が来たら、どちらも生きている＝通信の不調なので無効。片方だけなら、申し出た側の勝ち・抜けた側の負け
  if (action === "rstart") {
    const m = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), op = String(b.op || "").slice(0, 20);
    if (m.length < 8 || !op || op === a.id) return J({ err: "bad" }, 400);
    if (await rdGet(st, m)) { SQE.set(m, now); return J({ ok: 1, done: 1 }); }   // もう結果で決まった試合（12/19）：登録を作り直さない（決まった後に片方だけで登録し直し、途中抜けの申し出で結果を変えられないように）。対戦中の印も付けない
    const k = "rf:" + m; let r = await st.get(k), ch = false;
    if (!r) {
      if (await st.get("rd:" + m)) return J({ ok: 1 });
      const pending = await st.get("rm:" + m);
      const pair = pending && pending.cs != null && now - pending.t <= 900 &&
        ((pending.id === a.id && pending.op === op) || (pending.id === op && pending.op === a.id))
        ? pending : await singlesPair(st, a.id, op, now);
      // 12/22：サーバーの列（sq）で組んだ記録が無い2人（列の問い合わせが失敗した時の古い待ち合わせ部屋 r0〜r5 で会った等）も、ランク戦として登録する。
      // 前は 400 match で断っていて、勝ってもレートも勝ち数も動かなかった（za さんの報告）。決めるのは相手も同じ番号で登録した（b がある）時だけ（下の rate・rff）。
      // 列を通らない試合はカジュアルを選べない（ゲームはカジュアルの時に古い部屋を使わない）ので、ランク戦として扱う。np：列で組んでいない印
      r = pair ? { a: a.id, op, t: now, started: pair.started ?? now, cs: pair.cs } : { a: a.id, op, t: now, started: now, cs: false, np: 1 };
      ch = true;
    } else if (r.a === op && r.op === a.id && !r.b) { if (r.started == null) r.started = r.t; r.b = a.id; r.t = now; ch = true; }   // 12/21：古い形の登録（started なし）は、始めた時刻を残す（調整の前の試合を保護の対象にしない）
    if (b.q && (r.a === a.id || r.b === a.id) && !(r.q && r.q[a.id])) { r.q = r.q || {}; r.q[a.id] = 1; ch = true; }   // q：あとでランクを引く仕組み（lqa）を知っている版（合図が1回も届く前に抜けた時のため、ここでも覚える）
    if (ch) await st.put(k, r);
    if ((r.a === a.id || r.b === a.id) && !r.w && !r.v && !RMD.has(m) && !SQE.has(m)) {
      sqPlay(a.id, m, now);   // 結果（rate）で決まった試合は、上の rdGet（メモリ → 残した結果 rd:）で先に返している。サーバーが入れかわってメモリが空でも同じ
    }   // 対戦が始まった：列から外し、この試合の間は別の人と組まない（12/19）
    return J({ ok: 1 });
  }
  if (action === "rff") return settleMatch(async (st, after) => {
    const m = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), k = "rf:" + m, r = await st.get(k);
    resultMatch = m;
    // もう結果（rate）で決まった試合（12/19）：申し出で決め直さず、決まった結果を返す。rate で決まると rf は消えるので、rf を見る前に調べる（12/21、Codex の指摘：前は 404 になり、勝ったのに結果が出なかった）
    { const dn = await rdGet(st, m); if (dn) { if (dn.w !== a.id && dn.l !== a.id) return J({ err: "no" }, 404); return J({ ...view(a, now, CC), ...delta(dn), ...(dn.g && dn.l === a.id ? guarded : { d: singlesDelta(dn, a.id), pg: pgOf(dn, a.id), prot: 0 }), cs: dn.cs ? 1 : 0, win: dn.w === a.id ? 1 : 0 }); } }
    if (!r || now - r.t > 3600) return J({ err: "no" }, 404);
    if (!r.b) {   // 片方の「試合を始めた」登録が届いていない（12/19）：届いていない側の、本人の鍵つきの合図がこの試合に来ていれば、2人で試合をしていた証拠として登録を埋める
      const h0 = RHB.get(m) || {}, miss = r.a === a.id ? r.op : r.op === a.id ? a.id : "", hv = miss ? h0[miss] : null;
      if (!hv || !hv.au) return J({ err: "no" }, 404);
      r.b = miss; await st.put(k, r);
    }
    if (r.a !== a.id && r.b !== a.id) return J({ err: "no" }, 404);
    if (r.v) return J({ ...view(a, now, CC), void: 1 });
    if (r.w) return J({ ...view(a, now, CC), ...delta(r), d: singlesDelta(r, a.id), prot: r.p === a.id ? 1 : 0, cap: r.d ? 0 : 1, why: ffWhy(r.y), cs: r.cs ? 1 : 0, win: r.w === a.id ? 1 : 0, pg: pgOf(r, a.id) });
    // どちらが抜けたかは、申し出の早さではなく「サーバーへの合図（rhb、5秒おき）が途切れていたか」で決める。
    // 回線を切った側は、その間サーバーにも合図を送れない。切られた側は送り続けている
    const hb = RHB.get(m) || {}, stale = x => !!x && hbEl(x, now) > 12, oid = r.a === a.id ? r.b : r.a;   // 「切った」のは、いま合図が止まっている人だけ（過去の一瞬の途切れや、サーバーの入れかえで記録が消えたことでは決めない）
    // 何が起きたかの集計（日ごと）：あとで「切っていないのに負け」が出ていないかを数字で確かめるため
    const ffc = async w => { try { const fk = "ffs:" + day, f = (await st.get(fk)) || {}; f[w] = (f[w] | 0) + 1; await st.put(fk, f); } catch (e) {} };
    // 申し出てきた人は、いまここにいる（申し出も合図として数える）。ただし、その前に合図が12秒より長く止まっていたら「途切れていた」と残す（12/13）：
    // 前は、画面を閉じて止まっていた側が戻ってすぐ申し出ると、止まっていたことが帳消しになり、点数が上なら抜けた側の勝ちになっていた
    { const me = hb[a.id] || (hb[a.id] = { t: now, g: 0, st: GT.S }); if (hbEl(me, now) > 12) me.g = now; me.t = now; me.st = GT.S; if (!RHB.has(m)) RHB.set(m, hb); }
    // 点数は「最初の申し出の時」のものを使う（12/13）：申し出の後も端末の試合が動いていて、サーブ権のある側が、動かない相手に1人で点を足せた。
    // その点数が合図で届き、「進んでいる方の点数」で決めていたので、切れた時に勝っていた側が負けになっていた。
    // r.s＝それぞれが申し出た時の点数（その人から見た [自分, 相手] とサーブ権）、r.h＝最初の申し出の時に合図に残っていた点数
    const mc = Array.isArray(b.sc) && b.sc.length === 2 ? { s: [Math.max(0, Math.min(99, b.sc[0] | 0)), Math.max(0, Math.min(99, b.sc[1] | 0))], sv: b.sv ? 1 : 0 } : null;
    { let ch = false; const hs = x => x && Array.isArray(x.s) ? { s: [x.s[0] | 0, x.s[1] | 0], sv: x.sv ? 1 : 0, verified: !!x.verified } : null;
      if (!r.h) {
        r.h = {};
        const ids = [a.id, oid];
        for (const id of ids) { const v = hs(hb[id]); if (v) r.h[id] = v; }
        // 控えは減点の確認専用。勝敗を決める sOf には混ぜない。
        if (ids.some(id => !r.h[id])) {
          const backup = await st.get("hs:" + m);
          for (const id of ids) {
            const v = hs(backup?.[id]);
            if (!r.h[id] && v) (r.hBackup ??= {})[id] = v;
          }
        }
        ch = true;
      }
      if (!r.s) r.s = {}; if (!r.s[a.id]) { const v = mc || r.h[a.id] || hs(hb[a.id]); if (v) { r.s[a.id] = v; ch = true; } }
      if (ch) await st.put(k, r); }
    const sOf = id => (r.s && r.s[id]) || (r.h && r.h[id]) || null;   // その人から見た点数（申し出の時 → 最初の申し出の時の合図）
    const gap = x => !!x && !!x.g && now - x.g <= 25;   // 少し前まで、合図が12秒より長く止まっていた
    // どちらが切ったか分からない時（両方ともサーバーとはつながっている／記録が無い）は、無効にせず、その時の点数で決める。
    // 少し待って（相手の合図が途切れれば、ふつうに相手の負け）、16秒たっても分からなければ：点数が上の側の勝ち、同点ならサーブ権を持っていた側の勝ち
    let wid = a.id, lid = oid, prot = 0, y = "";   // y：どの道で決まったか（12/15）。記録（rf の y・e）に残し、画面に出す理由（why）のもとにする
    // 画面を離れていた側（別のタブに移った・画面が止まっていた）は、サーバーへの合図が届いていても「切った側」にする。両方とも離れていた時は、これまでどおり点数で決める
    const away = x => !!x && !!x.aw && now - x.aw.t <= 12, opAway = away(hb[oid]) && !away(hb[a.id]), meAway = away(hb[a.id]) && !away(hb[oid]) && !!hb[oid] && !stale(hb[oid]);
    const opGap = gap(hb[oid]) && !gap(hb[a.id]), meGap = gap(hb[a.id]) && !gap(hb[oid]) && !!hb[oid] && !stale(hb[oid]);   // 合図が止まっていた側は、戻ってきても「切った側」（両方とも止まっていた時は点数で決める）
    // 相手がもう試合の結果（rate）を送っていた（12/13）：相手の試合は終わっていて、合図が止まったのは終わったから（切ったのではない）。
    // 前は、最後の1点が届かずに「相手が抜けた」と思った負けた側が申し出ると、勝った側の合図が止まっているので勝った側の負けになり、勝ったのにレートが下がっていた。
    // 相手の申告が、申し出た人の端末の点数と合えば、その結果で決める（合わない時は、切ったとはみなさず、点数で決める）
    const rr = await st.get("rm:" + m), done = !!rr && rr.id === oid && rr.op === a.id && now - rr.t <= 900;
    let rq = null;
    // 相手の「勝った」で申し出た人を負けにするのは、申し出た人の端末でも相手がリードしていた時だけ（12/21）：前は同点も同じに扱い、10-10 のまま「相手の勝ちで終わっていました」でレートが減っていた。
    // 同点から相手が勝つには2点要る（2点差）。その2点は申し出た人の画面に無い点なので、どちらが正しいか分からない。同点の時は、結果を送った相手の勝ちのまま（勝った側は損をしない）、申し出た人は守る負け（tie）
    let tie = false;
    if (done) { const ms = sOf(a.id), mh = ms ? ms.s : hb[a.id] && Array.isArray(hb[a.id].s) ? hb[a.id].s : null; if (!rr.win) rq = true; else if (!mh || mh[1] >= mh[0]) { rq = false; tie = !!mh && mh[1] === mh[0]; } }   // rq：申し出た人の勝ちか（null＝点数で決める）
    // 相手の合図が止まっていても、申し出た人も少し前まで止まっていた時（両方とも途切れた）は、すぐには決めない。16秒待っても相手が戻らなければ相手の負け、戻ってくれば点数で決める
    const stCut = stale(hb[oid]) && (!gap(hb[a.id]) || (!!r.c && r.c.id === a.id && now - r.c.t >= 16));
    const opCut = !done && (stCut || opAway || opGap || (!hb[oid] && hb[a.id] && r.c && r.c.id === a.id && now - r.c.t >= 16));   // 相手の合図が止まっている／16秒待っても相手の記録だけ無い（相手がもう結果を送っていれば、切ったとはみなさない）
    // 合図が止まった側が、止まる前の合図でリードしていた／試合の終わりの合図（fin）を送っていた（12/19）：試合を最後まで終えて、結果（rate）がまだ届いていないだけかもしれない。
    // 前はすぐ「止まった側の負け」に決めていて、11-6 で勝った画面の人が、結果が数秒遅れて届くと「抜けた判定」で負けになっていた。最初の申し出から15秒までは結果を待つ。
    // 結果が届けば、上の「相手がもう結果を送っていた」の決め方になる。15秒たっても届かなければ、今までどおり止まった側の負け（わざと切って負けを消す手はふさいだまま）
    if (opCut && !opAway && hb[oid] && (stale(hb[oid]) || opGap)) {
      const ho = hb[oid], hs = Array.isArray(ho.s) ? ho.s : null, ahead = (!!ho.fin && now - ho.fin <= 60) || (!!hs && hs[0] > hs[1]);
      if (ahead && (!r.c || r.c.id === a.id)) {
        if (!r.c) { r.c = { id: a.id, t: now }; await st.put(k, r); await ffc("wait_lead"); }   // 何回待ったか（日ごと、1試合1回）
        if (now - r.c.t < 15) return J({ wait: 1 });
      }
    }
    if (rq !== null) { if (!rq) { wid = oid; lid = a.id; } if (tie) prot = 1; y = rq ? "done_win" : tie ? "done_tie" : "done_lose"; await ffc(y); await st.delete("rm:" + m); }
    else if (!opCut && (meAway || meGap)) { wid = oid; lid = a.id; y = meAway ? "lose_away" : "lose_gap"; await ffc(y); }
    else if (!opCut) {
      if (!r.c || r.c.id !== a.id) { if (!r.c) { r.c = { id: a.id, t: now }; await st.put(k, r); } return J({ wait: 1 }); }
      if (now - r.c.t < 16) return J({ wait: 1 });
      // 両方の点数がある時は、点の合計が少ない方（＝切れる前の、両方が認めている所）。合計が同じで中身が違えば、試合を先に届けた側（ふつうは部屋を作った側＝点数の正）
      const va = sOf(a.id), vo = sOf(oid), ma = va ? { my: va.s[0], op: va.s[1], sv: va.sv } : null, mo = vo ? { my: vo.s[1], op: vo.s[0], sv: vo.sv ? 0 : 1 } : null;
      const sc = ma && mo ? (ma.my + ma.op < mo.my + mo.op ? ma : ma.my + ma.op > mo.my + mo.op ? mo : r.a === a.id ? ma : mo) : ma || mo;
      if (!sc) { r.v = 1; await st.put(k, r); await after(() => sqDone(m, [r.a, r.b], now)); await ffc("void_noinfo"); return J({ ...view(a, now, CC), void: 1 }); }   // 点数がどこにも無い（まず起きない）
      const aw = sc.my > sc.op || (sc.my === sc.op && sc.sv);
      if (!aw) { wid = oid; lid = a.id; } prot = 1;   // どちらが切ったか分からない時は、点数が下だった側もレートは減らさない（残った側を守る。他の対戦ゲームと同じ）
      y = sc.my === sc.op ? "score_serve" : "score"; await ffc(y);
    } else { y = !hb[oid] ? "win_nohb" : stale(hb[oid]) ? "win_stopped" : opAway ? "win_away" : "win_gap"; await ffc(y); }
    const o = await st.get("a:" + oid);
    if (!o) return J({ err: "no op" }, 404);
    season(o, now);
    const run0 = titles && !r.test ? { v: Titles.streak(lid === a.id ? a : o) } : null;   // 負けた側の連勝の控え（守った負けなら下で戻す）
    if (titles && !r.test) Titles.match({[a.id]:a,[oid]:o},[wid],[lid],now,{
      ranked:!r.cs, profile:lgProf, gap:wid === a.id ? o.rt-a.rt : a.rt-o.rt
    });
    if (r.cs) {
      if (titles) { await st.put(accountKey,a); await st.put("a:"+oid,o); }
      Object.assign(r, { w: wid, d: 0, y, e: now });
      await recordResult(st, k, r, ranking); await after(() => sqDone(m, [a.id, oid], now));
      return async st => {
        await forfeitRewards(st, m, [wid], now, env);
        if (!await reloadAccount()) return J({ err: "auth" }, 401);
        return J({ ...view(a, now, CC), d: 0, prot: 0, why: ffWhy(y), cs: 1, win: wid === a.id ? 1 : 0 });
      };   // カジュアル：勝ち負けはゲームに伝える（レートは動かさない）
    }
    const fpk = "rw:" + day + ":" + wid + ">" + lid, fpn = (await st.get(fpk)) | 0;
    await st.put(fpk, fpn + 1);
    const W_ = wid === a.id ? a : o, L_ = wid === a.id ? o : a, rw = W_.rt || RT0, rl = L_.rt || RT0;
    useProtection(W_, "s", r.started ?? r.t, protectFrom);
    let pgd = false;   // 負けた側が、ランク保護（調整の後の5試合）で守られたか
    if (await leadGuard(st, day, m, [lid], [wid], y, r, r)) {
      prot = 1; r.g = 1;   // 点数でリードしていた側が負けにされた：負けた側のレートは減らさない（ランク保護の枠は使わない）
    } else if (y !== "done_tie") pgd = useProtection(L_, "s", r.started ?? r.t, protectFrom);   // done_tie はもう守る負けなので、ランク保護の枠を使わない
    if (prot && !r.g && y !== "done_tie") {   // done_tie は相手の端末がもう勝ちを送っていた時だけ＝わざと切って起こせないので、1日2回の数に入れない   // 「分からない」でレートを守るのは、1人1日2回まで（わざと試合の通信だけ切る人を止める。3回目からは点数が下の側の負け）
      const pn = L_.dcp && L_.dcp.d === day ? L_.dcp.n | 0 : 0;
      if (pn >= 2) { prot = 0; await ffc("protect_over"); } else { L_.dcp = { d: day, n: pn + 1 }; await ffc("protect"); }
    }
    if (run0 && (prot || pgd)) Titles.keepStreak(L_, run0.v);   // レートが減らない負けは、連勝も途切れさせない（12/28）
    const d = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (rl - rw) / 400)))));
    W_.rt = rw + d; peak(W_); if (!prot) { L_.rt = pgd ? rl : Math.max(0, rl - d); L_.rl = (L_.rl | 0) + 1; if (!pgd && ((r.q && r.q[lid]) || (hb[lid] && hb[lid].q))) lqAdd(L_, m, now); } W_.rw = (W_.rw | 0) + 1;   // ランク保護で守った負けは、あとでランクも減らさない。   // lqAdd：負けた側が結果の画面を見ないまま閉じていた時に、あとでランクを引くための控え
    await cwWin(st, W_, now);
    await after(async st => { const lb = await lbGet(st, "lb:" + seaN(now)); for (const x of [a, o]) lb[x.id] = [x.rt ?? RT0, x.nm || "", x.ch || "", x.rw | 0, x.rl | 0]; lbTrim(lb); lbDirty(st); });
    await susNote(st, day, W_, L_, fpn + 1, now);
    if (ranking) await Week.match(st, r, [a, o], [wid], [lid], y.startsWith("done_"), rankClock(now,r.test ? null : env));
    r.w = wid; r.l = lid; r.d = d; r.loss = prot || pgd ? 0 : -d; if (prot) r.p = lid; r.y = y; r.e = now; await recordResult(st, k, r, ranking); await after(() => sqDone(m, [a.id, oid], now));   // y・e：決まった道と時刻（あとから「なぜ負けになったか」を記録で答えられるように）
    await st.put("a:" + o.id, o); await st.put("a:" + a.id, a);
    return J({ ...view(a, now, CC), ...delta(r), d: singlesDelta(r, a.id), prot: r.p === a.id ? 1 : 0, why: ffWhy(y), win: wid === a.id ? 1 : 0, pg: pgOf(r, a.id) });
  });
  if (action === "rate") return settleMatch(async (st, after) => {
    const m = String(b.m || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 24), op = String(b.op || "").slice(0, 20); let win = !!b.win;
    resultMatch = m;
    // 対戦中の合図（点数・離れていたか）：メモリに無ければ（サーバーが入れかわった）、ストレージに残した分を使う
    const hbOf = async () => { const hm = RHB.get(m); if (hm && Object.keys(hm).some(k => k !== "_t" && hm[k] && hm[k].s)) return hm; try { return (await st.get("hs:" + m)) || {}; } catch (e) { return {}; } };
    a.nm = ngSafe(String(b.nm || "").replace(/[<>&"'\n\r]/g, "").slice(0, 12)); if (b.ch) a.ch = profileChar(b.ch);
    // 相手が古い版で結果を送ってこない試合：自分の結果だけで記録（相手は1000とみなし、幅は半分、1日15試合まで）
    if (b.solo) {
      if (m.length < 8) return J({ err: "bad" }, 400);
      const last = await st.get("sqLast:" + a.id);
      if (!last || now - last.t > 10800) return J({ err: "match" }, 400);
      if (last.cs || await st.get("rf:" + m) || await st.get("rd:" + m))
        return J({ ...view(a, now, CC), d: 0 });
      const soloKey = "rsDone:" + a.id + ":" + m;
      if ((await st.get("rd:solo:" + a.id + ":" + m))?.g) return J({ ...view(a, now, CC), ...guardedR });   // 12/20-ref までの控え
      const prev = await st.get(soloKey);
      if (prev?.g) return J({ ...view(a, now, CC), ...guardedR });
      if (prev) return J({ ...view(a, now, CC), d: prev.d, pg: prev.pg ? 1 : 0 });
      // 12/21（1.0.6）：自分の申告だけ（solo）ではレートを動かさない。相手の番号が取れなかった時にゲームが新しい番号で送ってくるので、
      // 同じ試合をもとの番号の結果と二重に数え、ランク保護の枠も二重に使えてしまう（Codex の指摘）。古い版はランダム対戦に入れないので、相手の確認がある道で決まる
      await st.put("a:" + a.id, a);
      return J({ ...view(a, now, CC), d: 0 });
    }
    if (m.length < 8 || !op || op === a.id) return J({ err: "bad" }, 400);
    const rfx = await st.get("rf:" + m);
    if (rfx && !((rfx.a === a.id && rfx.op === op) || (rfx.a === op && rfx.op === a.id))) return J({ err: "match" }, 400);
    if (rfx && (rfx.w || rfx.v)) return J({ ...view(a, now, CC), ...delta(rfx), ...(rfx.p === a.id ? { d: 0, why: ffWhy(rfx.y), ...(rfx.g ? { lg: 1 } : {}) } : rfx.w ? { d: singlesDelta(rfx, a.id), pg: pgOf(rfx, a.id) } : {}), ...(rfx.cs ? { cs: 1 } : {}) });   // 途中抜けでもう決着した試合は、二重に数えない（決まった結果は返す）
    { let dn = RMD.get(m); if (!dn && m.length >= 8) { try { dn = await st.get("rd:" + m); } catch (e) {} } if (dn) return J({ ...view(a, now, CC), ...delta(dn), ...singlesResult(dn, a.id), cs: dn.cs ? 1 : 0 }); }   // もう決まった試合：決まった結果をそのまま返す（二重に数えない）。サーバーが入れかわっても、ストレージに残した結果で返す
    const mk = "rm:" + m, r = await st.get(mk);
    const pending = r && now - r.t <= 900;
    if (pending && !((r.id === a.id && r.op === op) || (r.id === op && r.op === a.id))) return J({ err: "match" }, 400);
    const match = rfx || (pending ? r : await singlesPair(st, a.id, op, now));
    if (!match || (match.np && !match.b)) return J({ err: "match" }, 400);   // 列で組んでいない試合（np）は、相手も同じ番号で登録していないと決めない（12/22）
    const cs = !!match.cs, started = match.started ?? match.t;
    if (!pending) {
      await st.put(mk, { id: a.id, op, win, cs, started, reported: typeof b.win === "boolean", ...(titles && b.ts && {ts:Titles.stats(b.ts)}), t: now }); await st.put("a:" + a.id, a);
      // 先に送った側（ふつうは部屋を作った側）は、前は「待ち」だけ返されて、22秒後の聞き直しまでレートの増減が結果画面に出なかった。
      // 相手の結果はふつう1秒以内に届くので、ここで4秒まで待ち、決まったらその結果を返す（a は古くなるので読み直す。ここから先は a を書かない）
      return async st => {
        for (let i = 0; i < 8; i++) {
          await new Promise(r2 => setTimeout(r2, 500));
          const dn = RMD.get(m);
          if (dn) { const a2 = (await st.get("a:" + a.id)) || a; return J({ ...view(a2, now, CC), ...delta(dn), ...singlesResult(dn, a.id), cs: dn.cs ? 1 : 0 }); }   // 12/20：種類と保護も返す（前は先に送った側だけ「ランク保護中」が出なかった）
        }
        return J({ ...view(a, now, CC), wait: 1 });
      };
    }
    // 相手の結果が届かない時（負けた相手がすぐゲームを閉じた等）：同じ人が20秒以上あとにもう一度送ってきたら、片方の結果だけで決める。
    // ・この2人が本当に試合を始めた記録（rf）があること
    // ・「勝った」の申告は、相手の端末が試合中に送っていた合図の点数（相手から見て、自分が負けていない）と合うこと。「負けた」の申告は自分に不利なのでそのまま通す
    let single = false;
    if (r.id === a.id) {
      if (now - r.t >= 20 && r.op === op && r.win === win) {
        const rf = await st.get("rf:" + m), proof = !!rf && !!rf.b && ((rf.a === a.id && rf.b === op) || (rf.a === op && rf.b === a.id));
        const ho = (await hbOf())[op], okWin = !!ho && Array.isArray(ho.s) && ho.t >= r.t - 15 && ho.s[1] >= ho.s[0] && ho.s[1] >= 3;
        if (proof && (!win || okWin)) single = true;
      }
      if (!single) return J({ ...view(a, now, CC), wait: 1 });
      try { const fk = "ffs:" + day, f = (await st.get(fk)) || {}, w = win ? "rate_single_win" : "rate_single_lose"; f[w] = (f[w] | 0) + 1; await st.put(fk, f); } catch (e) {}
    }
    const start = rfx;
    const both = !single && r.win !== win && start?.b && start.t <= r.t && now - start.t <= 3600 &&
      ((start.a === a.id && start.b === op) || (start.a === op && start.b === a.id));
    const confirmed = both && r.reported && r.id === op && r.op === a.id && typeof b.win === "boolean" && r.t - start.t >= 10;
    await st.delete("rf:" + m);   // 決着後は途中抜けで決め直さない。保護した場合だけ結果を残す
    let route = single ? (win ? "rate_single_win" : "rate_single_lose") : "rate";
    if (!single && r.id === op && r.op === a.id && r.win === win) {
      // 両方が同じ結果（ふつうは両方「勝った」：途中で切れて、どちらも相手が抜けたと思った）を送ってきた（12/13）：前はどちらのレートも動かなかった。
      // 無効にはせず、対戦中の合図で決める。①画面を離れていた側の負け ②相手の端末の合図でも点数が上だった側の勝ち（自分の端末の申告だけでは勝ちにしない）
      // どちらとも言えない時（両方の点数の見え方が食い違う・合図が無い）だけ、これまでどおり動かさない
      const hb = await hbOf(), A_ = hb[a.id], B_ = hb[op], away = x => !!x && !!x.aw && now - x.aw.t <= 120;
      let res = null, why = "";
      if (away(A_) && !away(B_)) { res = false; why = "away"; } else if (away(B_) && !away(A_)) { res = true; why = "away"; }
      else {
        const ma = A_ && Array.isArray(A_.s) ? { my: A_.s[0], op: A_.s[1] } : null, mo = B_ && Array.isArray(B_.s) ? { my: B_.s[1], op: B_.s[0] } : null;   // どちらも a から見た点数
        const cA = !!mo && mo.my > mo.op, cB = !!ma && ma.op > ma.my;   // a が上だと b の端末も言っている／b が上だと a の端末も言っている
        if (cA && !cB) { res = true; why = "score"; } else if (cB && !cA) { res = false; why = "score"; }
      }
      try { const fk = "ffs:" + day, f = (await st.get(fk)) || {}, w = res === null ? "rate_same_void" : "rate_same_" + why; f[w] = (f[w] | 0) + 1; await st.put(fk, f); } catch (e) {}   // 何回起きたか（日ごと）
      if (res !== null) { win = res; route = "rate_same_" + why; }
      else { await st.delete(mk); return J({ err: "mismatch", ...view(a, now, CC) }, 409); }
    } else if (!single && (r.id !== op || r.op !== a.id || r.win === win)) { await st.delete(mk); return J({ err: "mismatch", ...view(a, now, CC) }, 409); }
    const o = await st.get("a:" + op); if (!o) return J({ err: "no op" }, 404);
    season(o, now);
    const pk = "rw:" + day + ":" + (win ? a.id + ">" + op : op + ">" + a.id), pn = (await st.get(pk)) | 0;   // 同じ人が同じ相手に勝った回数（勝ったり負けたりの連戦は何回でも動く）
    let d = 0, loss = 0;
    const result = { t: now, cs, both: !!both, w: win ? a.id : op, l: win ? op : a.id, d: 0, loss: 0 };
    let run0 = null;   // 負けた側の連勝の控え（守った負けなら下で戻す）
    if (titles && !start?.test && !r.test && r.reported && typeof b.win === "boolean") {
      run0 = { v: Titles.streak(win ? o : a) };
      Titles.match({[a.id]:a,[op]:o},[result.w],[result.l],now,{
        ranked:!cs, profile:lgProf, gap:win ? o.rt-a.rt : a.rt-o.rt,
        reports:confirmed ? { [op]:r.ts, [a.id]:Titles.stats(b.ts) } : {}
      });
    }
    if (!cs && pn < PAIR_MAX) {
      const W_ = win ? a : o, L_ = win ? o : a, rw = W_.rt || RT0, rl = L_.rt || RT0;
      d = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (rl - rw) / 400)))));
      useProtection(W_, "s", started, protectFrom);
      if (await leadGuard(st, day, m, [L_.id], [W_.id], route, start)) result.g = 1;   // 点数でリードしていた側が負けにされた：負けた側は動かさない（ランク保護の枠も使わない）
      else { loss = useProtection(L_, "s", started, protectFrom) ? 0 : -d; L_.rt = Math.max(0, rl + loss); L_.rl = (L_.rl | 0) + 1; }
      if (run0 && (result.g || loss === 0)) Titles.keepStreak(L_, run0.v);   // レートが減らない負けは、連勝も途切れさせない（12/28）
      W_.rt = rw + d; peak(W_); W_.rw = (W_.rw | 0) + 1;
      await cwWin(st, W_, now);
      if (ranking) await Week.match(st, result, [a, o], [W_.id], [L_.id], route === "rate" || route === "rate_single_lose", rankClock(now,start?.test || r.test ? null : env));
      await st.put(pk, pn + 1); await susNote(st, day, W_, L_, pn + 1, now);
      await after(async st => { const lb = await lbGet(st, "lb:" + seaN(now)); for (const x of [a, o]) lb[x.id] = [x.rt ?? RT0, x.nm || "", x.ch || "", x.rw | 0, x.rl | 0]; lbTrim(lb); lbDirty(st); });
    }
    await st.delete(mk);
    if (RMD.size > 4000) { for (const [k, v] of RMD) if (now - v.t > 900) RMD.delete(k); }
    result.d = d; result.loss = loss;
    if (result.g) await st.put("rf:" + m, { a: a.id, op, ...start, ...result, p: result.l, y: "score", e: now });   // a・op：あとから届いた再送も、この2人の試合として照らし合わせる
    await after(() => RMD.set(m, result));   // 決まった結果をしばらく覚えておく（先に送って待っていた側が、あとで聞き直した時に返す）
    await after(() => sqDone(m, [a.id, op], now));   // 結果が決まった：すぐ次の相手を探せる（12/19）
    await recordResult(st, "rd:" + m, result, ranking);
    try { await st.delete("hs:" + m); } catch (e) {}   // サーバーが入れかわっても返せるように、ストレージにも残す
    await st.put("a:" + o.id, o); await st.put("a:" + a.id, a);
    return async st => {
      if (confirmed && evOn(now, env)) {
        await evRated(st, m, [win ? a.id : op], [win ? op : a.id], now, env);
        if (!await reloadAccount()) return J({ err: "auth" }, 401);
      }
      if (confirmed) { await Invite.rated(st, m, [a.id, op], now); if (!await reloadAccount()) return J({ err: "auth" }, 401); }   // 友だち招待の試合数（両方の報告が一致した試合だけ）
      if (both) await lunchRated(st, m, a.id, now, [win ? a.id : op, win ? op : a.id], titles);
      return J({ ...view(a, now, CC), ...delta(result), ...singlesResult(result, a.id), cap: !cs && pn >= PAIR_MAX ? 1 : 0, cs: cs ? 1 : 0 });
    };
  });
  if (action === "lb" && b.k === "p") {
    const pl = (await st.get("lbp:" + seaN(now))) || {}, all = Object.entries(pl).sort((p, q) => q[1][0] - p[1][0]);
    const i = all.findIndex(x => x[0].split("+").includes(a.id)), off = Math.max(0, Math.min(all.length, b.off | 0));
    const pg = all.slice(off, off + 100), title = await titleIndex(st, pg.flatMap(([id]) => id.split("+")));
    const hd = ranking && await Week.outfits(st, pg.flatMap(([id]) => id.split("+")), rankApi);
    return J({ off, top: pg.map(([id, v]) => ({ ...(ranking && { hd: hd(id.split("+")[0]).hd, cs: hd(id.split("+")[0]).cs, hd2: hd(id.split("+")[1]).hd, cs2: hd(id.split("+")[1]).cs }), title: title(id.split("+")[0]), title2: title(id.split("+")[1]), me: id.split("+").includes(a.id) ? 1 : 0, rt: v[0], nm: ngSafe(v[1] || ""), nm2: ngSafe(v[2] || ""), ch: profileChar(v[3]), ch2: profileChar(v[4]), w: v[5], l: v[6] })), my: i < 0 ? 0 : i + 1, n: all.length, band: [], ...view(a, now, CC) });
  }
  if (action === "lb") {
    const lb = b.k === "d" ? (await st.get("lbd:" + seaN(now))) || {} : await lbGet(st, "lb:" + seaN(now));
    const all = Object.entries(lb).sort((p, q) => q[1][0] - p[1][0]);
    const i = all.findIndex(x => x[0] === a.id);
    const off = Math.max(0, Math.min(all.length, b.off | 0));
    const pg = all.slice(off, off + 100), pks = await Promise.all(pg.map(([id]) => pkOf(st, id)));
    const title = await titleIndex(st, pg.map(([id]) => id));
    const hd = ranking && await Week.outfits(st, pg.map(([id]) => id), rankApi);
    return J({ off, ...(ranking && { myGr: Week.grade(i + 1) }), top: pg.map(([id, v], n) => ({ ...(ranking && { hd: hd(id).hd, cs: hd(id).cs, gr: Week.grade(off + n + 1) }), title: title(id), me: id === a.id ? 1 : 0, rt: v[0], nm: ngSafe(v[1] || ""), ch: profileChar(v[2]), w: v[3], l: v[4], pk: pks[n] })), my: i < 0 ? 0 : i + 1, n: all.length, band: RBAND, ...view(a, now, CC) });
  }
  if (action === "bpc") {   // バトルパス：段のジェム・チケット・シューズ／ガットを受け取る（1段1回。有料の列はアップグレードしたシーズンだけ）。コインと経験値はゲーム側
    const t = b.t | 0, row = b.row === "p" ? "p" : "f", sn = seaN(now);
    const g = row === "f" ? ([10, 30].includes(t) ? 5 : t === 50 ? 50 : 0) : (t === 50 ? 390 : t >= 5 && t < 50 && t % 5 === 0 ? 40 : 0);
    const tk = row === "p" && t === 42 ? 1 : 0;   // キャラ引換券
    const gt = (row === "p" ? [3, 8, 13, 23, 28, 38, 43, 48] : [20, 40, 50]).includes(t) ? 1 : 0;   // ガチャチケット
    const GR = row === "p" ? { 12: ["sh", "R"], 37: ["sh", "R"], 22: ["gt", "R"], 47: ["gt", "R"], 30: ["sh", "SR"] }[t] : null;   // シューズ・ガット
    if (t < 1 || t > 50 || (!g && !tk && !gt && !GR)) return J({ err: "bad" }, 400);
    if (row === "p" && a.bpu !== sn) return J({ err: "locked" }, 403);
    if (!a.bpc || a.bpc.s !== sn) a.bpc = { s: sn, f: [], p: [] };
    if (a.bpc[row].includes(t)) return J({ ...view(a, now, CC), err: "have" }, 409);
    { // 段は、サーバーに保存されたパスのポイントで届いている所まで（保存が少し遅れて届く分として1段の余裕）（12/27）
      const pb = (lgProf(a.p) || {}).bp, pp = pb && typeof pb === "object" && pb.s === sn && Number.isFinite(+pb.p) ? Math.max(0, +pb.p) : 0;
      if (t > Math.floor(pp / 150) + 1) return J({ ...view(a, now, CC), err: "tier" }, 409); }
    a.bpc[row].push(t); a.gem = (a.gem | 0) + g; if (tk) a.cht = (a.cht | 0) + 1; if (gt) a.gtk = (a.gtk | 0) + 1;
    if (row === "p" && t === 50 && COS_BP[sn]) { a.cos = a.cos || []; for (const k of COS_BP[sn]) if (!a.cos.includes(k)) a.cos.push(k); }   // 限定の衣装
    let gg = null, gc = 0;
    if (GR) {   // まだ持っていない物から1つ。全部持っていればコイン
      // 12/15：「持っている物」に、端末のデータの持ち物（コインのガチャ・コインの買い物で手に入れた物）も入れる。
      // 前はサーバーの記録（ジェム・チケットのガチャ、ジェムの買い物、パス）しか見ていなくて、コインのガチャで持っている靴がパスでまた当たり、何も増えなかった。
      // サーバーの記録の番号は数のことも文字のこともあるので、文字にそろえて比べる
      const [k, r] = GR; a.gear = a.gear || {}; const cur = Array.isArray(a.gear[k]) ? a.gear[k] : [], have = new Set(cur.map(String));
      try { const o = (lgProf(a.p) || {}).gr; const w = o && o[k] && o[k].own; if (w && typeof w === "object") for (const id of Object.keys(w)) if (w[id]) have.add(String(id)); } catch (e) {}
      const L = Object.entries(SS_GEAR[k] || {}).filter(([id, x]) => x === r && !have.has(id)).map(([id]) => id);
      if (L.length) { const id = L[crypto.getRandomValues(new Uint32Array(1))[0] % L.length]; a.gear[k] = [...cur, id]; gg = [k, id, r]; } else gc = r === "SR" ? 800 : 400;
      gdCredit(a, gc);   // かわりのコイン（ゲーム側で足して保存で届く）も、使える分とは別に通す（12/19）
    }
    const v = await put(); const o = await v.json(); return J({ ...o, gg, gc });
  }
  if (action === "srack") {
    if (a.srGift) a.srSeen = 1;   // 通知だけ。端末側で抽選・加算しない
    else if (a.spent >= SR_LINE) a.srGot = 1;   // 旧版が配布済みの特典
    return put();
  }
  return J({ err: "not found" }, 404);
}

// 組み合わせは sq/dq だけが発行する。再戦は直前の試合の清算後に限る。
export async function refJoin(st, m, id, sec, now = Math.floor(Date.now() / 1000)) {
  if (typeof m !== "string" || !matchPattern.test(m) || typeof id !== "string" || typeof sec !== "string" || !sec) return null;
  const hash = await sha(sec);
  return st.transaction(async tx => {
    const a = await tx.get("a:" + id), code = m.slice(0, 10), room = await tx.get("refRoom:" + code);
    if (!signedIn(a, hash) || a.ban || !room?.teams.flat().includes(id)) return null;
    const key = "refMatch:" + m;
    const existing = await tx.get(key);
    if (existing) return existing.legacy ? null : room.teams;
    const n = Number(m.slice(11));
    if (now - room.t > (n ? 10800 : 120)) return null;
    if (n) {
      const last = code + (n === 1 ? "" : "r" + (n - 1));
      const prev = await tx.get("refMatch:" + last);
      if (prev?.legacy) {
        if (code[0] === "q" ? !(await tx.get("dqx:" + last))?.done : !await tx.get("rd:" + last)) return null;
      } else if (!prev?.result) return null;
    }
    for (const uid of room.teams.flat()) {
      const p = await tx.get("refActive:" + uid);
      if (p && now - p.t <= 10900) return null;
    }
    for (const uid of room.teams.flat()) await tx.put("refActive:" + uid, { m, t: now });
    await tx.put(key, { t: now });
    return room.teams;
  });
}

export async function refSettle(st, m, s, verdict, env, now = Math.floor(Date.now() / 1000)) {
  const day = jstDay(now), room = await st.get("refRoom:" + m.slice(0, 10));
  if (!room) return null;
  const teams = room.teams, ids = teams.flat(), dbl = ids.length === 4;
  const rt = dbl ? "drt" : "rt", rw = dbl ? "drw" : "rw", rl = dbl ? "drl" : "rl";
  const finish = won(...s) || won(s[1], s[0]);
  const key = "refMatch:" + m;
  const record = await st.transaction(async tx => {
    const x = await tx.get(key);
    if (!x || x.result) return x;
    const acc = {}, result = {};
    for (const id of ids) {
      const a = await tx.get("a:" + id);
      if (a) { season(a, now); acc[id] = a; }
      if ((await tx.get("refActive:" + id))?.m === m) await tx.delete("refActive:" + id);
    }
    if (!finish && verdict.legacy) {
      for (const id of ids) result[id] = { m, legacy: true, op: dbl ? "" : ids.find(i => i !== id) };
      const out = { t: x.t, legacy: true, result };
      await tx.put(key, out);
      return out;
    }
    const dispute = !finish && verdict.dispute;
    let win = finish ? +(s[1] > s[0]) : verdict.win;
    const unresolved = dispute && (dispute.conflict.length || win == null);
    if (unresolved) win = undefined;
    if (dispute) {
      const fk = "ffs:" + day, f = (await tx.get(fk)) || {};
      f.ref_stopped = (f.ref_stopped | 0) + 1;
      if (dispute.conflict.length) f.ref_conflict = (f.ref_conflict | 0) + 1;
      if (unresolved) {
        // 明らかな離脱は数えない。試合結果と同じ取引で各参加者を一度だけ数える。
        f.ref_dispute = (f.ref_dispute | 0) + 1;
        const repeated = new Set();
        for (const id of ids) {
          const k = "refDispute:" + day + ":" + id;
          const count = ((await tx.get(k)) | 0) + 1;
          await tx.put(k, count);
          if (count >= 3) repeated.add(id);
        }
        const penalty = teams.map(team => team.some(id => repeated.has(id)));
        if (penalty[0] !== penalty[1]) {
          win = penalty[0] ? 1 : 0;
          f.ref_dispute_loss = (f.ref_dispute_loss | 0) + 1;
        }
      }
      await tx.put(fk, f);
    }
    const W = teams[win] || [], L = teams[1 - win] || [];
    const host = !finish && verdict.host && dbl && win === 1;
    const valid = W.length && ids.every(i => acc[i]);
    const tr = T => T.reduce((v, i) => v + (acc[i][rt] ?? RT0), 0) / T.length;
    const d = valid ? Math.max(1, Math.round(RK * (1 - 1 / (1 + 10 ** ((tr(host ? [L[0]] : L) - tr(W)) / 400))))) : 0;
    const ttScore = valid && titlesOn(env) && !room.test && !x.test && !unresolved;
    const run0 = ttScore ? Object.fromEntries(L.map(id => [id, Titles.streak(acc[id])])) : null;   // 負けた側の連勝の控え（守った負けなら下で戻す）
    if (ttScore) {
      Titles.match(acc,W,host ? [L[0]] : L,now,{ ranked:!room.cs, profile:lgProf, gap:tr(L)-tr(W) });
      if (finish) for (const id of W) Titles.result(acc[id],s[win],s[1-win],false,!!((verdict.mp | 0) & (1 << (1 - win))));   // 負けた側がマッチポイントでリードしていた（審判の一致した点数）＝大逆転
    }
    const lb = dbl ? (await tx.get("lbd:" + seaN(now))) || {} : {};
    for (const id of ids) {
      const a = acc[id], before = a?.[rt] ?? RT0, winner = W.includes(id);
      let protect = !valid || (host && id === L[1]) || (!unresolved && !winner && s[1 - win] > s[win]);
      if (!protect && !winner && verdict.ambiguous && !verdict.overrun?.includes(id)) {
        const n = a.dcp?.d === day ? a.dcp.n : 0;
        if (n < 2) { a.dcp = { d: day, n: n + 1 }; protect = true; }
      }
      if (run0 && protect && !winner && a && Object.hasOwn(run0, id)) Titles.keepStreak(a, run0[id]);   // レートが減らない負けは、連勝も途切れさせない（12/28）
      if (!protect) {
        a[rt] = Math.max(0, before + (winner ? d : -d));
        const k = winner ? rw : rl;
        a[k] = (a[k] | 0) + 1;
        if (winner) { peak(a); await cwWin(tx, a, now); }
        else if (!finish && (!dbl || host)) lqAdd(a, m, now);
      }
      const after = a?.[rt] ?? RT0;
      result[id] = { m, d: after - before, rt: after, win: !!valid && winner, prot: protect };
      if (a && valid) {
        if (env?.SS_RANK === "1" && !room.cs && !(host && id === L[1]) && !a.ban)
          result[id].rkd = await Week.score(tx, a, dbl ? "d" : "s", before, winner ? L : W, winner, finish, rankClock(now,ttScore ? env : null));
        lb[id] = [after, a.nm || "", a.ch || "", a[rw] | 0, a[rl] | 0];
        await tx.put("a:" + id, a);
      }
    }
    if (dbl) {
      lbTrim(lb);
      await tx.put("lbd:" + seaN(now), lb);
      const row = { A: teams[0], B: teams[1], pt: room.pt, t: x.t, done: 1, rp: {}, d: {} };
      for (const id of ids) { row.d[id] = result[id].d; row.rp[id] = +result[id].win; }
      if (ttScore) row.ttScore = true;
      if (host) row.lv = L[0];
      if (!finish || !valid) row.one = 1;
      if (valid && finish) await pairRating(tx, row, W, L, win === 0, tr, acc, now);
      await tx.put("dqx:" + m, row);
    } else if (valid) {
      const pk = "rw:" + day + ":" + W[0] + ">" + L[0], count = ((await tx.get(pk)) | 0) + 1;
      await tx.put(pk, count);
      await susNote(tx, day, acc[W[0]], acc[L[0]], count, now);
      await tx.put("rd:" + m, { ...(ttScore && {ttScore:true}), t: now, both: finish, w: W[0], l: L[0], d });
    }
    const out = { t: x.t, end: now, s, ...(dispute ? { dispute } : {}), finish: !!valid && finish, result };
    await tx.put(key, out);
    return { ...out, lb };
  });
  if (!record) return null;
  if (!dbl && record.lb) {
    const lb = await lbGet(st, "lb:" + seaN(now));
    Object.assign(lb, record.lb); lbTrim(lb); lbDirty(st);
  }
  if (record.finish) {
    const winners = ids.filter(i => record.result[i].win), losers = ids.filter(i => !record.result[i].win);
    if (dbl || record.end - record.t >= 10) { await evRated(st, m, winners, losers, now, env); await Invite.rated(st, m, ids, now); }
    await lunchRated(st, m, ids[0], now, dbl ? undefined : [...winners, ...losers]);
  }
  if (env?.SS_RANK !== "1" && record.result) {
    for (const row of Object.values(record.result)) delete row.rkd;
  }
  return record.result;
}

async function pairRating(st, x, W, L, aw, tr, acc, now) {
    const PT = x.pt || [0, 0], wP = aw ? PT[0] : PT[1], lP = aw ? PT[1] : PT[0];
    if (wP || lP) {
      const pk = "lbp:" + seaN(now), pl = (await st.get(pk)) || {}, pid = T => T.slice().sort().join("+"), pr = (T, isP) => isP && pl[pid(T)] ? pl[pid(T)][0] : isP ? RT0 : tr(T);
      const sw = pr(W, wP), sl = pr(L, lP), dp = Math.max(1, Math.round(RK * (1 - 1 / (1 + Math.pow(10, (sl - sw) / 400)))));
      const up = (T, dv, win) => { const k = pid(T), [i1, i2] = T.slice().sort(), o1 = acc[i1], o2 = acc[i2], v = pl[k] || [RT0, "", "", "", "", 0, 0]; pl[k] = [Math.max(0, v[0] + dv), (o1 && o1.nm) || v[1], (o2 && o2.nm) || v[2], (o1 && o1.ch) || v[3], (o2 && o2.ch) || v[4], v[5] + (win ? 1 : 0), v[6] + (win ? 0 : 1)]; };
      if (wP) up(W, dp, 1); if (lP && !x.g) up(L, -dp, 0);
      const pks = Object.keys(pl); if (pks.length > 900) pks.sort((p, q) => pl[q][0] - pl[p][0]).slice(800).forEach(k => delete pl[k]);
      await st.put(pk, pl);
    }
}
