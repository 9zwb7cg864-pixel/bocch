import { DurableObject } from "cloudflare:workers";
import { poll } from "./poll.mjs";

export class ReportMonitor extends DurableObject {
  async check(slot) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const storage = this.ctx.storage;
      const before = await storage.get("state") ?? {};
      if (before.slot >= slot) return { event: "duplicate" };
      const now = Math.floor(Date.now() / 1000);
      const { state, summary } = await poll(before, now, this.env.REPORT_READ_KEY);
      await storage.put("state", { ...state, slot });
      return summary;
    });
  }
}

export default {
  async scheduled(controller, env) {
    controller.noRetry();
    if (env.ENABLED !== "true") return;
    const stub = env.MONITOR.get(env.MONITOR.idFromName("reports"));
    const summary = await stub.check(Math.floor(controller.scheduledTime / 300000));
    if (summary.event === "duplicate") return;
    if (summary.failures) {
      console.error(JSON.stringify(summary));
      throw new Error("Report check incomplete");
    }
    console.log(JSON.stringify(summary));
  }
};
