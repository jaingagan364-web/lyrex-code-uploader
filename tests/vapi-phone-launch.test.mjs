import assert from "node:assert/strict";
import test from "node:test";

import { isVapiPhoneLaunchEnabled } from "../src/lib/vapi-phone-launch.ts";

test("Vercel Preview phone routing keeps its existing single opt-in gate", () => {
  assert.equal(isVapiPhoneLaunchEnabled("preview", "true", undefined), true);
  assert.equal(isVapiPhoneLaunchEnabled("preview", "false", "true"), false);
  assert.equal(isVapiPhoneLaunchEnabled("preview", undefined, "true"), false);
});

test("Production phone routing requires both general and Production-specific opt-ins", () => {
  assert.equal(isVapiPhoneLaunchEnabled("production", "true", "true"), true);
  assert.equal(isVapiPhoneLaunchEnabled("production", "true", undefined), false);
  assert.equal(isVapiPhoneLaunchEnabled("production", "true", "false"), false);
  assert.equal(isVapiPhoneLaunchEnabled("production", undefined, "true"), false);
  assert.equal(isVapiPhoneLaunchEnabled("production", "false", "true"), false);
});

test("Netlify phone routing resolves APP_DEPLOYMENT_ENV and retains the required opt-ins", () => {
  assert.equal(isVapiPhoneLaunchEnabled(undefined, "true", undefined, "preview", true), true);
  assert.equal(isVapiPhoneLaunchEnabled("production", "true", undefined, "deploy-preview", true), true);
  assert.equal(isVapiPhoneLaunchEnabled("production", "true", "true", "production", true), true);
  assert.equal(isVapiPhoneLaunchEnabled(undefined, "true", undefined, "production", true), false);
  assert.equal(isVapiPhoneLaunchEnabled(undefined, "false", "true", "preview", true), false);
  assert.equal(isVapiPhoneLaunchEnabled(undefined, "true", undefined, "unknown", true), false);
});

test("Cloudflare Staging phone routing remains disabled even when general flags are true", () => {
  assert.equal(isVapiPhoneLaunchEnabled(undefined, "true", "true", "staging"), false);
});

test("development and unknown environments always fail closed", () => {
  assert.equal(isVapiPhoneLaunchEnabled("development", "true", "true"), false);
  assert.equal(isVapiPhoneLaunchEnabled("production-preview", "true", "true"), false);
  assert.equal(isVapiPhoneLaunchEnabled(undefined, "true", "true"), false);
});
