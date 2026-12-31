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
    // @vapi-ai/web extends EventEmitter from the Node "events" module.
    // Vite can otherwise externalize that builtin to an empty browser shim,
    // producing "Class extends value #<Object> is not a constructor".
    // Force the maintained browser-compatible npm polyfill for all client builds.
    resolve: {
      alias: [{ find: /^events$/, replacement: "events/" }],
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
