/**
 * Google token revocation applies to the Google OAuth grant, not just one
 * Febily business row. Preserve the grant while another active business uses it.
 */
export function shouldRevokeGoogleGrant(hasOtherActiveConnections: boolean): boolean {
  return !hasOtherActiveConnections;
}

/**
 * Escape PostgreSQL LIKE metacharacters before passing a Google email to
 * PostgREST's case-insensitive pattern filter. Emails commonly contain "_";
 * an unescaped "_" or "%" could falsely match a different Google account and
 * cause disconnect to skip revoking a grant that no other business uses.
 */
export function escapeGoogleAccountEmailLikePattern(email: string): string {
  return email.replace(/[\\%_]/g, (character) => "\\" + character);
}

/**
 * Do not overwrite the only stored credential for a different Google account.
 * The owner must first use the normal disconnect path, which preserves grants
 * still used by another business and revokes grants that are no longer used.
 */
export function requiresGoogleAccountDisconnectBeforeSwitch(
  existingAccountEmail: string | null | undefined,
  nextAccountEmail: string,
  hasStoredRefreshToken: boolean,
): boolean {
  if (!hasStoredRefreshToken) return false;
  const existing = typeof existingAccountEmail === "string"
    ? existingAccountEmail.trim().toLowerCase()
    : "";
  const next = nextAccountEmail.trim().toLowerCase();
  return !existing || !next || existing !== next;
}


/**
 * Reuse an existing refresh token only while the saved connection is still
 * active. A revoked or reconnect-required row may contain an old credential
 * that Google has already invalidated; reconnect must obtain a fresh token.
 */
export function canReuseStoredGoogleRefreshToken(
  connectionStatus: string | null | undefined,
  sameGoogleAccount: boolean,
  hasStoredRefreshToken: boolean,
): boolean {
  return connectionStatus === "connected" && sameGoogleAccount && hasStoredRefreshToken;
}

/**
 * Google reports an already-revoked/expired token as HTTP 400 invalid_token.
 * Treat only that explicit response as an idempotent successful revocation.
 */
export function isGoogleTokenAlreadyRevoked(status: number, error: unknown): boolean {
  return status === 400 && error === "invalid_token";
}

export type GoogleRevocationResult =
  | { ok: true; alreadyRevoked: boolean; status: number }
  | { ok: false; status: number; error: string | null };

/**
 * Revoke the stored Google refresh token without putting it in a URL or logs.
 * The fetch dependency is injectable so the protocol can be tested without
 * contacting Google or using a real customer's credential.
 */
export async function revokeGoogleRefreshToken(
  refreshToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GoogleRevocationResult> {
  let response: Response;
  try {
    response = await fetchImpl("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshToken }),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    return { ok: false, status: 0, error: "network_error" };
  }

  if (response.ok) {
    return { ok: true, alreadyRevoked: false, status: response.status };
  }

  const payload = await response.json().catch(() => null) as { error?: string } | null;
  if (isGoogleTokenAlreadyRevoked(response.status, payload?.error)) {
    return { ok: true, alreadyRevoked: true, status: response.status };
  }

  return {
    ok: false,
    status: response.status,
    error: typeof payload?.error === "string" ? payload.error : null,
  };
}
