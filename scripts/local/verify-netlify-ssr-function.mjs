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

const serverBundleFiles = [...javascriptFiles].filter((filePath) =>
  filePath.startsWith(serverOutputDirectory + sep),
);

assert.ok(
  serverBundleFiles.length > 0,
  "No JavaScript files were found in dist/server; refusing to pass without inspecting the actual SSR bundle.",
);

// The scoped @supabase packages are intentionally external function
// dependencies. The missing-package incident was their transitive,
// unscoped iceberg-js dependency, which must be embedded in the SSR bundle.
const unresolvedBundledRuntimeImport =
  /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'](?:iceberg-js(?:\/[^"']*)?|tslib(?:\/[^"']*)?)["']/g;

const unresolvedImports = [];

for (const filePath of javascriptFiles) {
  const source = readFileSync(filePath, "utf8");

  for (const match of source.matchAll(unresolvedBundledRuntimeImport)) {
    unresolvedImports.push(
      relative(process.cwd(), filePath) + ": " + match[0],
    );
  }
}

assert.deepEqual(
  unresolvedImports,
  [],
  [
    "The generated Netlify SSR output still has external imports that must be bundled:",
    ...unresolvedImports,
    "Bundle iceberg-js and tslib into the Netlify SSR output.",
  ].join("\n"),
);

process.stdout.write(
  "Verified: inspected " + javascriptFiles.size +
  " generated SSR/function JavaScript files; none contain external iceberg-js or tslib imports.\n",
);
