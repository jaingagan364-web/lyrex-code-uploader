import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const callbackSource = readFileSync(new URL("../src/routes/api/calendar/google/callback.ts", import.meta.url), "utf8");
const googleCalendarServerSource = readFileSync(new URL("../src/lib/google-calendar-server.ts", import.meta.url), "utf8");
const connectSource = readFileSync(new URL("../src/routes/api/calendar/google/connect.ts", import.meta.url), "utf8");
const setupSource = readFileSync(new URL("../src/routes/setup.tsx", import.meta.url), "utf8");
const disconnectSource = readFileSync(new URL("../src/routes/api/calendar/google/disconnect.ts", import.meta.url), "utf8");
const generationMigration = readFileSync(new URL("../supabase/migrations/20261224063143_google_calendar_connection_generation_fencing.sql", import.meta.url), "utf8");
const ownerResolutionMigration = readFileSync(new URL("../supabase/migrations/20261224172604_calendar_booking_owner_resolution.sql", import.meta.url), "utf8");
const cronSource = readFileSync(new URL("../src/routes/api/cron/reconcile-vapi-reservations.ts", import.meta.url), "utf8");

import {
  canReuseStoredGoogleRefreshToken,
  escapeGoogleAccountEmailLikePattern,
  isGoogleTokenAlreadyRevoked,
  requiresGoogleAccountDisconnectBeforeSwitch,
  revokeGoogleRefreshToken,
  shouldRevokeGoogleGrant,
} from "../src/lib/google-calendar-disconnect.ts";

test("does not revoke a Google grant while another active Febily business uses it", () => {
  assert.equal(shouldRevokeGoogleGrant(true), false);
});

test("revokes a Google grant when no other active Febily business uses it", () => {
  assert.equal(shouldRevokeGoogleGrant(false), true);
});

test("requires disconnect before overwriting a stored credential for a different Google account", () => {
  assert.equal(
    requiresGoogleAccountDisconnectBeforeSwitch(
      " old.account@example.com ",
      "NEW.account@example.com",
      true,
    ),
    true,
  );
  assert.equal(
    requiresGoogleAccountDisconnectBeforeSwitch(
      "Owner@example.com",
      "owner@EXAMPLE.com",
      true,
    ),
    false,
  );
  assert.equal(
    requiresGoogleAccountDisconnectBeforeSwitch(null, "new@example.com", true),
    true,
  );
  assert.equal(
    requiresGoogleAccountDisconnectBeforeSwitch("old@example.com", "new@example.com", false),
    false,
  );
});


test("reuses a stored Google refresh token only for an active same-account connection", () => {
  assert.equal(canReuseStoredGoogleRefreshToken("connected", true, true), true);
  assert.equal(canReuseStoredGoogleRefreshToken("connected", false, true), false);
  assert.equal(canReuseStoredGoogleRefreshToken("connected", true, false), false);
  assert.equal(canReuseStoredGoogleRefreshToken("revoked", true, true), false);
  assert.equal(canReuseStoredGoogleRefreshToken("reconnect_required", true, true), false);
  assert.equal(canReuseStoredGoogleRefreshToken(null, true, true), false);
});

test("escapes LIKE wildcards in Google account emails for any remaining pattern filters", () => {
  assert.equal(
    escapeGoogleAccountEmailLikePattern("first_last%tag@example.com"),
    "first\\_last\\%tag@example.com",
  );
  assert.equal(
    escapeGoogleAccountEmailLikePattern("plain@example.com"),
    "plain@example.com",
  );

  const disconnectRoute = readFileSync(
    new URL("../src/routes/api/calendar/google/disconnect.ts", import.meta.url),
    "utf8",
  );
  assert.ok(disconnectRoute.includes("google_grant_revocation_required"));
  assert.ok(!disconnectRoute.includes('.ilike("account_email", escapeGoogleAccountEmailLikePattern(accountEmail))'));
});


test("blocks new OAuth while revoked Google connection cleanup is pending", () => {
  assert.ok(connectSource.includes('existingConnection?.connection_status === "revoked"'));
  assert.ok(connectSource.includes("cleanupPending: true"));
  assert.ok(callbackSource.includes('existingConnection?.connection_status === "revoked"'));
  assert.ok(callbackSource.includes('"google_disconnect_cleanup_pending"'));
  assert.ok(callbackSource.includes('select("refresh_token_encrypted,calendar_id,appointments_calendar_id,account_email,connection_status,granted_scopes")'));
});

test("treats only Google's explicit invalid_token response as already revoked", () => {
  assert.equal(isGoogleTokenAlreadyRevoked(400, "invalid_token"), true);
  assert.equal(isGoogleTokenAlreadyRevoked(200, "invalid_token"), false);
  assert.equal(isGoogleTokenAlreadyRevoked(400, "access_denied"), false);
  assert.equal(isGoogleTokenAlreadyRevoked(500, "invalid_token"), false);
  assert.equal(isGoogleTokenAlreadyRevoked(400, null), false);
});

test("sends Google refresh tokens only in a form-encoded POST body", async () => {
  let capturedUrl;
  let capturedInit;
  const result = await revokeGoogleRefreshToken(
    "synthetic-refresh-token-for-test",
    async (url, init) => {
      capturedUrl = String(url);
      capturedInit = init;
      return new Response(null, { status: 200 });
    },
  );

  assert.deepEqual(result, {
    ok: true,
    alreadyRevoked: false,
    status: 200,
  });
  assert.equal(capturedUrl, "https://oauth2.googleapis.com/revoke");
  assert.equal(capturedInit.method, "POST");
  assert.equal(capturedInit.headers["content-type"], "application/x-www-form-urlencoded");
  assert.equal(capturedInit.body.get("token"), "synthetic-refresh-token-for-test");
  assert.equal(capturedUrl.includes("synthetic-refresh-token-for-test"), false);
});

test("treats Google's explicit invalid_token response as idempotent success", async () => {
  const result = await revokeGoogleRefreshToken(
    "synthetic-refresh-token-for-test",
    async () => new Response(JSON.stringify({ error: "invalid_token" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    }),
  );

  assert.deepEqual(result, {
    ok: true,
    alreadyRevoked: true,
    status: 400,
  });
});

test("does not treat other Google errors or network failures as successful revocation", async () => {
  const rejected = await revokeGoogleRefreshToken(
    "synthetic-refresh-token-for-test",
    async () => new Response(JSON.stringify({ error: "invalid_request" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    }),
  );
  assert.deepEqual(rejected, { ok: false, status: 400, error: "invalid_request" });

  const networkFailure = await revokeGoogleRefreshToken(
    "synthetic-refresh-token-for-test",
    async () => {
      throw new Error("simulated network failure");
    },
  );
  assert.deepEqual(networkFailure, { ok: false, status: 0, error: "network_error" });
});


test("fences an in-flight OAuth callback against disconnect, including when no connection row exists", () => {
  assert.ok(connectSource.includes('from("business_calendar_connection_generations")'));
  assert.ok(connectSource.includes("connection_generation: generationRecord.generation"));
  assert.ok(callbackSource.includes('.select("business_id,owner_id,connection_generation,created_at")'));
  assert.ok(callbackSource.includes("p_oauth_state_created_at: stateRecord.created_at"));
  assert.ok(callbackSource.includes('rpc(\n            "save_business_google_calendar_connection_with_appointments_calendar"'));
  assert.ok(callbackSource.includes("p_expected_generation: stateRecord.connection_generation"));
  assert.ok(!callbackSource.includes('.from("business_calendar_connections")\n            .upsert({'));
  assert.ok(disconnectSource.includes('rpc(\n            "begin_business_google_calendar_disconnect"'));
  assert.ok(generationMigration.includes("generation_row.generation + 1"));
  assert.ok(generationMigration.includes("for update"));
  assert.ok(generationMigration.includes("connection_status = 'revoked'"));
  assert.ok(generationMigration.includes("google_connection_attempt_superseded"));
  assert.ok(generationMigration.includes("google_calendar_account_grant_states"));
  assert.ok(generationMigration.includes("complete_business_google_calendar_grant_revocation"));
  assert.ok(generationMigration.includes("last_revocation_completed_at"));
  assert.ok(generationMigration.includes("interval '10 minutes'"));
  assert.ok(disconnectSource.includes('rpc(\n            "complete_business_google_calendar_grant_revocation"'));
  assert.ok(disconnectSource.includes("google_grant_revocation_pending"));
  assert.ok(disconnectSource.indexOf("complete_business_google_calendar_grant_revocation") < disconnectSource.indexOf('.from("business_calendar_connections")\n            .delete()'));
  assert.ok(callbackSource.includes('"google_account_grant_revocation_pending"'));
  assert.ok(callbackSource.includes('"google_account_grant_attempt_superseded"'));
});

test("fails closed when the Google grant revocation decision is missing or malformed", () => {
  const requiredDecisionCheck = 'typeof result.google_grant_revocation_required !== "boolean"';
  const explicitNoRevocationCheck = "result.google_grant_revocation_required === false";

  assert.ok(disconnectSource.includes(requiredDecisionCheck));
  assert.ok(disconnectSource.includes(explicitNoRevocationCheck));
  assert.ok(disconnectSource.indexOf(requiredDecisionCheck) < disconnectSource.indexOf(explicitNoRevocationCheck));
  assert.ok(disconnectSource.includes("Google account revocation could not be safely determined"));
});

test("prunes stale Google grant coordination only from Production cron", () => {
  assert.ok(cronSource.includes("isProductionCleanupRuntime("));
  assert.ok(cronSource.includes('!dryRun && isProductionRuntime'));
  assert.ok(cronSource.includes('process.env["VERCEL_ENV"]'));
  assert.ok(cronSource.includes('process.env["APP_DEPLOYMENT_ENV"]'));
  assert.ok(cronSource.includes('"cleanup_stale_google_calendar_account_grant_states"'));
  assert.ok(cronSource.includes("googleGrantStatesCleaned"));
  assert.ok(cronSource.includes("googleGrantCleanupFailed"));
  assert.ok(generationMigration.includes("interval '15 minutes'"));
  assert.ok(generationMigration.includes("not exists"));
});

test("late Calendar refresh failure cannot overwrite a disconnect or reauthorized connection", () => {
  const rpcStart = googleCalendarServerSource.indexOf('"record_business_google_calendar_refresh_result"');
  assert.ok(rpcStart >= 0, "refresh outcomes must use the generation-checked RPC");
  const refreshFailureBlock = googleCalendarServerSource.slice(rpcStart, rpcStart + 900);
  assert.ok(refreshFailureBlock.includes("p_expected_generation: connectionGeneration"));
  assert.ok(refreshFailureBlock.includes("p_reconnect_required: false"));

  const refreshFailureStart = googleCalendarServerSource.indexOf(
    '"record_business_google_calendar_refresh_result"',
    rpcStart + 1,
  );
  assert.ok(refreshFailureStart > rpcStart, "both successful and failed refreshes must use the guarded RPC");
  const failedRefreshBlock = googleCalendarServerSource.slice(refreshFailureStart, refreshFailureStart + 900);
  assert.ok(failedRefreshBlock.includes("p_expected_generation: connectionGeneration"));
  assert.ok(failedRefreshBlock.includes("p_reconnect_required: true"));
  assert.ok(failedRefreshBlock.includes("connection_attempt_superseded"));

  const functionStart = ownerResolutionMigration.indexOf(
    "create or replace function public.record_business_google_calendar_refresh_result",
  );
  const functionEnd = ownerResolutionMigration.indexOf("$record_calendar_refresh_result$;", functionStart);
  assert.ok(functionStart >= 0 && functionEnd > functionStart);
  const guardedFunction = ownerResolutionMigration.slice(functionStart, functionEnd);
  assert.ok(guardedFunction.includes("for share;"), "refresh result must lock the current generation");
  assert.ok(guardedFunction.includes("v_generation is distinct from p_expected_generation"));
  assert.ok(guardedFunction.includes("and c.connection_status = 'connected'"));
});

test("keeps Google disconnect retry available while provider cleanup is pending", () => {
  const loadStart = setupSource.indexOf("async function loadCalendarConnection()");
  const disconnectStart = setupSource.indexOf("async function disconnectGoogleCalendar()");
  const disconnectEnd = setupSource.indexOf("async function disconnectVapiPhoneNumber()", disconnectStart);
  const loadBlock = setupSource.slice(loadStart, disconnectStart);
  const disconnectBlock = setupSource.slice(disconnectStart, disconnectEnd);
  const retrySurfaceStart = setupSource.indexOf("{(calendarEmail || calendarDisconnectPending) && calendarStatus !== \"pending_selection\" && (");
  const retrySurfaceEnd = setupSource.indexOf("{profileDirty && (", retrySurfaceStart);
  const retrySurface = setupSource.slice(retrySurfaceStart, retrySurfaceEnd);
  const connectButtonStart = setupSource.indexOf("onClick={connectGoogleCalendar}");
  const connectButton = setupSource.slice(connectButtonStart, retrySurfaceStart);
  const disconnectButtonStart = retrySurface.indexOf("onClick={() => void disconnectGoogleCalendar()}");
  const disconnectButton = retrySurface.slice(disconnectButtonStart);

  assert.ok(loadBlock.includes('setCalendarDisconnectPending(status.connectionStatus === "revoked")'));
  assert.ok(disconnectBlock.includes("await loadCalendarConnection()"), "failed disconnect must refresh authoritative cleanup status");
  assert.ok(connectButton.includes("disabled={!businessId || legalAcceptanceRequired || calendarBusy || calendarStatus === \"loading\" || !calendarConsentAcknowledged || profileDirty || calendarDisconnectPending}"), "reconnect stays disabled while cleanup is pending");
  assert.ok(disconnectButton.includes("disabled={calendarBusy}"), "retry is disabled only during an active request");
  assert.ok(disconnectButton.includes('calendarDisconnectPending && !calendarEmail ? "Retry Google disconnect"'));
  assert.ok(retrySurface.includes("Retry Google disconnect before reconnecting."));
});

test("Google Calendar status reports revocation state without selecting stored credentials", () => {
  const statusRoute = readFileSync(
    new URL("../src/routes/api/calendar/google/status.ts", import.meta.url),
    "utf8",
  );
  assert.ok(statusRoute.includes('connectionStatus: data?.connection_status ?? "not_connected"'));
  assert.ok(statusRoute.includes('const connected = Boolean(data && data.connection_status === "connected")'));
  assert.ok(statusRoute.includes("            connected,"));

  assert.ok(statusRoute.includes('select("account_email,calendar_id,connection_status,connected_at,last_verified_at,last_error_code")'));
  assert.ok(!statusRoute.includes("refresh_token_encrypted"));
  assert.ok(setupSource.includes('setCalendarDisconnectPending(status.connectionStatus === "revoked")'));
});
