export type VapiProviderCredential = {
  required: boolean;
  credentialId: string | null;
};

/**
 * A BYO phone-number is routed through a provider credential (for example,
 * a Twilio Elastic SIP Trunk credential). Fail closed when the resource is
 * missing or carries an invalid credential ID. Other provider types retain
 * their provider-specific authentication model.
 */
export function getVapiProviderCredential(
  provider: unknown,
  credentialId: unknown,
): VapiProviderCredential {
  if (provider !== "byo-phone-number") {
    return { required: false, credentialId: null };
  }

  if (typeof credentialId !== "string") {
    return { required: true, credentialId: null };
  }

  const normalized = credentialId.trim();
  if (!normalized || normalized.length > 200) {
    return { required: true, credentialId: null };
  }

  return { required: true, credentialId: normalized };
}

/** Verify that Vapi still returns the same BYO credential after a PATCH. */
export function providerCredentialMatches(
  provider: unknown,
  expectedCredentialId: string | null,
  actualCredentialId: unknown,
): boolean {
  if (provider !== "byo-phone-number") return true;
  return Boolean(expectedCredentialId) && actualCredentialId === expectedCredentialId;
}
