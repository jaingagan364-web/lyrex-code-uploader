/**
 * Fail closed for Paddle Live checkout until requests originate from the
 * canonical HTTPS application origin. This prevents temporary workers.dev
 * deployments from opening real customer payments before webhook/domain
 * cutover is complete. Sandbox environments remain available for QA.
 */
export function isPaddleCheckoutOriginAllowed(
  requestOrigin: string | null,
  appBaseUrl: string | undefined,
  paddleEnvironment: string | undefined,
): boolean {
  if (paddleEnvironment?.trim().toLowerCase() !== "production") {
    return true;
  }

  if (!requestOrigin || !appBaseUrl) {
    return false;
  }

  try {
    const requestUrl = new URL(requestOrigin);
    const appUrl = new URL(appBaseUrl);
    return (
      requestUrl.protocol === "https:" &&
      appUrl.protocol === "https:" &&
      requestUrl.origin === appUrl.origin
    );
  } catch {
    return false;
  }
}
