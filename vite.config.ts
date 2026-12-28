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
          // Supabase is an SSR runtime dependency. Its storage adapter imports
          // the unscoped iceberg-js package, so both it and tslib must be bundled
          // with the @supabase packages in Netlify's generated function.
          ssr: { noExternal: [/^@supabase\\//, "iceberg-js", "tslib"] },
        },
      }
    : {}),
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
