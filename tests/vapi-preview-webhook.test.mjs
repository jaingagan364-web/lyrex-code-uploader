import assert from "node:assert/strict";
import test from "node:test";

import {
  isCompatibleVapiPreviewWebhook,
} from "../src/lib/vapi-preview-webhook.ts";

const credentialId = "febily-calendar-tools-credential";
const oldBranchUrl =
  "https://febily-code-uploader-git-feat-inbound-phone-minut-2aabc8-febily.vercel.app/api/vapi/usage?x-vercel-protection-bypass=old";
const previousAssistantUrl =
  "https://febily-code-uploader-git-feat-business-owner-dash-bbce26-febily.vercel.app/api/vapi/usage?x-vercel-protection-bypass=previous";
const currentBranchUrl =
  "https://febily-code-uploader-git-fix-secure-paddle-subscr-05a050-febily.vercel.app/api/vapi/usage?x-vercel-protection-bypass=current";

test("allows the exact same Febily preview URL and credential", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(currentBranchUrl, currentBranchUrl, credentialId, credentialId),
    true,
  );
});

test("allows refresh across branch deployments of the same Febily Vercel project", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(previousAssistantUrl, currentBranchUrl, credentialId, credentialId),
    true,
  );
  assert.equal(
    isCompatibleVapiPreviewWebhook(oldBranchUrl, currentBranchUrl, credentialId, credentialId),
    true,
  );
});

test("allows an existing Febily project URL without a credential only when endpoint identity is safe", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(previousAssistantUrl, currentBranchUrl, null, credentialId),
    true,
  );
});

test("rejects a different webhook credential", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(currentBranchUrl, currentBranchUrl, "some-other-credential", credentialId),
    false,
  );
});

test("rejects a different Vercel project", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      "https://other-project-git-feature-febily.vercel.app/api/vapi/usage",
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
});

test("rejects a different Vercel team scope", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      "https://febily-code-uploader-git-feature-otherteam.vercel.app/api/vapi/usage",
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
});

test("rejects a different endpoint path", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      currentBranchUrl.replace("/api/vapi/usage", "/api/vapi/calendar-tools"),
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
});

test("rejects the staging custom domain as a Preview deployment", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      "https://calendar-staging.febily.com/api/vapi/usage",
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
});

test("rejects arbitrary query parameters", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      currentBranchUrl + "&target=https://example.com",
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
});

test("rejects insecure URLs and URL credentials", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      currentBranchUrl.replace("https://", "http://"),
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      currentBranchUrl.replace("https://", "https://user:pass@"),
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
});
