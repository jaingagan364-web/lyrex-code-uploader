import { createClient } from "@supabase/supabase-js";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { createFileRoute } from "@tanstack/react-router";
import {
  buildBusinessEndCallMessage,
  buildBusinessFirstMessage,
  buildBusinessReceptionistPrompt,
  FEBILY_FIRST_MESSAGE_MODE,
  FEBILY_FIRST_MESSAGE_INTERRUPTIONS_ENABLED,
} from "@/lib/vapi-assistant-prompt";
import { getBusinessCalendarAccess } from "@/lib/google-calendar-server";
import { isFebilyStagingVerificationBusiness } from "@/lib/staging-test-phone";
import { createFebilyArtifactPlan, hasFebilyPrivacyArtifactPlan } from "@/lib/vapi-artifact-policy";
import { calendarToolSetMatches } from "@/lib/vapi-calendar-tool-verification";
import {
  buildCalendarFunctionTools,
  getVapiUsageWebhookConfiguration,
} from "@/lib/vapi-calendar-tools";

const RESPONSE_HEADERS = { "cache-control": "no-store" };
const VAPI_API_BASE = "https://api.vapi.ai";

type JsonRecord = Record<string, unknown>;

type BusinessProfile = {
  id: string;
  owner_id: string;
  business_name: string;
  business_type: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  timezone: string | null;
  receptionist_instructions: string | null;
  opening_hours: unknown;
  services: unknown;
  staff: unknown;
  faqs: unknown;
  vapi_assistant_id: string | null;
  vapi_provisioning_status: string | null;
};

function json(body: JsonRecord, status = 200) {
  return Response.json(body, { status, headers: RESPONSE_HEADERS });
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function vapiRequest<T>(
  path: string,
  privateKey: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${VAPI_API_BASE}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${privateKey}`,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20000),
  });

  const raw = await response.text();
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new Error(`Vapi assistant update failed with status ${response.status}.`);
  }

  return body as T;
}

export const Route = createFileRoute("/api/vapi/sync-profile")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const bearer = request.headers
          .get("authorization")
          ?.match(/^Bearer\s+(\S+)$/i)?.[1];
        if (!bearer) return json({ error: "A signed-in session is required." }, 401);

        if (
          process.env["APP_DEPLOYMENT_ENV"] !== "staging" ||
          process.env["VAPI_PROFILE_SYNC_ENABLED"] !== "true"
        ) {
          return json({ error: "Receptionist profile sync is not enabled for this Staging environment." }, 503);
        }

        const supabaseUrl = process.env["SUPABASE_URL"];
        const supabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];
        const privateKey = process.env["VAPI_PRIVATE_KEY"];
        const orgId = process.env["VAPI_ORG_ID"];
        if (!supabaseUrl || !supabaseSecretKey || !privateKey || !orgId) {
          console.error("[vapi-sync-profile] Server configuration is incomplete.");
          return json({ error: "Receptionist profile sync is temporarily unavailable." }, 503);
        }

        try {
          const supabase = createClient(supabaseUrl, supabaseSecretKey, {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
              detectSessionInUrl: false,
            },
          });

          const { data: authData, error: authError } = await supabase.auth.getUser(bearer);
          if (authError || !authData.user) {
            return json({ error: "Your sign-in session is invalid or expired." }, 401);
          }
          if (!(await userHasCurrentLegalAcceptance(supabase, authData.user.id))) {
            return json({ error: "Review and accept the current Terms of Service and Privacy Policy before syncing the receptionist." }, 403);
          }

          const userId = authData.user.id;
          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,owner_id,business_name,business_type,phone,email,address,timezone,receptionist_instructions,opening_hours,services,staff,faqs,vapi_assistant_id,vapi_provisioning_status")
            .eq("owner_id", userId)
            .limit(2);

          if (businessError) throw businessError;
          if (!businesses?.length) {
            return json({ error: "Complete business setup before syncing the receptionist." }, 403);
          }
          if (businesses.length !== 1) {
            return json({ error: "Exactly one business profile is required." }, 409);
          }

          const business = businesses[0] as BusinessProfile;
          const stagingTestPhoneEnabled = isFebilyStagingVerificationBusiness(business);
          if (
            business.vapi_provisioning_status !== "provisioned" ||
            typeof business.vapi_assistant_id !== "string" ||
            !business.vapi_assistant_id.trim()
          ) {
            return json({ error: "This business does not have a provisioned receptionist yet." }, 409);
          }

          const now = new Date().toISOString();
          const { data: subscriptions, error: subscriptionError } = await supabase
            .from("subscriptions")
            .select("id")
            .eq("user_id", userId)
            .eq("business_id", business.id)
            .eq("status", "active")
            .not("paddle_subscription_id", "is", null)
            .lte("current_period_start", now)
    .gt("current_period_end", now)
            .limit(2);

          if (subscriptionError) throw subscriptionError;
          if (subscriptions?.length !== 1) {
            return json({ error: "Exactly one verified, unexpired subscription linked to this business is required." }, 403);
          }

          const assistant = await vapiRequest<JsonRecord>(
            `/assistant/${encodeURIComponent(business.vapi_assistant_id)}`,
            privateKey,
          );

          const metadata = isRecord(assistant.metadata) ? assistant.metadata : {};
          if (
            assistant.id !== business.vapi_assistant_id ||
            assistant.orgId !== orgId ||
            metadata["febilyBusinessId"] !== business.id
          ) {
            console.error("[vapi-sync-profile] Assistant ownership metadata did not match the signed-in business.");
            return json({ error: "The receptionist ownership check failed. Contact support before updating it." }, 409);
          }

          const model = isRecord(assistant.model) ? assistant.model : null;
          if (!model || typeof model.provider !== "string" || typeof model.model !== "string") {
            return json({ error: "The existing receptionist has an invalid model configuration." }, 409);
          }

          const modelTools = Array.isArray(model.tools) ? model.tools : [];
          const febilyCalendarToolNames = new Set([
            "calendar_availability",
            "calendar_slots",
            "calendar_set_appointment",
          ]);

          // Build the current Preview tool configuration once. Existing
          // assistants may still point at an older Vercel deployment, so a
          // profile sync must update both the function schemas and each tool's
          // server URL/credential to the current Preview branch deployment.
          const configuredTools = buildCalendarFunctionTools(stagingTestPhoneEnabled, true);
          if (!configuredTools?.length) {
            return json({
              error: "Calendar tools are not configured on this Preview. Configure the Vapi calendar webhook credential and Preview server settings, then redeploy before syncing again.",
            }, 503);
          }

          const configuredToolsByName = new Map<string, JsonRecord>();
          for (const configuredTool of configuredTools) {
            const configuredToolRecord = configuredTool as JsonRecord;
            const configuredFunction = isRecord(configuredToolRecord["function"])
              ? configuredToolRecord["function"]
              : null;
            const configuredName = typeof configuredFunction?.["name"] === "string"
              ? configuredFunction["name"]
              : "";
            if (configuredName) configuredToolsByName.set(configuredName, configuredToolRecord);
          }

          let updatedTools: JsonRecord[];
          let attachedCalendarTools = false;

          if (modelTools.length === 0) {
            // A business assistant may have been provisioned before the
            // calendar webhook credential and Google Calendar connection
            // were ready. In that case, Sync is responsible for attaching
            // the three Febily tools for the first time.
            try {
              // Fail closed: never attach live booking tools until this
              // business's own encrypted Google Calendar connection works.
              await getBusinessCalendarAccess(supabase, business.id);
            } catch {
              return json({
                error: "This business's Google Calendar connection is not ready. Reconnect and select its calendar in Business Setup before syncing.",
              }, 409);
            }

            updatedTools = configuredTools;
            attachedCalendarTools = true;
          } else {
            const existingToolNames = modelTools.map((tool) => {
              if (!isRecord(tool) || !isRecord(tool.function)) return "";
              return typeof tool.function.name === "string" ? tool.function.name : "";
            });
            const hasOnlyFebilyCalendarTools =
              modelTools.length === 3 &&
              existingToolNames.every((name) => febilyCalendarToolNames.has(name)) &&
              febilyCalendarToolNames.size === new Set(existingToolNames).size;
            if (!hasOnlyFebilyCalendarTools) {
              return json({
                error: "The assistant has tools that Febily cannot safely modify. No assistant settings were changed.",
              }, 409);
            }

            // Keep each existing function-tool ID and any Vapi-managed fields,
            // but point its server at this Preview's current calendar webhook.
            // This prevents an old branch deployment from continuing to book
            // appointments with stale validation code after an owner sync.
            updatedTools = modelTools.map((tool) => {
              if (!isRecord(tool) || !isRecord(tool["function"])) {
                throw new Error("An existing calendar tool has an invalid function schema. No assistant settings were changed.");
              }
              const existingFunction = tool["function"];
              const functionName = typeof existingFunction["name"] === "string"
                ? existingFunction["name"]
                : "";
              const configuredTool = configuredToolsByName.get(functionName);
              const configuredFunction = configuredTool && isRecord(configuredTool["function"])
                ? configuredTool["function"]
                : null;
              const configuredServer = configuredTool && isRecord(configuredTool["server"])
                ? configuredTool["server"]
                : null;
              if (!configuredFunction || !configuredServer) {
                throw new Error("An existing calendar tool could not be matched to the current Febily Preview configuration. No assistant settings were changed.");
              }
              return {
                ...tool,
                // Override any old async:true flag on the persisted tool.
                // Availability and booking must wait for the webhook result.
                async: false,
                server: configuredServer,
                function: {
                  ...existingFunction,
                  description: configuredFunction["description"],
                  parameters: configuredFunction["parameters"],
                },
              };
            });
          }

          const expectedSystemPrompt = buildBusinessReceptionistPrompt(
            business,
            true,
            stagingTestPhoneEnabled,
          );
          const updatedModel: JsonRecord = {
            ...model,
            messages: [
              {
                role: "system",
                content: expectedSystemPrompt,
              },
            ],
            tools: updatedTools,
          };

          const usageServer = getVapiUsageWebhookConfiguration(true);
          if (!usageServer) {
            return json({
              error: "Vapi usage reporting is not configured on this Preview. Check the existing Vapi calendar webhook credential and APP_BASE_URL before syncing.",
            }, 503);
          }

          const currentServerMessages = Array.isArray(assistant.serverMessages)
            ? assistant.serverMessages.filter((item): item is string => typeof item === "string")
            : [];
          const currentClientMessages = Array.isArray(assistant.clientMessages)
            ? assistant.clientMessages.filter((item): item is string => typeof item === "string")
            : [];

          // Preserve unrelated existing server settings while explicitly
          // applying the Preview URL, credential, timeout, and retry policy.
          // Vapi sends end-of-call reports once by default; keeping this
          // backoff plan is important for transient delivery failures.
          const existingServer = isRecord(assistant.server) ? assistant.server : {};
          const nextServer: JsonRecord = {
            ...existingServer,
            ...usageServer,
            backoffPlan: usageServer.backoffPlan,
          };
          const existingMonitorPlan = isRecord(assistant.monitorPlan)
            ? assistant.monitorPlan
            : {};
          // Missing/invalid minute reservations must be enforceably stoppable
          // on already-provisioned assistants too. The control URL is a
          // server-side capability and is never returned to the browser.
          const nextMonitorPlan: JsonRecord = {
            ...existingMonitorPlan,
            controlEnabled: true,
            controlAuthenticationEnabled: false,
          };

          const updated = await vapiRequest<JsonRecord>(
            `/assistant/${encodeURIComponent(business.vapi_assistant_id)}`,
            privateKey,
            {
              method: "PATCH",
              body: JSON.stringify({
                model: updatedModel,
                maxDurationSeconds: 600,
                firstMessage: buildBusinessFirstMessage(business.business_name),
                firstMessageMode: FEBILY_FIRST_MESSAGE_MODE,
                firstMessageInterruptionsEnabled: FEBILY_FIRST_MESSAGE_INTERRUPTIONS_ENABLED,
                endCallMessage: buildBusinessEndCallMessage(business.business_name),
                // Vapi requires these message subscriptions for server-based
                // Function tools to reach tool.server.url and for the Web SDK
                // to receive the associated tool-calls client message.
                serverMessages: [...new Set([...currentServerMessages, "tool-calls", "assistant.started", "end-of-call-report"])],
                server: nextServer,
                monitorPlan: nextMonitorPlan,
                artifactPlan: createFebilyArtifactPlan(),
                clientMessages: [...new Set([...currentClientMessages, "tool-calls", "transcript"])],
              }),
            },
          );

          // Do not trust only the PATCH response: perform a fresh GET so
          // the sync succeeds only if Vapi actually persisted the webhook
          // configuration. This catches provider-side normalization or
          // unsupported fields before the owner is told the sync succeeded.
          const persisted = await vapiRequest<JsonRecord>(
            `/assistant/${encodeURIComponent(business.vapi_assistant_id)}`,
            privateKey,
          );
          const persistedModel = isRecord(persisted.model) ? persisted.model : null;
          const persistedModelMessages = Array.isArray(persistedModel?.["messages"])
            ? persistedModel["messages"].filter(isRecord)
            : [];
          const persistedSystemPrompt = persistedModelMessages.find(
            (item) => item["role"] === "system",
          );
          const persistedPromptMatches = Boolean(
            persistedModel &&
            isRecord(persistedSystemPrompt) &&
            persistedSystemPrompt["content"] === expectedSystemPrompt &&
            persistedModelMessages.length === 1,
          );
          const persistedToolsMatch = Boolean(
            persistedModel &&
            calendarToolSetMatches(persistedModel["tools"], updatedTools),
          );
          const persistedServer = isRecord(persisted.server) ? persisted.server : null;
          const persistedBackoffPlan = persistedServer && isRecord(persistedServer["backoffPlan"])
            ? persistedServer["backoffPlan"]
            : null;
          const expectedExcludedCodes = usageServer.backoffPlan.excludedStatusCodes;
          const actualExcludedCodes = Array.isArray(persistedBackoffPlan?.["excludedStatusCodes"])
            ? persistedBackoffPlan["excludedStatusCodes"]
            : [];
          const backoffPlanMatches = Boolean(
            persistedBackoffPlan &&
            persistedBackoffPlan["type"] === usageServer.backoffPlan.type &&
            persistedBackoffPlan["maxRetries"] === usageServer.backoffPlan.maxRetries &&
            persistedBackoffPlan["baseDelaySeconds"] === usageServer.backoffPlan.baseDelaySeconds &&
            expectedExcludedCodes.length === actualExcludedCodes.length &&
            expectedExcludedCodes.every((code) => actualExcludedCodes.includes(code)),
          );
          const persistedServerMessages = Array.isArray(persisted.serverMessages)
            ? persisted.serverMessages.filter((item): item is string => typeof item === "string")
            : [];
          const persistedClientMessages = Array.isArray(persisted.clientMessages)
            ? persisted.clientMessages.filter((item): item is string => typeof item === "string")
            : [];
          if (
            updated.id !== business.vapi_assistant_id ||
            persisted.id !== business.vapi_assistant_id ||
            persisted.maxDurationSeconds !== 600 ||
            persisted.firstMessageMode !== FEBILY_FIRST_MESSAGE_MODE ||
            persisted.firstMessageInterruptionsEnabled !== FEBILY_FIRST_MESSAGE_INTERRUPTIONS_ENABLED ||
            persisted.firstMessage !== buildBusinessFirstMessage(business.business_name) ||
            persisted.endCallMessage !== buildBusinessEndCallMessage(business.business_name) ||
            !isRecord(persisted.monitorPlan) ||
            persisted.monitorPlan["controlEnabled"] !== true ||
            persisted.monitorPlan["controlAuthenticationEnabled"] !== false ||
            !hasFebilyPrivacyArtifactPlan(persisted["artifactPlan"]) ||
            !persistedServer ||
            persistedServer["url"] !== usageServer.url ||
            persistedServer["credentialId"] !== usageServer.credentialId ||
            persistedServer["timeoutSeconds"] !== usageServer.timeoutSeconds ||
            !backoffPlanMatches ||
            !persistedServerMessages.includes("assistant.started") ||
            !persistedServerMessages.includes("end-of-call-report") ||
            !persistedClientMessages.includes("transcript") ||
            !persistedPromptMatches ||
            !persistedToolsMatch
          ) {
            throw new Error("Vapi did not persist the expected system prompt, first-message notice mode, calendar tools, assistant webhook, privacy artifact policy, live transcript client event, timeout, retry policy, and minute-metering event configuration. The sync was not verified; do not start a test call or attempt a booking.");
          }

          return json({
            success: true,
            message: attachedCalendarTools
              ? "Your receptionist profile is synchronized and all three Febily Google Calendar tools are attached and verified."
              : "Your receptionist profile is synchronized. Vapi verified the webhook settings and all three existing calendar tools, including their schemas and Preview credentials.",
          });
        } catch (error) {
          console.error(
            "[vapi-sync-profile] Request failed",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({
            error: error instanceof Error
              ? error.message
              : "Could not update the receptionist profile.",
          }, 500);
        }
      },
    },
  },
});
