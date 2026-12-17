// 称号の追加はここに鍵、ゲームの titleNames に表示名を登録。解放時に自動で付ける。
const TITLES = new Set(["holyNight"]);
export async function grantTitle(tx, a, id) {
  if (!TITLES.has(id)) throw new Error("unknown title");
  if ((a.titles ||= []).includes(id)) return;
  a.titles.push(id);
  a.title = id;
  // 対戦相手に渡すのは公開プロフィールの鍵だけ。
  a.titleKey ||= crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  await tx.put("px:" + a.titleKey, a.id);
  await tx.put("title:" + a.id, id);
}

// 順位表に載ってから取得した称号も反映。ページ内の軽い索引だけまとめて読む。
export async function titleIndex(st, ids) {
  const out = new Map(), keys = [...new Set(ids.map(i => "title:" + i))];
  while (keys.length) {
    const page = await st.get(keys.splice(0, 100));
    for (const [k, v] of page) out.set(k.slice(6), v);
  }
  return id => out.get(id) || "";
}
