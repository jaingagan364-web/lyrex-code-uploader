import { getDeploymentEnvironment } from "./deployment-environment.ts";

export type PaddlePortalAction = "manage" | "cancel";

/**
 * Paddle customer portal sessions expose customer-level billing history.
 * A Paddle customer linked to another Febily owner must not be opened by
 * this account, even when the other owner's subscription is cancelled.
 */
export function hasPaddleCustomerOwnerConflict(
  ownerIds: readonly unknown[],
  expectedUserId: string,
): boolean {
  return ownerIds.some(
    (ownerId) => typeof ownerId === "string" && ownerId !== expectedUserId,
  );
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getPaddleApiBaseUrl(
  vercelEnvironment: string | undefined,
  paddleEnvironment: string | undefined,
  appDeploymentEnvironment?: string,
  isNetlifyRuntime = false,
): string | null {
  const deploymentEnvironment = getDeploymentEnvironment(
    vercelEnvironment,
    appDeploymentEnvironment,
    isNetlifyRuntime,
  );
  if (deploymentEnvironment === "production") {
    return paddleEnvironment === "production" ? "https://api.paddle.com" : null;
  }
  if (deploymentEnvironment === "preview" || deploymentEnvironment === "development") {
    return paddleEnvironment === "sandbox" ? "https://sandbox-api.paddle.com" : null;
  }
  return null;
}

function safePortalUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4000) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".paddle.com") ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function resolvePaddlePortalUrl(
  payload: unknown,
  expectedCustomerId: string,
  expectedSubscriptionId: string,
  action: PaddlePortalAction,
): string | null {
  if (!isRecord(payload) || !isRecord(payload["data"])) return null;
  const data = payload["data"];
  if (data["customer_id"] !== expectedCustomerId || !isRecord(data["urls"])) return null;

  const urls = data["urls"];
  const subscriptions = urls["subscriptions"];
  if (!Array.isArray(subscriptions)) return null;

  const matching = subscriptions.filter(
    (entry): entry is JsonRecord =>
      isRecord(entry) && entry["id"] === expectedSubscriptionId,
  );
  if (matching.length !== 1) return null;

  const value = action === "cancel"
    ? matching[0]["cancel_subscription"]
    : matching[0]["view_subscription"];

  return safePortalUrl(value);
}
