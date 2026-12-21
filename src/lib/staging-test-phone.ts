import { getDeploymentEnvironment } from "./deployment-environment.ts";

export const STAGING_TEST_CALLBACK_PHONE = "+12025550143";
export const STAGING_TEST_CALLBACK_PHONE_SPOKEN = "202-555-0143";
export const STAGING_TEST_CUSTOMER_NAME = "Staging Test Customer";

export function getEffectiveBookingCustomerName(
  value: unknown,
  stagingTestPhoneEnabled: boolean,
): string | null {
  if (stagingTestPhoneEnabled) return STAGING_TEST_CUSTOMER_NAME;
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= 100 ? normalized : null;
}

type BusinessTestInstructions = {
  business_name?: unknown;
  receptionist_instructions?: unknown;
};

/**
 * Only the isolated Preview business with its explicit sandbox instructions
 * may use the single fictional callback fixture. Production never qualifies.
 */
export function isFebilyStagingVerificationBusiness(
  business: BusinessTestInstructions,
  vercelEnvironment = process.env["VERCEL_ENV"],
  appDeploymentEnvironment = process.env["APP_DEPLOYMENT_ENV"],
): boolean {
  if (getDeploymentEnvironment(vercelEnvironment, appDeploymentEnvironment) !== "preview") return false;
  if (business.business_name !== "Febily Sandbox QA Salon") return false;
  if (typeof business.receptionist_instructions !== "string") return false;

  const instructions = business.receptionist_instructions.toLowerCase();
  return (
    instructions.includes("this is a test business for febily sandbox billing verification.") &&
    instructions.includes("do not initiate or receive real customer phone calls.")
  );
}

export function isDesignatedStagingTestCallbackPhone(value: unknown): boolean {
  const raw = typeof value === "string"
    ? value.trim()
    : typeof value === "number" && Number.isSafeInteger(value) && value >= 0
      ? String(value)
      : "";
  const compact = raw.replace(/[().\s-]/g, "");
  return (
    compact === "2025550143" ||
    compact === "12025550143" ||
    compact === STAGING_TEST_CALLBACK_PHONE
  );
}
