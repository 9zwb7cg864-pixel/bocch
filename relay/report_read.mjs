import { digest } from "./security.js";

// 見回り専用。管理用の認証には使わない。
// 古いクライアントはヘッダーがない場合のみ従来の形式で受け付ける。
export function reportReadKey(req) {
  const auth = req.headers.get("Authorization");
  if (auth === null) return new URL(req.url).searchParams.get("k") || "";
  return /^Bearer ([!-~]+)$/i.exec(auth)?.[1] || "";
}

// 監視専用の鍵（新しい報告の番号と時刻だけを見る係）。見回り用の鍵・管理用の合言葉とは別の枠。
// Authorization: Bearer でだけ受ける（URL の ?k= では受けない）。合えば鍵を、合わなければ "" を返す。
// hash＝env.RP_MONITOR_HASH：「ss-monitor:」に鍵をつなげた文字（UTF-8）の SHA-256 を小文字の16進で書いたもの。
// 入っていない時・形がちがう時は、だれも通さない（監視用の入口は無効）。
export async function monitorKey(req, hash) {
  const want = typeof hash === "string" ? hash.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(want) || req.headers.get("Authorization") === null) return "";
  const key = reportReadKey(req);
  return key && await digest("ss-monitor:" + key) === want ? key : "";
}

/** 現行の bug: キーは発生時刻（秒、36進）＋乱数。過去の rp: は従来の一覧で扱う。 */
export async function recentReports(st, now, hours, includeText) {
  const since = Math.floor(now - hours * 3600);
  const first = since.toString(36), last = (now + 1).toString(36);
  // 桁数が変わる境界では、空の成功を返さず手動確認を求める。
  if (first.length !== last.length) return { incomplete: true, reports: [] };
  const rows = await st.list({ start: "bug:" + first, end: "bug:" + last, limit: 101 });
  const reports = [];
  for (const r of rows.values()) {
    if (!r || r.t < since || r.t > now || !Number.isInteger(r.t) ||
        !/^[0-9a-z]{1,16}$/.test(r.id)) return { incomplete: true, reports: [] };
    reports.push({ id: r.id, t: r.t, ...(includeText ? { text: String(r.txt || "").slice(0, 300) } : {}) });
  }
  return { incomplete: rows.size > 100, checkedAt: now, reports: reports.slice(0, 100) };
}
