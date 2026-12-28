import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

const serverOutputDirectory = resolve("dist/server");
const functionDirectory = resolve(".netlify/v1/functions");

assert.ok(
  existsSync(serverOutputDirectory),
  "TanStack Start server output was not generated at dist/server.",
);

const javascriptFiles = new Set();

function collectJavaScriptFiles(directory) {
  if (!existsSync(directory)) return;

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = resolve(directory, entry.name);

    if (entry.isDirectory()) {
      collectJavaScriptFiles(entryPath);
    } else if (/\.(?:mjs|cjs|js)$/.test(entry.name)) {
      javascriptFiles.add(entryPath);
    }
  }
}

collectJavaScriptFiles(serverOutputDirectory);
collectJavaScriptFiles(functionDirectory);

const serverBundleFiles = [...javascriptFiles].filter(
  (filePath) =>
    filePath === serverOutputDirectory ||
    filePath.startsWith(serverOutputDirectory + sep),
);

assert.ok(
  serverBundleFiles.length > 0,
  "No JavaScript files were found in dist/server; refusing to pass without inspecting the actual SSR bundle.",
);

// Scan the actual SSR output, not only Netlify's small handler shim. The
// handler can import dist/server while containing none of the app's imports.
const unresolvedSupabaseRuntimeImport =
  /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'](?:@supabase\/[^"']+|iceberg-js(?:\/[^"']*)?)["']/g;

const unresolvedImports = [];

for (const filePath of javascriptFiles) {
  const source = readFileSync(filePath, "utf8");

  for (const match of source.matchAll(unresolvedSupabaseRuntimeImport)) {
    unresolvedImports.push(
      relative(process.cwd(), filePath) + ": " + match[0],
    );
  }
}

assert.deepEqual(
  unresolvedImports,
  [],
  [
    "The generated Netlify SSR output still contains externalized Supabase runtime imports:",
    ...unresolvedImports,
    "Bundle @supabase packages, iceberg-js, and tslib into the Netlify SSR output.",
  ].join("\n"),
);

process.stdout.write(
  "Verified: inspected " + javascriptFiles.size +
  " generated SSR/function JavaScript files; none contain unresolved @supabase or iceberg-js imports.\n",
);
