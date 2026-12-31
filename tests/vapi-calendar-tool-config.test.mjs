import assert from "node:assert/strict";
import test from "node:test";

import { getVapiCalendarToolConfiguration } from "../src/lib/vapi-calendar-tool-config.ts";

const keys = [
  "VAPI_CALENDAR_TOOLS_ENABLED",
  "VAPI_CALENDAR_TOOL_CREDENTIAL_ID",
  "VAPI_CALENDAR_TOOL_TOKEN",
  "VERCEL_ENV",
  "APP_DEPLOYMENT_ENV",
  "APP_BASE_URL",
  "VERCEL_BRANCH_URL",
  "VERCEL_URL",
  "VERCEL_AUTOMATION_BYPASS_SECRET",
  "CALLBACK_ONLY_HOST",
  "VAPI_PUBLIC_WEBHOOK_BASE_URL",
  "SITE_ID",
  "VAPI_NETLIFY_CALLBACKS_ENABLED",
];

function withEnvironment(values, callback) {
  const previous = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) {
      if (Object.hasOwn(values, key)) process.env[key] = values[key];
      else delete process.env[key];
    }
    return callback();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function commonEnvironment() {
  return {
    VAPI_CALENDAR_TOOLS_ENABLED: "true",
    VAPI_CALENDAR_TOOL_CREDENTIAL_ID: "febily-calendar-credential",
    VAPI_CALENDAR_TOOL_TOKEN: "test-only-token",
    APP_BASE_URL: "https://febily.com",
  };
}

test("Vercel Preview remains Preview when APP_DEPLOYMENT_ENV conflicts with it", () => {
  const result = withEnvironment({
    ...commonEnvironment(),
    VERCEL_ENV: "preview",
    APP_DEPLOYMENT_ENV: "production",
    VERCEL_BRANCH_URL: "febily-code-uploader-git-test-febily.vercel.app",
    VERCEL_AUTOMATION_BYPASS_SECRET: "preview-bypass",
  }, () => getVapiCalendarToolConfiguration(process.env));

  assert.ok(result);
  const url = new URL(result.webhookUrl);
  assert.equal(url.hostname, "febily-code-uploader-git-test-febily.vercel.app");
  assert.equal(url.searchParams.get("x-vercel-protection-bypass"), "preview-bypass");
});

test("Vercel Production remains Production when APP_DEPLOYMENT_ENV conflicts with it", () => {
  const result = withEnvironment({
    ...commonEnvironment(),
    VERCEL_ENV: "production",
    APP_DEPLOYMENT_ENV: "preview",
    VERCEL_BRANCH_URL: "febily-code-uploader-git-test-febily.vercel.app",
  }, () => getVapiCalendarToolConfiguration(process.env));

  assert.ok(result);
  const url = new URL(result.webhookUrl);
  assert.equal(url.hostname, "febily.com");
  assert.equal(url.searchParams.has("x-vercel-protection-bypass"), false);
});

test("Netlify Production ignores stale Vercel Preview routing values", () => {
  const result = withEnvironment({
    ...commonEnvironment(),
    VERCEL_ENV: "preview",
    APP_DEPLOYMENT_ENV: "production",
    APP_BASE_URL: "https://febily.com",
    VERCEL_BRANCH_URL: "preview-branch.vercel.app",
    VERCEL_AUTOMATION_BYPASS_SECRET: "must-not-be-used",
    SITE_ID: "netlify-site-id",
    VAPI_NETLIFY_CALLBACKS_ENABLED: "true",
  }, () => getVapiCalendarToolConfiguration(process.env));

  assert.ok(result);
  const url = new URL(result.webhookUrl);
  assert.equal(url.hostname, "febily.com");
  assert.equal(url.searchParams.has("x-vercel-protection-bypass"), false);
});

test("Netlify Preview ignores stale Vercel Production routing values", () => {
  const result = withEnvironment({
    ...commonEnvironment(),
    VERCEL_ENV: "production",
    APP_DEPLOYMENT_ENV: "deploy-preview",
    APP_BASE_URL: "https://febily-preview.netlify.app",
    VERCEL_BRANCH_URL: "production-branch.vercel.app",
    VERCEL_AUTOMATION_BYPASS_SECRET: "must-not-be-used",
    SITE_ID: "netlify-site-id",
    VAPI_NETLIFY_CALLBACKS_ENABLED: "true",
  }, () => getVapiCalendarToolConfiguration(process.env));

  assert.ok(result);
  const url = new URL(result.webhookUrl);
  assert.equal(url.hostname, "febily-preview.netlify.app");
  assert.equal(url.searchParams.has("x-vercel-protection-bypass"), false);
});

test("Netlify uses APP_DEPLOYMENT_ENV when VERCEL_ENV is absent", () => {
  const result = withEnvironment({
    ...commonEnvironment(),
    APP_DEPLOYMENT_ENV: "deploy-preview",
    APP_BASE_URL: "https://febily-preview.netlify.app",
    SITE_ID: "netlify-site-id",
    VAPI_NETLIFY_CALLBACKS_ENABLED: "true",
  }, () => getVapiCalendarToolConfiguration(process.env));

  assert.ok(result);
  assert.equal(new URL(result.webhookUrl).hostname, "febily-preview.netlify.app");
});


test("Cloudflare Staging migration builds Calendar webhook config while runtime dispatch stays disabled", () => {
  const result = withEnvironment({
    ...commonEnvironment(),
    VAPI_CALENDAR_TOOLS_ENABLED: "false",
    APP_DEPLOYMENT_ENV: "staging",
    APP_BASE_URL: "https://febily-staging-preview.hmmshut.workers.dev",
  }, () => getVapiCalendarToolConfiguration(process.env, true));
  assert.ok(result);
  assert.equal(result.webhookUrl, "https://febily-staging-preview.hmmshut.workers.dev/api/vapi/calendar-tools");
  assert.equal(result.credentialId, "febily-calendar-credential");
  assert.equal(result.token, "test-only-token");
});

test("Cloudflare Staging does not allow migration tools on arbitrary workers.dev hosts", () => {
  const result = withEnvironment({
    VAPI_CALENDAR_TOOLS_ENABLED: "false",
    VAPI_CALENDAR_TOOL_CREDENTIAL_ID: "febily-calendar-credential",
    VAPI_CALENDAR_TOOL_TOKEN: "test-only-token",
    APP_DEPLOYMENT_ENV: "staging",
    APP_BASE_URL: "https://attacker.workers.dev",
  }, () => getVapiCalendarToolConfiguration(process.env, true));
  assert.equal(result, null);
});
