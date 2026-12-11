import { createFileRoute } from "@tanstack/react-router";
import {
  createServerSupabase,
  requireUser,
} from "@/lib/google-calendar-server";
import { getCurrentSubscriptionUsage } from "@/lib/vapi-usage";
import { getVapiPhoneAssistantRequestConfiguration } from "@/lib/vapi-calendar-tools";

type JsonRecord = Record<string, unknown>;

const VAPI_API_BASE = "https://api.vapi.ai";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function safeString(value: unknown, maxLength = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

async function vapiRequest<T>(
  phoneNumberId: string,
  privateKey: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(
    `${VAPI_API_BASE}/phone-number/${encodeURIComponent(phoneNumberId)}`,
    {
      ...init,
      headers: {
        authorization: `Bearer ${privateKey}`,
        "content-type": "application/json",
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(10_000),
    },
  );

  const raw = await response.text();
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new Error(`Vapi phone number update failed with status ${response.status}.`);
  }
  return body as T;
}

export const Route = createFileRoute("/api/vapi/phone-number/connect")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Phone routing is a separate staging-only feature gate. It must never
        // be enabled by the browser-call launch flag or by a Production deploy.
        if (
          process.env["VERCEL_ENV"] !== "preview" ||
          process.env["VAPI_PHONE_LAUNCH_ENABLED"] !== "true"
        ) {
          return json({
            error: "Inbound phone activation is not enabled for this Preview.",
          }, 503);
        }

        const supabase = createServerSupabase();
        const user = await requireUser(supabase, request);
        if (!user) return json({ error: "A signed-in session is required." }, 401);

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Invalid phone-number connection request." }, 400);
        }

        const phoneNumberId = isRecord(payload)
          ? safeString(payload["phoneNumberId"], 80)
          : null;
        if (!phoneNumberId || !UUID_RE.test(phoneNumberId)) {
          return json({ error: "Enter a valid Vapi phone-number ID." }, 400);
        }

        const privateKey = process.env["VAPI_PRIVATE_KEY"];
        const orgId = process.env["VAPI_ORG_ID"];
        const webhook = getVapiPhoneAssistantRequestConfiguration();
        if (!privateKey || !orgId || !webhook) {
          return json({
            error: "Vapi inbound phone routing is not configured on this Preview.",
          }, 503);
        }

        try {
          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,owner_id,vapi_assistant_id,vapi_provisioning_status,vapi_phone_number_id")
            .eq("owner_id", user.id)
            .limit(2);

          if (businessError) throw businessError;
          if (!businesses?.length) {
            return json({ error: "Complete business setup before connecting a phone number." }, 403);
          }
          if (businesses.length !== 1) {
            return json({ error: "Exactly one business profile is required." }, 409);
          }

          const business = businesses[0] as {
            id: string;
            owner_id: string;
            vapi_assistant_id: string | null;
            vapi_provisioning_status: string | null;
            vapi_phone_number_id: string | null;
          };

          if (
            business.vapi_provisioning_status !== "provisioned" ||
            !business.vapi_assistant_id
          ) {
            return json({ error: "Create this business's dedicated receptionist before connecting a phone number." }, 409);
          }

          if (business.vapi_phone_number_id && business.vapi_phone_number_id !== phoneNumberId) {
            return json({
              error: "A different Vapi phone number is already connected. Contact support before replacing it.",
            }, 409);
          }

          const usage = await getCurrentSubscriptionUsage(supabase, user.id, business.id);
          if (!usage.ok) return json({ error: usage.message }, usage.status);

          const { data: otherMappings, error: mappingError } = await supabase
            .from("businesses")
            .select("id")
            .eq("vapi_phone_number_id", phoneNumberId)
            .neq("id", business.id)
            .limit(1);
          if (mappingError) throw mappingError;
          if (otherMappings?.length) {
            return json({ error: "That Vapi phone number is already connected to another Febily business." }, 409);
          }

          const existing = await vapiRequest<JsonRecord>(phoneNumberId, privateKey);
          if (
            existing.id !== phoneNumberId ||
            existing.orgId !== orgId
          ) {
            return json({ error: "That phone number does not belong to the configured Vapi organization." }, 403);
          }

          const assistantResponse = await fetch(
            `${VAPI_API_BASE}/assistant/${encodeURIComponent(business.vapi_assistant_id)}`,
            {
              headers: { authorization: `Bearer ${privateKey}` },
              signal: AbortSignal.timeout(10_000),
            },
          );
          if (!assistantResponse.ok) {
            return json({ error: "The business receptionist could not be verified in Vapi." }, 409);
          }
          const assistant = await assistantResponse.json() as JsonRecord;
          const assistantMetadata = isRecord(assistant.metadata) ? assistant.metadata : {};
          if (
            assistant.id !== business.vapi_assistant_id ||
            assistant.orgId !== orgId ||
            assistantMetadata["febilyBusinessId"] !== business.id
          ) {
            return json({ error: "The Vapi assistant is not owned by this business and organization." }, 409);
          }
          if (
            typeof assistant.maxDurationSeconds === "number" &&
            assistant.maxDurationSeconds > 600
          ) {
            return json({
              error: "This assistant can run longer than the ten-minute phone reservation. Sync the receptionist before connecting its phone number.",
            }, 409);
          }

          if (
            existing.assistantId &&
            existing.assistantId !== business.vapi_assistant_id
          ) {
            return json({
              error: "That Vapi phone number is already assigned to a different assistant. It was not changed.",
            }, 409);
          }

          if (existing.squadId) {
            return json({
              error: "That Vapi phone number is assigned to a squad. It was not changed.",
            }, 409);
          }

          const oldServer = isRecord(existing.server) ? existing.server : null;
          const oldServerUrl = safeString(oldServer?.["url"], 1000);
          if (
            oldServerUrl &&
            new URL(oldServerUrl).pathname !== "/api/vapi/phone-assistant-request"
          ) {
            return json({
              error: "That Vapi phone number already has a different server webhook. It was not changed.",
            }, 409);
          }

          const previousRouting = {
            assistantId: existing.assistantId ?? null,
            squadId: existing.squadId ?? null,
            server: oldServer,
          };

          const updated = await vapiRequest<JsonRecord>(phoneNumberId, privateKey, {
            method: "PATCH",
            body: JSON.stringify({
              assistantId: null,
              squadId: null,
              server: {
                url: webhook.url,
                credentialId: webhook.credentialId,
                timeoutSeconds: webhook.timeoutSeconds,
              },
            }),
          });

          if (
            updated.id !== phoneNumberId ||
            updated.orgId !== orgId ||
            updated.assistantId != null ||
            !isRecord(updated.server) ||
            safeString(updated.server["url"], 1000) !== webhook.url
          ) {
            throw new Error("Vapi did not confirm the expected phone-number routing update.");
          }

          const { data: savedBusiness, error: saveError } = await supabase
            .from("businesses")
            .update({ vapi_phone_number_id: phoneNumberId })
            .eq("id", business.id)
            .eq("owner_id", user.id)
            .select("id")
            .maybeSingle();

          if (saveError || !savedBusiness) {
            // Best-effort rollback: do not leave a phone number routed to an
            // unmapped business if its database association could not be saved.
            try {
              await vapiRequest<JsonRecord>(phoneNumberId, privateKey, {
                method: "PATCH",
                body: JSON.stringify(previousRouting),
              });
            } catch (rollbackError) {
              console.error("[vapi-phone-connect] Routing rollback failed", rollbackError);
            }
            throw saveError;
          }

          return json({
            success: true,
            phoneNumberId,
            phoneNumber: safeString(updated.number, 40),
            message: "The Vapi phone number is connected to this business's metered inbound call gate. Calls will be rejected when the business has no reservable included minutes.",
          });
        } catch (error) {
          console.error(
            "[vapi-phone-connect] Request failed",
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
