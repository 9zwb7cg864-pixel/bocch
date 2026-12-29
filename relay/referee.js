// 1試合に1つの Topic。添付情報と storage だけで休眠から戻れる。
export const matchPattern = /^[sq][a-z0-9]{9}(?:r[1-9][0-9]{0,3})?$/;
export const won = (a, b) => a >= 11 && (a - b >= 2 || a === 15);
const grace = 15000;
const account = env => env.TOPIC.get(env.TOPIC.idFromName("ss-v1-acct"));

export function start(m, teams, now) {
  return { m, teams, start: now, s: [0, 0], sv: 0, n: 0, pending: {}, live: {}, ended: {} };
}

export function point(r, id, { n, s, sv }) {
  const side = r.teams.findIndex(t => t.includes(id));
  if (r.verdict || side < 0 || !Array.isArray(s) || s.length !== 2 ||
      !s.every(v => Number.isInteger(v) && v >= 0 && v <= 15) ||
      n !== s[0] + s[1] || n <= r.n || n > 29 || ![0, 1].includes(sv)) return;
  const score = side ? [s[1], s[0]] : [...s];
  if (r.ended[id] != null) {
    // 最初の終了通知の上限は再送・再接続でも変えない。旧版には番号がない。
    const limit = r.endN?.[id];
    if (limit != null && n > limit) {
      (r.overrun ||= {})[id] = true;
      return;
    }
    // 上限は端末の申告なので、遅着分だけで相手を未送信扱いにしない。
    // 終了前の票を上書きせず、全員の一致を確かめる時だけ使う。
    if (r.pending[n]?.[id]) return;
    const late = (r.late ||= {});
    (late[n] ||= {})[id] ||= score;
  } else {
    (r.pending[n] ||= {})[id] = score;
  }
  const ids = r.teams.flat();
  while (!r.verdict) {
    const k = r.n + 1;
    const votes = { ...r.late?.[k], ...r.pending[k] }, next = votes[ids[0]];
    if (!next || !ids.every(i => votes[i]?.[0] === next[0] && votes[i][1] === next[1]) ||
        next.some((v, i) => v < r.s[i])) break;
    r.sv = next[0] > r.s[0] ? 0 : 1;
    r.s = next;
    // 大逆転（12/29）：全員が一致した点数で、マッチポイントでリードした側を覚える（1＝0側・2＝1側、14-14 は両方）
    r.mp = (r.mp | 0) | (next[0] >= 10 && next[0] > next[1] ? 1 : 0) | (next[1] >= 10 && next[1] > next[0] ? 2 : 0) | (next[0] === 14 && next[1] === 14 ? 3 : 0);
    delete r.pending[++r.n];
    if (r.late) delete r.late[r.n];
    if (won(...next) || won(next[1], next[0])) r.verdict = { win: r.sv, finish: true };
  }
}

// 一致点を越えた報告が残る場合、止まった点を勝利の根拠にしない。
// 食い違いだけではどちらが正しいか不明なので、不一致と未送信を分けて残す。
function disputed(r) {
  const ids = r.teams.flat(), missing = new Set(), conflict = new Set();
  for (const votes of Object.values(r.pending)) {
    const sent = ids.filter(i => votes[i]);
    for (const id of ids) if (!votes[id]) missing.add(id);
    if (sent.some(i => votes[i][0] !== votes[sent[0]][0])) {
      for (const id of sent) conflict.add(id);
    }
  }
  return { missing: [...missing], conflict: [...conflict], from: r.n + 1 };
}

const joined = r => r.teams.flat().every(i => r.live[i]);

export function timeout(r, now) {
  if (r.verdict) return;
  const ids = r.teams.flat();
  if (!ids.every(i => r.live[i])) {
    if (now >= r.start + 60000) r.verdict = { legacy: true };
    return;
  }
  const missing = i => now >= r.live[i].until;
  const gone = r.teams.map(t => t.some(missing));
  const pending = Object.keys(r.pending).length > 0;
  // 同時に回線が落ちても close の到着時刻、最後の生存確認にはずれがある。
  // 反対側の猶予も満了するか、接続が確認できるまで片側の負けにしない。
  if (gone[0] !== gone[1]) {
    if (now < r.start + 10800000 && r.teams[+gone[0]].some(i => r.live[i].closed || r.live[i].until < now + 5000)) return;
    const win = +gone[0];
    if (!pending) {
      r.verdict = { win, host: missing(ids[0]) && ids.length === 4 };
      return;
    }
  } else if (gone[0] || ids.every(i => r.ended[i] && now >= r.ended[i] + grace) ||
             now >= r.start + 10800000) {
    if (!pending) {
      const lead = Math.sign(r.s[0] - r.s[1]);
      const win = lead ? +(lead < 0) : (r.sv ?? 0);
      // 終了後に上限を超えた本人には、曖昧な切断の保護を付けない。
      const overrun = r.teams[1 - win].filter(id => r.overrun?.[id] ||
        Object.values(r.late || {}).some(votes => votes[id]));
      r.verdict = { win, ambiguous: true, overrun };
      return;
    }
  } else return;

  const dispute = disputed(r);
  r.verdict = { dispute };
  if (dispute.conflict.length) return;

  // 未確定の得点そのものは採用しない。公式点の直後の1点を正しく送った
  // チームが一方だけでも、未送信者が接続中か終了通知済みなら決められない。
  const votes = r.pending[r.n + 1];
  if (!votes) return;
  const sent = r.teams.map(team => team.every(id => votes[id]?.every((v, i) => v >= r.s[i])));
  if (sent[0] === sent[1]) return;
  const win = sent[0] ? 0 : 1;
  const next = votes[r.teams[win][0]];
  for (const id of r.teams[1 - win]) {
    if (votes[id] || (missing(id) && r.ended[id] == null)) continue;
    // 終了前の決勝点に対して終了後に別の点を送った人は、無投票ではない。
    const late = r.late?.[r.n + 1]?.[id];
    if (!late || late[0] === next[0] || !won(next[win], next[1 - win])) return;
  }
  r.verdict.win = win;
  r.verdict.host = ids.length === 4 && !votes[ids[0]];
}

// 最後の入室と10秒後の問い合わせを同じ審判で直列化。全員入室後は戻せない。
export async function fallback(ctx, m, teams) {
  const st = ctx.storage;
  const r = await st.get("ref") || start(m, teams, Date.now());
  if (r.verdict) return !!r.verdict.legacy;
  if (joined(r)) return false;
  r.verdict = { legacy: true };
  await save(st, r);
  return true;
}

export function upgrade(ctx, req, m) {
  if (!matchPattern.test(m) || req.headers.get("Upgrade")?.toLowerCase() !== "websocket")
    return new Response(null, { status: 400 });
  const [client, ws] = Object.values(new WebSocketPair());
  ctx.acceptWebSocket(ws, ["ref"]);
  ws.serializeAttachment({ ref: m, key: crypto.randomUUID() });
  return new Response(null, { status: 101, webSocket: client });
}

// 有効時に保存した結果も、停止後の再照会では従来の形で返す。
function sendResult(obj, ws, result) {
  if (result?.rkd && obj.env?.SS_RANK !== "1") {
    const { rkd, ...original } = result;
    return send(ws, original);
  }
  return send(ws, result);
}
function send(ws, data) {
  try { ws.send(JSON.stringify(data)); } catch {}
}

async function save(st, r) {
  await st.put("ref", r);
  if (r.result) return;
  const ids = r.teams.flat();
  const now = Date.now();
  const next = !ids.every(i => r.live[i]) ? r.start + 60000 :
    Math.min(...ids.map(i => r.live[i].until).filter(t => t > now), r.start + 10800000,
      ids.every(i => r.ended[i]) ? Math.max(...Object.values(r.ended)) + grace : Infinity);
  await st.setAlarm(r.verdict ? Date.now() : next);
}

export async function receive(obj, ws, raw) {
  const a = ws.deserializeAttachment(), m = a.ref, st = obj.ctx.storage;
  if (typeof raw !== "string" || raw.length > 512) return;
  let b;
  try { b = JSON.parse(raw); } catch { return; }
  if (b?.m !== m) return;
  const join = !a.id;
  let teams;
  if (join) {
    if (!b.id || !b.sec || a.busy) return;
    ws.serializeAttachment({ ...a, busy: true });
    try { teams = await account(obj.env).refJoin(m, b.id, b.sec); }
    catch { ws.close(1011, "retry"); return; }
    if (!teams) { ws.close(1008, "denied"); return; }
    // 本人確認中に切れても、予約を解放するための期限は残す。
    if (ws.readyState !== 1) {
      if (!await st.get("ref")) await save(st, start(m, teams, Date.now()));
      return;
    }
    a.id = b.id;
    ws.serializeAttachment(a);
  }
  const now = Date.now();
  const r = await st.get("ref") || (join && start(m, teams, now));
  if (!r || r.m !== m || (!join && r.live[a.id]?.key !== a.key)) return;
  if (r.result) return sendResult(obj, ws, r.result[a.id]);
  if (r.verdict) return send(ws, r.verdict.legacy ? { waiting: true } : { ready: true, n: r.n });
  const waiting = !joined(r);
  timeout(r, now);
  if (!r.verdict) {
    // 5秒間隔の生存確認。正常な close が届いた時はその時点から15秒。
    r.live[a.id] = { key: a.key, until: now + 20000 };
    if (b.end) {
      if (r.ended[a.id] == null) {
        r.ended[a.id] = now;
        if (Number.isInteger(b.lastN) && b.lastN >= 0 && b.lastN <= 29)
          (r.endN ||= {})[a.id] = b.lastN;
      }
    } else if (b.n) point(r, a.id, b);
    timeout(r, now);
  }
  await save(st, r);
  if (!joined(r)) return send(ws, { waiting: true });
  // 全員が入った時点で、先に待っていた側にも送信開始を知らせる。
  for (const peer of waiting ? obj.ctx.getWebSockets("ref") : [ws]) {
    const info = peer.deserializeAttachment();
    if (r.live[info.id]?.key === info.key) send(peer, { ready: true, n: r.n });
  }
}

export async function leave(ctx, a) {
  const st = ctx.storage, r = await st.get("ref");
  if (!r || r.verdict || r.live[a.id]?.key !== a.key) return;
  r.live[a.id].closed = true;
  r.live[a.id].until = Math.min(r.live[a.id].until, Date.now() + grace);
  timeout(r, Date.now());
  await save(st, r);
}

export async function alarm(obj) {
  const st = obj.ctx.storage, r = await st.get("ref");
  if (!r || r.result) return;
  timeout(r, Date.now());
  if (!r.verdict) return save(st, r);
  // 先に判定と再送予定を永続化する。応答が失われても同じ試合番号で照会できる。
  await st.put("ref", r);
  await st.setAlarm(Date.now() + 15000);
  try {
    r.result = await account(obj.env).refSettle(r.m, r.s, { ...r.verdict, mp: r.mp | 0 });
    if (!r.result) throw Error("pending");
  } catch {
    await st.setAlarm(Date.now() + 3000);
    return;
  }
  await st.put("ref", r);
  await st.deleteAlarm();
  for (const ws of obj.ctx.getWebSockets("ref")) {
    const a = ws.deserializeAttachment();
    if (a.id) sendResult(obj, ws, r.result[a.id]);
  }
}
