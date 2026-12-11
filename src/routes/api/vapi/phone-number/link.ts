import { createFileRoute } from "@tanstack/react-router";
import {
  createServerSupabase,
  getSingleOwnedBusiness,
  requireUser,
} from "@/lib/google-calendar-server";
import { getVapiUsageWebhookConfiguration } from "@/lib/vapi-calendar-tools";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textValue(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= maxLength ? text : null;
}

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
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
    signal: AbortSignal.timeout(12000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error("Vapi phone number configuration failed with status " + response.status + ".");
  }
  return payload as T;
}

/**
 * Link a Febily-managed, currently unassigned Vapi phone number to the signed-in
 * business. The explicit name marker is applied by the internal number
 * provisioning process, so a customer cannot claim another business's number
 * merely by supplying its UUID.
 */
export const Route = createFileRoute("/api/vapi/phone-number/link")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (process.env["VERCEL_ENV"] !== "preview" || process.env["VAPI_PROVISIONING_ENABLED"] !== "true") {
          return json({ error: "Phone number linking is available only in the configured Preview environment." }, 503);
        }

        const supabase = createServerSupabase();
        const user = await requireUser(supabase, request);
        if (!user) return json({ error: "A signed-in session is required." }, 401);

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Invalid phone number linking request." }, 400);
        }

        const phoneNumberId = isRecord(payload)
          ? textValue(payload["phoneNumberId"], 200)
          : null;
        if (!phoneNumberId || !/^[0-9a-f-]{36}$/i.test(phoneNumberId)) {
          return json({ error: "Enter the Vapi phone number ID supplied by Febily." }, 400);
        }

        const privateKey = process.env["VAPI_PRIVATE_KEY"];
        const orgId = process.env["VAPI_ORG_ID"];
        const webhookConfig = getVapiUsageWebhookConfiguration();
        if (!privateKey || !orgId || !webhookConfig) {
          return json({ error: "Phone number linking is not fully configured on this Preview." }, 503);
        }

        try {
          const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) {
            return json({
              error: reason === "multiple"
                ? "Exactly one business profile is required."
                : "Complete business setup before linking a phone number.",
            }, 403);
          }

          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,owner_id,vapi_assistant_id,vapi_provisioning_status")
            .eq("id", business.id)
            .limit(2);
          if (businessError) throw businessError;
          if (
            !businesses ||
            businesses.length !== 1 ||
            businesses[0].vapi_provisioning_status !== "provisioned" ||
            typeof businesses[0].vapi_assistant_id !== "string" ||
            !businesses[0].vapi_assistant_id.trim()
          ) {
            return json({ error: "Provision this business's dedicated receptionist before linking a phone number." }, 409);
          }

          const now = new Date().toISOString();
          const { data: subscriptions, error: subscriptionError } = await supabase
            .from("subscriptions")
            .select("id")
            .eq("user_id", user.id)
            .eq("business_id", business.id)
            .eq("status", "active")
            .not("paddle_subscription_id", "is", null)
            .gt("current_period_end", now)
            .limit(2);
          if (subscriptionError) throw subscriptionError;
          if (!subscriptions || subscriptions.length !== 1) {
            return json({ error: "Exactly one active, verified Febily subscription is required." }, 403);
          }

          const marker = "Febily:" + business.id;
          const phoneNumber = await vapiRequest<JsonRecord>(
            "/phone-number/" + encodeURIComponent(phoneNumberId),
            privateKey,
          );

          if (
            phoneNumber.id !== phoneNumberId ||
            phoneNumber.orgId !== orgId ||
            phoneNumber.name !== marker
          ) {
            return json({ error: "This Vapi number is not tagged for this Febily business." }, 403);
          }

          if (
            textValue(phoneNumber["assistantId"]) ||
            textValue(phoneNumber["squadId"]) ||
            textValue(phoneNumber["workflowId"])
          ) {
            return json({
              error: "This phone number already has a fixed assistant, squad, or workflow. Remove that assignment before linking it to Febily metering.",
            }, 409);
          }

          const expectedServerUrl = new URL(webhookConfig.url);
          expectedServerUrl.pathname = "/api/vapi/assistant-request";
          const expectedUrl = expectedServerUrl.toString();
          const currentServer = isRecord(phoneNumber["server"]) ? phoneNumber["server"] : null;
          const currentUrl = textValue(currentServer?.["url"], 1000);
          const currentCredentialId = textValue(currentServer?.["credentialId"], 200);

          if (
            (currentUrl && currentUrl !== expectedUrl) ||
            (currentCredentialId && currentCredentialId !== webhookConfig.credentialId)
          ) {
            return json({
              error: "This phone number already uses a different server webhook or credential. Review it before changing the routing.",
            }, 409);
          }

          const { data: existing, error: existingError } = await supabase
            .from("vapi_phone_number_assignments")
            .select("business_id,status")
            .eq("vapi_phone_number_id", phoneNumberId)
            .maybeSingle();
          if (existingError) throw existingError;
          if (existing && existing.business_id !== business.id) {
            return json({ error: "This Vapi phone number is already assigned to another Febily business." }, 409);
          }

          if (!existing) {
            const { error: insertError } = await supabase
              .from("vapi_phone_number_assignments")
              .insert({
                vapi_phone_number_id: phoneNumberId,
                business_id: business.id,
                phone_number: textValue(phoneNumber["number"], 40),
                status: "pending",
              });
            if (insertError) throw insertError;
          } else {
            const { error: pendingError } = await supabase
              .from("vapi_phone_number_assignments")
              .update({
                status: "pending",
                phone_number: textValue(phoneNumber["number"], 40),
                updated_at: new Date().toISOString(),
              })
              .eq("vapi_phone_number_id", phoneNumberId)
              .eq("business_id", business.id);
            if (pendingError) throw pendingError;
          }

          try {
            await vapiRequest<JsonRecord>(
              "/phone-number/" + encodeURIComponent(phoneNumberId),
              privateKey,
              {
                method: "PATCH",
                body: JSON.stringify({
                  assistantId: null,
                  squadId: null,
                  workflowId: null,
                  server: {
                    url: expectedUrl,
                    credentialId: webhookConfig.credentialId,
                    timeoutSeconds: 20,
                  },
                }),
              },
            );
          } catch (error) {
            await supabase
              .from("vapi_phone_number_assignments")
              .update({ status: "disabled", updated_at: new Date().toISOString() })
              .eq("vapi_phone_number_id", phoneNumberId)
              .eq("business_id", business.id);
            throw error;
          }

          const { error: activateError } = await supabase
            .from("vapi_phone_number_assignments")
            .update({ status: "active", updated_at: new Date().toISOString() })
            .eq("vapi_phone_number_id", phoneNumberId)
            .eq("business_id", business.id);
          if (activateError) throw activateError;

          return json({
            success: true,
            message: "The inbound phone number is linked. Calls will reserve the business's included minutes before the receptionist starts.",
          });
        } catch (error) {
          console.error(
            "[vapi-phone-number-link] Linking failed",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: "The phone number could not be linked safely. No calls were activated." }, 500);
        }
      },
    },
  },
});
