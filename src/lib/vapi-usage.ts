export const MAX_BROWSER_CALL_SECONDS = 15 * 60;

const PLAN_MINUTES = [
  {
    priceId: process.env["VITE_PADDLE_PRICE_STARTER"],
    includedMinutes: 150,
  },
  {
    priceId: process.env["VITE_PADDLE_PRICE_GROWTH"],
    includedMinutes: 600,
  },
  {
    priceId: process.env["VITE_PADDLE_PRICE_PREMIUM"],
    includedMinutes: 1200,
  },
] as const;

export function getIncludedMinutesForPrice(priceId: string | null | undefined): number | null {
  if (!priceId) return null;
  return PLAN_MINUTES.find((plan) => plan.priceId && plan.priceId === priceId)?.includedMinutes ?? null;
}

export function getVapiCallReportServerConfig() {
  const credentialId = process.env["VAPI_CALENDAR_TOOL_CREDENTIAL_ID"];
  if (!credentialId) {
    throw new Error("The Vapi call-report credential is not configured.");
  }

  let origin: string;
  if (process.env["VERCEL_ENV"] === "production") {
    const productionHost = process.env["VERCEL_PROJECT_PRODUCTION_URL"] || "febily.com";
    origin = "https://" + productionHost.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  } else {
    const previewHost = process.env["VERCEL_BRANCH_URL"] || process.env["VERCEL_URL"];
    if (!previewHost) {
      throw new Error("The Vercel Preview host is unavailable for Vapi call reporting.");
    }

    const previewUrl = new URL(
      previewHost.startsWith("https://") ? previewHost : "https://" + previewHost,
    );
    if (
      previewUrl.protocol !== "https:" ||
      !previewUrl.hostname.endsWith(".vercel.app") ||
      previewUrl.port ||
      previewUrl.pathname !== "/" ||
      previewUrl.search ||
      previewUrl.hash
    ) {
      throw new Error("The Vercel Preview host is invalid for Vapi call reporting.");
    }
    origin = previewUrl.origin;
  }

  const reportUrl = new URL("/api/vapi/call-report", origin);
  if (process.env["VERCEL_ENV"] === "preview") {
    const bypassSecret = process.env["VERCEL_AUTOMATION_BYPASS_SECRET"];
    if (!bypassSecret) {
      throw new Error("The Vercel Preview automation bypass is not configured for Vapi call reporting.");
    }
    reportUrl.searchParams.set("x-vercel-protection-bypass", bypassSecret);
  }

  return {
    url: reportUrl.toString(),
    credentialId,
    timeoutSeconds: 20,
    backoffPlan: {
      type: "exponential",
      maxRetries: 3,
      baseDelaySeconds: 2,
    },
  };
}
