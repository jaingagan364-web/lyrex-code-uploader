import assert from "node:assert/strict";
import test from "node:test";

import {
  isCompatibleVapiPreviewWebhook,
} from "../src/lib/vapi-preview-webhook.ts";

const credentialId = "febily-calendar-tools-credential";
const oldBranchUrl =
  "https://febily-code-uploader-git-feat-inbound-phone-minut-2aabc8-febily.vercel.app/api/vapi/usage?x-vercel-protection-bypass=old";
const currentBranchUrl =
  "https://febily-code-uploader-git-feat-business-owner-das-2aabc8-febily.vercel.app/api/vapi/usage?x-vercel-protection-bypass=new";

test("allows refreshing the same exact webhook address", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      currentBranchUrl,
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    true,
  );
});

test("allows a same-project same-team Vercel Preview branch refresh with the same credential", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      oldBranchUrl,
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    true,
  );
});

test("preserves the existing exact-address behavior when no credential was previously attached", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      currentBranchUrl,
      currentBranchUrl,
      null,
      credentialId,
    ),
    true,
  );
});

test("rejects refreshes across different Vercel projects", () => {
  const foreignProject = currentBranchUrl.replace(
    "febily-code-uploader-git-",
    "other-project-git-",
  );
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      oldBranchUrl,
      foreignProject,
      credentialId,
      credentialId,
    ),
    false,
  );
});

test("rejects refreshes across different Vercel team scopes", () => {
  const otherTeam = currentBranchUrl.replace("-febily.vercel.app", "-another-team.vercel.app");
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      oldBranchUrl,
      otherTeam,
      credentialId,
      credentialId,
    ),
    false,
  );
});

test("rejects a different webhook credential", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      oldBranchUrl,
      currentBranchUrl,
      "some-other-credential",
      credentialId,
    ),
    false,
  );
});

test("rejects a branch refresh when the old server has no verified credential", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      oldBranchUrl,
      currentBranchUrl,
      null,
      credentialId,
    ),
    false,
  );
});

test("rejects a different endpoint path", () => {
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      oldBranchUrl,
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
      oldBranchUrl + "&target=https://example.com",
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
      oldBranchUrl.replace("https://", "http://"),
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
  assert.equal(
    isCompatibleVapiPreviewWebhook(
      oldBranchUrl.replace("https://", "https://user:pass@"),
      currentBranchUrl,
      credentialId,
      credentialId,
    ),
    false,
  );
});
