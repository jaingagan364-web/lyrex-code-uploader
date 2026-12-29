export type VapiReservationForReconciliation = {
  id: string;
  vapi_call_id: string | null;
  business_id: string;
  subscription_id: string;
  billing_period_start: string;
  billing_period_end: string;
  started_at: string | null;
  reserved_seconds: number;
};

type JsonRecord = Record<string, unknown>;

export type VapiReservationReconciliationDecision =
  | {
      action: "settle";
      startedAt: string;
      endedAt: string;
      durationSeconds: number;
      providerCostUsd: number | null;
      callType: string | null;
    }
  | { action: "terminate"; reason: string }
  | { action: "skip"; reason: string };

const MAX_CALL_DURATION_SECONDS = 600;
const MAX_DURATION_GRACE_SECONDS = 30;
const MAX_SUPPORTED_DURATION_SECONDS = 12 * 60 * 60;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.length > 80) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

/**
 * Classify a provider-verified call record for a stale active reservation.
 * Unknown/mismatched states fail closed and never release customer minutes.
 */
export function classifyVapiReservationCall(
  call: unknown,
  reservation: VapiReservationForReconciliation,
  expectedOrgId: string,
  expectedAssistantId: string,
  now = new Date(),
): VapiReservationReconciliationDecision {
  if (!reservation.vapi_call_id) {
    return { action: "skip", reason: "reservation_has_no_vapi_call_id" };
  }

  if (
    !isRecord(call) ||
    call["id"] !== reservation.vapi_call_id ||
    call["orgId"] !== expectedOrgId ||
    call["assistantId"] !== expectedAssistantId
  ) {
    return { action: "skip", reason: "provider_call_identity_mismatch" };
  }

  const status = call["status"];
  const rawProviderStartedAt = call["startedAt"];
  const providerStartedAt = parseDate(rawProviderStartedAt);
  if (
    rawProviderStartedAt !== undefined &&
    rawProviderStartedAt !== null &&
    !providerStartedAt
  ) {
    return { action: "skip", reason: "provider_call_start_timestamp_invalid" };
  }

  // Use the reservation timestamp only when Vapi omitted startedAt entirely.
  // A present-but-invalid provider timestamp is not interchangeable with an
  // absent field; settling against a local fallback would guess actual usage.
  const reservationStartedAt = parseDate(reservation.started_at);
  const startedAt = providerStartedAt ?? reservationStartedAt;

  if (status === "ended") {
    const endedAt = parseDate(call["endedAt"]);
    const periodStart = parseDate(reservation.billing_period_start);
    const periodEnd = parseDate(reservation.billing_period_end);

    if (!startedAt || !endedAt || !periodStart || !periodEnd) {
      return { action: "skip", reason: "ended_call_missing_timestamps" };
    }
    // Vapi can report small clock skew, but an ended call materially in the
    // future is not safe to bill yet. Leave its reservation held and retry on
    // a later reconciliation run once the timestamp is no longer future-dated.
    const latestTrustedEndAt = new Date(now.getTime() + 30 * 1000);
    if (endedAt > latestTrustedEndAt) {
      return { action: "skip", reason: "ended_call_end_time_in_future" };
    }

    if (
      periodEnd <= periodStart ||
      startedAt < periodStart ||
      startedAt >= periodEnd ||
      endedAt < startedAt
    ) {
      return { action: "skip", reason: "ended_call_timestamps_outside_reserved_period" };
    }

    const durationSeconds = Math.ceil((endedAt.getTime() - startedAt.getTime()) / 1000);
    if (
      !Number.isSafeInteger(durationSeconds) ||
      durationSeconds < 0 ||
      durationSeconds > MAX_SUPPORTED_DURATION_SECONDS
    ) {
      return { action: "skip", reason: "ended_call_duration_out_of_range" };
    }

    const rawCost = call["cost"];
    const providerCostUsd =
      typeof rawCost === "number" && Number.isFinite(rawCost) && rawCost >= 0
        ? rawCost
        : null;
    const rawCallType = call["type"];
    const callType =
      typeof rawCallType === "string" && rawCallType.trim().length > 0
        ? rawCallType.trim().slice(0, 60)
        : null;

    return {
      action: "settle",
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationSeconds,
      providerCostUsd,
      callType,
    };
  }

  if (status === "in-progress") {
    if (!startedAt) {
      return { action: "skip", reason: "active_call_missing_start_time" };
    }

    const elapsedSeconds = (now.getTime() - startedAt.getTime()) / 1000;
    if (elapsedSeconds >= MAX_CALL_DURATION_SECONDS + MAX_DURATION_GRACE_SECONDS) {
      return { action: "terminate", reason: "call_exceeded_hard_maximum_duration" };
    }

    return { action: "skip", reason: "call_is_still_within_maximum_duration" };
  }

  return {
    action: "skip",
    reason: typeof status === "string" ? "provider_call_status_" + status : "provider_call_status_missing",
  };
}
