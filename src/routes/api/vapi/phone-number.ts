import { createFileRoute } from "@tanstack/react-router";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { hasFebilyRuntimeAssistantConfig } from "@/lib/vapi-assistant-prompt";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  createServerSupabase,
  getSingleOwnedBusiness,
  requireOneActiveSubscription,
  requireUser,
} from "@/lib/google-calendar-server";
import {
  fetchVapiAssistant,
  getVapiAssistantRequestWebhookConfiguration,
} from "@/lib/vapi-calendar-tools";
import { getCurrentSubscriptionUsage } from "@/lib/vapi-usage";
import { isCompatibleVapiPreviewWebhook } from "@/lib/vapi-preview-webhook";
import { isVapiPhoneLaunchEnabled } from "@/lib/vapi-phone-launch";
import {
  getVapiProviderCredential,
  providerCredentialMatches,
} from "@/lib/vapi-phone-number-provider";

type JsonRecord = Record<string, unknown>;
type VapiPhoneNumber = JsonRecord & {
  id?: string;
  orgId?: string;
  provider?: string;
  credentialId?: string | null;
  number?: string;
  status?: string;
  assistantId?: string | null;
  squadId?: string | null;
  workflowId?: string | null;
  server?: JsonRecord | null;
};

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
  const value = safeString(phone.number, 40) ??
    safeString(phone.twilioPhoneNumber, 40);
  if (!value) return null;
  const normalized = value.replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

async function vapiRequest<T>(
  path: string,
  privateKey: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch("https://api.vapi.ai" + path, {
    ...init,
    headers: {
      authorization: "Bearer " + privateKey,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(8000),
  });
  const payload = await response.json().catch(() => null) as unknown;
  if (!response.ok) {
    throw new Error("Vapi could not verify or configure this phone number (HTTP " + response.status + ").");
  }
  return payload as T;
}

export const Route = createFileRoute("/api/vapi/phone-number")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const supabase = createServerSupabase();
        const user = await requireUser(supabase, request);
        if (!user) return json({ error: "A signed-in business owner is required." }, 401);

        const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
        if (!business) {
          return json({
            error: reason === "multiple"
              ? "Exactly one business profile is required."
              : "Complete business setup first.",
          }, 403);
        }

        const { data: mappings, error } = await supabase
          .from("business_vapi_phone_numbers")
          .select("vapi_phone_number_id,phone_number,provider,status,created_at")
          .eq("business_id", business.id)
          .eq("status", "active")
          .limit(2);
        if (error) {
          console.error("[vapi-phone-number] Could not read phone mapping", error.message);
          return json({ error: "Could not check this business's phone connection." }, 500);
        }
        if ((mappings ?? []).length > 1) {
          return json({ error: "Multiple active phone numbers require support review." }, 409);
        }
        const phoneNumberActivationAvailable =
          isVapiPhoneLaunchEnabled(
            process.env["VERCEL_ENV"],
            process.env["VAPI_PHONE_LAUNCH_ENABLED"],
            process.env["VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED"],
            process.env["APP_DEPLOYMENT_ENV"],
            Boolean(process.env["SITE_ID"]?.trim()),
          ) &&
          Boolean(
            process.env["VAPI_PRIVATE_KEY"] &&
            process.env["VAPI_ORG_ID"] &&
            getVapiAssistantRequestWebhookConfiguration(),
          );
        return json({
          phoneNumber: mappings?.[0] ?? null,
          phoneNumberActivationAvailable,
        });
      },

      DELETE: async ({ request }) => {
        const supabase = createServerSupabase();
        const user = await requireUser(supabase, request);
        if (!user) return json({ error: "A signed-in business owner is required." }, 401);

        const { business } = await getSingleOwnedBusiness(supabase, user.id);
        if (!business) return json({ error: "A single business profile is required." }, 403);

        const { data: mappings, error: lookupError } = await supabase
          .from("business_vapi_phone_numbers")
          .select("id,phone_number,vapi_phone_number_id")
          .eq("business_id", business.id)
          .eq("status", "active")
          .limit(2);

        if (lookupError) {
          console.error("[vapi-phone-number] Could not read mapping for disconnect", lookupError.message);
          return json({ error: "Could not check this business's phone connection." }, 500);
        }
        if (!mappings || mappings.length === 0) {
          return json({ success: true, disconnected: true });
        }
        if (mappings.length !== 1) {
          return json({ error: "Multiple active phone numbers require support review." }, 409);
        }

        // The inbound reservation RPC only resolves active mappings. Disabling
        // this owner-scoped row stops Febily from selecting an assistant for
        // future inbound calls while leaving the number in the provider account.
        const { data: disabled, error: disableError } = await supabase
          .from("business_vapi_phone_numbers")
          .update({ status: "disabled", updated_at: new Date().toISOString() })
          .eq("id", mappings[0].id)
          .eq("business_id", business.id)
          .eq("status", "active")
          .select("id")
          .maybeSingle();

        if (disableError) {
          console.error("[vapi-phone-number] Could not disable owned phone mapping", disableError.message);
          return json({ error: "Could not disconnect this phone number. Please try again." }, 500);
        }
        if (!disabled) {
          return json({ error: "The phone connection changed while disconnecting. Refresh and try again." }, 409);
        }

        return json({
          success: true,
          disconnected: true,
          phoneNumber: mappings[0].phone_number,
          message: "Febily will no longer route new inbound calls to this business receptionist. The number remains in your Vapi account.",
        });
      },

      POST: async ({ request }) => {
        // Preview keeps its existing launch switch. Production requires a
        // second explicit opt-in after inbound PSTN proof, number-capacity review,
        // and final release approval. All non-Preview/Production environments fail closed.
        if (
          !isVapiPhoneLaunchEnabled(
            process.env["VERCEL_ENV"],
            process.env["VAPI_PHONE_LAUNCH_ENABLED"],
            process.env["VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED"],
            process.env["APP_DEPLOYMENT_ENV"],
            Boolean(process.env["SITE_ID"]?.trim()),
          )
        ) {
          return json({ error: "Phone-number connection is not enabled in this environment." }, 503);
        }

        const supabase = createServerSupabase();
        const user = await requireUser(supabase, request);
        if (!user) return json({ error: "A signed-in business owner is required." }, 401);
        if (!(await userHasCurrentLegalAcceptance(supabase, user.id))) {
          return json({ error: "Review and accept the current Terms of Service and Privacy Policy before connecting a phone number." }, 403);
        }

        let rawBody: string;
        try {
          rawBody = await readRequestTextLimited(request, 4 * 1024);
        } catch (error) {
          return json(
            { error: error instanceof RequestBodyTooLargeError ? "Phone-number connection request is too large." : "Could not read phone-number connection request." },
            error instanceof RequestBodyTooLargeError ? 413 : 400,
          );
        }

        let body: unknown;
        try {
          body = JSON.parse(rawBody) as unknown;
        } catch {
          return json({ error: "Invalid phone-number connection request." }, 400);
        }
        if (!isRecord(body)) return json({ error: "Invalid phone-number connection request." }, 400);

        const phoneNumberId = safeString(body["phoneNumberId"], 200);
        if (!phoneNumberId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(phoneNumberId)) {
          return json({ error: "Enter the Vapi phone number ID from the Phone Numbers page." }, 400);
        }

        const privateKey = process.env["VAPI_PRIVATE_KEY"];
        const orgId = process.env["VAPI_ORG_ID"];
        const server = getVapiAssistantRequestWebhookConfiguration();
        if (!privateKey || !orgId || !server) {
          return json({
            error: "Vapi phone routing is not configured in this deployment. Check the Vapi private key, organization, calendar webhook credential, APP_BASE_URL, and deployment settings.",
          }, 503);
        }

        const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
        if (!business) {
          return json({
            error: reason === "multiple"
              ? "Exactly one business profile is required."
              : "Complete business setup first.",
          }, 403);
        }

        const { data: businessRows, error: businessError } = await supabase
          .from("businesses")
          .select("id,owner_id,vapi_assistant_id,vapi_provisioning_status")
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
          return json({ error: "Create this business's dedicated Febily receptionist before connecting its phone number." }, 409);
        }

        const businessAssistantId = businessRows[0].vapi_assistant_id;
        const subscriptionReady = await requireOneActiveSubscription(supabase, user.id, business.id);
        if (!subscriptionReady) {
          return json({ error: "A single active Febily subscription linked to this business is required." }, 403);
        }
        const usage = await getCurrentSubscriptionUsage(supabase, user.id, business.id);
        if (!usage.ok) return json({ error: usage.message }, usage.status);

        // Confirm the saved assistant really belongs to this business before
        // making the phone number dynamically select it.
        const verifiedAssistant = await fetchVapiAssistant(businessAssistantId);
        if (
          verifiedAssistant.businessId !== business.id ||
          !hasFebilyRuntimeAssistantConfig(verifiedAssistant.assistant, {
            assistantId: businessAssistantId,
            orgId,
            businessId: business.id,
            businessName: business.business_name,
          })
        ) {
          return json({ error: "The receptionist ownership check failed. Contact support before connecting a phone number." }, 409);
        }

        // Vapi routes server messages to the assistant-level URL before the
        // phone-number URL. A matching phone-number PATCH is not sufficient if
        // an older assistant still points elsewhere or omits usage events.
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
            error: "Sync your saved receptionist details before connecting this number. Its assistant-level Vapi webhook must use Febily's usage endpoint and include assistant.started and end-of-call-report events.",
          }, 409);
        }

        let phone: VapiPhoneNumber;
        try {
          phone = await vapiRequest<VapiPhoneNumber>(
            "/phone-number/" + encodeURIComponent(phoneNumberId),
            privateKey,
          );
        } catch (error) {
          return json({
            error: error instanceof Error ? error.message : "Could not load this Vapi phone number.",
          }, 502);
        }

        if (
          phone.id !== phoneNumberId ||
          phone.orgId !== orgId ||
          !["vapi", "twilio", "byo-phone-number", "vonage", "telnyx"].includes(String(phone.provider))
        ) {
          return json({ error: "This phone number does not belong to the configured Vapi organization." }, 403);
        }
        if (phone.status !== "active") {
          return json({ error: "This Vapi phone number is not active." }, 409);
        }

        const e164 = phoneResourceNumber(phone);
        if (!e164) {
          return json({ error: "Vapi did not return a valid E.164 phone number for this ID." }, 409);
        }

        const assignedAssistantId = safeString(phone.assistantId, 200);
        if (
          (assignedAssistantId && assignedAssistantId !== businessAssistantId) ||
          safeString(phone.squadId, 200) ||
          safeString(phone.workflowId, 200)
        ) {
          return json({
            error: "This Vapi number is assigned to a different assistant, squad, or workflow. Remove that assignment in Vapi before connecting it to Febily.",
          }, 409);
        }

        const previousServer = isRecord(phone.server) ? phone.server : null;
        const previousServerUrl = safeString(previousServer?.["url"], 1000);
        const previousCredentialId = safeString(previousServer?.["credentialId"], 200);
        if (
          previousServerUrl &&
          !isCompatibleVapiPreviewWebhook(
            previousServerUrl,
            server.url,
            previousCredentialId,
            server.credentialId,
          )
        ) {
          return json({
            error: "This phone number already has a different server webhook URL or credential configured. Febily will not replace it automatically; review the existing settings in Vapi before connecting this number.",
          }, 409);
        }
        if (previousCredentialId && previousCredentialId !== server.credentialId) {
          return json({
            error: "This phone number already uses a different webhook credential. Review it in Vapi before connecting it to Febily.",
          }, 409);
        }

        const { data: existingById, error: existingIdError } = await supabase
          .from("business_vapi_phone_numbers")
          .select("business_id,status")
          .eq("vapi_phone_number_id", phoneNumberId)
          .maybeSingle();
        if (existingIdError) throw existingIdError;
        if (existingById && existingById.business_id !== business.id) {
          return json({ error: "This phone number is already linked to another Febily business." }, 409);
        }

        const { data: existingByNumber, error: existingNumberError } = await supabase
          .from("business_vapi_phone_numbers")
          .select("business_id,vapi_phone_number_id,status")
          .eq("phone_number", e164)
          .maybeSingle();
        if (existingNumberError) throw existingNumberError;
        if (
          existingByNumber &&
          (existingByNumber.business_id !== business.id ||
            existingByNumber.vapi_phone_number_id !== phoneNumberId)
        ) {
          return json({ error: "This phone number is already linked to another Febily business." }, 409);
        }

        const { data: activeForBusiness, error: activeError } = await supabase
          .from("business_vapi_phone_numbers")
          .select("vapi_phone_number_id")
          .eq("business_id", business.id)
          .eq("status", "active")
          .limit(2);
        if (activeError) throw activeError;
        if (
          (activeForBusiness ?? []).some((item) => item.vapi_phone_number_id !== phoneNumberId)
        ) {
          return json({ error: "This business already has an active Febily phone number. Disconnect it before connecting another." }, 409);
        }

        const provider = phone.provider as string;
        const providerCredential = getVapiProviderCredential(provider, phone.credentialId);
        if (providerCredential.required && !providerCredential.credentialId) {
          return json({
            error: "This BYO phone number has no valid provider credential. Verify its SIP/telephony credential in Vapi before connecting it to Febily.",
          }, 409);
        }

        const pendingMapping = {
          business_id: business.id,
          vapi_phone_number_id: phoneNumberId,
          phone_number: e164,
          provider,
          status: "pending" as const,
          updated_at: new Date().toISOString(),
        };

        // Never use upsert here: an upsert could reassign a phone-number ID
        // if two businesses race after both observed an empty lookup. Insert
        // must win the unique ID/number constraints, or an existing row may
        // only be reset by the business that already owns it.
        const mappingClaim = existingById
          ? await supabase
              .from("business_vapi_phone_numbers")
              .update({
                phone_number: e164,
                provider,
                status: "pending",
                updated_at: pendingMapping.updated_at,
              })
              .eq("vapi_phone_number_id", phoneNumberId)
              .eq("business_id", business.id)
              .select("id")
              .maybeSingle()
          : await supabase
              .from("business_vapi_phone_numbers")
              .insert(pendingMapping)
              .select("id")
              .maybeSingle();

        if (mappingClaim.error || !mappingClaim.data?.id) {
          console.error(
            "[vapi-phone-number] Could not claim phone mapping",
            mappingClaim.error?.message ?? "The mapping is owned by another business or changed concurrently.",
          );
          return json({ error: "This phone number could not be reserved for this business. Refresh and check its existing connection." }, 409);
        }

        try {
          const updated = await vapiRequest<VapiPhoneNumber>(
            "/phone-number/" + encodeURIComponent(phoneNumberId),
            privateKey,
            {
              method: "PATCH",
              body: JSON.stringify({
                provider,
                ...(providerCredential.credentialId
                  ? { credentialId: providerCredential.credentialId }
                  : {}),
                assistantId: null,
                squadId: null,
                server,
              }),
            },
          );

          // Confirm the immediate PATCH response, then fetch the phone number
          // again. Do not activate the Febily database mapping until Vapi's
          // persisted routing state independently matches the intended setup.
          const persisted = await vapiRequest<VapiPhoneNumber>(
            "/phone-number/" + encodeURIComponent(phoneNumberId),
            privateKey,
          );

          const matchesFebilyRouting = (candidate: VapiPhoneNumber) =>
            candidate.id === phoneNumberId &&
            candidate.orgId === orgId &&
            candidate.provider === provider &&
            providerCredentialMatches(
              provider,
              providerCredential.credentialId,
              candidate.credentialId,
            ) &&
            candidate.assistantId == null &&
            candidate.squadId == null &&
            candidate.workflowId == null &&
            isRecord(candidate.server) &&
            candidate.server["url"] === server.url &&
            candidate.server["credentialId"] === server.credentialId;

          if (!matchesFebilyRouting(updated) || !matchesFebilyRouting(persisted)) {
            throw new Error(
              "Vapi did not persist the expected dynamic phone routing configuration. The Febily phone mapping was not activated.",
            );
          }

          const { data: activated, error: activateError } = await supabase
            .from("business_vapi_phone_numbers")
            .update({ status: "active", updated_at: new Date().toISOString() })
            .eq("vapi_phone_number_id", phoneNumberId)
            .eq("business_id", business.id)
            .select("vapi_phone_number_id")
            .maybeSingle();

          if (activateError || !activated) {
            throw new Error("The phone number was configured in Vapi but its Febily business mapping could not be activated. Retry this connection.");
          }

          return json({
            success: true,
            phoneNumber: e164,
            provider,
            message: "This phone number is connected to your Febily business. Inbound calls will be checked against your included minutes before the receptionist starts.",
          });
        } catch (error) {
          // Fail closed: the mapping remains pending/disabled if Vapi or the
          // database cannot confirm the complete routing change.
          await supabase
            .from("business_vapi_phone_numbers")
            .update({ status: "disabled", updated_at: new Date().toISOString() })
            .eq("vapi_phone_number_id", phoneNumberId)
            .eq("business_id", business.id);

          console.error(
            "[vapi-phone-number] Could not finish Vapi number connection",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({
            error: error instanceof Error
              ? error.message
              : "Could not complete this phone-number connection.",
          }, 502);
        }
      },
    },
  },
});
