import { createFileRoute } from "@tanstack/react-router";
import {
  createServerSupabase,
  getSingleOwnedBusiness,
  requireOneActiveSubscription,
  requireUser,
} from "@/lib/google-calendar-server";
import { getVapiAssistantRequestWebhookConfiguration } from "@/lib/vapi-calendar-tools";

type JsonRecord = Record<string, unknown>;

type VapiPhoneNumber = {
  id?: string;
  orgId?: string;
  provider?: string;
  number?: string;
  status?: string;
  assistantId?: string | null;
  squadId?: string | null;
  workflowId?: string | null;
  server?: JsonRecord | null;
};

const RESPONSE_HEADERS = { "cache-control": "no-store" };
const VAPI_API_BASE = "https://api.vapi.ai";
const SUPPORTED_PROVIDERS = new Set([
  "vapi",
  "twilio",
  "byo-phone-number",
  "vonage",
  "telnyx",
]);

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result.length > 0 && result.length <= maxLength ? result : null;
}

function json(body: JsonRecord, status = 200) {
  return Response.json(body, { status, headers: RESPONSE_HEADERS });
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

async function vapiPhoneRequest<T>(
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
    signal: AbortSignal.timeout(8_000),
  });

  const raw = await response.text();
  let result: unknown = null;
  try {
    result = raw ? JSON.parse(raw) : null;
  } catch {
    result = null;
  }

  if (!response.ok) {
    throw new Error("Vapi phone-number configuration failed with status " + response.status + ".");
  }
  return result as T;
}

/**
 * Links an already-owned Vapi phone number to the signed-in Febily business.
 * Phone-number purchasing is intentionally separate: this route never buys a
 * number or starts a call. It only configures a free/previously acquired number
 * for pre-call minute reservations.
 */
export const Route = createFileRoute("/api/vapi/phone-number/register")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (
          process.env["VERCEL_ENV"] !== "preview" ||
          process.env["VAPI_PHONE_LAUNCH_ENABLED"] !== "true"
        ) {
          return json({
            error: "Inbound phone setup is disabled. Enable it only in the Febily Preview environment after the staging migration is applied.",
          }, 503);
        }

        const phoneWebhook = getVapiAssistantRequestWebhookConfiguration();
        if (!phoneWebhook) {
          return json({
            error: "Vapi phone webhook configuration is incomplete. Check the existing Preview calendar credential and Vercel deployment settings.",
          }, 503);
        }

        const privateKey = process.env["VAPI_PRIVATE_KEY"];
        const expectedOrgId = process.env["VAPI_ORG_ID"];
        if (!privateKey || !expectedOrgId) {
          return json({ error: "Vapi server configuration is incomplete." }, 503);
        }

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Invalid phone-number registration request." }, 400);
        }

        const phoneNumberId = isRecord(payload)
          ? safeString(payload["phoneNumberId"], 80)
          : null;
        if (!phoneNumberId || !isUuid(phoneNumberId)) {
          return json({ error: "Enter a valid Vapi phone-number ID." }, 400);
        }

        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to connect a phone number." }, 401);

          const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) {
            return json({
              error: reason === "multiple"
                ? "Multiple business profiles need review before connecting a phone number."
                : "Complete business setup before connecting a phone number.",
            }, 409);
          }

          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,vapi_assistant_id,vapi_provisioning_status")
            .eq("id", business.id)
            .eq("owner_id", user.id)
            .limit(2);
          if (businessError) throw businessError;
          if (!businesses || businesses.length !== 1) {
            return json({ error: "Could not verify the business receptionist." }, 409);
          }

          const ownedBusiness = businesses[0] as {
            id: string;
            vapi_assistant_id: string | null;
            vapi_provisioning_status: string | null;
          };
          if (
            ownedBusiness.vapi_provisioning_status !== "provisioned" ||
            !safeString(ownedBusiness.vapi_assistant_id, 200)
          ) {
            return json({ error: "Create the business's dedicated Febily receptionist before connecting its phone number." }, 409);
          }

          if (!(await requireOneActiveSubscription(supabase, user.id, business.id))) {
            return json({ error: "Exactly one active Febily subscription is required to connect a phone number." }, 403);
          }

          const { data: activeMappings, error: activeMappingError } = await supabase
            .from("business_vapi_phone_numbers")
            .select("id,vapi_phone_number_id,phone_number,status")
            .eq("business_id", business.id)
            .eq("status", "active")
            .limit(2);
          if (activeMappingError) throw activeMappingError;
          if (activeMappings?.some((item) => item.vapi_phone_number_id !== phoneNumberId)) {
            return json({ error: "This business already has an active Febily phone number. Disable the old number before replacing it." }, 409);
          }

          const phone = await vapiPhoneRequest<VapiPhoneNumber>(
            "/phone-number/" + encodeURIComponent(phoneNumberId),
            privateKey,
          );

          const provider = safeString(phone.provider, 40);
          const number = safeString(phone.number, 40);
          if (
            phone.id !== phoneNumberId ||
            phone.orgId !== expectedOrgId ||
            !provider ||
            !SUPPORTED_PROVIDERS.has(provider) ||
            !number ||
            !/^\+[1-9][0-9]{7,14}$/.test(number) ||
            phone.status !== "active"
          ) {
            return json({ error: "That phone number is not an active number in the configured Febily Vapi organization." }, 403);
          }

          // A statically assigned assistant bypasses assistant-request entirely.
          // Do not take over a number that is already routed to any assistant,
          // squad, workflow, or unrelated webhook.
          if (
            safeString(phone.assistantId, 200) ||
            safeString(phone.squadId, 200) ||
            safeString(phone.workflowId, 200)
          ) {
            return json({
              error: "This phone number already has a fixed assistant, squad, or workflow. Remove that assignment in Vapi before connecting it to Febily.",
            }, 409);
          }

          const currentServer = isRecord(phone.server) ? phone.server : null;
          const currentServerUrl = safeString(currentServer?.["url"], 1000);
          if (currentServerUrl) {
            let currentPath = "";
            try {
              currentPath = new URL(currentServerUrl).pathname;
            } catch {
              currentPath = "";
            }
            if (currentPath !== "/api/vapi/assistant-request") {
              return json({
                error: "This number already has a different webhook configured. Review it in Vapi before connecting it to Febily.",
              }, 409);
            }
          }

          const { data: existingMapping, error: mappingError } = await supabase
            .from("business_vapi_phone_numbers")
            .select("id,business_id,vapi_phone_number_id,phone_number,provider,status")
            .eq("vapi_phone_number_id", phoneNumberId)
            .maybeSingle();
          if (mappingError) throw mappingError;

          if (existingMapping && existingMapping.business_id !== business.id) {
            return json({ error: "That Vapi phone number is already linked to another Febily business." }, 409);
          }
          if (
            existingMapping &&
            (existingMapping.phone_number !== number || existingMapping.provider !== provider)
          ) {
            return json({ error: "The saved phone-number mapping does not match Vapi. Contact support before changing it." }, 409);
          }

          // Mark the mapping pending before changing Vapi routing. If any step
          // fails, the pre-call RPC will reject rather than start an unmetered call.
          let mappingId: string;
          if (existingMapping) {
            mappingId = existingMapping.id as string;
            const { error: pendingError } = await supabase
              .from("business_vapi_phone_numbers")
              .update({ status: "pending", updated_at: new Date().toISOString() })
              .eq("id", mappingId)
              .eq("business_id", business.id);
            if (pendingError) throw pendingError;
          } else {
            const { data: inserted, error: insertError } = await supabase
              .from("business_vapi_phone_numbers")
              .insert({
                business_id: business.id,
                vapi_phone_number_id: phoneNumberId,
                phone_number: number,
                provider,
                status: "pending",
              })
              .select("id")
              .single();
            if (insertError) {
              if (insertError.code === "23505") {
                return json({ error: "That phone number is already being linked. Refresh the page and try again." }, 409);
              }
              throw insertError;
            }
            mappingId = inserted.id as string;
          }

          await vapiPhoneRequest<VapiPhoneNumber>(
            "/phone-number/" + encodeURIComponent(phoneNumberId),
            privateKey,
            {
              method: "PATCH",
              body: JSON.stringify({
                provider,
                assistantId: null,
                squadId: null,
                server: {
                  url: phoneWebhook.url,
                  credentialId: phoneWebhook.credentialId,
                  timeoutSeconds: phoneWebhook.timeoutSeconds,
                },
              }),
            },
          );

          const { error: activateError } = await supabase
            .from("business_vapi_phone_numbers")
            .update({ status: "active", updated_at: new Date().toISOString() })
            .eq("id", mappingId)
            .eq("business_id", business.id)
            .eq("vapi_phone_number_id", phoneNumberId);
          if (activateError) {
            console.error("[vapi-phone-register] Vapi number is configured but its mapping remains pending.");
            return json({
              error: "Vapi was configured, but Febily could not activate the saved phone mapping. Retry this same registration to finish safely.",
            }, 503);
          }

          return json({
            success: true,
            phoneNumberId,
            phoneNumber: number,
            message: "Your Vapi phone number is linked to this business. Inbound calls will be admitted only when a 10-minute Febily reservation succeeds.",
          });
        } catch (error) {
          console.error(
            "[vapi-phone-register] Request failed",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({
            error: error instanceof Error
              ? error.message
              : "Could not connect this Vapi phone number.",
          }, 500);
        }
      },
    },
  },
});
