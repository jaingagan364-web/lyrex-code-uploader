import { defineConfig } from "nitro";

/**
 * Keep Cloudflare's Cron Trigger in generated Wrangler config.
 * The runtime handler is production-gated; Preview and Staging invocations
 * remain no-ops until APP_DEPLOYMENT_ENV is explicitly set to production.
 */
export default defineConfig({
  cloudflare: {
    wrangler: {
      triggers: {
        crons: ["*/30 * * * *"],
      },
    },
  },
});
