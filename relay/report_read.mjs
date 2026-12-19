// 見回り専用。管理用の認証には使わない。
// 古いクライアントはヘッダーがない場合のみ従来の形式で受け付ける。
export function reportReadKey(req) {
  const auth = req.headers.get("Authorization");
  if (auth === null) return new URL(req.url).searchParams.get("k") || "";
  return /^Bearer ([!-~]+)$/i.exec(auth)?.[1] || "";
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
