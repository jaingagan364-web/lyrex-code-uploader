import assert from "node:assert/strict";
import test from "node:test";

import {
  createFebilyArtifactPlan,
  hasFebilyPrivacyArtifactPlan,
} from "../src/lib/vapi-artifact-policy.ts";

test("standard Febily artifact plan disables persistent call artifacts", () => {
  assert.deepEqual(createFebilyArtifactPlan(), {
    recordingEnabled: false,
    loggingEnabled: false,
    pcapEnabled: false,
    videoRecordingEnabled: false,
    fullMessageHistoryEnabled: false,
    transcriptPlan: { enabled: false },
  });
});

test("privacy policy validator accepts only a fully disabled artifact plan", () => {
  assert.equal(hasFebilyPrivacyArtifactPlan(createFebilyArtifactPlan()), true);
  assert.equal(hasFebilyPrivacyArtifactPlan(null), false);
  assert.equal(hasFebilyPrivacyArtifactPlan({ recordingEnabled: false }), false);
  assert.equal(
    hasFebilyPrivacyArtifactPlan({
      ...createFebilyArtifactPlan(),
      recordingEnabled: true,
    }),
    false,
  );
  assert.equal(
    hasFebilyPrivacyArtifactPlan({
      ...createFebilyArtifactPlan(),
      transcriptPlan: { enabled: true },
    }),
    false,
  );
  assert.equal(
    hasFebilyPrivacyArtifactPlan({
      ...createFebilyArtifactPlan(),
      loggingEnabled: true,
    }),
    false,
  );
  assert.equal(
    hasFebilyPrivacyArtifactPlan({
      ...createFebilyArtifactPlan(),
      fullMessageHistoryEnabled: true,
    }),
    false,
  );
});

test("privacy artifact plan can be recreated without shared mutable nested state", () => {
  const first = createFebilyArtifactPlan();
  const second = createFebilyArtifactPlan();
  assert.notEqual(first.transcriptPlan, second.transcriptPlan);
  assert.equal(hasFebilyPrivacyArtifactPlan(second), true);
});
