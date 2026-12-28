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
const unresolvedSupabaseImport =
  /(?:from\\s*|import\\s*\\()\\s*["']@supabase\\/[^"']+["']/;

assert.doesNotMatch(
  source,
  unresolvedSupabaseImport,
  "The Netlify SSR function still has a bare @supabase import. Bundle the Supabase runtime dependency graph so it is present in the deployed function.",
);

process.stdout.write(
  "Verified: Netlify SSR function contains no unresolved @supabase runtime imports.\\n",
);
