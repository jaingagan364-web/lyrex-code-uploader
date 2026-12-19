/**
 * Google token revocation applies to the Google OAuth grant, not just one
 * Febily business row. Preserve the grant while another active business uses it.
 */
export function shouldRevokeGoogleGrant(hasOtherActiveConnections: boolean): boolean {
  return !hasOtherActiveConnections;
}

/**
 * Google reports an already-revoked/expired token as HTTP 400 invalid_token.
 * Treat only that explicit response as an idempotent successful revocation.
 */
export function isGoogleTokenAlreadyRevoked(status: number, error: unknown): boolean {
  return status === 400 && error === "invalid_token";
}
