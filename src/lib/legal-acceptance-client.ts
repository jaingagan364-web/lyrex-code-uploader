import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
  hasCurrentLegalAcceptance,
} from "@/lib/legal-acceptance";

type LegalAcceptanceResponse = {
  accepted?: boolean;
  acceptance?: unknown;
  error?: string;
};

export async function getCurrentLegalAcceptance(accessToken: string): Promise<boolean> {
  const response = await fetch("/api/legal/acceptance", {
    method: "GET",
    headers: { authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({})) as LegalAcceptanceResponse;
  if (!response.ok) {
    throw new Error(result.error || "Could not verify your current policy acceptance.");
  }
  return result.accepted === true && hasCurrentLegalAcceptance(result.acceptance);
}

export async function acceptCurrentLegalPolicies(accessToken: string): Promise<void> {
  const response = await fetch("/api/legal/acceptance", {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      accepted: true,
      termsAccepted: true,
      privacyAcknowledged: true,
      termsVersion: CURRENT_TERMS_VERSION,
      privacyVersion: CURRENT_PRIVACY_VERSION,
    }),
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({})) as LegalAcceptanceResponse;
  if (!response.ok || result.accepted !== true || !hasCurrentLegalAcceptance(result.acceptance)) {
    throw new Error(result.error || "Could not save your policy acceptance. Please try again.");
  }
}
