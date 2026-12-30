import { defineConfig } from "nitro";

/**
 * Nitro disables directory scanning by default. Scan the repository root so
 * the production-gated Cloudflare runtime plugin in ./plugins is registered.
 * This repository has no root api/, routes/, middleware/, or utils/ folders;
 * TanStack Start owns the application's existing src/routes tree.
 */
export default defineConfig({
  serverDir: "./",
  cloudflare: {
    wrangler: {
      preview_urls: false,
      assets: {
        // Only the demo MP4 needs Worker-first routing for byte-range support.
        // Other static assets continue to be served directly from Cloudflare's edge.
        run_worker_first: ["/lv_0_20260915124828.mp4"],
      },
      observability: {
        enabled: true,
        logs: { enabled: true },
      },
      triggers: {
        crons: ["*/30 * * * *"],
      },
    },
  },
});
