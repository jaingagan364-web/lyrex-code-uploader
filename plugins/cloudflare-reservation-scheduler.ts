import { definePlugin } from "nitro";
import {
  runCloudflareReservationReconciliation,
  type CloudflareCronEnvironment,
} from "../src/lib/cloudflare-reservation-scheduler.ts";

export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook("cloudflare:scheduled", async ({ controller, env }) => {
    const result = await runCloudflareReservationReconciliation(
      controller,
      env as CloudflareCronEnvironment,
      (request) => nitroApp.fetch(request),
    );

    if (result.status === "ignored") {
      return;
    }

    console.info("[cloudflare-reservation-reconcile] Run completed", {
      scheduledTime: controller.scheduledTime,
      ...result.summary,
    });
  });
});
