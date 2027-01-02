import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { buildBusinessEndCallMessage, buildBusinessFirstMessage, buildBusinessReceptionistPrompt, FEBILY_FIRST_MESSAGE_MODE, FEBILY_FIRST_MESSAGE_INTERRUPTIONS_ENABLED } from "@/lib/vapi-assistant-prompt";
import { getBusinessCalendarAccess } from "@/lib/google-calendar-server";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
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

type BusinessForProvisioning = {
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
  vapi_provisioning_started_at?: string | null;
};

type VapiAssistant = {
  id?: string;
  orgId?: string;
  name?: string;
  metadata?: unknown;
  model?: JsonRecord;
  [key: string]: unknown;
};

function json(body: JsonRecord, status = 200) {
  return Response.json(body, { status, headers: RESPONSE_HEADERS });
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assistantName(businessName: string) {
  const suffix = " | Febily";
  const available = Math.max(1, 40 - suffix.length);
  return `${businessName.trim().slice(0, available).trim() || "Business"}${suffix}`;
}

function copyIfDefined(source: JsonRecord, target: JsonRecord, key: string) {
  const value = source[key];
  if (value !== undefined && value !== null) target[key] = value;
}

function stripProviderSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripProviderSecrets);
  if (!isRecord(value)) return value;
  const safe: JsonRecord = {};
  for (const [key, child] of Object.entries(value)) {
    if (/^(credentialIds?|api[_-]?key|access[_-]?token|refresh[_-]?token|secret|password)$/i.test(key)) {
      continue;
    }
    safe[key] = stripProviderSecrets(child);
  }
  return safe;
}

function createAssistantPayload(
  template: VapiAssistant,
  business: BusinessForProvisioning,
  calendarTools: JsonRecord[] | null,
  stagingTestPhoneEnabled = false,
  allowDisabledForStagingMigration = false,
) {
  const templateModel = isRecord(template.model) ? template.model : {};
  if (
    typeof templateModel.provider !== "string" ||
    typeof templateModel.model !== "string"
  ) {
    throw new Error("The Vapi template is missing its model provider or model name.");
  }

  const usageServer = getVapiUsageWebhookConfiguration(allowDisabledForStagingMigration);
  if (!usageServer) {
    throw new Error("Vapi usage reporting is not configured. Configure the existing Vapi calendar webhook credential and Preview URL before provisioning.");
  }

  // Explicit allow-list: deliberately do not copy model.tools, assistant.server,
  // phone-number bindings, tool credentials, credential IDs, or the demo prompt.
  const model: JsonRecord = {
    provider: templateModel.provider,
    model: templateModel.model,
    messages: [{
      role: "system",
      content: buildBusinessReceptionistPrompt(
        business,
        Boolean(calendarTools?.length),
        stagingTestPhoneEnabled,
      ),
    }],
  };

  // Send an explicit empty list when calendar tools are unavailable so a
  // recovered orphan cannot retain stale tools from an older provisioning run.
  model["tools"] = calendarTools?.length ? calendarTools : [];

  for (const key of [
    "temperature",
    "maxTokens",
    "emotionRecognitionEnabled",
    "numFastTurns",
  ]) {
    copyIfDefined(templateModel, model, key);
  }

  const safeTranscriber = stripProviderSecrets(template.transcriber);
  const safeVoice = stripProviderSecrets(template.voice);
  if (!isRecord(safeTranscriber) || !isRecord(safeVoice)) {
    throw new Error("The Vapi template must include a valid voice and transcriber configuration.");
  }

  const payload: JsonRecord = {
    name: assistantName(business.business_name),
    model,
    transcriber: safeTranscriber,
    voice: safeVoice,
    firstMessage: buildBusinessFirstMessage(business.business_name),
    firstMessageMode: FEBILY_FIRST_MESSAGE_MODE,
    firstMessageInterruptionsEnabled: FEBILY_FIRST_MESSAGE_INTERRUPTIONS_ENABLED,
    endCallMessage: buildBusinessEndCallMessage(business.business_name),
    clientMessages: [
      "conversation-update",
      "model-output",
      "speech-update",
      "status-update",
      "transcript",
      "tool-calls",
      "user-interrupted",
    ],
    serverMessages: ["tool-calls", "assistant.started", "end-of-call-report"],
    server: usageServer,
    // Do not inherit template-level call artifact retention settings.
    artifactPlan: createFebilyArtifactPlan(),
    // Febily must be able to stop a call if assistant.started cannot verify
    // its prepaid minute reservation. The control URL is kept server-side;
    // no call-control URL is exposed through the browser API.
    monitorPlan: {
      controlEnabled: true,
      controlAuthenticationEnabled: false,
    },
    metadata: {
      febilyBusinessId: business.id,
      febilyProvisioningVersion: 1,
      febilyTemplateAssistantId: template.id ?? null,
    },
  };

  for (const key of [
    "maxDurationSeconds",
    "backgroundSound",
    "startSpeakingPlan",
    "stopSpeakingPlan",
    "backgroundSpeechDenoisingPlan",
    "voicemailDetection",
    "endCallPhrases",
  ]) {
    copyIfDefined(template, payload, key);
  }

  // Restricted browser JWTs cannot override maxDurationSeconds per call.
  // Enforce a fixed 10-minute ceiling on the saved business assistant instead.
  payload["maxDurationSeconds"] = 600;

  return payload;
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

  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    // Do not return upstream bodies: they can contain account details.
    throw new Error(`Vapi API request failed with status ${response.status}.`);
  }

  return parsed as T;
}

async function findExistingProvisionedAssistant(
  businessId: string,
  privateKey: string,
  orgId: string,
): Promise<VapiAssistant | null> {
  const assistants = await vapiRequest<unknown>("/assistant?limit=1000", privateKey);
  if (!Array.isArray(assistants)) {
    throw new Error("Vapi returned an unexpected assistant list response.");
  }

  const matches = assistants.filter((candidate): candidate is VapiAssistant => {
    if (!isRecord(candidate) || !isRecord(candidate.metadata)) return false;
    return (
      candidate.metadata["febilyBusinessId"] === businessId &&
      candidate.orgId === orgId &&
      typeof candidate.id === "string"
    );
  });

  if (matches.length > 1) {
    throw new Error("More than one Vapi assistant is tagged to this business; manual review is required.");
  }

  return matches[0] ?? null;
}

export const Route = createFileRoute("/api/vapi/provision")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const authorization = request.headers.get("authorization");
        const bearer = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
        if (!bearer) return json({ error: "A signed-in session is required." }, 401);

        const supabaseUrl = process.env["SUPABASE_URL"];
        const supabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];
        if (!supabaseUrl || !supabaseSecretKey) {
          return json({ error: "Receptionist status is temporarily unavailable." }, 503);
        }

        const supabase = createClient(supabaseUrl, supabaseSecretKey, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });

        try {
          const { data: authData, error: authError } = await supabase.auth.getUser(bearer);
          if (authError || !authData.user) {
            return json({ error: "Your sign-in session is invalid or expired." }, 401);
          }
          if (!(await userHasCurrentLegalAcceptance(supabase, authData.user.id))) {
            return json({ error: "Review and accept the current Terms of Service and Privacy Policy before accessing the receptionist." }, 403);
          }

          const hasVapiCoreConfig = Boolean(
            process.env["VAPI_PRIVATE_KEY"] && process.env["VAPI_ORG_ID"],
          );
          const templateAssistantConfigured =
            /^[0-9a-f-]{36}$/i.test(process.env["VAPI_TEMPLATE_ASSISTANT_ID"] ?? "");
          const provisioningEnabled =
            process.env["VAPI_PROVISIONING_ENABLED"] === "true" &&
            hasVapiCoreConfig &&
            templateAssistantConfigured;
          const assistantMigrationEnabled =
            process.env["APP_DEPLOYMENT_ENV"] === "staging" &&
            process.env["VAPI_ASSISTANT_MIGRATION_ENABLED"] === "true" &&
            hasVapiCoreConfig &&
            templateAssistantConfigured;
          // Staging profile sync updates only an already-linked assistant;
          // it does not permit creating or migrating a new assistant.
          const profileSyncEnabled =
            process.env["APP_DEPLOYMENT_ENV"] === "staging" &&
            process.env["VAPI_PROFILE_SYNC_ENABLED"] === "true" &&
            hasVapiCoreConfig;

          // Provisioning is a separate owner action from starting a voice
          // session. Resolve its availability on page load so a Preview with
          // voice deliberately disabled can still create the receptionist.
          let canProvisionReceptionist = false;
          let canMigrateAssistant = false;
          let receptionistProvisioningStatus: string | null = null;
          if (provisioningEnabled || assistantMigrationEnabled || profileSyncEnabled) {
            const { data: businesses, error: businessError } = await supabase
              .from("businesses")
              .select("id,vapi_assistant_id,vapi_provisioning_status,vapi_provisioning_started_at")
              .eq("owner_id", authData.user.id)
              .limit(2);
            if (businessError) throw businessError;

            if (businesses?.length === 1) {
              const business = businesses[0];
              receptionistProvisioningStatus =
                typeof business.vapi_provisioning_status === "string"
                  ? business.vapi_provisioning_status
                  : "pending";
              const now = new Date().toISOString();
              const { data: subscriptions, error: subscriptionError } = await supabase
                .from("subscriptions")
                .select("id")
                .eq("user_id", authData.user.id)
                .eq("business_id", business.id)
                .eq("status", "active")
                .not("paddle_subscription_id", "is", null)
                .lte("current_period_start", now)
                .gt("current_period_end", now)
                .limit(2);
              if (subscriptionError) throw subscriptionError;

              const assistantAlreadyLinked =
                business.vapi_provisioning_status === "provisioned" &&
                typeof business.vapi_assistant_id === "string" &&
                Boolean(business.vapi_assistant_id.trim());
              canProvisionReceptionist =
                provisioningEnabled &&
                subscriptions?.length === 1 &&
                !assistantAlreadyLinked;
              canMigrateAssistant =
                assistantMigrationEnabled &&
                subscriptions?.length === 1 &&
                assistantAlreadyLinked &&
                business.vapi_provisioning_status === "provisioned";
            }
          }

          return json({
            voiceSessionEnabled:
              process.env["VAPI_LAUNCH_ENABLED"] === "true" &&
              hasVapiCoreConfig,
            receptionistProvisioningEnabled: provisioningEnabled,
            receptionistProfileSyncEnabled: profileSyncEnabled,
            canProvisionReceptionist,
            assistantMigrationEnabled,
            canMigrateAssistant,
            receptionistProvisioningStatus,
          });
        } catch (error) {
          console.error(
            "[vapi-provision] Could not load receptionist capabilities",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: "Receptionist status is temporarily unavailable." }, 503);
        }
      },
      POST: async ({ request }) => {
        const authorization = request.headers.get("authorization");
        const bearer = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
        if (!bearer) return json({ error: "A signed-in session is required." }, 401);

        const requestBody = await request.json().catch(() => ({}));
        const isAssistantMigration =
          isRecord(requestBody) && requestBody["migration"] === true;

        if (isAssistantMigration) {
          if (
            process.env["APP_DEPLOYMENT_ENV"] !== "staging" ||
            process.env["VAPI_ASSISTANT_MIGRATION_ENABLED"] !== "true"
          ) {
            return json({ error: "Assistant migration is restricted to the explicitly enabled Staging Worker." }, 403);
          }
        } else if (process.env["VAPI_PROVISIONING_ENABLED"] !== "true") {
          return json({ error: "Assistant provisioning is not enabled for this Preview yet." }, 503);
        }

        const supabaseUrl = process.env["SUPABASE_URL"];
        const supabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];
        const privateKey = process.env["VAPI_PRIVATE_KEY"];
        const orgId = process.env["VAPI_ORG_ID"];
        const templateAssistantId = process.env["VAPI_TEMPLATE_ASSISTANT_ID"];

        if (!supabaseUrl || !supabaseSecretKey || !privateKey || !orgId || !templateAssistantId) {
          console.error("[vapi-provision] Required server configuration is missing");
          return json({ error: "Assistant provisioning is not fully configured." }, 503);
        }

        if (!/^[0-9a-f-]{36}$/i.test(templateAssistantId)) {
          return json({ error: "The configured Vapi template assistant ID is invalid." }, 503);
        }

        const supabase = createClient(supabaseUrl, supabaseSecretKey, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });

        try {
          const { data: authData, error: authError } = await supabase.auth.getUser(bearer);
          if (authError || !authData.user) {
            return json({ error: "Your sign-in session is invalid or expired." }, 401);
          }
          if (!(await userHasCurrentLegalAcceptance(supabase, authData.user.id))) {
            return json({ error: "Review and accept the current Terms of Service and Privacy Policy before provisioning the receptionist." }, 403);
          }

          const userId = authData.user.id;
          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select(
              "id,owner_id,business_name,business_type,phone,email,address,timezone,receptionist_instructions,opening_hours,services,staff,faqs,vapi_assistant_id,vapi_provisioning_status,vapi_provisioning_started_at",
            )
            .eq("owner_id", userId)
            .limit(2);

          if (businessError) throw businessError;
          if (!businesses?.length) {
            return json({ error: "Complete your business setup before provisioning." }, 403);
          }
          if (businesses.length !== 1) {
            return json({ error: "Exactly one business profile is required for assistant provisioning." }, 409);
          }

          const business = businesses[0] as BusinessForProvisioning;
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
          if (!subscriptions?.length) {
            return json({ error: "A verified, unexpired subscription linked to this business is required." }, 403);
          }
          if (subscriptions.length !== 1) {
            return json({ error: "Exactly one verified, unexpired subscription is required." }, 409);
          }

          let migrationOldAssistantId: string | null = null;
          let migrationClaimStartedAt: string | null = null;

          if (isAssistantMigration) {
            if (
              typeof business.vapi_assistant_id !== "string" ||
              !business.vapi_assistant_id.trim()
            ) {
              return json({ error: "This business does not have an existing receptionist to migrate." }, 409);
            }
            if (
              business.vapi_provisioning_status !== "provisioned" &&
              business.vapi_provisioning_status !== "provisioning"
            ) {
              return json({ error: "The existing receptionist is not in a migratable state." }, 409);
            }

            migrationOldAssistantId = business.vapi_assistant_id;
            migrationClaimStartedAt = new Date().toISOString();
            const claimPayload = {
              vapi_provisioning_status: "provisioning",
              vapi_provisioning_started_at: migrationClaimStartedAt,
              vapi_provisioning_error: null,
              updated_at: migrationClaimStartedAt,
            };

            let claimQuery = supabase
              .from("businesses")
              .update(claimPayload)
              .eq("id", business.id)
              .eq("owner_id", userId)
              .eq("vapi_assistant_id", migrationOldAssistantId);

            if (business.vapi_provisioning_status === "provisioned") {
              claimQuery = claimQuery.eq("vapi_provisioning_status", "provisioned");
            } else {
              const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
              if (
                !business.vapi_provisioning_started_at ||
                Date.parse(business.vapi_provisioning_started_at) >= Date.parse(staleBefore)
              ) {
                return json({ error: "An assistant migration is already in progress. Do not start another one." }, 409);
              }
              claimQuery = claimQuery
                .eq("vapi_provisioning_status", "provisioning")
                .lt("vapi_provisioning_started_at", staleBefore);
            }

            const { data: migrationClaim, error: migrationClaimError } = await claimQuery
              .select("id")
              .limit(1);
            if (migrationClaimError) throw migrationClaimError;
            if (!migrationClaim?.length) {
              return json({ error: "The receptionist changed while migration was starting. Refresh and review its status before retrying." }, 409);
            }
          } else {
            const { data: claim, error: claimError } = await supabase.rpc(
              "claim_vapi_assistant_provisioning",
              { p_business_id: business.id, p_owner_id: userId },
            );
            if (claimError) {
              console.error("[vapi-provision] Provisioning lock failed", claimError.message);
              return json({ error: "Assistant provisioning is not ready. Apply the Vapi provisioning migration first." }, 503);
            }

            const state = isRecord(claim) ? claim["state"] : null;
            if (state === "already_provisioned") {
              return json({ success: true, provisioningStatus: "provisioned", message: "Your business already has its own receptionist." });
            }
            if (state === "in_progress") {
              return json({ success: true, provisioningStatus: "provisioning", message: "Your receptionist is already being created." }, 202);
            }
            if (state !== "claimed") {
              return json({ error: "Could not reserve assistant provisioning for this business." }, 409);
            }
          }

          try {
            // Recover an assistant created by an earlier request whose database
            // completion was interrupted. Metadata is the idempotency marker.
            const existing = await findExistingProvisionedAssistant(business.id, privateKey, orgId);
            let assistant = existing;
            let calendarToolsEnabled = false;
            const stagingTestPhoneEnabled = isFebilyStagingVerificationBusiness(business);

            const template = await vapiRequest<VapiAssistant>(
              `/assistant/${encodeURIComponent(templateAssistantId)}`,
              privateKey,
            );
            if (
              (isAssistantMigration && template.orgId !== orgId) ||
              (template.orgId && template.orgId !== orgId)
            ) {
              throw new Error("The Vapi template belongs to a different organization.");
            }

            let calendarTools = buildCalendarFunctionTools(
              stagingTestPhoneEnabled,
              isAssistantMigration,
            );
            if (calendarTools) {
              try {
                // Confirm the encrypted refresh token can actually be
                // decrypted and refreshed before telling the assistant that
                // live booking is available.
                await getBusinessCalendarAccess(supabase, business.id);
              } catch {
                if (isAssistantMigration) {
                  throw new Error("The saved Staging Google Calendar connection could not be verified. The old assistant mapping was preserved.");
                }
                calendarTools = null;
              }
            }

            if (isAssistantMigration && !calendarTools?.length) {
              throw new Error("Staging Calendar tool credentials or webhook configuration are incomplete. The old assistant mapping was preserved.");
            }

            calendarToolsEnabled = Boolean(calendarTools?.length);
            const payload = createAssistantPayload(
              template,
              business,
              calendarTools,
              stagingTestPhoneEnabled,
              isAssistantMigration,
            );

            if (!assistant) {
              assistant = await vapiRequest<VapiAssistant>("/assistant", privateKey, {
                method: "POST",
                body: JSON.stringify(payload),
              });
            } else {
              // A recovered orphan may have been created by an interrupted
              // older flow. Reconcile its full prompt, voice/transcriber,
              // calendar tools, webhook credential/server, messages, privacy
              // plan, call cap and stop control to today's provisioning
              // payload before the database is allowed to link it.
              const recoveredAssistantId = assistant.id;
              if (!recoveredAssistantId) {
                throw new Error("The recovered Vapi assistant has no valid ID.");
              }
              await vapiRequest<JsonRecord>(
                `/assistant/${encodeURIComponent(recoveredAssistantId)}`,
                privateKey,
                {
                  method: "PATCH",
                  body: JSON.stringify(payload),
                },
              );
            }

            if (!assistant?.id) throw new Error("Vapi did not return an assistant ID.");
            const savedAssistant = await vapiRequest<JsonRecord>(
              `/assistant/${encodeURIComponent(assistant.id)}`,
              privateKey,
            );
            const expectedUsageServer = getVapiUsageWebhookConfiguration(isAssistantMigration);
            const expectedModel = isRecord(payload["model"]) ? payload["model"] : null;
            const savedModel = isRecord(savedAssistant.model) ? savedAssistant.model : null;
            const savedMetadata = isRecord(savedAssistant.metadata) ? savedAssistant.metadata : null;
            if (
              savedAssistant.id !== assistant.id ||
              savedAssistant.orgId !== orgId ||
              !savedMetadata ||
              savedMetadata["febilyBusinessId"] !== business.id
            ) {
              throw new Error("The new Vapi assistant failed its organization or business-ownership verification. The previous assistant mapping was preserved.");
            }
            const savedServer = isRecord(savedAssistant.server) ? savedAssistant.server : null;
            const expectedModelMessages = Array.isArray(expectedModel?.["messages"])
              ? expectedModel["messages"]
              : [];
            const savedModelMessages = Array.isArray(savedModel?.["messages"])
              ? savedModel["messages"]
              : [];
            const expectedSystemPrompt = expectedModelMessages.find(
              (item) => isRecord(item) && item["role"] === "system",
            );
            const savedSystemPrompt = savedModelMessages.find(
              (item) => isRecord(item) && item["role"] === "system",
            );
            const savedServerMessages = Array.isArray(savedAssistant.serverMessages)
              ? savedAssistant.serverMessages.filter((item): item is string => typeof item === "string")
              : [];
            const savedClientMessages = Array.isArray(savedAssistant.clientMessages)
              ? savedAssistant.clientMessages.filter((item): item is string => typeof item === "string")
              : [];
            const expectedModelTools = Array.isArray(expectedModel?.["tools"])
              ? expectedModel["tools"]
              : [];
            const savedModelTools = Array.isArray(savedModel?.["tools"])
              ? savedModel["tools"]
              : null;
            const modelPromptMatches = Boolean(
              expectedModel &&
              savedModel &&
              savedModel["provider"] === expectedModel["provider"] &&
              savedModel["model"] === expectedModel["model"] &&
              isRecord(expectedSystemPrompt) &&
              isRecord(savedSystemPrompt) &&
              savedSystemPrompt["content"] === expectedSystemPrompt["content"] &&
              savedModelMessages.length === 1,
            );
            const modelToolsMatch = expectedModelTools.length === 0
              ? Boolean(savedModelTools && savedModelTools.length === 0)
              : calendarToolSetMatches(savedModelTools, expectedModelTools);
            const savedBackoffPlan = savedServer && isRecord(savedServer["backoffPlan"])
              ? savedServer["backoffPlan"]
              : null;
            const expectedExcludedCodes = expectedUsageServer?.backoffPlan.excludedStatusCodes ?? [];
            const actualExcludedCodes = Array.isArray(savedBackoffPlan?.["excludedStatusCodes"])
              ? savedBackoffPlan["excludedStatusCodes"]
              : [];
            const backoffPlanMatches = Boolean(
              expectedUsageServer &&
              savedBackoffPlan &&
              savedBackoffPlan["type"] === expectedUsageServer.backoffPlan.type &&
              savedBackoffPlan["maxRetries"] === expectedUsageServer.backoffPlan.maxRetries &&
              savedBackoffPlan["baseDelaySeconds"] === expectedUsageServer.backoffPlan.baseDelaySeconds &&
              expectedExcludedCodes.length === actualExcludedCodes.length &&
              expectedExcludedCodes.every((code) => actualExcludedCodes.includes(code)),
            );
            if (
              savedAssistant.id !== assistant.id ||
              savedAssistant.orgId !== orgId ||
              savedMetadata?.["febilyBusinessId"] !== business.id ||
              !modelPromptMatches ||
              !modelToolsMatch ||
              !expectedUsageServer ||
              !savedServer ||
              savedServer["url"] !== expectedUsageServer.url ||
              savedServer["credentialId"] !== expectedUsageServer.credentialId ||
              savedServer["timeoutSeconds"] !== expectedUsageServer.timeoutSeconds ||
              !backoffPlanMatches ||
              !savedServerMessages.includes("tool-calls") ||
              !savedServerMessages.includes("assistant.started") ||
              !savedServerMessages.includes("end-of-call-report") ||
              !savedClientMessages.includes("tool-calls") ||
              !savedClientMessages.includes("transcript") ||
              !hasFebilyPrivacyArtifactPlan(savedAssistant["artifactPlan"]) ||
              savedAssistant.firstMessageMode !== FEBILY_FIRST_MESSAGE_MODE ||
              savedAssistant.firstMessageInterruptionsEnabled !== FEBILY_FIRST_MESSAGE_INTERRUPTIONS_ENABLED ||
              savedAssistant.firstMessage !== buildBusinessFirstMessage(business.business_name) ||
              savedAssistant.endCallMessage !== buildBusinessEndCallMessage(business.business_name) ||
              savedAssistant.maxDurationSeconds !== 600 ||
              !isRecord(savedAssistant.monitorPlan) ||
              savedAssistant.monitorPlan["controlEnabled"] !== true ||
              savedAssistant.monitorPlan["controlAuthenticationEnabled"] !== false
            ) {
              throw new Error(
                "Vapi did not persist Febily's prompt, calendar tools, assistant webhook, retry policy, event subscriptions, privacy settings, or required first-message notice. The assistant was not linked to the business; retry safely or contact support.",
              );
            }

            if (isAssistantMigration) {
              const completionTime = new Date().toISOString();
              const { data: completedRows, error: completionError } = await supabase
                .from("businesses")
                .update({
                  vapi_assistant_id: assistant.id,
                  vapi_provisioning_status: "provisioned",
                  vapi_provisioned_at: completionTime,
                  vapi_provisioning_started_at: null,
                  vapi_provisioning_error: null,
                  updated_at: completionTime,
                })
                .eq("id", business.id)
                .eq("owner_id", userId)
                .eq("vapi_provisioning_status", "provisioning")
                .eq("vapi_assistant_id", migrationOldAssistantId)
                .eq("vapi_provisioning_started_at", migrationClaimStartedAt)
                .select("id")
                .limit(1);

              if (completionError || !completedRows?.length) {
                console.error("[vapi-provision] Verified new assistant could not be atomically linked", completionError?.message ?? "Conditional update matched no row");
                throw new Error("The new assistant was verified but the business mapping changed before it could be linked. The old mapping was not overwritten.");
              }
            } else {
              const { data: completion, error: completionError } = await supabase.rpc(
                "complete_vapi_assistant_provisioning",
                {
                  p_business_id: business.id,
                  p_owner_id: userId,
                  p_assistant_id: assistant.id,
                },
              );

              if (completionError || !isRecord(completion) || completion["accepted"] !== true) {
                console.error("[vapi-provision] Assistant created but database completion failed", completionError?.message ?? "RPC rejected completion");
                throw new Error("The assistant was created but could not be linked to the business. Retry safely or contact support.");
              }
            }

            return json({
              success: true,
              provisioningStatus: "provisioned",
              assistantName: typeof savedAssistant.name === "string" && savedAssistant.name.trim()
                ? savedAssistant.name
                : assistantName(business.business_name),
              message: isAssistantMigration
                ? "Your receptionist was migrated to the new Vapi organization. The new assistant was verified before the business mapping changed; the previous assistant was left untouched."
                : calendarToolsEnabled
                  ? "Your dedicated receptionist was created with its business calendar tools."
                  : "Your dedicated receptionist was created. Connect this business's Google Calendar in Setup, then return here and sync saved business details to enable appointment booking.",
            });
          } catch (error) {
            const safeError = error instanceof Error ? error.message : "Unknown provisioning error";
            if (
              isAssistantMigration &&
              migrationOldAssistantId &&
              migrationClaimStartedAt
            ) {
              const { error: restoreError } = await supabase
                .from("businesses")
                .update({
                  vapi_provisioning_status: "provisioned",
                  vapi_provisioning_error: safeError.slice(0, 500),
                  vapi_provisioning_started_at: null,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", business.id)
                .eq("owner_id", userId)
                .eq("vapi_provisioning_status", "provisioning")
                .eq("vapi_assistant_id", migrationOldAssistantId)
                .eq("vapi_provisioning_started_at", migrationClaimStartedAt);
              if (restoreError) {
                console.error("[vapi-provision] Could not release failed migration lease", restoreError.message);
              }
            } else {
              await supabase
                .from("businesses")
                .update({
                  vapi_provisioning_status: "failed",
                  vapi_provisioning_error: safeError.slice(0, 500),
                  vapi_provisioning_started_at: null,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", business.id)
                .eq("owner_id", userId)
                .eq("vapi_provisioning_status", "provisioning");
            }

            throw error;
          }
        } catch (error) {
          console.error("[vapi-provision] Request failed", error instanceof Error ? error.message : "Unknown error");
          return json({
            error: error instanceof Error
              ? error.message
              : "Could not provision the business receptionist.",
          }, 500);
        }
      },
    },
  },
});
