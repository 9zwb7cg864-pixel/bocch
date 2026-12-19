// 見回り専用。管理用の認証には使わない。
// 古いクライアントはヘッダーがない場合のみ従来の形式で受け付ける。
export function reportReadKey(req) {
  const auth = req.headers.get("Authorization");
  if (auth === null) return new URL(req.url).searchParams.get("k") || "";
  return /^Bearer ([!-~]+)$/i.exec(auth)?.[1] || "";
}
