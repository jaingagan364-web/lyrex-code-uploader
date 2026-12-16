import assert from "node:assert/strict";
import test from "node:test";

import {
  isCompatibleVapiPreviewWebhook,
} from "../src/lib/vapi-preview-webhook.ts";

const credentialId = "febily-calendar-tools-credential";
const oldBranchUrl =
  "https://febily-code-uploader-git-feat-inbound-phone-minut-2aabc8-febily.vercel.app/api/vapi/usage?x-vercel-protection-bypass=old";
const currentBranchUrl =
  "https://febily-code-uploader-git-feat-business-owner-das-bbce26-febily.vercel.app/api/vapi/usage?x-vercel-protection-bypass=new";

test("allows reusing the exact existing webhook address and credential", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(currentBranchUrl, currentBranchUrl, credentialId, credentialId),
    true,
  );
});

test("preserves exact-address setup when the previous URL has no credential yet", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(currentBranchUrl, currentBranchUrl, null, credentialId),
    true,
  );
});

test("rejects a different branch URL even when its project and apparent scope look similar", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(oldBranchUrl, currentBranchUrl, credentialId, credentialId),
    false,
  );
});

test("rejects a different webhook credential", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(currentBranchUrl, currentBranchUrl, "some-other-credential", credentialId),
    false,
  );
});

test("rejects a different endpoint path", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      currentBranchUrl,
      currentBranchUrl.replace("/api/vapi/usage", "/api/vapi/calendar-tools"),
      credentialId,
      credentialId,
    ),
    false,
  );
});

test("rejects cross-domain refreshes, including the staging custom domain", () => {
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
