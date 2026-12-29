import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const vercelConfig = JSON.parse(
  readFileSync(new URL("../vercel.json", import.meta.url), "utf8"),
);

test("keeps Vercel Git Preview deployments enabled while blocking main Production deploys", () => {
  const deploymentEnabled = vercelConfig.git?.deploymentEnabled;

  assert.deepEqual(deploymentEnabled, {
    main: false,
  });

  // Vercel treats unspecified branches as enabled. Keep both release Preview
  // branches unspecified so Git pushes continue to create Preview deployments.
  assert.equal(deploymentEnabled["fix/secure-paddle-subscription-linking"], undefined);
  assert.equal(deploymentEnabled["deploy/netlify-free-release-candidate"], undefined);
});
