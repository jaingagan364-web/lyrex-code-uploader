import assert from "node:assert/strict";
import test from "node:test";

import { getAllowedVapiTokenOrigins } from "../src/lib/vapi-token-origins.ts";

const base = {
  vercelEnvironment: undefined,
  appDeploymentEnvironment: undefined,
  appBaseUrl: undefined,
  vercelBranchUrl: undefined,
  vercelUrl: undefined,
};

test("production only includes canonical Febily production origins", () => {
  assert.deepEqual(
    getAllowedVapiTokenOrigins({ ...base, appDeploymentEnvironment: "production" }),
    ["https://www.febily.com", "https://febily.com"],
  );
});

test("Cloudflare Staging allows only the fixed Staging Worker origin", () => {
  const origins = getAllowedVapiTokenOrigins({ ...base, appDeploymentEnvironment: "staging", appBaseUrl: "https://attacker.example" });
  assert.deepEqual(origins, [
    "https://www.febily.com",
    "https://febily.com",
    "https://febily-staging-preview.hmmshut.workers.dev",
  ]);
});

test("Netlify Preview adds only the configured canonical Netlify origin", () => {
  const origins = getAllowedVapiTokenOrigins({
    ...base,
    appDeploymentEnvironment: "preview",
    appBaseUrl: "https://lyrex-code-uploader.netlify.app",
  });
  assert.deepEqual(origins, [
    "https://www.febily.com",
    "https://febily.com",
    "https://calendar-staging.febily.com",
    "https://lyrex-code-uploader.netlify.app",
  ]);
});

test("existing Vercel Preview origins remain supported", () => {
  const origins = getAllowedVapiTokenOrigins({
    ...base,
    vercelEnvironment: "preview",
    vercelBranchUrl: "calendar-staging-git-preview.vercel.app",
    vercelUrl: "calendar-staging-abc123.vercel.app",
  });
  assert.ok(origins.includes("https://calendar-staging.febily.com"));
  assert.ok(origins.includes("https://calendar-staging-git-preview.vercel.app"));
  assert.ok(origins.includes("https://calendar-staging-abc123.vercel.app"));
});

test("untrusted app URLs and non-preview contexts are not added", () => {
  const untrusted = getAllowedVapiTokenOrigins({
    ...base,
    appDeploymentEnvironment: "preview",
    appBaseUrl: "https://attacker.example",
  });
  assert.ok(!untrusted.includes("https://attacker.example"));

  const production = getAllowedVapiTokenOrigins({
    ...base,
    appDeploymentEnvironment: "production",
    appBaseUrl: "https://lyrex-code-uploader.netlify.app",
  });
  assert.ok(!production.includes("https://lyrex-code-uploader.netlify.app"));
});

test("Netlify Preview rejects non-canonical URL decorations", () => {
  const origins = getAllowedVapiTokenOrigins({
    ...base,
    appDeploymentEnvironment: "preview",
    appBaseUrl: "https://lyrex-code-uploader.netlify.app:443/path?x=1",
  });
  assert.ok(!origins.includes("https://lyrex-code-uploader.netlify.app"));
});
