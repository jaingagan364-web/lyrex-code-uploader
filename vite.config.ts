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
  ...(isNetlifyBuild
    ? {
        nitro: false,
        vite: {
          plugins: [netlify()],
          // Supabase is an SSR runtime dependency. Vite normally externalizes
          // Node dependencies, but Netlify's generated function must carry the
          // complete Supabase package graph in its function bundle.
          ssr: { noExternal: [/^@supabase\\//, "tslib"] },
        },
      }
    : {}),
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
