import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const viteConfig = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const packageLock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));

test("Vapi browser SDK resolves EventEmitter to the explicit browser polyfill", () => {
  assert.equal(packageJson.dependencies.events, "3.3.0");
  assert.equal(packageLock.packages[""].dependencies.events, "3.3.0");
  assert.equal(packageLock.packages["node_modules/events"].version, "3.3.0");
  assert.match(viteConfig, /require\.resolve\("events\/"\)/);
  assert.match(viteConfig, /name:\s*"febily-browser-events-polyfill"/);
  assert.match(viteConfig, /source === "node:events" \|\| source === "events"/);
  assert.match(viteConfig, /replacement:\s*browserEventsModule/);
});
