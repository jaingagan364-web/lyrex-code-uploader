import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const functionPath = resolve(
  ".netlify/v1/functions/netlify-vite-plugin.mjs",
);

assert.ok(
  existsSync(functionPath),
  "Netlify TanStack Start SSR function was not generated at the expected path.",
);

const source = readFileSync(functionPath, "utf8");
const unresolvedSupabaseRuntimeImport =
  /(?:from\\s*|import\\s*\\()\\s*["'](?:@supabase\\/[^"']+|iceberg-js(?:\\/[^"']*)?)["']/;

assert.doesNotMatch(
  source,
  unresolvedSupabaseRuntimeImport,
  "The Netlify SSR function still has an externalized Supabase runtime dependency. Bundle @supabase packages and their iceberg-js storage dependency into the function.",
);

process.stdout.write(
  "Verified: Netlify SSR function contains no unresolved Supabase or iceberg-js runtime imports.\\n",
);
