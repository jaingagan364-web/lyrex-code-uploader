import assert from "node:assert/strict";
import test from "node:test";

import { isAllowedVapiWebhookBaseUrl } from "../src/lib/vapi-webhook-base-url.ts";

test("Production webhook URLs are restricted to canonical HTTPS domains", () => {
  assert.equal(isAllowedVapiWebhookBaseUrl("https://febily.com", "production"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://www.febily.com", "production"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://deployment-123.vercel.app", "production"), false);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://febily.netlify.app", "production"), false);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://calendar-staging.febily.com", "production"), false);
});

test("Preview and development webhook URLs support known hosting domains", () => {
  assert.equal(isAllowedVapiWebhookBaseUrl("https://feature-branch.vercel.app", "preview"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://deploy-preview-3--febily.netlify.app", "preview"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://feature-branch.vercel.app", "development"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://www.febily.com", "preview"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://www.febily.com", "development"), true);
});

test("unknown deployment environments fail closed", () => {
  assert.equal(isAllowedVapiWebhookBaseUrl("https://febily.com", undefined), false);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://preview.netlify.app", undefined), false);
});

test("rejects unsafe or non-canonical webhook base URLs in every environment", () => {
  for (const value of [
    "http://febily.com",
    "https://user:pass@febily.com",
    "https://febily.com:8443",
    "https://febily.com/path",
    "https://febily.com/?debug=true",
    "https://febily.com/#fragment",
    "not-a-url",
  ]) {
    assert.equal(isAllowedVapiWebhookBaseUrl(value, "production"), false, value);
    assert.equal(isAllowedVapiWebhookBaseUrl(value, "preview"), false, value);
  }
});
