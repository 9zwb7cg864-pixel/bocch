// 通常版・試験版と共通。進行、装備、パスは ss-prof の中。端末の識別子や認証情報は含めない。
const SAVE_KEYS = [
  "ss-prof", "ss-friends", "ss-frq", "ss-frdel", "ss-blk", "ss-mail-seen",
  "ss-lang", "ss-cam", "ss-vol", "ss-cpulv", "ss-cpulv-d", "ss-pcdash", "ss-jrth1",
  "ssMode", "ssDbl", "ssTut", "ssEn", "ssTv", "ssFrzOn",
  "ss-wel", "ss-appwel", "ss-applk", "ss-ann-santa", "ss-glask", "ss-rfn", "ss-svy", "ss-xs", "ss-xseen",
  "ss-fs", "ss-fg", "ss-fd", "ss-ent", "ss-r1", "ss-r7", "ss-a2l",
  "ss-e-n0", "ss-e-x", "ss-e-q", "ss-e-ib", "ss-e-ix", "ss-e-a2s", "ss-e-a2c", "ss-e-a2i",
  "ss-e-ho", "ss-e-pg", "ss-e-hl", "ss-e-lt"
];

export function saveFields(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const out = {};
  for (const k of SAVE_KEYS) if (typeof p[k] === "string") out[k] = p[k];
  return out;
}

// 古い保存の管理用項目だけを取り除く。未知のゲーム項目は一括削除しない。
const ADMIN_KEYS = ["ss-owner-pw", "ss-stats-pw", "ss-owner", "ss-owner2", "ss-own-sent", "orpw"];
const PREFIXES = ["a:", "bk:", "pv:", "hd:", "pw:", "dl:"];

// 一度に扱う件数を絞り、同時に届いた通常保存を古い値で上書きしない。
// 進捗はサーバーに置く。応答には件数と、次の呼び出し専用の乱数だけを返す。
export async function cleanAdminData(st, b) {
  const erase = b.mode === "erase";
  if ((!erase && b.mode !== "check") || (erase && b.confirm !== true)) return { err: "mode" };
  const key = "admin-clean:" + b.mode, token = crypto.randomUUID();
  return st.transaction(async tx => {
    let state = { index: 0, checked: 0, found: 0, removed: 0 };
    if (b.next) {
      state = await tx.get(key);
      if (!state || state.token !== b.next) return { err: "cursor" };
    }
    const prefix = PREFIXES[state.index], limit = 25;
    const rows = await tx.list({ prefix, limit, ...(state.after ? { startAfter: state.after } : {}) });
    for (const [k, row] of rows) {
      state.checked++;
      state.after = k;
      let dirty = false;
      for (const p of [row?.p, prefix === "dl:" && row?.top]) {
        if (!p || typeof p !== "object") continue;
        for (const name of ADMIN_KEYS) if (Object.hasOwn(p, name)) {
          dirty = true;
          if (erase) delete p[name];
        }
      }
      if (dirty) {
        state.found++;
        if (erase) { await tx.put(k, row); state.removed++; }
      }
    }
    if (rows.size < limit) { state.index++; delete state.after; }
    const next = state.index < PREFIXES.length ? token : "";
    if (next) await tx.put(key, { ...state, token: next });
    else await tx.delete(key);
    return { ok: 1, checked: state.checked, found: state.found, removed: state.removed, next };
  });
}

export async function digest(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), v => v.toString(16).padStart(2, "0")).join("");
}

// 同じ種類の認証失敗は操作をまたいで数える。時刻は端末から受け取らない。
// 通信元そのものを記録せず、保存場所を固定数に抑える。成功・期限切れでリセット。
export async function checkPass(st, req, group, value, expected, prefix = "", min = 1) {
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  const [src, actual] = await Promise.all([digest(ip), digest(prefix + value)]);
  const key = "auth-fail:" + group + ":" + src.slice(0, 5);
  const valid = value.length >= min && typeof expected === "string" && actual === expected.trim().toLowerCase();
  const now = Math.floor(Date.now() / 1000);
  return st.transaction(async tx => {
    const prev = await tx.get(key);
    if (prev?.until > now) return 429;
    if (valid) {
      if (prev) await tx.delete(key);
      return 200;
    }
    const n = prev && !prev.until && now - prev.at < 600 ? prev.n + 1 : 1;
    const until = n >= 8 ? now + 900 : 0;
    await tx.put(key, { n, at: now, until });
    return until ? 429 : 401;
  });
}

// 画像は保存時と既存の画像を返す時の両方で検査。本文と画像の成否は分ける。
export function reportImage(url) {
  if (typeof url !== "string" || url.length >= 120000) return "";
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!m || m[2].length % 4) return "";
  try {
    const s = atob(m[2]);
    if (btoa(s) !== m[2] || s.length < 26) return "";
    const data = new DataView(Uint8Array.from(s, c => c.charCodeAt(0)).buffer);
    const size = (w, h) => w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= 16777216;
    if (m[1] === "png") {
      if (!s.startsWith("\x89PNG\r\n\x1a\n\0\0\0\rIHDR") || !size(data.getUint32(16), data.getUint32(20))) return "";
      let pixels = false;
      for (let i = 8; i + 12 <= s.length;) {
        const n = data.getUint32(i), type = s.slice(i + 4, i + 8);
        i += 12 + n;
        if (type === "IDAT" && n) pixels = true;
        if (type === "IEND") return pixels && !n && i === s.length ? url : "";
      }
    } else if (m[1] === "jpeg") {
      if (!s.startsWith("\xff\xd8") || !s.endsWith("\xff\xd9")) return "";
      let frame = false;
      for (let i = 2; i + 4 < s.length;) {
        if (s.charCodeAt(i++) !== 255) return "";
        while (s.charCodeAt(i) === 255) i++;
        const marker = s.charCodeAt(i++), n = data.getUint16(i);
        if (n < 2 || i + n > s.length - 2) return "";
        if ([192,193,194].includes(marker)) {
          if (n < 8 || !size(data.getUint16(i + 5), data.getUint16(i + 3))) return "";
          frame = true;
        }
        if (marker === 218) return frame && n >= 6 && i + n < s.length - 2 ? url : "";
        i += n;
      }
    } else {
      if (!s.startsWith("RIFF") || data.getUint32(4, true) !== s.length - 8 || s.slice(8, 12) !== "WEBP") return "";
      let pixels = false;
      for (let i = 12; i < s.length;) {
        const type = s.slice(i, i + 4), n = data.getUint32(i + 4, true), p = i + 8;
        i = p + n + (n & 1);
        if (i > s.length || type === "ANIM" || type === "ANMF") return "";
        if (type === "VP8 ") {
          if (n < 10 || s.slice(p + 3, p + 6) !== "\x9d\x01\x2a") return "";
          pixels = size(data.getUint16(p + 6, true) & 16383, data.getUint16(p + 8, true) & 16383);
        } else if (type === "VP8L") {
          if (n < 5 || data.getUint8(p) !== 47) return "";
          const bits = data.getUint32(p + 1, true);
          pixels = size(1 + (bits & 16383), 1 + ((bits >>> 14) & 16383));
        } else if (type === "VP8X") {
          if (n !== 10 || !size(1 + (data.getUint32(p + 4, true) & 0xffffff), 1 + (data.getUint32(p + 6, true) >>> 8))) return "";
        }
      }
      if (pixels) return url;
    }
  } catch {}
  return "";
}
