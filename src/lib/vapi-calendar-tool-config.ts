import { getDeploymentEnvironment, isNetlifyExternalCallbackAllowed } from "./deployment-environment.ts";
import { isValidCallbackOnlyBaseUrl } from "./callback-only-host.ts";
import { isAllowedVapiWebhookBaseUrl } from "./vapi-webhook-base-url.ts";

type CalendarToolEnvironment = Record<string, string | undefined>;

function safeString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

export function getVapiCalendarToolConfiguration(
  env: CalendarToolEnvironment,
  allowDisabledForStagingMigration = false,
) {
  if (
    env["VAPI_CALENDAR_TOOLS_ENABLED"] !== "true" &&
    !(allowDisabledForStagingMigration && env["APP_DEPLOYMENT_ENV"] === "staging")
  ) return null;
  const credentialId = safeString(env["VAPI_CALENDAR_TOOL_CREDENTIAL_ID"], 200);
  const token = safeString(env["VAPI_CALENDAR_TOOL_TOKEN"], 500);
  if (!credentialId || !token) return null;

  const isNetlifyRuntime = Boolean(env["SITE_ID"]?.trim());
  const deploymentEnvironment = getDeploymentEnvironment(
    env["VERCEL_ENV"],
    env["APP_DEPLOYMENT_ENV"],
    isNetlifyRuntime,
  );
  const isVercelPreview = !isNetlifyRuntime && env["VERCEL_ENV"] === "preview";
  const callbackOnlyHost = safeString(env["CALLBACK_ONLY_HOST"], 253);
  const appBaseUrl = safeString(env["APP_BASE_URL"], 500);

  if (!isNetlifyExternalCallbackAllowed(env, "VAPI_NETLIFY_CALLBACKS_ENABLED")) {
    return null;
  }

  let baseUrl: string | null = appBaseUrl;

  if (callbackOnlyHost) {
    // Do not silently fall back to the application hostname once callback-only
    // mode is configured. Vapi must target the exact hostname guarded by the
    // global request middleware.
    const publicWebhookBaseUrl = safeString(env["VAPI_PUBLIC_WEBHOOK_BASE_URL"], 500);
    if (!publicWebhookBaseUrl || !isValidCallbackOnlyBaseUrl(publicWebhookBaseUrl, callbackOnlyHost)) {
      return null;
    }
    baseUrl = publicWebhookBaseUrl;
  } else if (deploymentEnvironment === "preview" && isVercelPreview) {
    const runtimeHost = env["VERCEL_BRANCH_URL"] ?? env["VERCEL_URL"];
    if (runtimeHost && runtimeHost.endsWith(".vercel.app")) {
      baseUrl = "https://" + runtimeHost;
    }
  }

  if (!baseUrl || !deploymentEnvironment) return null;

  try {
    const parsed = new URL(baseUrl);
    const isAllowedBaseUrl = callbackOnlyHost
      ? isValidCallbackOnlyBaseUrl(baseUrl, callbackOnlyHost)
      : isAllowedVapiWebhookBaseUrl(baseUrl, deploymentEnvironment);
    if (!isAllowedBaseUrl) return null;

    const webhookUrl = new URL("/api/vapi/calendar-tools", parsed.origin);
    if (deploymentEnvironment === "preview" && isVercelPreview && !callbackOnlyHost) {
      const bypassSecret = safeString(env["VERCEL_AUTOMATION_BYPASS_SECRET"], 500);
      if (!bypassSecret) return null;
      webhookUrl.searchParams.set("x-vercel-protection-bypass", bypassSecret);
    }

    return { credentialId, webhookUrl: webhookUrl.toString(), token };
  } catch {
    return null;
  }
}
