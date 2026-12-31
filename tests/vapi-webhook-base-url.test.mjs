import assert from "node:assert/strict";
import test from "node:test";

import { isAllowedVapiWebhookBaseUrl } from "../src/lib/vapi-webhook-base-url.ts";

test("Production webhook URLs are restricted to the canonical HTTPS domains", () => {
  assert.equal(isAllowedVapiWebhookBaseUrl("https://febily.com", "production"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://www.febily.com", "production"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://deployment-123.vercel.app", "production"), false);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://calendar-staging.febily.com", "production"), false);
});

test("Cloudflare Staging accepts only the canonical febily-staging-preview Worker origin", () => {
  assert.equal(isAllowedVapiWebhookBaseUrl("https://febily-staging-preview.hmmshut.workers.dev", "staging"), true);
  for (const value of [
    "https://another-worker.workers.dev",
    "https://febily-preview.vercel.app",
    "https://febily.com",
    "http://febily-staging-preview.hmmshut.workers.dev",
  ]) assert.equal(isAllowedVapiWebhookBaseUrl(value, "staging"), false, value);
});

test("Preview and other non-Production environments retain Vercel branch URL support", () => {
  assert.equal(isAllowedVapiWebhookBaseUrl("https://feature-branch.vercel.app", "preview"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://feature-branch.vercel.app", "development"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://www.febily.com", "preview"), true);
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


test("Netlify is allowed only in Preview or development contexts", () => {
  assert.equal(isAllowedVapiWebhookBaseUrl("https://lyrex-code-uploader.netlify.app", "preview"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://lyrex-code-uploader.netlify.app", "development"), true);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://lyrex-code-uploader.netlify.app", "production"), false);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://attacker.example", "preview"), false);
  assert.equal(isAllowedVapiWebhookBaseUrl("https://foo.netlify.app/path", "preview"), false);
});
