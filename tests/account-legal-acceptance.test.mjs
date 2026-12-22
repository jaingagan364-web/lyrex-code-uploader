import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CURRENT_PRIVACY_VERSION,
  CURRENT_TERMS_VERSION,
  currentLegalAcceptanceMetadata,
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
const phoneNumberApi = read("../src/routes/api/vapi/phone-number.ts");

test("new signups must actively agree to the Terms and acknowledge the Privacy Policy", () => {
  assert.ok(accountRoute.includes('(mode === "signup" || legalAcceptancePending)'));
  assert.match(accountRoute, /type="checkbox"[\s\S]*required/);
  assert.ok(accountRoute.includes('href="/terms"'));
  assert.ok(accountRoute.includes('href="/privacy"'));
  assert.ok(accountRoute.includes("I agree to the"));
  assert.ok(accountRoute.includes("and acknowledge the"));
  assert.ok(accountRoute.includes("before creating an account"));
});

test("signup stores the policy versions that were shown at acceptance", () => {
  assert.ok(accountRoute.includes("currentLegalAcceptanceMetadata()"));
  assert.ok(accountRoute.includes("hasCurrentLegalAcceptance("));
  assert.equal(CURRENT_TERMS_VERSION, "2026-12-22");
  assert.equal(CURRENT_PRIVACY_VERSION, "2026-12-22");
  assert.ok(accountRoute.includes("data: currentLegalAcceptanceMetadata()"));
  assert.ok(privacyPolicy.includes('updated="December 22, 2026"'));
  assert.ok(termsPage.includes('updated="December 22, 2026"'));
  assert.ok(privacyPolicy.includes("versions of the Terms of Service and Privacy Policy acknowledged in the account flow"));
});

test("existing accounts missing the current policy versions must accept before continuing", () => {
  assert.ok(accountRoute.includes("hasCurrentLegalAcceptance(data.user?.user_metadata)"));
  assert.ok(accountRoute.includes("setLegalAcceptancePending(true)"));
  assert.ok(accountRoute.includes('data: currentLegalAcceptanceMetadata()'));
  assert.ok(accountRoute.includes('Accept and continue'));
  assert.ok(accountRoute.includes("Please review and accept the current Terms of Service"));
});


test("shared legal acceptance helper records a timestamp and both current policy versions", () => {
  const metadata = currentLegalAcceptanceMetadata("2026-12-22T00:00:00.000Z");
  assert.deepEqual(metadata, {
    febily_terms_version: "2026-12-22",
    febily_privacy_version: "2026-12-22",
    febily_legal_accepted_at: "2026-12-22T00:00:00.000Z",
  });
  assert.equal(hasCurrentLegalAcceptance(metadata), true);
});

test("legal acceptance helper fails closed for partial, stale, malformed, or array metadata", () => {
  assert.equal(hasCurrentLegalAcceptance(null), false);
  assert.equal(hasCurrentLegalAcceptance([]), false);
  assert.equal(hasCurrentLegalAcceptance("accepted"), false);
  assert.equal(hasCurrentLegalAcceptance({ febily_terms_version: "2026-12-22" }), false);
  assert.equal(hasCurrentLegalAcceptance({
    febily_terms_version: "2026-12-22",
    febily_privacy_version: "2026-12-22",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    febily_terms_version: "2026-12-22",
    febily_privacy_version: "2026-12-22",
    febily_legal_accepted_at: "not-a-date",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    febily_terms_version: "2026-12-21",
    febily_privacy_version: "2026-12-22",
  }), false);
  assert.equal(hasCurrentLegalAcceptance({
    febily_terms_version: "2026-12-22",
    febily_privacy_version: "2026-12-21",
  }), false);
});


test("existing users are prompted for current policies while retaining account-management access", () => {
  assert.ok(setupPage.includes("setLegalAcceptanceRequired(!hasCurrentLegalAcceptance(auth.user.user_metadata))"));
  assert.ok(setupPage.includes('href="/account?returnTo=%2Fsetup"'));
  assert.match(setupPage, /You can\s+still disconnect an existing Google Calendar or phone connection/);
  assert.ok(dashboardPage.includes("setNeedsLegalAcceptance(!hasCurrentLegalAcceptance(sessionData.session?.user.user_metadata))"));
  assert.ok(dashboardPage.includes('href="/account?returnTo=%2Fdashboard"'));
  assert.ok(dashboardPage.includes("You can still manage or cancel"));
  assert.ok(receptionistPage.includes('window.location.assign("/account?returnTo=%2Freceptionist")'));
  assert.ok(receptionistPage.includes("hasCurrentLegalAcceptance(data.user.user_metadata)"));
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
  ]) {
    assert.ok(source.includes("hasCurrentLegalAcceptance("));
  }
  assert.match(phoneNumberApi, /POST: async[\s\S]*?hasCurrentLegalAcceptance\(user\.user_metadata\)/);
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
  assert.ok(phoneNumberApi.slice(postIndex).includes("hasCurrentLegalAcceptance(user.user_metadata)"));
  assert.ok(!phoneNumberApi.slice(0, postIndex).includes("hasCurrentLegalAcceptance("));
});
