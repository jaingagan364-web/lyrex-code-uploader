/**
 * Phone-number routing rollout gate.
 *
 * Preview retains the existing VAPI_PHONE_LAUNCH_ENABLED switch.
 * Production additionally requires VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED.
 * All other Vercel environments fail closed.
 */
export function isVapiPhoneLaunchEnabled(
  vercelEnvironment: string | undefined,
  phoneLaunchEnabled: string | undefined,
  productionPhoneLaunchEnabled: string | undefined,
): boolean {
  if (vercelEnvironment === "preview") {
    return phoneLaunchEnabled === "true";
  }

  if (vercelEnvironment === "production") {
    return (
      phoneLaunchEnabled === "true" &&
      productionPhoneLaunchEnabled === "true"
    );
  }

  return false;
}
