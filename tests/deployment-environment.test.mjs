import assert from "node:assert/strict";
import test from "node:test";

import { getDeploymentEnvironment } from "../src/lib/deployment-environment.ts";

test("Vercel's built-in deployment context is authoritative when present", () => {
  assert.equal(getDeploymentEnvironment("production", undefined), "production");
  assert.equal(getDeploymentEnvironment("preview", undefined), "preview");
  assert.equal(getDeploymentEnvironment("development", undefined), "development");
  assert.equal(getDeploymentEnvironment("production", "preview"), "production");
  assert.equal(getDeploymentEnvironment("preview", "production"), "preview");
  assert.equal(getDeploymentEnvironment("development", "production"), "development");
});

test("Netlify contexts use APP_DEPLOYMENT_ENV when VERCEL_ENV is absent", () => {
  assert.equal(getDeploymentEnvironment(undefined, "production"), "production");
  assert.equal(getDeploymentEnvironment(undefined, "preview"), "preview");
  assert.equal(getDeploymentEnvironment(undefined, "deploy-preview"), "preview");
  assert.equal(getDeploymentEnvironment(undefined, "dev"), "development");
});

test("an unknown authoritative Vercel value does not fall back to another host's setting", () => {
  assert.equal(getDeploymentEnvironment("unexpected", "production"), undefined);
  assert.equal(getDeploymentEnvironment(undefined, "unexpected"), undefined);
  assert.equal(getDeploymentEnvironment(undefined, undefined), undefined);
});
