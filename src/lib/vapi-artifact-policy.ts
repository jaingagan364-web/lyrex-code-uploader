export type FebilyArtifactPlan = {
  recordingEnabled: false;
  loggingEnabled: false;
  pcapEnabled: false;
  videoRecordingEnabled: false;
  fullMessageHistoryEnabled: false;
  transcriptPlan: {
    enabled: false;
  };
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Standard Febily assistants do not persist audio recordings, generated
 * transcripts, detailed call logs, SIP packet captures, or video recordings.
 * Real-time audio/transcript processing remains available to run the service;
 * the browser can still display the live transcript during the active session.
 */
export function createFebilyArtifactPlan(): FebilyArtifactPlan {
  return {
    recordingEnabled: false,
    loggingEnabled: false,
    pcapEnabled: false,
    videoRecordingEnabled: false,
    fullMessageHistoryEnabled: false,
    transcriptPlan: {
      enabled: false,
    },
  };
}

export function hasFebilyPrivacyArtifactPlan(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const transcriptPlan = value["transcriptPlan"];
  return (
    value["recordingEnabled"] === false &&
    value["loggingEnabled"] === false &&
    value["pcapEnabled"] === false &&
    value["videoRecordingEnabled"] === false &&
    value["fullMessageHistoryEnabled"] === false &&
    isRecord(transcriptPlan) &&
    transcriptPlan["enabled"] === false
  );
}
