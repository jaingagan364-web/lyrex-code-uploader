import { createHmac } from "node:crypto";

export type PaddleCustomerOwnershipRow = {
  paddle_customer_id: string | null;
  user_id: string | null;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Build an exact-email lookup covering both active and archived Paddle
 * customers. Archived customers still occupy the email identity and must not
 * be silently reused for another Febily owner.
 */
export function buildPaddleCustomerLookupUrl(
  apiBaseUrl: string,
  email: string,
): string | null {
  try {
    const url = new URL("/customers", apiBaseUrl);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".paddle.com")) return null;
    url.searchParams.set("email", email);
    url.searchParams.set("status", "active,archived");
    url.searchParams.set("per_page", "200");
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Treat incomplete pagination, malformed entities, duplicate IDs, and
 * non-exact email matches as an unverifiable provider response.
 */
export function resolvePaddleCustomerLookup(
  payload: unknown,
  expectedEmail: string,
): { ok: true; customerIds: string[] } | { ok: false; customerIds: [] } {
  if (
    !isRecord(payload)
    || !Array.isArray(payload["data"])
    || !isRecord(payload["meta"])
    || !isRecord(payload["meta"]["pagination"])
    || payload["meta"]["pagination"]["has_more"] !== false
  ) {
    return { ok: false, customerIds: [] };
  }

  const ids = new Set<string>();
  for (const entry of payload["data"]) {
    if (
      !isRecord(entry)
      || typeof entry["id"] !== "string"
      || !/^ctm_[a-z0-9]{26}$/.test(entry["id"])
      || typeof entry["email"] !== "string"
      || entry["email"].trim().toLowerCase() !== expectedEmail.trim().toLowerCase()
      || (entry["status"] !== "active" && entry["status"] !== "archived")
      || ids.has(entry["id"])
    ) {
      return { ok: false, customerIds: [] };
    }
    ids.add(entry["id"]);
  }

  return { ok: true, customerIds: [...ids] };
}

/**
 * Every existing customer must already have a complete Febily mapping to this
 * owner. Unmapped, orphaned, or cross-owner customer history fails closed.
 */
export function paddleCustomersBelongToOwner(
  customerIds: string[],
  rows: PaddleCustomerOwnershipRow[],
  ownerId: string,
): boolean {
  return customerIds.every((customerId) => {
    const linkedRows = rows.filter((row) => row.paddle_customer_id === customerId);
    return linkedRows.length > 0 && linkedRows.every((row) => row.user_id === ownerId);
  });
}


/** Keyed digest for a signed customer.created webhook and authenticated checkout intent. */
export function buildPaddleCustomerEmailHmac(email: string, signingSecret: string): string | null {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || signingSecret.length < 32) return null;
  return createHmac("sha256", signingSecret)
    .update(`febily:paddle-customer-email:v1:${normalizedEmail}`)
    .digest("hex");
}

/** Existing subscription history is a consistency check; customer records precede subscriptions. */
export function paddleCustomerSubscriptionRowsAreConsistent(
  customerIds: string[],
  rows: PaddleCustomerOwnershipRow[],
  ownerId: string,
): boolean {
  return customerIds.every((customerId) =>
    rows.filter((row) => row.paddle_customer_id === customerId)
      .every((row) => row.user_id === ownerId)
  );
}
