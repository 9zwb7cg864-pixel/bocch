// node --test turnfront.test.mjs。中継（TURN）の一時パスは入口（worker.js）で返す（12/25：アカウントの入れ物が落ちた間に起動したゲームが中継なしのままだった件）
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({ resolve(s, c, n) { return s === "cloudflare:workers" ? { shortCircuit: true, url: "data:text/javascript,export class DurableObject {}" } : n(s, c); } });
const W = (await import("./worker.js")).default;
const { ssTurn } = await import("./ss_acct.js");

const req = () => new Request("https://bocch.example/ss-v1-acct/turn", { method: "POST", body: "{}", headers: { Origin: "https://sausagesmash.com" } });

test("入口で返す：入れ物（ss-v1-acct）を呼ばない・30分は同じ一時パス・:53 は外す", async () => {
  let calls = 0, f0 = globalThis.fetch;
  globalThis.fetch = async (u, o) => { calls++; assert.match(String(u), /rtc\.live\.cloudflare\.com\/v1\/turn\/keys\/kid\/credentials\/generate-ice-servers$/);
    assert.equal(o.headers.Authorization, "Bearer tok"); assert.equal(JSON.parse(o.body).ttl, 86400);
    return new Response(JSON.stringify({ iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "turn:turn.cloudflare.com:53?transport=udp", "turn:turn.cloudflare.com:3478?transport=udp"], username: "u", credential: "c" }] }), { status: 200 }); };
  const env = { TURN_KEY_ID: "kid", TURN_KEY_TOKEN: "tok", SS_ACCT: { idFromName() { throw new Error("入れ物を呼んだ"); }, get() { throw new Error("入れ物を呼んだ"); } } };
  try {
    const r = await W.fetch(req(), env, { waitUntil() {} });
    assert.equal(r.status, 200); assert.equal(r.headers.get("Access-Control-Allow-Origin"), "https://sausagesmash.com");
    const j = await r.json(); assert.equal(j.ice.length, 1); assert.deepEqual(j.ice[0].urls, ["stun:stun.cloudflare.com:3478", "turn:turn.cloudflare.com:3478?transport=udp"]);
    const j2 = await (await W.fetch(req(), env, { waitUntil() {} })).json(); assert.deepEqual(j2, j); assert.equal(calls, 1);
  } finally { globalThis.fetch = f0; }
});

test("鍵が無い・相手が失敗した時は空で返す（ゲームはあとで取り直す）", async () => {
  assert.deepEqual(await ssTurn({}, 1), { ice: [], why: "nokey:00" });
  const f0 = globalThis.fetch; globalThis.fetch = async () => new Response("{}", { status: 503 });
  try { const j = await ssTurn({ TURN_KEY_ID: "k2", TURN_KEY_TOKEN: "t2" }, 1e10); assert.equal(j.why, "api:503"); assert.deepEqual(j.ice, []); }
  finally { globalThis.fetch = f0; }
});
