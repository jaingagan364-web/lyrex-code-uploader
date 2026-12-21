import { getDeploymentEnvironment } from "./deployment-environment.ts";
import { isAllowedVapiWebhookBaseUrl } from "./vapi-webhook-base-url.ts";

type CalendarToolEnvironment = Record<string, string | undefined>;

function safeString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

export function getVapiCalendarToolConfiguration(env: CalendarToolEnvironment) {
  if (env["VAPI_CALENDAR_TOOLS_ENABLED"] !== "true") return null;
  const credentialId = safeString(env["VAPI_CALENDAR_TOOL_CREDENTIAL_ID"], 200);
  const appBaseUrl = safeString(env["APP_BASE_URL"], 500);
  const token = safeString(env["VAPI_CALENDAR_TOOL_TOKEN"], 500);
  if (!credentialId || !token) return null;

  const deploymentEnvironment = getDeploymentEnvironment(
    env["VERCEL_ENV"],
    env["APP_DEPLOYMENT_ENV"],
  );
  const isVercelPreview = env["VERCEL_ENV"] === "preview";

  // Netlify Preview is currently private. Require a separate explicit opt-in
  // before registering any external provider callbacks from this hosting trial.
  if (
    deploymentEnvironment === "preview" &&
    !isVercelPreview &&
    env["VAPI_NETLIFY_CALLBACKS_ENABLED"] !== "true"
  ) {
    return null;
  }

  let baseUrl = appBaseUrl;

  if (deploymentEnvironment === "preview" && isVercelPreview) {
    const runtimeHost = env["VERCEL_BRANCH_URL"] ?? env["VERCEL_URL"];
    if (runtimeHost && runtimeHost.endsWith(".vercel.app")) {
      baseUrl = "https://" + runtimeHost;
    }
  }

  if (!baseUrl || !deploymentEnvironment) return null;

  try {
    const parsed = new URL(baseUrl);
    if (!isAllowedVapiWebhookBaseUrl(baseUrl, deploymentEnvironment)) return null;

    const webhookUrl = new URL("/api/vapi/calendar-tools", parsed.origin);
    if (deploymentEnvironment === "preview" && isVercelPreview) {
      const bypassSecret = safeString(env["VERCEL_AUTOMATION_BYPASS_SECRET"], 500);
      if (!bypassSecret) return null;
      webhookUrl.searchParams.set("x-vercel-protection-bypass", bypassSecret);
    }

    return { credentialId, webhookUrl: webhookUrl.toString(), token };
  } catch {
    return null;
  }
}
