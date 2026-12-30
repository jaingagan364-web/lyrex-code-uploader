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
