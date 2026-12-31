// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import netlify from "@netlify/vite-plugin-tanstack-start";

const isNetlifyBuild = process.env["NETLIFY"] === "true";

export default defineConfig({
  ...(isNetlifyBuild ? { nitro: false } : {}),
  vite: {
    // The published @vapi-ai/web bundle imports "node:events" (some dependency
    // versions use the bare "events" spelling). Alias both to the browser-safe
    // npm polyfill; otherwise Vite externalizes node:events to an empty object
    // and the SDK fails while extending EventEmitter in the browser.
    resolve: {
      alias: [{ find: /^(?:node:)?events$/, replacement: "events/" }],
    },
    ...(isNetlifyBuild
      ? {
          plugins: [netlify()],
          // Netlify's function dependency tracer leaves this transitive
          // Supabase Storage dependency external; bundle it with tslib.
          // Supabase's scoped packages remain regular function dependencies.
          ssr: { noExternal: ["iceberg-js", "tslib"] },
        }
      : {}),
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
