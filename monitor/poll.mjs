const endpoint = "https://bocch.9zwb7cg864.workers.dev/ss-v1-acct/rpread";
export async function poll(before, now, key, request = fetch) {
  const last = before.success;
  const missed = last != null && now - last >= 900;
  function fail(reason) {
    const failures = (before.failures ?? 0) + 1;
    return {
      state: { ...before, failures, lastAttempt: now },
      summary: { event: failures === 2 ? "alert" : "failed", reason, failures, missed }
    };
  }
  if (typeof key !== "string" || !/^[!-~]+$/.test(key)) return fail("configuration");
  // 初回は15分、以降は前回成功分に2分重ねて番号で除外する。
  const seconds = last == null ? 900 : Math.max(360, now - last + 120);
  if (seconds > 72 * 3600) return fail("gap");
  const url = new URL(endpoint);
  url.searchParams.set("view", "recent");
  url.searchParams.set("h", String(Math.ceil(seconds / 36) / 100));
  let data;
  try {
    const response = await request(url, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + key, Accept: "application/json" }
    });
    if (response.status !== 200) return fail("http-" + response.status);
    if (!response.headers.get("content-type")?.startsWith("application/json")) return fail("format");
    data = await response.json();
  } catch { return fail("transport"); }
  if (data?.incomplete === true) return fail("overflow");
  const t = data?.checkedAt;
  if (data?.incomplete !== false || !Number.isSafeInteger(t) ||
      Math.abs(now-t) > 60 || t < (last ?? 0) ||
      !Array.isArray(data.reports) || data.reports.length > 100) return fail("format");

  const seen = new Map((before.seen ?? []).filter(([,stamp]) => stamp >= t - 900));
  let count = 0;
  for (const r of data.reports) {
    if (typeof r?.id !== "string" || !/^[a-z0-9]{1,16}$/.test(r.id) ||
        !Number.isSafeInteger(r.t) || r.t > t || r.t < t - seconds - 36) return fail("format");
    if (!seen.has(r.id)) count++;
    seen.set(r.id, r.t);
  }
  const summary = {
    event: before.failures || missed ? "recovered" : count ? "new" : "ok",
    checkedAt: t, count, missed, failures: 0
  };
  const history = [...(before.history ?? []), [t, count]].slice(-288);
  return { state: { success: t, failures: 0, seen: [...seen], history }, summary };
}
