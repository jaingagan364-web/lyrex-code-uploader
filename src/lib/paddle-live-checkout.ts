/**
 * Live Paddle checkout is opt-in on Production. This stays disabled while
 * the public custom domain and Live webhook destination are being cut over.
 * Non-production/Sandbox environments retain their existing checkout flow.
 */
export function isPaddleLiveCheckoutEnabled(
  appDeploymentEnv: string | undefined,
  paddleEnvironment: string | undefined,
  enabledFlag: string | undefined,
): boolean {
  const appEnvironment = appDeploymentEnv?.trim().toLowerCase();
  const billingEnvironment = paddleEnvironment?.trim().toLowerCase();
  const isProduction =
    appEnvironment === "production" || billingEnvironment === "production";

  if (!isProduction) return true;

  return (
    appEnvironment === "production" &&
    billingEnvironment === "production" &&
    enabledFlag?.trim().toLowerCase() === "true"
  );
}
