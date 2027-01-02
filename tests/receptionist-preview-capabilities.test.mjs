import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const provisionRoute = readFileSync(
  new URL("../src/routes/api/vapi/provision.ts", import.meta.url),
  "utf8",
);
const receptionistPage = readFileSync(
  new URL("../src/routes/receptionist.tsx", import.meta.url),
  "utf8",
);
const syncProfileRoute = readFileSync(
  new URL("../src/routes/api/vapi/sync-profile.ts", import.meta.url),
  "utf8",
);
const stagingWorkflow = readFileSync(
  new URL("../.github/workflows/cloudflare-staging-deploy.yml", import.meta.url),
  "utf8",
);
const productionWorkflow = readFileSync(
  new URL("../.github/workflows/cloudflare-production-deploy.yml", import.meta.url),
  "utf8",
);

test("receptionist capability status is authenticated and reads only server-side rollout flags", () => {
  assert.match(provisionRoute, /GET:\s*async\s*\(\{ request \}\)/);
  assert.match(provisionRoute, /supabase\.auth\.getUser\(bearer\)/);
  assert.match(provisionRoute, /userHasCurrentLegalAcceptance/);
  assert.match(provisionRoute, /voiceSessionEnabled:\s*process\.env\["VAPI_LAUNCH_ENABLED"\]/);
  assert.match(provisionRoute, /receptionistProvisioningEnabled:/);
  assert.match(provisionRoute, /const profileSyncEnabled =\s*process\.env\["APP_DEPLOYMENT_ENV"\] === "staging"[\s\S]*?process\.env\["VAPI_PROFILE_SYNC_ENABLED"\] === "true"[\s\S]*?hasVapiCoreConfig/);
  assert.match(provisionRoute, /receptionistProfileSyncEnabled:\s*profileSyncEnabled/);
  assert.match(provisionRoute, /if \(provisioningEnabled \|\| assistantMigrationEnabled \|\| profileSyncEnabled\)/);
  assert.doesNotMatch(
    provisionRoute.slice(provisionRoute.indexOf("GET: async"), provisionRoute.indexOf("POST: async")),
    /api\.vapi\.ai|VAPI_PRIVATE_KEY.*json/,
    "the capability check must not call Vapi or expose credentials",
  );
});

test("Staging profile sync is separate from new-assistant provisioning and remains unavailable in Production", () => {
  assert.match(syncProfileRoute, /APP_DEPLOYMENT_ENV.*staging/);
  assert.match(syncProfileRoute, /VAPI_PROFILE_SYNC_ENABLED/);
  assert.doesNotMatch(syncProfileRoute, /VAPI_PROVISIONING_ENABLED/);
  assert.match(syncProfileRoute, /buildCalendarFunctionTools\(stagingTestPhoneEnabled,\s*true\)/);
  assert.match(syncProfileRoute, /getVapiUsageWebhookConfiguration\(true\)/);

  assert.ok(stagingWorkflow.includes('--var "VAPI_PROFILE_SYNC_ENABLED:true"'));
  assert.ok(stagingWorkflow.includes('--var "VAPI_PROVISIONING_ENABLED:false"'));
  assert.ok(stagingWorkflow.includes('--var "VAPI_CALENDAR_TOOLS_ENABLED:true"'));
  assert.ok(productionWorkflow.includes('--var "VAPI_CALENDAR_TOOLS_ENABLED:false"'));
  assert.doesNotMatch(stagingWorkflow, /VAPI_PROVISIONING_ENABLED:true/);
  assert.ok(productionWorkflow.includes('--var "VAPI_PROFILE_SYNC_ENABLED:false"'));
});

test("receptionist page loads its capabilities before enabling paid or provider-backed actions", () => {
  assert.match(receptionistPage, /fetch\("\/api\/vapi\/provision",\s*\{\s*method:\s*"GET"/);
  assert.match(receptionistPage, /setVoiceSessionEnabled\(capabilities\.voiceSessionEnabled === true\)/);
  assert.match(receptionistPage, /setCanSyncProfile\(capabilities\.receptionistProfileSyncEnabled === true\)/);
  assert.match(receptionistPage, /setReceptionistProvisioningEnabled\(capabilities\.receptionistProvisioningEnabled === true\)/);
  assert.doesNotMatch(receptionistPage, /disabled=\{!voiceSessionEnabled/);
  assert.match(receptionistPage, /if \(!voiceSessionEnabled\)/);
  assert.match(receptionistPage, /if \(!canSyncProfile\)/);
});


test("existing provisioned assistants can migrate only through the explicitly enabled Staging path", () => {
  const getHandler = provisionRoute.slice(
    provisionRoute.indexOf("GET: async"),
    provisionRoute.indexOf("POST: async"),
  );
  assert.match(getHandler, /APP_DEPLOYMENT_ENV.*staging/);
  assert.match(getHandler, /VAPI_ASSISTANT_MIGRATION_ENABLED/);
  assert.match(getHandler, /canMigrateAssistant/);
  assert.match(getHandler, /if \(provisioningEnabled \|\| assistantMigrationEnabled \|\| profileSyncEnabled\)/);
  assert.match(getHandler, /canProvisionReceptionist =\s*provisioningEnabled/);

  assert.match(provisionRoute, /requestBody\["migration"\] === true/);
  assert.match(provisionRoute, /APP_DEPLOYMENT_ENV.*staging/);
  assert.match(provisionRoute, /migrationOldAssistantId/);
  assert.match(provisionRoute, /\.eq\("vapi_assistant_id", migrationOldAssistantId\)/);
  assert.match(provisionRoute, /\.eq\("vapi_provisioning_started_at", migrationClaimStartedAt\)/);
  assert.match(provisionRoute, /savedAssistant\.orgId !== orgId/);
  assert.match(provisionRoute, /savedMetadata\["febilyBusinessId"\] !== business\.id/);
  assert.match(provisionRoute, /vapi_assistant_id: assistant\.id/);
  assert.match(provisionRoute, /the previous assistant was left untouched/i);
  assert.match(
    provisionRoute,
    /const expectedUsageServer = getVapiUsageWebhookConfiguration\(isAssistantMigration\);/,
    "migration verification must use the same Staging-only configuration allowance as payload creation",
  );

  assert.match(receptionistPage, /Migrate receptionist to new Vapi organization/);
  assert.match(receptionistPage, /JSON\.stringify\(\{ migration: true \}\)/);
});

test("disabled Preview features are explained and cannot appear as available actions", () => {
  assert.match(receptionistPage, /Voice sessions are disabled in this environment\./);
  assert.match(receptionistPage, /no AI minutes[\s\S]{0,80}will be reserved/);
  assert.match(receptionistPage, /Assistant profile sync is unavailable in this environment/);
  assert.match(receptionistPage, /canProvision && receptionistProvisioningEnabled/);
});
test("Preview-disabled receptionist controls are neutral static status text and transcript copy is accurate", () => {
  assert.ok(receptionistPage.includes(": !voiceSessionEnabled ? ("));
  assert.ok(receptionistPage.includes('aria-disabled="true"'));
  assert.ok(receptionistPage.includes("Checking availability..."));
  assert.ok(receptionistPage.includes("Unavailable in this Preview"));
  assert.ok(receptionistPage.includes("no conversation can be started here."));
  assert.ok(receptionistPage.includes("Preview-only: browser voice sessions are turned off here."));
  assert.ok(receptionistPage.includes("Your conversation will appear here after the receptionist starts"));
});


test("server exposes an initial provisioning action only for one eligible paid business", () => {
  const getHandler = provisionRoute.slice(
    provisionRoute.indexOf("GET: async"),
    provisionRoute.indexOf("POST: async"),
  );
  assert.match(getHandler, /from\("businesses"\)/);
  assert.match(getHandler, /\.eq\("owner_id", authData\.user\.id\)/);
  assert.match(getHandler, /\.limit\(2\)/);
  assert.match(getHandler, /\.eq\("business_id", business\.id\)/);
  assert.match(getHandler, /\.eq\("status", "active"\)/);
  assert.match(getHandler, /\.not\("paddle_subscription_id", "is", null\)/);
  assert.match(getHandler, /\.lte\("current_period_start", now\)/);
  assert.match(getHandler, /\.gt\("current_period_end", now\)/);
  assert.match(getHandler, /canProvisionReceptionist/);
  assert.match(getHandler, /!assistantAlreadyLinked/);
});

test("Preview can create a receptionist without attempting to start a disabled voice session", () => {
  assert.match(receptionistPage, /setCanProvision\(capabilities\.canProvisionReceptionist === true\)/);
  const voiceDisabledBranch = receptionistPage.indexOf(") : !voiceSessionEnabled ? (");
  const provisionButton = receptionistPage.indexOf("{canProvision && receptionistProvisioningEnabled");
  assert.ok(voiceDisabledBranch >= 0);
  assert.ok(provisionButton > voiceDisabledBranch);
  assert.match(receptionistPage, /onClick=\{createReceptionist\}/);
  assert.match(receptionistPage, /Voice sessions are disabled in this environment\./);
});


test("Receptionist guidance stays accurate after business setup and assistant provisioning", () => {
  assert.match(receptionistPage, /Need to review or update your business details\?/);
  assert.doesNotMatch(receptionistPage, /Need to finish your business profile\?/);
  assert.match(
    receptionistPage,
    /Live voice sessions,[\s\S]{0,120}phone-number activation,[\s\S]{0,120}per-business Calendar booking must be[\s\S]{0,80}configured and verified before customer production use/,
  );
  assert.doesNotMatch(
    receptionistPage,
    /per-business calendar connections, and assistant provisioning\s+must be completed before customer production use/,
  );
});


test("successful receptionist provisioning tells owners how to enable Calendar tools when no business Calendar is connected", () => {
  assert.match(
    provisionRoute,
    /Your dedicated receptionist was created\. Connect this business's Google Calendar in Setup, then return here and sync saved business details to enable appointment booking\./,
  );
  assert.doesNotMatch(provisionRoute, /Live calendar booking remains disabled until the business calendar and Vapi tool credential are configured/);
});
