import { ssAcct, refSettle } from "./ss_acct.js";

export const code = () => crypto.randomUUID().replaceAll("-", "").slice(0, 10);
export function fixture(t, enabled = true) {
  let now = Date.parse("2026-12-21T12:00:00+09:00") / 1000, tail = Promise.resolve();
  const rows = new Map(), env = enabled ? { SS_RANK: "1" } : {};
  const storage = {
    get: async k => structuredClone(Array.isArray(k) ? new Map(k.filter(i => rows.has(i)).map(i => [i, rows.get(i)])) : rows.get(k)),
    put: async (k, v) => rows.set(k, structuredClone(v)),
    delete: async k => rows.delete(k),
    transaction(fn) {
      const task = tail.then(async () => {
        const before = new Map(rows);
        try { return await fn(storage); }
        catch (err) { rows.clear(); for (const [k, v] of before) rows.set(k, v); throw err; }
      });
      tail = task.catch(() => {});
      return task;
    }
  };
  let obj = { ctx: { storage }, env };
  t.after(() => clearInterval(obj.ssMon?.tkI));
  async function post(action, data) {
    const req = new Request("https://local.invalid/", { method: "POST", body: JSON.stringify(data) });
    return (await ssAcct(obj, req, {}, action, now)).json();
  }
  async function user(rt = 1000) {
    const { id, sec } = await post("new", {});
    const api = (action, data) => post(action, { id, sec, ...data });
    const read = () => rows.get("a:" + id);
    Object.assign(read(), { rt, drt: 1100, p: { "ss-prof": JSON.stringify({ lv: 5, gr: { hd: { eq: 2 } } }) } });
    await api("me");
    return { id, api, read, rk: (k = "s") => api("rk", { k }) };
  }
  const ref = (a, b, m = code(), s = [11, 3]) => {
    if (!rows.has("refMatch:" + m)) {
      rows.set("refRoom:" + m, { teams: [[a.id], [b.id]], t: now - 30 });
      rows.set("refMatch:" + m, { t: now - 30 });
    }
    return refSettle(storage, m, s, {}, env, now);
  };
  const doubles = async (cs = false) => {
    const users = await Promise.all(Array.from({ length: 4 }, () => user()));
    const m = code();
    rows.set("dqx:" + m, { t: now, cs, A: users.slice(0, 2).map(u => u.id), B: users.slice(2).map(u => u.id), rp: {} });
    return { users, m };
  };
  const restart = () => { clearInterval(obj.ssMon?.tkI); obj = { ctx:{storage}, env }; };
  return { restart, user, doubles, ref, rows, storage, env, tick: s => now += s, now: () => now };
}
