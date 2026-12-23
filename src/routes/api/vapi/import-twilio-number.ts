import { createFileRoute } from "@tanstack/react-router";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { hasFebilyRuntimeAssistantConfig } from "@/lib/vapi-assistant-prompt";
import {
  createServerSupabase,
  getSingleOwnedBusiness,
  requireOneActiveSubscription,
  requireUser,
} from "@/lib/google-calendar-server";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import { getCurrentSubscriptionUsage } from "@/lib/vapi-usage";
import { isVapiPhoneLaunchEnabled } from "@/lib/vapi-phone-launch";
import {
  fetchVapiAssistant,
  getVapiAssistantRequestWebhookConfiguration,
} from "@/lib/vapi-calendar-tools";
import {
  buildTwilioPhoneNumberImportPayload,
  normalizeTwilioImportNumber,
  isValidTwilioAccountSid,
  isValidTwilioApiKeySid,
  isValidTwilioApiSecret,
} from "@/lib/vapi-twilio-import";

type JsonRecord = Record<string, unknown>;
type VapiPhoneNumber = JsonRecord & {
  id?: string;
  orgId?: string;
  provider?: string;
  number?: string;
  status?: string;
};

const VAPI_API_BASE = "https://api.vapi.ai";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function phoneResourceNumber(phone: VapiPhoneNumber): string | null {
  return normalizeTwilioImportNumber(
    safeString(phone.number, 40) ?? safeString(phone.twilioPhoneNumber, 40),
  );
}

async function vapiRequest<T>(
  path: string,
  privateKey: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(VAPI_API_BASE + path, {
    ...init,
    headers: {
      authorization: "Bearer " + privateKey,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  const raw = await response.text();
  let payload: unknown = null;
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    // Never return or log the upstream response: provider errors may echo
    // account metadata or credential-related request details.
    throw Object.assign(
      new Error("Vapi could not import this Twilio number (HTTP " + response.status + ")."),
      { status: response.status },
    );
  }
  return payload as T;
}

export const Route = createFileRoute("/api/vapi/import-twilio-number")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (
          !isVapiPhoneLaunchEnabled(
            process.env["VERCEL_ENV"],
            process.env["VAPI_PHONE_LAUNCH_ENABLED"],
            process.env["VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED"],
          )
        ) {
          return json({ error: "Twilio number import is not enabled in this environment." }, 503);
        }

        const supabase = createServerSupabase();
        const user = await requireUser(supabase, request);
        if (!user) return json({ error: "A signed-in business owner is required." }, 401);
        if (!(await userHasCurrentLegalAcceptance(supabase, user.id))) {
          return json({ error: "Review and accept the current Terms of Service and Privacy Policy before importing a phone number." }, 403);
        }

        let rawBody: string;
        try {
          rawBody = await readRequestTextLimited(request, 4 * 1024);
        } catch (error) {
          return json(
            {
              error: error instanceof RequestBodyTooLargeError
                ? "Twilio import request is too large."
                : "Could not read the Twilio import request.",
            },
            error instanceof RequestBodyTooLargeError ? 413 : 400,
          );
        }

        let body: unknown;
        try {
          body = JSON.parse(rawBody) as unknown;
        } catch {
          return json({ error: "Invalid Twilio import request." }, 400);
        }
        if (!isRecord(body)) return json({ error: "Invalid Twilio import request." }, 400);

        const phoneNumber = normalizeTwilioImportNumber(body["phoneNumber"]);
        const accountSid = safeString(body["twilioAccountSid"], 64);
        const apiKey = safeString(body["twilioApiKey"], 64);
        const apiSecret = typeof body["twilioApiSecret"] === "string"
          ? body["twilioApiSecret"]
          : null;

        if (
          !phoneNumber ||
          !accountSid ||
          !isValidTwilioAccountSid(accountSid) ||
          !apiKey ||
          !isValidTwilioApiKeySid(apiKey) ||
          !apiSecret ||
          !isValidTwilioApiSecret(apiSecret)
        ) {
          return json({
            error: "Enter a valid E.164 Twilio number, Account SID, API Key SID and API Key Secret.",
          }, 400);
        }

        // Importing a number changes its Twilio voice webhook to route incoming
        // calls through Vapi. Require a separate explicit acknowledgement; leave
        // the SMS webhook untouched by always sending smsEnabled=false.
        if (body["confirmVoiceRoutingChange"] !== true) {
          return json({
            error: "Confirm that Vapi may configure the Twilio number's incoming voice routing before importing it.",
          }, 400);
        }

        const privateKey = process.env["VAPI_PRIVATE_KEY"];
        const orgId = process.env["VAPI_ORG_ID"];
        const server = getVapiAssistantRequestWebhookConfiguration();
        if (!privateKey || !orgId || !server) {
          return json({ error: "Febily phone routing is not fully configured in this deployment." }, 503);
        }

        try {
          const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) {
            return json({
              error: reason === "multiple"
                ? "Exactly one business profile is required."
                : "Complete business setup before importing a phone number.",
            }, 403);
          }

          if (!(await requireOneActiveSubscription(supabase, user.id, business.id))) {
            return json({ error: "A single active Febily subscription linked to this business is required." }, 403);
          }

          const usage = await getCurrentSubscriptionUsage(supabase, user.id, business.id);
          if (!usage.ok) return json({ error: usage.message }, usage.status);

          const { data: businessRows, error: businessError } = await supabase
            .from("businesses")
            .select("id,business_name,vapi_assistant_id,vapi_provisioning_status")
            .eq("id", business.id)
            .eq("owner_id", user.id)
            .limit(2);
          if (businessError) throw businessError;
          if (
            !businessRows ||
            businessRows.length !== 1 ||
            businessRows[0].vapi_provisioning_status !== "provisioned" ||
            typeof businessRows[0].vapi_assistant_id !== "string" ||
            !businessRows[0].vapi_assistant_id.trim()
          ) {
            return json({ error: "Create this business's dedicated Febily receptionist before importing a phone number." }, 409);
          }

          const assistantId = businessRows[0].vapi_assistant_id;
          const verifiedAssistant = await fetchVapiAssistant(assistantId);
          if (
            verifiedAssistant.businessId !== business.id ||
            !hasFebilyRuntimeAssistantConfig(verifiedAssistant.assistant, {
              assistantId,
              orgId,
              businessId: business.id,
              businessName: business.business_name,
            })
          ) {
            return json({ error: "The receptionist ownership check failed. Sync the saved receptionist details before importing a phone number." }, 409);
          }

          const assistantServer = isRecord(verifiedAssistant.assistant.server)
            ? verifiedAssistant.assistant.server
            : null;
          const assistantServerMessages = Array.isArray(verifiedAssistant.assistant.serverMessages)
            ? verifiedAssistant.assistant.serverMessages.filter((item): item is string => typeof item === "string")
            : [];
          if (
            !assistantServer ||
            assistantServer["url"] !== server.url ||
            assistantServer["credentialId"] !== server.credentialId ||
            !assistantServerMessages.includes("assistant.started") ||
            !assistantServerMessages.includes("end-of-call-report")
          ) {
            return json({
              error: "Sync the saved receptionist details first. Its assistant-level webhook must use Febily's usage endpoint and include assistant.started and end-of-call-report.",
            }, 409);
          }

          const { data: existingMappings, error: mappingError } = await supabase
            .from("business_vapi_phone_numbers")
            .select("business_id,phone_number,status")
            .eq("phone_number", phoneNumber)
            .limit(2);
          if (mappingError) throw mappingError;
          if (existingMappings?.length) {
            return json({ error: "This phone number is already linked to a Febily business." }, 409);
          }

          const { data: businessMappings, error: businessMappingError } = await supabase
            .from("business_vapi_phone_numbers")
            .select("phone_number,status")
            .eq("business_id", business.id)
            .in("status", ["active", "pending"])
            .limit(2);
          if (businessMappingError) throw businessMappingError;
          if (businessMappings?.length) {
            return json({ error: "This business already has a connected or pending phone number. Disconnect or resolve it before importing another." }, 409);
          }

          // Avoid creating a second provider resource for a number already in
          // this Vapi organization. The imported number remains unassigned until
          // the owner uses the existing, separately verified Connect action.
          const providerNumbers = await vapiRequest<unknown[]>(
            "/phone-number?limit=1000",
            privateKey,
          );
          if (!Array.isArray(providerNumbers)) {
            return json({ error: "Vapi returned an unexpected phone-number list. No import was attempted." }, 502);
          }
          const duplicate = providerNumbers.some((candidate) =>
            isRecord(candidate) &&
            candidate["orgId"] === orgId &&
            phoneResourceNumber(candidate as VapiPhoneNumber) === phoneNumber
          );
          if (duplicate) {
            return json({ error: "This number already exists in your Vapi organization. Use its existing Vapi Phone Number ID instead." }, 409);
          }

          const importPayload = buildTwilioPhoneNumberImportPayload(
            {
              number: phoneNumber,
              accountSid,
              apiKey,
              apiSecret,
            },
            "Febily " + String(businessRows[0].business_name).slice(0, 30),
            server,
          );

          const imported = await vapiRequest<VapiPhoneNumber>(
            "/phone-number",
            privateKey,
            {
              method: "POST",
              body: JSON.stringify(importPayload),
            },
          );

          const importedId = safeString(imported?.id, 80);
          if (
            !importedId ||
            !UUID_PATTERN.test(importedId) ||
            imported.orgId !== orgId ||
            imported.provider !== "twilio" ||
            phoneResourceNumber(imported) !== phoneNumber
          ) {
            console.error("[vapi-twilio-import] Provider did not return the expected number identity.");
            return json({
              error: "Vapi did not confirm the imported phone-number identity. Check Vapi before retrying to avoid a duplicate import.",
            }, 502);
          }

          const status = imported.status;
          if (status !== "active" && status !== "activating") {
            return json({
              error: "Vapi imported the number but it is not active. Check its status in Vapi before connecting it to Febily.",
              phoneNumberId: importedId,
              status: typeof status === "string" ? status : "unknown",
            }, 409);
          }

          return json({
            success: true,
            phoneNumberId: importedId,
            phoneNumber,
            status,
            smsEnabled: false,
            message: status === "active"
              ? "The existing Twilio number was imported into Vapi. It is not connected to a Febily business yet; use the Connect action with this Vapi Phone Number ID after checking the import."
              : "The Twilio number import has started. Wait until Vapi shows the number as active, then connect it to this Febily business.",
          }, status === "active" ? 201 : 202);
        } catch (error) {
          const status = error instanceof Error && "status" in error
            ? Number(error.status)
            : 0;
          console.error("[vapi-twilio-import] Import request failed", {
            status,
            message: error instanceof Error ? error.message : "Unknown error",
          });
          return json({
            error: status >= 400 && status < 600
              ? "Vapi could not import this number. Check the Twilio account, API key permissions and number ownership, then try again."
              : "Could not import this Twilio number. Refresh and try again.",
          }, status >= 400 && status < 600 ? 502 : 500);
        }
      },
    },
  },
});
