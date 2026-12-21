export type DeploymentEnvironment = "production" | "preview" | "development";

/**
 * Resolve the deployment context without coupling application gates to one host.
 * APP_DEPLOYMENT_ENV is set per deploy context in Netlify; VERCEL_ENV remains
 * the fallback for existing Vercel deployments.
 */
export function getDeploymentEnvironment(
  vercelEnvironment: string | undefined,
  appDeploymentEnvironment: string | undefined,
): DeploymentEnvironment | undefined {
  const configured = appDeploymentEnvironment?.trim().toLowerCase();
  const candidate = configured || vercelEnvironment?.trim().toLowerCase();

  if (candidate === "production") return "production";
  if (candidate === "preview" || candidate === "deploy-preview") return "preview";
  if (candidate === "development" || candidate === "dev") return "development";
  return undefined;
}
