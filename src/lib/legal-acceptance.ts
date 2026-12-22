export const CURRENT_TERMS_VERSION = "2026-12-22";
export const CURRENT_PRIVACY_VERSION = "2026-12-22";

export function currentLegalAcceptanceMetadata(
  acceptedAt = new Date().toISOString(),
) {
  return {
    febily_terms_version: CURRENT_TERMS_VERSION,
    febily_privacy_version: CURRENT_PRIVACY_VERSION,
    febily_legal_accepted_at: acceptedAt,
  };
}

export function hasCurrentLegalAcceptance(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  const values = metadata as Record<string, unknown>;
  const acceptedAt = values.febily_legal_accepted_at;
  return (
    values.febily_terms_version === CURRENT_TERMS_VERSION &&
    values.febily_privacy_version === CURRENT_PRIVACY_VERSION &&
    typeof acceptedAt === "string" &&
    Number.isFinite(Date.parse(acceptedAt))
  );
}
