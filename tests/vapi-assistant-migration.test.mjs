import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../src/routes/api/vapi/provision.ts", import.meta.url),
  "utf8",
);
const calendarTools = readFileSync(
  new URL("../src/lib/vapi-calendar-tool-config.ts", import.meta.url),
  "utf8",
);

test("migration can build Staging assistant tools without enabling live Calendar tool dispatch", () => {
  assert.match(calendarTools, /allowDisabledForStagingMigration/);
  assert.match(calendarTools, /APP_DEPLOYMENT_ENV.*staging/);
  assert.match(route, /buildCalendarFunctionTools\([\s\S]{0,120}isAssistantMigration/);
  assert.match(route, /createAssistantPayload\([\s\S]{0,160}isAssistantMigration/);
  assert.match(route, /if \(isAssistantMigration && !calendarTools\?\.length\)/);
});

test("migration recovers stale leases and conditionally restores the old assistant mapping on failure", () => {
  assert.match(route, /Date\.now\(\) - 15 \* 60 \* 1000/);
  assert.match(route, /vapi_provisioning_status: "provisioned"/);
  assert.match(route, /\.eq\("vapi_assistant_id", migrationOldAssistantId\)/);
  assert.match(route, /\.eq\("vapi_provisioning_started_at", migrationClaimStartedAt\)/);
});
