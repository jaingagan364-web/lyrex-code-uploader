// Bump each identifier whenever its policy wording changes, even on the same calendar date.
export const CURRENT_TERMS_VERSION = "2026-12-24-v4";
export const CURRENT_PRIVACY_VERSION = "2026-12-24-v3";

export type LegalPolicyAcceptance = {
  terms_version?: unknown;
  privacy_version?: unknown;
  accepted_at?: unknown;
};

export function hasCurrentLegalAcceptance(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const acceptance = value as LegalPolicyAcceptance;
  return (
    acceptance.terms_version === CURRENT_TERMS_VERSION &&
    acceptance.privacy_version === CURRENT_PRIVACY_VERSION &&
    typeof acceptance.accepted_at === "string" &&
    Number.isFinite(Date.parse(acceptance.accepted_at))
  );
}
