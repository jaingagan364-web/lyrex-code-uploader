import { getDeploymentEnvironment } from "./deployment-environment.ts";

/**
 * Phone-number routing rollout gate.
 * Preview retains the general opt-in; Production requires a second explicit
 * opt-in. Netlify Functions resolve host context from APP_DEPLOYMENT_ENV,
 * while Vercel uses VERCEL_ENV. Unknown environments fail closed.
 */
export function isVapiPhoneLaunchEnabled(
  vercelEnvironment: string | undefined,
  phoneLaunchEnabled: string | undefined,
  productionPhoneLaunchEnabled: string | undefined,
  appDeploymentEnvironment?: string,
  isNetlifyRuntime = false,
): boolean {
  const environment = getDeploymentEnvironment(
    vercelEnvironment,
    appDeploymentEnvironment,
    isNetlifyRuntime,
  );

  if (environment === "preview") {
    return phoneLaunchEnabled === "true";
  }

  if (environment === "production") {
    return phoneLaunchEnabled === "true" && productionPhoneLaunchEnabled === "true";
  }

  return false;
}
