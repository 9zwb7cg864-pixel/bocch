// node --test playbuy.test.mjs。Android（Google Play）の購入の確かめ。外部通信は使わず、Google の答えを模擬する。
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { playBuy } from "./ss_acct.js";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const env = { GP_SA: JSON.stringify({ client_email: "test@example.iam.gserviceaccount.com", private_key: privateKey }) };
const pid = "com.sausagesmash.game.gem60", tok = "a".repeat(120), now = Date.parse("2026-12-20T00:00:00Z");
const tokenAt = "11111111-2222-3333-4444-555555555555";
// Google の答えを返す偽物。合い札の取得には、JWT の形の assertion が付いていることを確かめる
function fake(status, body) {
  const seen = [];
  const get = async (url, o) => {
    seen.push(url);
    if (url.startsWith("https://oauth2.googleapis.com/")) {
      assert.equal(new URLSearchParams(o.body).get("assertion").split(".").length, 3);
      return { ok: true, status: 200, json: async () => ({ access_token: "T", expires_in: 3600 }) };
    }
    assert.equal(o.headers.Authorization, "Bearer T");
    assert.ok(url.includes("/applications/com.sausagesmash.game/purchases/products/" + pid + "/tokens/"));
    return { ok: status === 200, status, json: async () => body };
  };
  get.seen = seen;
  return get;
}

test("鍵（GP_SA）が無い間は付けずに「まだ」を返す", async () => {
  assert.deepEqual(await playBuy({}, pid, tok, now, fake(200, {})), { err: "not ready", code: 503 });
});

test("買えた購入は Apple の証明と同じ形で返す。番号は購入トークンから決まり、毎回同じ", async () => {
  const body = { purchaseState: 0, orderId: "GPA.1", regionCode: "JP", purchaseTimeMillis: String(now - 5000), obfuscatedExternalAccountId: tokenAt };
  const t = await playBuy(env, pid, tok, now, fake(200, body));
  assert.equal(t.bundleId, "com.sausagesmash.game");
  assert.equal(t.productId, pid);
  assert.equal(t.environment, "Production");
  assert.equal(t.purchaseDate, now - 5000);
  assert.equal(t.appAccountToken, tokenAt);
  assert.match(t.transactionId, /^gp[0-9a-f]{40}$/);
  const again = await playBuy(env, pid, tok, now, fake(200, body));
  assert.equal(again.transactionId, t.transactionId);
});

test("試し買い（purchaseType あり）は Sandbox。購入に番号が無ければ空にして、照合で断らせる", async () => {
  const t = await playBuy(env, pid, tok, now, fake(200, { purchaseState: 0, purchaseType: 0 }));
  assert.equal(t.environment, "Sandbox");
  assert.equal(t.appAccountToken, "");
});

test("取り消し・支払い待ち・存在しない購入・知らない商品には付けない。Google に聞けない時は後で送り直す", async () => {
  assert.equal((await playBuy(env, pid, tok, now, fake(200, { purchaseState: 1 }))).err, "revoked");
  assert.equal((await playBuy(env, pid, tok, now, fake(200, { purchaseState: 2 }))).err, "pending");
  assert.equal((await playBuy(env, pid, tok, now, fake(404, {}))).err, "verify");
  assert.equal((await playBuy(env, pid, tok, now, fake(410, {}))).err, "verify");
  assert.deepEqual(await playBuy(env, pid, tok, now, fake(500, {})), { err: "busy", code: 503 });
  assert.equal((await playBuy(env, "com.example.other", tok, now, fake(200, { purchaseState: 0 }))).err, "product");
  assert.equal((await playBuy(env, pid, "short", now, fake(200, { purchaseState: 0 }))).err, "product");
});
