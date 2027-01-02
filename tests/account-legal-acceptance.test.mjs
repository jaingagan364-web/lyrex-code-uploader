import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
  hasCurrentLegalAcceptance,
} from "../src/lib/legal-acceptance.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const accountRoute = read("../src/routes/account.tsx");
const privacyPolicy = read("../src/routes/privacy.tsx");
const termsPage = read("../src/routes/terms.tsx");
const setupPage = read("../src/routes/setup.tsx");
const dashboardPage = read("../src/routes/dashboard.tsx");
const receptionistPage = read("../src/routes/receptionist.tsx");
const businessSetupApi = read("../src/routes/api/business/setup.ts");
const checkoutIdentityApi = read("../src/routes/api/paddle/checkout-identity.ts");
const vapiProvisionApi = read("../src/routes/api/vapi/provision.ts");
const vapiSyncApi = read("../src/routes/api/vapi/sync-profile.ts");
const vapiTokenApi = read("../src/routes/api/vapi/token.ts");
const googleConnectApi = read("../src/routes/api/calendar/google/connect.ts");
const googleSelectApi = read("../src/routes/api/calendar/google/select.ts");
const googleCallbackApi = read("../src/routes/api/calendar/google/callback.ts");
const phoneNumberApi = read("../src/routes/api/vapi/phone-number.ts");
const calendarListApi = read("../src/routes/api/calendar/google/calendars.ts");
const calendarToolsApi = read("../src/routes/api/vapi/calendar-tools.ts");
const inboundPhoneHandler = read("../src/lib/vapi-inbound-phone.ts");
const acceptanceApi = read("../src/routes/api/legal/acceptance.ts");
const acceptanceMigration = read("../supabase/migrations/20261222000100_legal_policy_acceptances.sql");
const acceptanceSqlTest = read("../supabase/tests/20261222000100_legal_policy_acceptances_test.sql");
const acceptanceServer = read("../src/lib/legal-acceptance-server.ts");

test("new signups must actively agree to the Terms and acknowledge the Privacy Policy", () => {
  assert.ok(accountRoute.includes('(mode === "signup" || legalAcceptancePending)'));
  assert.match(accountRoute, /type="checkbox"[\s\S]*required/);
  assert.ok(accountRoute.includes('href="/terms"'));
  assert.ok(accountRoute.includes('href="/privacy"'));
  assert.ok(accountRoute.includes("I agree to the"));
  assert.ok(accountRoute.includes("and acknowledge the"));
  assert.ok(accountRoute.includes("before creating an account"));
});

test("signup and re-acceptance use the server-side policy acceptance ledger", () => {
  assert.ok(accountRoute.includes("acceptCurrentLegalPolicies("));
  assert.ok(accountRoute.includes("getCurrentLegalAcceptance("));
  assert.ok(!accountRoute.includes("user_metadata"));
  assert.ok(accountRoute.includes("function getAccountConfirmationUrl()"));
  assert.ok(accountRoute.includes("emailRedirectTo: getAccountConfirmationUrl()"));
  assert.equal(CURRENT_TERMS_VERSION, "2026-12-24-v4");
  assert.equal(CURRENT_PRIVACY_VERSION, "2026-12-31-v1");
  assert.ok(privacyPolicy.includes('updated="December 31, 2026"'));
  assert.ok(termsPage.includes('updated="December 24, 2026"'));
  assert.ok(privacyPolicy.includes("server-side account record, together with the acceptance time recorded by our server"));
});

test("the policy-only acceptance screen does not require sign-in credentials again", () => {
  assert.ok(accountRoute.includes('{mode !== "update-password" && !legalAcceptancePending && ('));
  assert.ok(accountRoute.includes('{mode !== "reset" && mode !== "change-email" && !legalAcceptancePending && ('));
  assert.ok(accountRoute.includes('(mode === "signup" || legalAcceptancePending)'));
  assert.ok(accountRoute.includes('Accept and continue'));
});

test("existing accounts missing the current policy versions must accept before continuing", () => {
  assert.ok(accountRoute.includes("getCurrentLegalAcceptance(data.session.access_token)"));
  assert.ok(accountRoute.includes("setLegalAcceptancePending(true)"));
  assert.ok(accountRoute.includes("acceptCurrentLegalPolicies(sessionData.session.access_token)"));
  assert.ok(accountRoute.includes('Accept and continue'));
  assert.ok(accountRoute.includes("Please review and accept the current Terms of Service"));
});


test("server acceptance records validate both policy versions and a database timestamp", () => {
  assert.equal(CURRENT_TERMS_VERSION, "2026-12-24-v4");
  assert.equal(CURRENT_PRIVACY_VERSION, "2026-12-31-v1");
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-24-v4",
    privacy_version: "2026-12-31-v1",
    accepted_at: "2026-12-23T00:00:00.000Z",
  }), true);
  // Terms v3 is superseded by the December 24 support-routing clarification.
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-22-v3",
    privacy_version: "2026-12-31-v1",
    accepted_at: "2026-12-24T06:09:23.000Z",
  }), false);
});

test("legal acceptance validation fails closed for missing, stale, malformed, or client-metadata fields", () => {
  assert.equal(hasCurrentLegalAcceptance(null), false);
  assert.equal(hasCurrentLegalAcceptance([]), false);
  assert.equal(hasCurrentLegalAcceptance("accepted"), false);
  assert.equal(hasCurrentLegalAcceptance({
    febily_terms_version: "2026-12-22",
    febily_privacy_version: "2026-12-22-v2",
    febily_legal_accepted_at: "2026-12-22T00:00:00.000Z",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-22",
    privacy_version: "2026-12-22-v2",
  }), false);
  // The earlier same-day Terms versions were superseded by the updated
  // Paddle cancellation instructions; they must not count as v4 acceptance.
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-22",
    privacy_version: "2026-12-22-v2",
    accepted_at: "2026-12-22T00:00:00.000Z",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-22-v2",
    privacy_version: "2026-12-22-v2",
    accepted_at: "2026-12-22T00:00:00.000Z",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-21",
    privacy_version: "2026-12-22-v2",
    accepted_at: "2026-12-22T00:00:00.000Z",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-24-v4",
    privacy_version: "2026-12-22-v2",
    accepted_at: "not-a-date",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-24-v4",
    privacy_version: "2026-12-22",
    accepted_at: "2026-12-22T00:00:00.000Z",
  }), false);
  // The previous Privacy v3 must not satisfy the current v1 requirement.
  assert.equal(hasCurrentLegalAcceptance({
    terms_version: "2026-12-24-v4",
    privacy_version: "2026-12-23-v2",
    accepted_at: "2026-12-23T00:00:00.000Z",
  }), false);

});

test("existing users are prompted for current policies while retaining account-management access", () => {
  assert.ok(setupPage.includes("getCurrentLegalAcceptance(sessionData.session.access_token)"));
  assert.ok(setupPage.includes('href="/account?returnTo=%2Fsetup"'));
  assert.match(setupPage, /You can\s+still disconnect an existing Google Calendar or phone connection/);
  assert.ok(dashboardPage.includes("const accessToken = sessionData.session?.access_token;"));
  assert.ok(dashboardPage.includes("setNeedsLegalAcceptance(!await getCurrentLegalAcceptance(accessToken))"));
  assert.ok(dashboardPage.includes('href="/account?returnTo=%2Fdashboard"'));
  assert.ok(dashboardPage.includes("You can still manage or cancel"));
  assert.ok(receptionistPage.includes('window.location.assign("/account?returnTo=%2Freceptionist")'));
  assert.ok(receptionistPage.includes("getCurrentLegalAcceptance"));
});

test("server write and paid-service entry points check the current policy versions", () => {
  for (const source of [
    businessSetupApi,
    checkoutIdentityApi,
    vapiProvisionApi,
    vapiSyncApi,
    vapiTokenApi,
    googleConnectApi,
    googleSelectApi,
    calendarListApi,
    calendarToolsApi,
  ]) {
    assert.ok(source.includes("userHasCurrentLegalAcceptance(supabase"));
  }
  assert.match(phoneNumberApi, /POST: async[\s\S]*?userHasCurrentLegalAcceptance\(supabase, user\.id\)/);
});

test("Google OAuth callback rechecks the server-side policy acceptance before saving credentials", () => {
  assert.ok(googleCallbackApi.includes("userHasCurrentLegalAcceptance(supabase, stateRecord.owner_id)"));
  assert.ok(googleCallbackApi.includes('"legal_acceptance_required"'));
  const acceptanceIndex = googleCallbackApi.indexOf("userHasCurrentLegalAcceptance(supabase, stateRecord.owner_id)");
  const exchangeIndex = googleCallbackApi.indexOf('fetch("https://oauth2.googleapis.com/token"');
  const saveIndex = googleCallbackApi.indexOf('rpc(\n            "save_business_google_calendar_connection_with_appointments_cale"', exchangeIndex);
  assert.ok(acceptanceIndex >= 0 && exchangeIndex > acceptanceIndex && saveIndex > exchangeIndex);
});

test("billing cancellation, Google disconnect and phone disconnect paths remain available", () => {
  const accountHelpers = read("../src/lib/google-calendar-server.ts");
  const googleDisconnect = read("../src/routes/api/calendar/google/disconnect.ts");
  const paddlePortal = read("../src/routes/api/paddle/customer-portal.ts");
  assert.ok(accountHelpers.includes("export async function requireUser"));
  assert.ok(!googleDisconnect.includes("hasCurrentLegalAcceptance("));
  assert.ok(!paddlePortal.includes("hasCurrentLegalAcceptance("));
  const postIndex = phoneNumberApi.indexOf("POST: async");
  const deleteIndex = phoneNumberApi.indexOf("DELETE: async");
  assert.ok(postIndex >= 0 && deleteIndex >= 0);
  assert.ok(phoneNumberApi.slice(postIndex).includes("userHasCurrentLegalAcceptance(supabase, user.id)"));
  assert.ok(!phoneNumberApi.slice(deleteIndex, postIndex).includes("userHasCurrentLegalAcceptance("));
});

test("acceptance API authenticates the user and records server-timestamped append-only rows", () => {
  assert.ok(acceptanceApi.includes('const user = await currentUser(supabase, request)'));
  assert.ok(acceptanceApi.includes('termsAccepted !== true'));
  assert.ok(acceptanceApi.includes('privacyAcknowledged !== true'));
  assert.ok(acceptanceApi.includes('termsVersion !== CURRENT_TERMS_VERSION'));
  assert.ok(acceptanceApi.includes('privacyVersion !== CURRENT_PRIVACY_VERSION'));
  assert.ok(acceptanceApi.includes('onConflict: "user_id,terms_version,privacy_version"'));
  assert.ok(acceptanceApi.includes("ignoreDuplicates: true"));
  assert.ok(!acceptanceApi.includes("accepted_at:"));
  assert.ok(acceptanceServer.includes('.from("legal_policy_acceptances")'));
  assert.ok(acceptanceServer.includes('eq("user_id", userId)'));
});

test("policy acceptance table is inaccessible to browser roles and service-role append-only", () => {
  assert.ok(acceptanceMigration.includes("enable row level security"));
  assert.ok(acceptanceMigration.includes("revoke all privileges"));
  assert.ok(acceptanceMigration.includes("grant select, insert"));
  assert.ok(!acceptanceMigration.includes("grant update"));
  assert.ok(!acceptanceMigration.includes("grant delete"));
  assert.ok(acceptanceSqlTest.includes("has_table_privilege('anon'"));
  assert.ok(acceptanceSqlTest.includes("has_table_privilege('authenticated'"));
  assert.ok(acceptanceSqlTest.includes("has_table_privilege('service_role'"));
});
