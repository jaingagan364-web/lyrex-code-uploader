// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { createRequire } from "node:module";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import netlify from "@netlify/vite-plugin-tanstack-start";

const isNetlifyBuild = process.env["NETLIFY"] === "true";
const require = createRequire(import.meta.url);
const browserEventsModule = require.resolve("events/");

const browserEventsPolyfill = {
  name: "febily-browser-events-polyfill",
  enforce: "pre" as const,
  resolveId(source: string) {
    if (source === "node:events" || source === "events") {
      return browserEventsModule;
    }
    return null;
  },
};

export default defineConfig({
  ...(isNetlifyBuild ? { nitro: false } : {}),
  vite: {
    // Resolve Node's EventEmitter import before Vite/Rolldown can externalize
    // the node:events builtin into an empty object in browser bundles.
    plugins: [
      browserEventsPolyfill,
      ...(isNetlifyBuild ? [netlify()] : []),
    ],
    resolve: {
      alias: [
        { find: /^(?:node:)?events$/, replacement: browserEventsModule },
      ],
    },
    ...(isNetlifyBuild
      ? {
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
