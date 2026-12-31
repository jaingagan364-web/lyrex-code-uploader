import assert from "node:assert/strict";
import test from "node:test";

import { getDeploymentEnvironment } from "../src/lib/deployment-environment.ts";

test("Vercel's built-in deployment context is authoritative on Vercel", () => {
  assert.equal(getDeploymentEnvironment("production", undefined), "production");
  assert.equal(getDeploymentEnvironment("preview", undefined), "preview");
  assert.equal(getDeploymentEnvironment("development", undefined), "development");
  assert.equal(getDeploymentEnvironment("production", "preview"), "production");
  assert.equal(getDeploymentEnvironment("preview", "production"), "preview");
  assert.equal(getDeploymentEnvironment("development", "production"), "development");
});

test("Netlify Functions use APP_DEPLOYMENT_ENV even if a stale Vercel value exists", () => {
  assert.equal(getDeploymentEnvironment("production", "preview", true), "preview");
  assert.equal(getDeploymentEnvironment("preview", "production", true), "production");
  assert.equal(getDeploymentEnvironment("production", "deploy-preview", true), "preview");
  assert.equal(getDeploymentEnvironment(undefined, "dev", true), "development");
  assert.equal(getDeploymentEnvironment("production", undefined, true), undefined);
});

test("APP_DEPLOYMENT_ENV is a fallback when VERCEL_ENV is absent on other runtimes", () => {
  assert.equal(getDeploymentEnvironment(undefined, "production"), "production");
  assert.equal(getDeploymentEnvironment(undefined, "preview"), "preview");
  assert.equal(getDeploymentEnvironment(undefined, "deploy-preview"), "preview");
  assert.equal(getDeploymentEnvironment(undefined, "dev"), "development");
  assert.equal(getDeploymentEnvironment(undefined, "staging"), "staging");
});

test("unknown authoritative values fail closed", () => {
  assert.equal(getDeploymentEnvironment("unexpected", "production"), undefined);
  assert.equal(getDeploymentEnvironment(undefined, "unexpected"), undefined);
  assert.equal(getDeploymentEnvironment("production", "unexpected", true), undefined);
  assert.equal(getDeploymentEnvironment(undefined, "staging", true), "staging");
  assert.equal(getDeploymentEnvironment("unexpected", undefined, true), undefined);
  assert.equal(getDeploymentEnvironment(undefined, undefined), undefined);
});
